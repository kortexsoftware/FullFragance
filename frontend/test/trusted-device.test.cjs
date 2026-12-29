/* eslint-disable @typescript-eslint/no-require-imports -- Node test harness compiles the sources in isolation. */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { NextRequest } = require("next/server");

process.env.NODE_ENV = "production";
process.env.API_INTERNAL_URL = "https://api.example.test/api";
const loadSource = require("./load-source.cjs");
const route = loadSource(path.resolve(__dirname, "../src/app/session-api/[...path]/route.ts"));
const DEVICE = "__Host-fullfragance_device";
const SESSION = "__Host-fullfragance_session";
const mutation = { origin: "https://shop.example.test", "content-type": "application/json", "x-fullfragance-request": "1" };
function call(method, endpoint, headers = {}) {
  const request = new NextRequest(`https://shop.example.test/session-api/${endpoint}`, {
    method, headers: { ...(method === "GET" ? {} : mutation), ...headers }, ...(method === "GET" ? {} : { body: "{}" }),
  });
  return route[method](request, { params: Promise.resolve({ path: endpoint.split("/") }) });
}
const jwt = payload => `h.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.s`;

test("the trust token becomes a strict HttpOnly Secure cookie for 30 days and never reaches the page", async t => {
  t.mock.method(global, "fetch", async (url, options) => {
    assert.equal(options.headers.get("user-agent"), "Test Browser");
    return Response.json({ token: "session", trustedDeviceToken: "device-token", user: { id: "admin" } });
  });
  const response = await call("POST", "auth/totp", { "user-agent": "Test Browser" });
  assert.deepEqual(await response.json(), { user: { id: "admin" } });
  const raw = response.headers.getSetCookie().find(value => value.startsWith(DEVICE));
  assert.match(raw, /^__Host-fullfragance_device=device-token;/);
  for (const flag of [/; Path=\//, /; Secure/, /; HttpOnly/, /; SameSite=strict/i, /; Max-Age=2592000/]) assert.match(raw, flag);
  assert.doesNotMatch(raw, /Domain=/i);
});

test("a rejected code or an unrelated endpoint cannot set the device cookie", async t => {
  t.mock.method(global, "fetch", async () => Response.json({ trustedDeviceToken: "x" }, { status: 401 }));
  assert.equal((await call("POST", "auth/totp")).cookies.get(DEVICE), undefined);
  t.mock.method(global, "fetch", async () => Response.json({ trustedDeviceToken: "x" }));
  const response = await call("POST", "auth/register");
  assert.equal(response.cookies.get(DEVICE), undefined);
  assert.deepEqual(await response.json(), {});
});

test("logging in with a trusted device stores its rotated token without showing it to the page", async t => {
  t.mock.method(global, "fetch", async () => Response.json({ token: "session", trustedDeviceToken: "rotated", user: { id: "admin" } }));
  for (const endpoint of ["auth/login", "auth/google"]) {
    const response = await call("POST", endpoint, { cookie: `${DEVICE}=old` });
    assert.equal(response.cookies.get(DEVICE).value, "rotated");
    assert.deepEqual(await response.json(), { user: { id: "admin" } });
  }
});

test("only the cookie supplies the device, and only to the auth routes that use it", async t => {
  const seen = {};
  t.mock.method(global, "fetch", async (url, options) => {
    seen[url.split("/api/")[1]] = options.headers.get("x-trusted-device");
    return Response.json({});
  });
  const headers = { cookie: `${DEVICE}=device-token`, "x-trusted-device": "attacker" };
  for (const endpoint of ["auth/login", "auth/google", "auth/totp"]) await call("POST", endpoint, headers);
  for (const endpoint of ["auth/trusted-devices", "auth/me"]) await call("GET", endpoint, headers);
  assert.deepEqual(seen, { "auth/login": "device-token", "auth/google": "device-token", "auth/totp": null, "auth/trusted-devices": "device-token", "auth/me": null });
});

test("closing everywhere and changing the password drop the device cookie and renew the session", async t => {
  t.mock.method(global, "fetch", async () => Response.json({ token: "renewed" }));
  for (const [method, endpoint] of [["DELETE", "auth/trusted-devices"], ["PUT", "users/me/password"]]) {
    const response = await call(method, endpoint);
    assert.equal(response.cookies.get(DEVICE).maxAge, 0);
    assert.equal(response.cookies.get(SESSION).value, "renewed");
  }
  t.mock.method(global, "fetch", async () => Response.json({ error: "x" }, { status: 401 }));
  assert.equal((await call("PUT", "users/me/password")).cookies.get(DEVICE), undefined);
});

test("logout keeps the trusted device", async t => {
  t.mock.method(global, "fetch", async () => new Response(null, { status: 204 }));
  const response = await call("POST", "auth/logout");
  assert.equal(response.cookies.get(SESSION).maxAge, 0);
  assert.equal(response.cookies.get(DEVICE), undefined);
});

test("admin sessions outlive the browser window; customer sessions do not", async t => {
  const exp = Math.floor(Date.now() / 1000) + 86400;
  t.mock.method(global, "fetch", async () => Response.json({ token: jwt({ mfa: true, exp }) }));
  assert.ok(Math.abs((await call("POST", "auth/totp")).cookies.get(SESSION).maxAge - 86400) <= 2);
  t.mock.method(global, "fetch", async () => Response.json({ token: jwt({ exp }) }));
  assert.equal((await call("POST", "auth/login")).cookies.get(SESSION).maxAge, undefined);
});

test("only a rejected session closes it; outages and rate limits do not", async t => {
  const { ApiError, session } = loadSource(path.resolve(__dirname, "../src/shared/api/client.ts"));
  const requests = [];
  t.mock.method(global, "fetch", async url => { requests.push(url); return new Response(null, { status: 204 }); });
  for (const status of [0, 429, 500, 502, 503]) await session.clearIfRejected(new ApiError("x", status));
  assert.equal(requests.length, 0);
  for (const status of [401, 403, 404]) await session.clearIfRejected(new ApiError("x", status));
  assert.equal(requests.length, 3);
  assert.match(requests[0], /\/auth\/logout$/);
});
