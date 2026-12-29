// Proxy SOLO para desarrollo local. El backend de producción rechaza por CORS
// los orígenes localhost; con esto el navegador habla con su mismo origen y
// Next reenvía la petición al backend real.
//
// Se activa definiendo en frontend/.env.local:
//   NEXT_PUBLIC_API_URL=/api-proxy
//   DEV_API_PROXY_TARGET=https://fullfragance-backend.onrender.com
// Sin DEV_API_PROXY_TARGET (como en Vercel) la ruta responde 404.

const FORWARDED_HEADERS = ["authorization", "content-type"];
import { isPublicGet, PRIVATE_CACHE_HEADERS, proxyCacheControl, proxyVary } from "@/shared/api/cachePolicy";

async function proxy(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  if (process.env.NODE_ENV === "production") return new Response(null, { status: 404, headers: PRIVATE_CACHE_HEADERS });
  const target = process.env.DEV_API_PROXY_TARGET?.replace(/\/$/, "");
  if (!target) return new Response(null, { status: 404, headers: PRIVATE_CACHE_HEADERS });

  const { path } = await params;
  const { search } = new URL(request.url);
  const publicPath = `/${path.join("/")}${search}`;
  const publicGet = isPublicGet(publicPath, request.method, request.headers);
  const headers = new Headers();
  for (const name of FORWARDED_HEADERS) {
    if (publicGet && name === "authorization") continue;
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }

  const hasBody = !["GET", "HEAD"].includes(request.method);
  let upstream: Response;
  try {
    upstream = await fetch(`${target}/api/${path.map(encodeURIComponent).join("/")}${search}`, {
      method: request.method,
      headers,
      body: hasBody ? await request.arrayBuffer() : undefined,
      cache: "no-store",
    });
  } catch {
    return Response.json({ error: "No se pudo conectar con el servidor." }, { status: 502, headers: PRIVATE_CACHE_HEADERS });
  }

  const responseHeaders = new Headers({ "content-type": upstream.headers.get("content-type") ?? "application/json" });
  responseHeaders.set("Cache-Control", proxyCacheControl(publicPath, request.method, request.headers, upstream));
  responseHeaders.set("Vary", proxyVary(upstream));
  for (const name of ["retry-after", "ratelimit-limit", "ratelimit-remaining", "ratelimit-reset"]) {
    const value = upstream.headers.get(name);
    if (value) responseHeaders.set(name, value);
  }
  return new Response(upstream.body, {
    status: upstream.status,
    headers: responseHeaders,
  });
}

export { proxy as GET, proxy as POST, proxy as PUT, proxy as DELETE };
