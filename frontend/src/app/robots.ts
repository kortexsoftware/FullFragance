import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      // "/*?*" cubre también los filtros y páginas de /solo-en-una-tienda.
      disallow: ["/*?*", "/admin", "/api/", "/api-proxy", "/session-api", "/login", "/registro", "/perfil", "/favoritos", "/test", "/recomendaciones"],
    },
    sitemap: "https://fullfragance.cl/sitemap.xml",
  };
}
