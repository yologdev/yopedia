import { describe, it, expect, vi, beforeEach } from "vitest";
import { SITE_URL } from "@/lib/constants";

// ---------------------------------------------------------------------------
// Mock the commons index — we only need getCommonsIndex for sitemap
// ---------------------------------------------------------------------------

vi.mock("@/lib/commons", () => ({
  getCommonsIndex: vi.fn(),
}));

vi.mock("@/lib/contributor-index", () => ({
  getContributorIndex: vi.fn(),
}));

import { getCommonsIndex } from "@/lib/commons";
import type { CommonsEntry } from "@/lib/commons";
import { getContributorIndex } from "@/lib/contributor-index";
import type { ContributorIndex } from "@/lib/contributor-index";
import sitemap from "@/app/sitemap";
import robots from "@/app/robots";

const mockGetCommonsIndex = getCommonsIndex as ReturnType<typeof vi.fn>;
const mockGetContributorIndex = getContributorIndex as ReturnType<typeof vi.fn>;

/** Number of static pages in the sitemap (/, /about, /wiki, /wiki/contributors, /wiki/graph, /wiki/log). */
const STATIC_COUNT = 6;

beforeEach(() => {
  vi.clearAllMocks();
  mockGetContributorIndex.mockResolvedValue(null);
});

