const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const bcrypt = require("bcryptjs");
const otp = require("otplib");
process.env.TOTP_ENCRYPTION_KEY = crypto.randomBytes(32).toString("hex");
process.env.JWT_EXPIRES_IN = "5m";
delete process.env.TURNSTILE_SECRET_KEY;

// Same SQL the server runs, against small in-memory tables.
const db = require("../src/data/pgDatabase");
const metadata = new Map();
let devices = [];
db.query = async (sql, values) => {
  if (sql.startsWith("INSERT INTO app_metadata")) {
    if (!sql.includes("DO NOTHING") || !metadata.has(values[0])) metadata.set(values[0], values[1]);
    return { rows: [] };
  }
  if (sql.startsWith("SELECT value")) return { rows: metadata.has(values[0]) ? [{ value: metadata.get(values[0]) }] : [] };
  if (sql.startsWith("INSERT INTO trusted_devices")) {
    const [id, user_id, token_hash, label, created_at, expires_at] = values;
    devices.push({ id, user_id, token_hash, label, created_at, expires_at, last_used_at: created_at });
    return { rows: [], rowCount: 1 };
  }
  if (sql.startsWith("UPDATE trusted_devices")) {
    assert.match(sql, /token_hash = \$1 AND user_id = \$2 AND expires_at > \$3/);
    const rows = devices.filter(row => row.token_hash === values[0] && row.user_id === values[1] && row.expires_at > values[2]);
    for (const row of rows) { row.last_used_at = values[2]; row.token_hash = values[3]; }
    return { rows };
  }
  if (sql.startsWith("DELETE FROM trusted_devices")) {
    const before = devices.length;
    devices = devices.filter(row => sql.includes("expires_at <= $1") ? row.expires_at > values[0] : row.user_id !== values[0]);
    return { rows: [], rowCount: before - devices.length };
  }
  if (sql.includes("FROM trusted_devices")) return { rows: devices.filter(row => row.user_id === values[0] && row.expires_at > values[1]) };
  throw new Error(`Unexpected query: ${sql}`);
};
db.transaction = async action => action(db.query);

const users = require("../src/models/userRepository");
const password = "PruebaSegura123";
const account = id => ({ id, name: id, email: `${id}@example.test`, role: "admin", passwordHash: bcrypt.hashSync(password, 4), sessionVersion: 0 });
let accounts;
users.findByEmail = async email => accounts.find(user => user.email === email) || null;
users.findById = async id => accounts.find(user => user.id === id) || null;
users.updatePassword = async (id, hash) => { accounts.find(user => user.id === id).passwordHash = hash; };
users.invalidateSessions = async id => { accounts.find(user => user.id === id).sessionVersion += 1; return 1; };
const auth = require("../src/controllers/authController");
const { changePassword } = require("../src/controllers/userController");
const trustedDevices = require("../src/models/trustedDeviceRepository");
const { verifyToken, signToken } = require("../src/utils/jwt");
const { requireAdmin } = require("../src/middleware/authMiddleware");

const DAY = 24 * 60 * 60 * 1000;
const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
async function call(handler, req) {
  const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, set() { return this; }, json(body) { this.body = body; return this; } };
  await handler({ ip: "192.0.2.1", headers: {}, body: {}, ...req }, res, error => { throw error; });
  return res;
}
const login = (user, token, value = password) => call(auth.login, { body: { email: user.email, password: value }, headers: token ? { "x-trusted-device": token } : {} });
const verify = (pendingToken, code, extra = {}) => call(auth.verifyTotp, { body: { pendingToken, code, ...extra }, headers: { "user-agent": CHROME } });
/** Enrols the account and returns the trust token issued with a valid code. */
async function trust(user) {
  const start = await login(user);
  return (await verify(start.body.pendingToken, otp.generateSync({ secret: start.body.manualKey }), { rememberDevice: true })).body.trustedDeviceToken;
}
test.beforeEach(t => {
  metadata.clear(); devices = []; accounts = [account("admin-a"), account("admin-b")];
  t.mock.method(console, "info", () => {});
});

test("solo un código MFA válido con la casilla marcada crea un dispositivo, guardado como hash", async () => {
  const [user] = accounts;
  const start = await login(user);
  assert.equal((await verify(start.body.pendingToken, "abc", { rememberDevice: true })).body.trustedDeviceToken, undefined);
  assert.equal((await verify("falso", "123456", { rememberDevice: true })).statusCode, 401);
  assert.equal(devices.length, 0);
  const done = await verify(start.body.pendingToken, otp.generateSync({ secret: start.body.manualKey }), { rememberDevice: true });
  const token = done.body.trustedDeviceToken;
  assert.match(token, /^[\w-]{43}$/);
  assert.equal(devices.length, 1);
  assert.equal(devices[0].token_hash, crypto.createHash("sha256").update(token).digest("hex"));
  assert.ok(!JSON.stringify(devices).includes(token));
  assert.equal(devices[0].label, "Chrome en Windows");
  // Without an explicit true nothing is remembered.
  for (const rememberDevice of [undefined, false, "true"]) {
    const next = await login(user);
    const result = await verify(next.body.pendingToken, done.body.recoveryCodes.pop(), { rememberDevice });
    assert.equal(result.statusCode, 200);
    assert.equal(result.body.trustedDeviceToken, undefined);
  }
  assert.equal(devices.length, 1);
});

test("el dispositivo reemplaza el código pero nunca la contraseña, y registra su uso", async t => {
  const [user] = accounts;
  const token = await trust(user);
  const wrong = await login(user, token, "Incorrecta12345");
  assert.equal(wrong.statusCode, 401);
  assert.equal(wrong.body.token, undefined);
  const now = Date.now() + DAY;
  t.mock.timers.enable({ apis: ["Date"], now });
  const res = await login(user, token);
  assert.equal(res.body.pendingToken, undefined);
  assert.equal(verifyToken(res.body.token).mfa, true);
  assert.equal(devices[0].last_used_at.getTime(), now);
  assert.equal((await login(user, "x".repeat(43))).body.totpRequired, true);
});

