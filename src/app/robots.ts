import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/constants";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/wiki/",
        disallow: ["/api/", "/vault/", "/settings/"],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
