import type { MetadataRoute } from "next";
import { getCommonsIndex } from "@/lib/commons";
import { getContributorIndex } from "@/lib/contributor-index";
import { SITE_URL } from "@/lib/constants";

/** Sitemap spec cap — a single sitemap file may contain at most 50,000 URLs. */
const SITEMAP_URL_CAP = 50_000;

/** Static pages that should always appear in the sitemap. */
const STATIC_PAGES: MetadataRoute.Sitemap = [
  { url: `${SITE_URL}/`, changeFrequency: "daily", priority: 1.0 },
  { url: `${SITE_URL}/about`, changeFrequency: "monthly", priority: 0.5 },
  { url: `${SITE_URL}/wiki`, changeFrequency: "daily", priority: 0.8 },
  { url: `${SITE_URL}/wiki/contributors`, changeFrequency: "daily", priority: 0.6 },
  { url: `${SITE_URL}/wiki/graph`, changeFrequency: "weekly", priority: 0.5 },
  { url: `${SITE_URL}/wiki/log`, changeFrequency: "daily", priority: 0.5 },
  { url: `${SITE_URL}/query`, changeFrequency: "daily", priority: 0.7 },
  { url: `${SITE_URL}/ingest`, changeFrequency: "weekly", priority: 0.5 },
  { url: `${SITE_URL}/agent-api`, changeFrequency: "monthly", priority: 0.4 },
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [entries, contributorIdx] = await Promise.all([
    getCommonsIndex().catch(() => [] as Awaited<ReturnType<typeof getCommonsIndex>>),
    getContributorIndex().catch(() => null),
  ]);

  const wikiPages: MetadataRoute.Sitemap = entries.map((entry) => ({
    url: `${SITE_URL}/wiki/${entry.slug}`,
    ...(entry.updated ? { lastModified: entry.updated } : {}),
    changeFrequency: "weekly" as const,
    priority: 0.7,
  }));

  const profilePages: MetadataRoute.Sitemap = contributorIdx
    ? Object.keys(contributorIdx.authors).map((handle) => ({
        url: `${SITE_URL}/u/${handle}`,
        changeFrequency: "weekly" as const,
        priority: 0.4,
      }))
    : [];

  const all = [...STATIC_PAGES, ...wikiPages, ...profilePages];
  return all.slice(0, SITEMAP_URL_CAP);
}
