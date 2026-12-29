const jwt = require("jsonwebtoken");
const { jwtSecret, jwtExpiresIn } = require("../config/env");

// Administrative sessions last one day whatever JWT_EXPIRES_IN says: a
// short value there would ask for the second factor again every few minutes.
const ADMIN_SESSION_EXPIRES_IN = "24h";

function signToken(payload) {
  return jwt.sign({ ...payload, version: 2 }, jwtSecret, {
    expiresIn: payload.mfa === true ? ADMIN_SESSION_EXPIRES_IN : jwtExpiresIn, algorithm: "HS256",
  });
}

function verifyToken(token) {
  const payload = jwt.verify(token, jwtSecret, { algorithms: ["HS256"] });
  if (payload.purpose || payload.aud) throw new Error("Token de sesión inválido.");
  if (payload.version !== 2) throw new Error("Sesión anterior: inicia sesión nuevamente.");
  return payload;
}

module.exports = { signToken, verifyToken };
