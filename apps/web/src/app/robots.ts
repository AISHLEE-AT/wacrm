import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/testo", "/sia", "/tuto", "/admissions", "/download", "/privacy", "/terms"],
        disallow: ["/api/", "/rest/", "/admin/", "/dashboard/", "/profile/"],
      },
    ],
    sitemap: "https://aisology.win/sitemap.xml",
    host: "https://aisology.win",
  };
}
