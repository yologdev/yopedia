import { describe, it, expect } from "vitest";
import {
  transformToOkf,
  serializeOkfFrontmatter,
  buildOkfIndex,
  toOkfActor,
  toRfc3339,
} from "../okf-export";
import type { Frontmatter } from "../frontmatter";
import type { IndexEntry } from "../types";

// ---------------------------------------------------------------------------
// Helper: build a minimal IndexEntry
// ---------------------------------------------------------------------------
function entry(overrides: Partial<IndexEntry> = {}): IndexEntry {
  return {
    slug: "example-topic",
    title: "Example Topic",
    summary: "A synthesized overview of example topic.",
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Helper: build minimal frontmatter
// ---------------------------------------------------------------------------
function fm(overrides: Partial<Frontmatter> = {}): Frontmatter {
  return {
    type: "summary",
    tags: ["example", "demo"],
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// toOkfActor
// ---------------------------------------------------------------------------
describe("toOkfActor", () => {
  it("maps 'system' to 'yopedia/ingest'", () => {
    expect(toOkfActor("system")).toBe("yopedia/ingest");
  });

  it("maps a user handle to human:<handle>", () => {
    expect(toOkfActor("alice")).toBe("human:alice");
  });

  it("maps empty string to 'yopedia/ingest'", () => {
    expect(toOkfActor("")).toBe("yopedia/ingest");
  });
});

// ---------------------------------------------------------------------------
// toRfc3339
// ---------------------------------------------------------------------------
describe("toRfc3339", () => {
  it("appends T00:00:00Z to a date-only string", () => {
    expect(toRfc3339("2026-12-15")).toBe("2026-12-15T00:00:00Z");
  });

  it("passes through an already-full RFC 3339 string", () => {
    expect(toRfc3339("2026-12-15T12:34:56Z")).toBe("2026-12-15T12:34:56Z");
  });

  it("handles undefined gracefully", () => {
    expect(toRfc3339(undefined)).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// transformToOkf
// ---------------------------------------------------------------------------
describe("transformToOkf", () => {
  it("preserves the type field (OKF's only required field)", () => {
    const result = transformToOkf(fm({ type: "entity" }), entry());
    expect(result.type).toBe("entity");
  });

  it("mirrors title from IndexEntry into frontmatter", () => {
    const result = transformToOkf(fm(), entry({ title: "My Title" }));
    expect(result.title).toBe("My Title");
  });

  it("mirrors summary from IndexEntry into description", () => {
    const result = transformToOkf(
      fm(),
      entry({ summary: "Short description here." }),
    );
    expect(result.description).toBe("Short description here.");
  });

  it("preserves tags as-is", () => {
    const result = transformToOkf(fm({ tags: ["ai", "ml"] }), entry());
    expect(result.tags).toEqual(["ai", "ml"]);
  });

  it("sets status to 'stable' by default", () => {
    const result = transformToOkf(fm(), entry());
    expect(result.status).toBe("stable");
  });

  it("sets status to 'deprecated' when supersedes is set", () => {
    const result = transformToOkf(fm({ supersedes: "old-page" }), entry());
    expect(result.status).toBe("deprecated");
  });

  it("sets status to 'draft' when confidence < 0.3", () => {
    const result = transformToOkf(fm({ confidence: 0.2 }), entry());
    expect(result.status).toBe("draft");
  });

  it("maps expiry to stale_after with RFC 3339", () => {
    const result = transformToOkf(fm({ expiry: "2027-03-15" }), entry());
    expect(result.stale_after).toBe("2027-03-15T00:00:00Z");
  });

  it("maps supersedes to superseded_by", () => {
    const result = transformToOkf(fm({ supersedes: "old-page" }), entry());
    expect(result.superseded_by).toBe("old-page.md");
  });

  it("builds generated from authors and updated", () => {
    const result = transformToOkf(
      fm({ authors: ["alice"], updated: "2026-12-15" }),
      entry(),
    );
    expect(result.generated).toEqual({
      by: "human:alice",
      at: "2026-12-15T00:00:00Z",
    });
  });

  it("generates generated.by as yopedia/ingest for system author", () => {
    const result = transformToOkf(
      fm({ authors: ["system"], updated: "2026-12-15" }),
      entry(),
    );
    expect(result.generated).toEqual({
      by: "yopedia/ingest",
      at: "2026-12-15T00:00:00Z",
    });
  });

  it("generates generated even without authors (falls back to yopedia/ingest)", () => {
    const result = transformToOkf(fm({ updated: "2026-12-15" }), entry());
    expect(result.generated).toEqual({
      by: "yopedia/ingest",
      at: "2026-12-15T00:00:00Z",
    });
  });

  it("transforms JSON-string sources into structured array", () => {
    const sources = JSON.stringify([
      {
        type: "url",
        url: "https://example.com/article",
        fetched: "2026-12-15",
        triggered_by: "alice",
      },
    ]);
    const result = transformToOkf(fm({ sources }), entry());
    expect(result.sources).toEqual([
      {
        resource: "https://example.com/article",
        author: "human:alice",
      },
    ]);
  });

  it("handles multiple sources", () => {
    const sources = JSON.stringify([
      {
        type: "url",
        url: "https://example.com/a",
        fetched: "2026-12-15",
        triggered_by: "alice",
      },
      {
        type: "url",
        url: "https://example.com/b",
        fetched: "2026-12-16",
        triggered_by: "system",
      },
    ]);
    const result = transformToOkf(fm({ sources }), entry());
    expect(result.sources).toEqual([
      { resource: "https://example.com/a", author: "human:alice" },
      { resource: "https://example.com/b", author: "yopedia/ingest" },
    ]);
  });

  it("omits sources when none are present", () => {
    const result = transformToOkf(fm(), entry());
    expect(result.sources).toBeUndefined();
  });

  it("omits text-paste sources (no meaningful resource URL)", () => {
    const sources = JSON.stringify([
      {
        type: "text",
        url: "text-paste",
        fetched: "2026-12-15",
        triggered_by: "alice",
      },
    ]);
    const result = transformToOkf(fm({ sources }), entry());
    // Text-paste has no resource URL; it should be omitted
    expect(result.sources).toBeUndefined();
  });

  it("prefixes yopedia-specific fields with x-yopedia-", () => {
    const result = transformToOkf(
      fm({
        confidence: 0.7,
        disputed: false,
        content_hash: "a1b2c3d4",
        aliases: ["alt-name"],
        owner: "alice",
        visibility: "public",
      }),
      entry(),
    );
    expect(result["x-yopedia-confidence"]).toBe(0.7);
    expect(result["x-yopedia-disputed"]).toBe(false);
    expect(result["x-yopedia-content-hash"]).toBe("a1b2c3d4");
    expect(result["x-yopedia-aliases"]).toEqual(["alt-name"]);
    expect(result["x-yopedia-owner"]).toBe("alice");
    expect(result["x-yopedia-visibility"]).toBe("public");
  });

  it("omits x-yopedia- fields when source values are absent", () => {
    const result = transformToOkf(fm(), entry());
    expect(result["x-yopedia-confidence"]).toBeUndefined();
    expect(result["x-yopedia-disputed"]).toBeUndefined();
    expect(result["x-yopedia-content-hash"]).toBeUndefined();
    expect(result["x-yopedia-aliases"]).toBeUndefined();
    expect(result["x-yopedia-owner"]).toBeUndefined();
    expect(result["x-yopedia-visibility"]).toBeUndefined();
  });

  it("does not carry expiry, supersedes, sources, or yopedia-internal fields as bare keys", () => {
    const sources = JSON.stringify([
      {
        type: "url",
        url: "https://example.com/a",
        fetched: "2026-12-15",
        triggered_by: "alice",
      },
    ]);
    const result = transformToOkf(
      fm({
        expiry: "2027-01-01",
        supersedes: "old",
        sources,
        confidence: 0.5,
        disputed: true,
        content_hash: "hash",
        aliases: ["alt"],
        owner: "bob",
        visibility: "private",
        source_count: 3,
        source_url: "https://example.com",
        updated: "2026-12-15",
        authors: ["bob"],
        contributors: ["alice"],
        valid_from: "2026-12-14",
      }),
      entry(),
    );
    // These internal keys should NOT appear as bare keys
    expect(result).not.toHaveProperty("expiry");
    expect(result).not.toHaveProperty("supersedes");
    expect(result).not.toHaveProperty("confidence");
    expect(result).not.toHaveProperty("disputed");
    expect(result).not.toHaveProperty("content_hash");
    expect(result).not.toHaveProperty("aliases");
    expect(result).not.toHaveProperty("owner");
    expect(result).not.toHaveProperty("visibility");
    expect(result).not.toHaveProperty("source_count");
    expect(result).not.toHaveProperty("source_url");
    expect(result).not.toHaveProperty("updated");
    expect(result).not.toHaveProperty("authors");
    expect(result).not.toHaveProperty("contributors");
    expect(result).not.toHaveProperty("valid_from");
  });

  it("builds resource from source_url", () => {
    const result = transformToOkf(
      fm({ source_url: "https://example.com/original" }),
      entry(),
    );
    expect(result.resource).toBe("https://example.com/original");
  });
});

// ---------------------------------------------------------------------------
// serializeOkfFrontmatter
// ---------------------------------------------------------------------------
describe("serializeOkfFrontmatter", () => {
  it("serializes a minimal OKF page", () => {
    const okf = { type: "summary", title: "Test", status: "stable" };
    const body = "# Test\n\nSome content.";
    const result = serializeOkfFrontmatter(okf, body);
    expect(result).toContain("---\n");
    expect(result).toContain("type: summary\n");
    expect(result).toContain("title: Test\n");
    expect(result).toContain("status: stable\n");
    expect(result).toContain("---\n");
    expect(result).toContain("# Test\n\nSome content.");
  });

  it("serializes tags as inline array", () => {
    const okf = { type: "summary", tags: ["ai", "ml"] };
    const result = serializeOkfFrontmatter(okf, "body");
    expect(result).toContain("tags: [ai, ml]\n");
  });

  it("serializes generated as inline mapping", () => {
    const okf = {
      type: "summary",
      generated: { by: "yopedia/ingest", at: "2026-12-15T00:00:00Z" },
    };
    const result = serializeOkfFrontmatter(okf, "body");
    expect(result).toMatch(
      /generated:\s*\{.*by:.*yopedia\/ingest.*at:.*2026-12-15T00:00:00Z.*\}/,
    );
  });

  it("serializes sources as block array", () => {
    const okf = {
      type: "summary",
      sources: [
        { resource: "https://example.com/a", author: "human:alice" },
        { resource: "https://example.com/b", author: "yopedia/ingest" },
      ],
    };
    const result = serializeOkfFrontmatter(okf, "body");
    expect(result).toContain("sources:\n");
    expect(result).toContain('  - resource: "https://example.com/a"\n');
    expect(result).toContain('    author: "human:alice"\n');
    expect(result).toContain('  - resource: "https://example.com/b"\n');
    expect(result).toContain("    author: yopedia/ingest\n");
  });

  it("quotes values that contain colons", () => {
    const okf = { type: "summary", "x-yopedia-owner": "value:with:colons" };
    const result = serializeOkfFrontmatter(okf, "body");
    expect(result).toContain('x-yopedia-owner: "value:with:colons"');
  });

  it("serializes boolean and numeric extension values", () => {
    const okf = {
      type: "summary",
      "x-yopedia-confidence": 0.7,
      "x-yopedia-disputed": false,
    };
    const result = serializeOkfFrontmatter(okf, "body");
    expect(result).toContain("x-yopedia-confidence: 0.7\n");
    expect(result).toContain("x-yopedia-disputed: false\n");
  });

  it("serializes x-yopedia-aliases as inline array", () => {
    const okf = {
      type: "summary",
      "x-yopedia-aliases": ["alt-a", "alt-b"],
    };
    const result = serializeOkfFrontmatter(okf, "body");
    expect(result).toContain("x-yopedia-aliases: [alt-a, alt-b]\n");
  });
});

// ---------------------------------------------------------------------------
// buildOkfIndex
// ---------------------------------------------------------------------------
describe("buildOkfIndex", () => {
  it("produces frontmatter with okf_version 0.3", () => {
    const result = buildOkfIndex([entry()], "yopedia");
    expect(result).toContain('okf_version: "0.3"');
  });

  it("includes bundle title", () => {
    const result = buildOkfIndex([entry()], "my-wiki");
    expect(result).toContain("title: my-wiki knowledge bundle");
  });

  it("includes bundle description", () => {
    const result = buildOkfIndex([entry()], "yopedia");
    expect(result).toContain("description:");
  });

  it("lists all pages as markdown links", () => {
    const pages = [
      entry({ slug: "alpha", title: "Alpha" }),
      entry({ slug: "beta", title: "Beta" }),
    ];
    const result = buildOkfIndex(pages, "yopedia");
    expect(result).toContain("[Alpha](alpha.md)");
    expect(result).toContain("[Beta](beta.md)");
  });
});
