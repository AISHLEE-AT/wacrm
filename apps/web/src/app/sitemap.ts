import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = "https://aisology.win";
  const now = new Date();
  return [
    { url: `${base}/`, lastModified: now, changeFrequency: "daily", priority: 1.0 },
    { url: `${base}/testo/`, lastModified: now, changeFrequency: "daily", priority: 0.95 },
    { url: `${base}/sia/`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${base}/download/`, lastModified: now, changeFrequency: "weekly", priority: 0.85 },
    { url: `${base}/privacy/`, lastModified: now, changeFrequency: "monthly", priority: 0.4 },
    { url: `${base}/terms/`, lastModified: now, changeFrequency: "monthly", priority: 0.4 },
  ];
}
