const { createHash, timingSafeEqual } = require("node:crypto");
const { isIP } = require("node:net");

function cloudflareClientIp(req, _res, next) {
  const secret = process.env.CF_ORIGIN_SECRET;
  const supplied = req.get("x-origin-secret");
  const ip = req.get("cf-connecting-ip");
  if (process.env.TRUST_CLOUDFLARE === "true" && typeof secret === "string" && secret.length >= 32 &&
      typeof supplied === "string" && supplied.length <= 512 && typeof ip === "string" && isIP(ip)) {
    const digest = value => createHash("sha256").update(value).digest();
    if (timingSafeEqual(digest(secret), digest(supplied))) {
      Object.defineProperty(req, "ip", { value: ip, configurable: true });
      Object.defineProperty(req, "ips", { value: [ip], configurable: true });
    }
  }
  next();
}

// Exact public reads: none use authentication or cookies. /prices without a
// search or IDs remains an authenticated admin route.
function publicRead(req) {
  if (!["GET", "HEAD"].includes(req.method)) return false;
  const path = req.path.replace(/\/$/, "");
  return /^\/api\/catalog\/(notes|search|suggest|ids|stats|similar\/[^/]+|featured|deals-of-day|deal-of-day|price-drops|roulette|single-store)$/.test(path) ||
    /^\/api\/(products|reviews|season|prices\/[^/]+|images\/ripley(?:\/[^/]+)?)$/.test(path) ||
    (path === "/api/prices" && ((typeof req.query.ids === "string" && req.query.ids.split(",").some(id => id.trim())) ||
      (typeof req.query.q === "string" && Boolean(req.query.q.trim()))));
}

function cloudflareCache(req, res, next) {
  if (process.env.CLOUDFLARE_CACHE_ENABLED !== "true") return next();
  const publicRoute = publicRead(req);
  const credentials = req.headers.cookie !== undefined || req.headers.authorization !== undefined;
  if (publicRoute) {
    delete req.headers.cookie;
    delete req.headers.authorization;
  }
  // Evaluate the final status and headers, including 304s and controller errors.
  const writeHead = res.writeHead;
  res.writeHead = function (...args) {
    const policy = String(res.getHeader("Cache-Control") || "");
    if (publicRoute && !credentials && res.statusCode < 400 && /(?:^|,\s*)public(?:,|$)/.test(policy) && !res.getHeader("Set-Cookie")) {
      // s-maxage is the lifetime meant for shared caches; max-age is the browser's.
      const age = (/(?:^|,\s*)s-maxage=(\d+)/.exec(policy) ?? /(?:^|,\s*)max-age=(\d+)/.exec(policy))?.[1];
      res.setHeader("CDN-Cache-Control", age ? `public, s-maxage=${age}` : "no-store");
    } else {
      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader("CDN-Cache-Control", "no-store");
    }
    return writeHead.apply(this, args);
  };
  next();
}

module.exports = { cloudflareClientIp, cloudflareCache, publicRead };
