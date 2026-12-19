import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

// ---------------------------------------------------------------------------
// Mock the ingest library — we only test the route's validation and wiring
// ---------------------------------------------------------------------------
vi.mock("@/lib/ingest", () => ({
  ingestXMention: vi.fn(),
}));

vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), info: vi.fn(), debug: vi.fn(), warn: vi.fn() },
}));

vi.mock("@/lib/auth", () => ({
  getPrincipal: vi.fn(async () => ({ id: "test-user", handle: "test-user" })),
  getServicePrincipal: vi.fn(() => null),
}));

// The async ingest path uses enqueueTask + createIngestJob + updateIngestJob.
// Default to OFF-WORKERS (queue-absent) so the inline fallback runs ingestXMention.
vi.mock("@/lib/tasks", () => ({ enqueueTask: vi.fn(async () => false) }));

vi.mock("@/lib/ingest-jobs", () => ({
  createIngestJob: vi.fn(async () => ({})),
  updateIngestJob: vi.fn(async () => ({})),
}));

import { ingestXMention } from "@/lib/ingest";
import { getPrincipal, getServicePrincipal } from "@/lib/auth";
import { enqueueTask } from "@/lib/tasks";
import { createIngestJob } from "@/lib/ingest-jobs";
import { POST } from "@/app/api/ingest/x-mention/route";
import type { IngestResult } from "@/lib/types";

const mockedIngestXMention = vi.mocked(ingestXMention);
const mockedGetPrincipal = vi.mocked(getPrincipal);
const mockedGetServicePrincipal = vi.mocked(getServicePrincipal);
const mockedEnqueue = vi.mocked(enqueueTask);
const mockedCreateJob = vi.mocked(createIngestJob);

function makeRequest(body: unknown, token?: string): NextRequest {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  return new NextRequest("http://localhost:3000/api/ingest/x-mention", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  mockedIngestXMention.mockReset();
  mockedGetPrincipal.mockResolvedValue({ id: "test-user", handle: "test-user" });
  mockedGetServicePrincipal.mockReturnValue(null);
  // Default to the OFF-WORKERS (queue-absent) path so tests that assert
  // ingestXMention was called exercise the inline fallback.  Tests that assert
  // the queued `{queued,jobId}` response set this to `true` explicitly.
  mockedEnqueue.mockReset();
  mockedEnqueue.mockResolvedValue(false);
  mockedCreateJob.mockReset();
  mockedCreateJob.mockResolvedValue({} as never);
});

