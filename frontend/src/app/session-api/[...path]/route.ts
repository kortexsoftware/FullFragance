import { NextRequest, NextResponse } from "next/server";
import { internalHeaders } from "@/shared/api/internalHeaders";
import { isPublicGet, PRIVATE_CACHE_HEADERS, proxyCacheControl, proxyVary } from "@/shared/api/cachePolicy";

const production = process.env.NODE_ENV === "production";
const cookieName = production ? "__Host-fullfragance_session" : "fullfragance_session";
const cookieOptions = { httpOnly: true, secure: production, sameSite: "lax" as const, path: "/" };
// Trusted device: it only replaces the MFA code of an admin login. The browser
// never exposes it to scripts and it is forwarded to no route outside auth.
const deviceCookieName = production ? "__Host-fullfragance_device" : "fullfragance_device";
const deviceCookieOptions = { ...cookieOptions, sameSite: "strict" as const, maxAge: 30 * 24 * 60 * 60 };

// Admin (MFA) sessions survive closing the browser until the token expires.
// The rest keep a browser-session cookie. The API still validates the token.
function sessionMaxAge(token: string) {
  try {
    const { mfa, exp } = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
    return mfa === true && Number.isFinite(exp) ? { maxAge: Math.max(0, Math.floor(exp - Date.now() / 1000)) } : {};
  } catch { return {}; }
}

// El archivo de Ripley que sube el admin es la única solicitud grande. Vercel
// corta por su cuenta en 4,5 MB.
const importEndpoints = new Set(["scrapers/ripley/import/preview", "scrapers/ripley/import/confirm"]);

function clearCookies(response: NextResponse) {
  response.cookies.set(cookieName, "", { ...cookieOptions, maxAge: 0 });
  response.cookies.set("fullfragance_session_present", "", { ...cookieOptions, httpOnly: false, maxAge: 0 });
}

async function proxy(request: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  if (!path.length || path.some(part => !/^[a-zA-Z0-9_-]+$/.test(part)) ||
      !["auth", "users", "scrapers", "analytics", "catalog", "prices", "products", "reviews", "season", "health", "affiliates", "dupes"].includes(path[0])) {
    return NextResponse.json({ error: "Ruta inválida." }, { status: 404, headers: PRIVATE_CACHE_HEADERS });
  }
  const endpoint = path.join("/");
  const publicPath = `/${endpoint}${new URL(request.url).search}`;
  const publicGet = isPublicGet(publicPath, request.method, request.headers);
  const mutation = !["GET", "HEAD"].includes(request.method);
  if (mutation && (request.headers.get("origin") !== new URL(request.url).origin ||
      request.headers.get("x-fullfragance-request") !== "1" ||
      !request.headers.get("content-type")?.startsWith("application/json"))) {
    return NextResponse.json({ error: "Origen de solicitud inválido." }, { status: 403, headers: PRIVATE_CACHE_HEADERS });
  }
  const fileImport = importEndpoints.has(endpoint) && request.method === "POST";
  const maxBody = fileImport ? 10 * 1024 * 1024 : 100 * 1024;
  if (fileImport && !request.cookies.get(cookieName)?.value) {
    return NextResponse.json({ error: "No autenticado." }, { status: 401, headers: PRIVATE_CACHE_HEADERS });
  }
  let body: Uint8Array | undefined;
  if (mutation && request.body) {
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > maxBody) {
        await reader.cancel();
        return NextResponse.json({ error: "Solicitud demasiado grande." }, { status: 413, headers: PRIVATE_CACHE_HEADERS });
      }
      chunks.push(value);
    }
    body = Buffer.concat(chunks);
  }
  const configured = process.env.API_INTERNAL_URL || process.env.NEXT_PUBLIC_API_URL;
  const base = configured?.startsWith("http") ? configured :
    !production ? `${process.env.DEV_API_PROXY_TARGET || "http://localhost:3000"}/api` : null;
  if (!base) return NextResponse.json({ error: "API no configurada." }, { status: 503, headers: PRIVATE_CACHE_HEADERS });
  const token = request.cookies.get(cookieName)?.value;
  const headers = internalHeaders(request.headers);
  headers.set("Content-Type", "application/json");
  if (token && !publicGet) headers.set("Authorization", `Bearer ${token}`);
  // El IP de una visita no forma parte de una respuesta pública compartida.
  if (publicGet) headers.delete("X-Internal-Client-IP");
  const deviceToken = request.cookies.get(deviceCookieName)?.value;
  if (deviceToken && ["auth/login", "auth/google", "auth/trusted-devices"].includes(endpoint)) headers.set("X-Trusted-Device", deviceToken);
  // Only used to label the device ("Chrome en Windows") in the admin list.
  if (endpoint === "auth/totp") headers.set("User-Agent", request.headers.get("user-agent") ?? "");
  const logout = endpoint === "auth/logout" && request.method === "POST";
  try {
    const upstream = await fetch(`${base.replace(/\/$/, "")}/${endpoint}${new URL(request.url).search}`, {
      method: request.method, headers, body: body as BodyInit | undefined,
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(publicGet ? 4000 : fileImport ? 60000 : 30000),
    });
    const data = upstream.status === 204 ? null : await upstream.json();
    const sessionToken = data?.token;
    const newDeviceToken = data?.trustedDeviceToken;
    if (data && typeof data === "object") { delete data.token; delete data.trustedDeviceToken; }
    const response = new NextResponse(data === null ? null : JSON.stringify(data), {
      status: upstream.status,
      headers: { "Content-Type": "application/json", "Cache-Control": proxyCacheControl(publicPath, request.method, request.headers, upstream), Vary: proxyVary(upstream) },
    });
    for (const name of ["retry-after", "ratelimit-limit", "ratelimit-remaining", "ratelimit-reset"]) {
      const value = upstream.headers.get(name);
      if (value) response.headers.set(name, value);
    }
    if (upstream.ok && typeof sessionToken === "string" &&
        ["auth/login", "auth/totp", "auth/register", "auth/google", "users/me/password", "auth/trusted-devices"].includes(endpoint)) {
      const options = { ...cookieOptions, ...sessionMaxAge(sessionToken) };
      response.cookies.set(cookieName, sessionToken, options);
      // Non-secret UI hint only. The API always validates the HttpOnly token.
      response.cookies.set("fullfragance_session_present", "1", { ...options, httpOnly: false });
    }
    if (upstream.ok && ["auth/totp", "auth/login", "auth/google"].includes(endpoint) && typeof newDeviceToken === "string") {
      // Each login with a trusted device replaces its token, so this also renews the cookie.
      // The 30 days are enforced by the API, counted from the MFA code.
      response.cookies.set(deviceCookieName, newDeviceToken, deviceCookieOptions);
    }
    // Both actions revoke every trusted device on the server.
    if (upstream.ok && ((endpoint === "auth/trusted-devices" && request.method === "DELETE") || endpoint === "users/me/password")) {
      response.cookies.set(deviceCookieName, "", { ...deviceCookieOptions, maxAge: 0 });
    }
    if (logout || (upstream.ok && endpoint === "users/me" && request.method === "DELETE") ||
        (endpoint === "auth/me" && upstream.status === 401)) clearCookies(response);
    return response;
  } catch {
    const response = NextResponse.json({ error: "No se pudo conectar con el servidor." }, { status: 502, headers: PRIVATE_CACHE_HEADERS });
    response.headers.set("Cache-Control", "private, no-store");
    if (logout) clearCookies(response);
    return response;
  }
}

export { proxy as GET, proxy as POST, proxy as PUT, proxy as DELETE };