test("la confianza vence a los 30 días y usarla no la extiende", async t => {
  const [user] = accounts;
  const issued = Date.now();
  t.mock.timers.enable({ apis: ["Date"], now: issued });
  const token = await trust(user);
  t.mock.timers.setTime(issued + 30 * DAY - 1000);
  const last = await login(user, token);
  assert.ok(last.body.token);
  t.mock.timers.setTime(issued + 30 * DAY);
  const expired = await login(user, last.body.trustedDeviceToken);
  assert.equal(expired.body.token, undefined);
  assert.equal(expired.body.totpRequired, true);
});

test("cada entrada rota el token: el anterior deja de servir y sigue siendo un solo dispositivo", async () => {
  const [user] = accounts;
  const first = await trust(user);
  const second = (await login(user, first)).body.trustedDeviceToken;
  assert.match(second, /^[\w-]{43}$/);
  assert.notEqual(second, first);
  const reused = await login(user, first);
  assert.equal(reused.body.token, undefined);
  assert.equal(reused.body.totpRequired, true);
  assert.ok((await login(user, second)).body.token);
  assert.equal(devices.length, 1);
  assert.ok(!JSON.stringify(devices).includes(second));
  // Two logins racing with the same token: only one is accepted.
  const current = (await trustedDevices.use(user.id, (await trustedDevices.create(user.id, CHROME))));
  const race = await Promise.all([login(user, current), login(user, current)]);
  assert.equal(race.filter(result => result.body.token).length, 1);
});

test("el dispositivo de una cuenta no sirve para otra", async () => {
  const [first, second] = accounts;
  const token = await trust(first);
  await trust(second); // The second account is enrolled too.
  const res = await login(second, token);
  assert.equal(res.body.token, undefined);
  assert.equal(res.body.totpRequired, true);
});

test("cambiar la contraseña revoca todos los dispositivos de esa cuenta y ninguno ajeno", async () => {
  const [first, second] = accounts;
  const token = await trust(first);
  const other = await trust(second);
  const body = { currentPassword: password, newPassword: "NuevaClave12345" };
  assert.equal((await call(changePassword, { userId: first.id, sessionMfa: true, body })).statusCode, 200);
  assert.equal((await login(first, token, body.newPassword)).body.totpRequired, true);
  assert.ok((await login(second, other)).body.token);
});

test("si no se pueden revocar los dispositivos la contraseña no cambia", async t => {
  const [user] = accounts;
  const hash = user.passwordHash;
  t.mock.method(trustedDevices, "revokeAll", async () => { throw new Error("base caída"); });
  await assert.rejects(call(changePassword, { userId: user.id, body: { currentPassword: password, newPassword: "NuevaClave12345" } }), /base caída/);
  assert.equal(user.passwordHash, hash);
});

test("la confianza no evita inscribir un autenticador nuevo, y la inscripción olvida los dispositivos anteriores", async () => {
  const [user] = accounts;
  const token = await trust(user);
  metadata.clear(); // Operator reset of the second factor.
  assert.equal((await login(user, token)).body.enrollmentRequired, true);
  const fresh = await trust(user);
  assert.equal(devices.length, 1);
  assert.equal((await login(user, token)).body.totpRequired, true);
  assert.ok((await login(user, fresh)).body.token);
});

test("la lista no expone hashes; cerrar en todos revoca dispositivos y las demás sesiones", async () => {
  const [user] = accounts;
  const token = await trust(user);
  const session = signToken({ sub: user.id, sv: 0, mfa: true });
  const { devices: list } = (await call(auth.listTrustedDevices, { userId: user.id, headers: { "x-trusted-device": token } })).body;
  assert.equal(list.length, 1);
  assert.equal(list[0].current, true);
  assert.deepEqual(Object.keys(list[0]).sort(), ["createdAt", "current", "expiresAt", "id", "label", "lastUsedAt"]);
  const closed = await call(auth.revokeTrustedDevices, { userId: user.id });
  assert.equal(closed.body.revoked, 1);
  assert.equal((await login(user, token)).body.totpRequired, true);
  const access = async value => {
    let allowed = false;
    const res = { status() { return this; }, json() {} };
    await new Promise(resolve => { res.json = resolve; requireAdmin({ headers: { authorization: `Bearer ${value}` } }, res, () => { allowed = true; resolve(); }); });
    return allowed;
  };
  assert.equal(await access(session), false);
  assert.equal(await access(closed.body.token), true);
});

test("los registros identifican la creación y revocación sin el token ni su hash", async t => {
  const lines = [];
  t.mock.method(console, "info", line => lines.push(line));
  const [user] = accounts;
  const token = await trust(user);
  const hash = devices[0].token_hash;
  await trustedDevices.revokeAll(user.id, "prueba");
  assert.equal(lines.length, 2);
  assert.match(lines[0], /creado usuario=admin-a/);
  assert.match(lines[1], /revocados usuario=admin-a cantidad=1 motivo=prueba/);
  assert.ok(!lines.join().includes(token) && !lines.join().includes(hash));
});

test("la sesión administrativa dura 24 horas aunque JWT_EXPIRES_IN sea corto", () => {
  const admin = verifyToken(signToken({ sub: "a", sv: 0, mfa: true }));
  const customer = verifyToken(signToken({ sub: "c", sv: 0 }));
  assert.equal(admin.exp - admin.iat, 24 * 60 * 60);
  assert.equal(customer.exp - customer.iat, 5 * 60);
});