// ---------------------------------------------------------------------------
// Validation tests
// ---------------------------------------------------------------------------
describe("POST /api/ingest/x-mention", () => {
  describe("validation", () => {
    it("rejects missing url", async () => {
      const res = await POST(makeRequest({ triggeredBy: "@yoyo" }));
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toMatch(/url/i);
    });

    it("rejects empty url", async () => {
      const res = await POST(makeRequest({ url: "", triggeredBy: "@yoyo" }));
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toMatch(/url/i);
    });

    it("rejects non-string url", async () => {
      const res = await POST(makeRequest({ url: 123, triggeredBy: "@yoyo" }));
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toMatch(/url/i);
    });

    it("rejects non-X domain URL", async () => {
      const res = await POST(
        makeRequest({ url: "https://example.com/post/123", triggeredBy: "@yoyo" }),
      );
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toMatch(/x\.com|twitter\.com/i);
    });

    it("rejects missing triggeredBy", async () => {
      const res = await POST(
        makeRequest({ url: "https://x.com/user/status/123" }),
      );
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toMatch(/triggeredBy/i);
    });

    it("rejects empty triggeredBy", async () => {
      const res = await POST(
        makeRequest({ url: "https://x.com/user/status/123", triggeredBy: "" }),
      );
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toMatch(/triggeredBy/i);
    });

    it("rejects non-string triggeredBy", async () => {
      const res = await POST(
        makeRequest({ url: "https://x.com/user/status/123", triggeredBy: 42 }),
      );
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toMatch(/triggeredBy/i);
    });
  });

  // ---------------------------------------------------------------------------
  // URL acceptance tests — both x.com and twitter.com
  // ---------------------------------------------------------------------------
  describe("URL domain acceptance", () => {
    const fakeResult: IngestResult = {
      rawPath: "raw/test.md",
      primarySlug: "test-post",
      relatedUpdated: [],
      wikiPages: ["test-post"],
      indexUpdated: true,
      sourceUrl: "https://x.com/user/status/123",
    };

    beforeEach(() => {
      mockedIngestXMention.mockResolvedValue(fakeResult);
    });

    it("accepts https://x.com URL", async () => {
      const res = await POST(
        makeRequest({ url: "https://x.com/user/status/123", triggeredBy: "@yoyo" }),
      );
      expect(res.status).toBe(200);
    });

    it("accepts https://twitter.com URL", async () => {
      const res = await POST(
        makeRequest({
          url: "https://twitter.com/user/status/456",
          triggeredBy: "@yoyo",
        }),
      );
      expect(res.status).toBe(200);
    });

    it("accepts https://www.x.com URL", async () => {
      const res = await POST(
        makeRequest({
          url: "https://www.x.com/user/status/789",
          triggeredBy: "@yoyo",
        }),
      );
      expect(res.status).toBe(200);
    });

    it("accepts http://x.com URL", async () => {
      const res = await POST(
        makeRequest({ url: "http://x.com/user/status/000", triggeredBy: "@yoyo" }),
      );
      expect(res.status).toBe(200);
    });
  });

  // ---------------------------------------------------------------------------
  // Async response shape (enqueueOrInline)
  // ---------------------------------------------------------------------------
  describe("async response shape", () => {
    const fakeResult: IngestResult = {
      rawPath: "raw/ai-thoughts.md",
      primarySlug: "ai-thoughts",
      relatedUpdated: ["machine-learning"],
      wikiPages: ["ai-thoughts", "machine-learning"],
      indexUpdated: true,
      sourceUrl: "https://x.com/karpathy/status/12345",
    };

    it("creates an ingest job before dispatching", async () => {
      mockedIngestXMention.mockResolvedValue(fakeResult);

      await POST(
        makeRequest({
          url: "https://x.com/karpathy/status/12345",
          triggeredBy: "@yoyo",
        }),
      );

      expect(mockedCreateJob).toHaveBeenCalledWith(
        expect.objectContaining({
          url: "https://x.com/karpathy/status/12345",
          owner: "test-user",
        }),
      );
      // jobId should be a UUID
      const { jobId } = mockedCreateJob.mock.calls[0][0];
      expect(typeof jobId).toBe("string");
      expect(jobId.length).toBeGreaterThan(0);
    });

    it("returns { queued, jobId } when the queue accepts the task", async () => {
      mockedEnqueue.mockResolvedValue(true);

      const res = await POST(
        makeRequest({
          url: "https://x.com/karpathy/status/12345",
          triggeredBy: "@yoyo",
        }),
      );

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.queued).toBe(true);
      expect(typeof data.jobId).toBe("string");
      // ingestXMention should NOT have been called — work is deferred to the queue consumer.
      expect(mockedIngestXMention).not.toHaveBeenCalled();
    });

    it("returns { queued, jobId, slug } on inline fallback (off-Workers)", async () => {
      mockedEnqueue.mockResolvedValue(false);
      mockedIngestXMention.mockResolvedValue(fakeResult);

      const res = await POST(
        makeRequest({
          url: "https://x.com/karpathy/status/12345",
          triggeredBy: "@yoyo",
        }),
      );

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.queued).toBe(true);
      expect(typeof data.jobId).toBe("string");
      expect(data.slug).toBe("ai-thoughts");
    });

    it("passes trimmed url and triggeredBy to ingestXMention (inline path)", async () => {
      mockedIngestXMention.mockResolvedValue(fakeResult);

      await POST(
        makeRequest({
          url: "  https://x.com/user/status/999  ",
          triggeredBy: "  @someone  ",
        }),
      );

      expect(mockedIngestXMention).toHaveBeenCalledWith(
        "https://x.com/user/status/999",
        "@someone",
        { author: "test-user", owner: "test-user" },
      );
    });
  });

  // ---------------------------------------------------------------------------
  // Error path
  // ---------------------------------------------------------------------------
  describe("error handling", () => {
    it("returns 500 when ingestXMention throws (inline path)", async () => {
      mockedIngestXMention.mockRejectedValue(new Error("fetch failed"));

      const res = await POST(
        makeRequest({
          url: "https://x.com/user/status/123",
          triggeredBy: "@yoyo",
        }),
      );

      expect(res.status).toBe(500);
      const data = await res.json();
      expect(data.error).toBe("An unexpected error occurred");
    });
  });
});

