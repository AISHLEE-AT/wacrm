import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/testo", "/download", "/privacy", "/terms"],
        disallow: ["/api/", "/rest/", "/admin/", "/dashboard/", "/wallet/", "/profile/"],
      },
    ],
    sitemap: "https://aisology.win/sitemap.xml",
    host: "https://aisology.win",
  };
}