describe("sitemap", () => {
  it("includes static pages and all commons wiki pages", async () => {
    const entries: CommonsEntry[] = [
      {
        tenant: "system",
        slug: "typescript",
        title: "TypeScript",
        summary: "A typed JS superset",
        updated: "2025-06-01T00:00:00Z",
      },
      {
        tenant: "system",
        slug: "rust",
        title: "Rust",
        summary: "Systems language",
        updated: "2025-07-15T12:00:00Z",
      },
    ];
    mockGetCommonsIndex.mockResolvedValue(entries);

    const result = await sitemap();

    // Static pages: /, /about, /wiki, /wiki/contributors, /wiki/graph, /wiki/log
    expect(result.length).toBe(STATIC_COUNT + entries.length);
    expect(result[0].url).toBe(`${SITE_URL}/`);
    expect(result[1].url).toBe(`${SITE_URL}/about`);
    expect(result[2].url).toBe(`${SITE_URL}/wiki`);
    expect(result[3].url).toBe(`${SITE_URL}/wiki/contributors`);
    expect(result[4].url).toBe(`${SITE_URL}/wiki/graph`);
    expect(result[5].url).toBe(`${SITE_URL}/wiki/log`);

    // Dynamic wiki pages
    expect(result[6].url).toBe(`${SITE_URL}/wiki/typescript`);
    expect(result[6].lastModified).toBe("2025-06-01T00:00:00Z");
    expect(result[7].url).toBe(`${SITE_URL}/wiki/rust`);
    expect(result[7].lastModified).toBe("2025-07-15T12:00:00Z");
  });

  it("handles entries without an updated date", async () => {
    const entries: CommonsEntry[] = [
      {
        tenant: "system",
        slug: "no-date",
        title: "No date",
        summary: "Missing updated",
      },
    ];
    mockGetCommonsIndex.mockResolvedValue(entries);

    const result = await sitemap();
    const page = result.find(
      (r) => r.url === `${SITE_URL}/wiki/no-date`,
    );
    expect(page).toBeDefined();
    expect(page!.lastModified).toBeUndefined();
  });

  it("returns only static pages when the commons is empty", async () => {
    mockGetCommonsIndex.mockResolvedValue([]);

    const result = await sitemap();
    expect(result.length).toBe(STATIC_COUNT);
  });

  it("includes /wiki/contributors, /wiki/graph, and /wiki/log as static entries", async () => {
    mockGetCommonsIndex.mockResolvedValue([]);

    const result = await sitemap();
    const urls = result.map((r) => r.url);
    expect(urls).toContain(`${SITE_URL}/wiki/contributors`);
    expect(urls).toContain(`${SITE_URL}/wiki/graph`);
    expect(urls).toContain(`${SITE_URL}/wiki/log`);
  });

  it("includes /u/<handle> entries when contributors exist", async () => {
    mockGetCommonsIndex.mockResolvedValue([]);
    const idx: ContributorIndex = {
      authors: {
        alice: {
          editCount: 5,
          pagesEdited: ["page-a"],
          commentCount: 2,
          threadsCreated: 1,
          firstSeen: "2025-01-01T00:00:00Z",
          lastSeen: "2025-06-01T00:00:00Z",
          revertCount: 0,
          disputedPageCount: 0,
          citedPageCount: 0,
        },
        bob: {
          editCount: 3,
          pagesEdited: ["page-b"],
          commentCount: 0,
          threadsCreated: 0,
          firstSeen: "2025-02-01T00:00:00Z",
          lastSeen: "2025-05-01T00:00:00Z",
          revertCount: 0,
          disputedPageCount: 0,
          citedPageCount: 0,
        },
      },
      totals: { revisionCount: 8, contributorCount: 2 },
    };
    mockGetContributorIndex.mockResolvedValue(idx);

    const result = await sitemap();
    const urls = result.map((r) => r.url);
    expect(urls).toContain(`${SITE_URL}/u/alice`);
    expect(urls).toContain(`${SITE_URL}/u/bob`);
  });

  it("omits /u/ entries when contributor index is null", async () => {
    mockGetCommonsIndex.mockResolvedValue([]);
    mockGetContributorIndex.mockResolvedValue(null);

    const result = await sitemap();
    const profileUrls = result.filter((r) => r.url.includes("/u/"));
    expect(profileUrls.length).toBe(0);
  });

  it("returns static pages when getCommonsIndex throws", async () => {
    mockGetCommonsIndex.mockRejectedValue(new Error("R2 transient error"));
    mockGetContributorIndex.mockResolvedValue(null);

    const result = await sitemap();
    expect(result.length).toBe(STATIC_COUNT);
    expect(result[0].url).toBe(`${SITE_URL}/`);
    expect(result[5].url).toBe(`${SITE_URL}/wiki/log`);
  });

  it("returns static pages when getContributorIndex throws", async () => {
    mockGetCommonsIndex.mockResolvedValue([]);
    mockGetContributorIndex.mockRejectedValue(new Error("KV read failed"));

    const result = await sitemap();
    expect(result.length).toBe(STATIC_COUNT);
    // No /u/ profile pages should appear
    const profileUrls = result.filter((r) => r.url.includes("/u/"));
    expect(profileUrls.length).toBe(0);
  });

  it("returns static + wiki pages when only getContributorIndex throws", async () => {
    const entries: CommonsEntry[] = [
      { tenant: "system", slug: "ts", title: "TS", summary: "typed" },
    ];
    mockGetCommonsIndex.mockResolvedValue(entries);
    mockGetContributorIndex.mockRejectedValue(new Error("KV read failed"));

    const result = await sitemap();
    expect(result.length).toBe(STATIC_COUNT + 1);
    expect(result[6].url).toBe(`${SITE_URL}/wiki/ts`);
  });

  it("returns only static pages when both storage calls throw", async () => {
    mockGetCommonsIndex.mockRejectedValue(new Error("R2 down"));
    mockGetContributorIndex.mockRejectedValue(new Error("KV down"));

    const result = await sitemap();
    expect(result.length).toBe(STATIC_COUNT);
  });

  it("caps output at 50,000 URLs", async () => {
    // Build a large mock set — only need to verify the cap logic
    const bigList: CommonsEntry[] = Array.from({ length: 50_000 }, (_, i) => ({
      tenant: "system",
      slug: `page-${i}`,
      title: `Page ${i}`,
      summary: `Summary ${i}`,
    }));
    mockGetCommonsIndex.mockResolvedValue(bigList);

    const result = await sitemap();
    // 6 static + 50,000 dynamic = 50,006 → capped to 50,000
    expect(result.length).toBe(50_000);
  });
});

describe("robots", () => {
  it("returns robots config allowing /wiki/ and disallowing private paths", () => {
    const result = robots();

    expect(result.sitemap).toBe(`${SITE_URL}/sitemap.xml`);
    expect(result.rules).toBeDefined();

    const rules = Array.isArray(result.rules) ? result.rules : [result.rules];
    const mainRule = rules[0];
    expect(mainRule.userAgent).toBe("*");
    expect(mainRule.allow).toBe("/wiki/");

    const disallowed = Array.isArray(mainRule.disallow)
      ? mainRule.disallow
      : [mainRule.disallow];
    expect(disallowed).toContain("/api/");
    expect(disallowed).toContain("/vault/");
    expect(disallowed).toContain("/settings/");
  });
});