// ===========================================================================
// POST /api/ingest/x-mention — service token auth
// ===========================================================================
describe("POST /api/ingest/x-mention — service token auth", () => {
  const fakeResult: IngestResult = {
    rawPath: "raw/test.md",
    primarySlug: "test-post",
    relatedUpdated: [],
    wikiPages: ["test-post"],
    indexUpdated: true,
    sourceUrl: "https://x.com/user/status/123",
  };

  it("accepts a valid service token when Clerk session is absent", async () => {
    mockedGetPrincipal.mockResolvedValue(null);
    mockedGetServicePrincipal.mockReturnValue({ id: "service:yopedia", handle: "yopedia" });
    mockedIngestXMention.mockResolvedValue(fakeResult);

    const res = await POST(
      makeRequest({
        url: "https://x.com/user/status/123",
        triggeredBy: "@someone",
      }, "valid-service-token"),
    );
    expect(res.status).toBe(200);
    expect(mockedIngestXMention).toHaveBeenCalledWith(
      "https://x.com/user/status/123",
      "@someone",
      { author: "yopedia", owner: "yopedia" },
    );
  });

  it("returns 401 when neither Clerk session nor service token is present", async () => {
    mockedGetPrincipal.mockResolvedValue(null);
    mockedGetServicePrincipal.mockReturnValue(null);

    const res = await POST(
      makeRequest({
        url: "https://x.com/user/status/123",
        triggeredBy: "@someone",
      }),
    );
    expect(res.status).toBe(401);
    expect(mockedIngestXMention).not.toHaveBeenCalled();
  });

  it("returns 401 when service token is invalid (getServicePrincipal returns null)", async () => {
    mockedGetPrincipal.mockResolvedValue(null);
    mockedGetServicePrincipal.mockReturnValue(null);

    const res = await POST(
      makeRequest({
        url: "https://x.com/user/status/123",
        triggeredBy: "@someone",
      }, "wrong-token"),
    );
    expect(res.status).toBe(401);
    expect(mockedIngestXMention).not.toHaveBeenCalled();
  });

  it("prefers Clerk session when both are available", async () => {
    mockedGetPrincipal.mockResolvedValue({ id: "clerk-user", handle: "alice" });
    mockedGetServicePrincipal.mockReturnValue({ id: "service:yopedia", handle: "yopedia" });
    mockedIngestXMention.mockResolvedValue(fakeResult);

    const res = await POST(
      makeRequest({
        url: "https://x.com/user/status/123",
        triggeredBy: "@someone",
      }, "valid-service-token"),
    );
    expect(res.status).toBe(200);
    // Clerk principal wins — author/owner should be "alice", not "yopedia"
    expect(mockedIngestXMention).toHaveBeenCalledWith(
      "https://x.com/user/status/123",
      "@someone",
      { author: "alice", owner: "alice" },
    );
  });
});
