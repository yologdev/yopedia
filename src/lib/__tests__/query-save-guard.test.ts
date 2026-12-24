import { describe, it, expect, beforeEach, vi } from "vitest";
import { MAX_CONTENT_LENGTH, MAX_THREAD_TITLE_LENGTH } from "@/lib/constants";

// ---------------------------------------------------------------------------
// Mocks — isolate the route handler from real auth, rate-limit, and query I/O
// ---------------------------------------------------------------------------

vi.mock("@/lib/auth", () => ({
  getPrincipal: vi.fn(),
}));
vi.mock("@/lib/rate-limit", () => ({
  enforceRateLimit: vi.fn(),
}));
vi.mock("@/lib/query", () => ({
  saveAnswerToWiki: vi.fn(),
}));
vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

import { getPrincipal } from "@/lib/auth";
import { enforceRateLimit } from "@/lib/rate-limit";
import { saveAnswerToWiki } from "@/lib/query";

const mockedGetPrincipal = vi.mocked(getPrincipal);
const mockedEnforceRateLimit = vi.mocked(enforceRateLimit);
const mockedSaveAnswerToWiki = vi.mocked(saveAnswerToWiki);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function postSave(body: unknown) {
  const { POST } = await import("@/app/api/query/save/route");
  const req = new Request("http://localhost/api/query/save", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  // The route expects NextRequest; Node's Request is accepted at runtime.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return POST(req as any);
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.clearAllMocks();
  mockedGetPrincipal.mockResolvedValue({ id: "u-alice", handle: "alice" });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mockedEnforceRateLimit.mockResolvedValue({ allowed: true } as any);
  mockedSaveAnswerToWiki.mockResolvedValue({ slug: "test-page" });
});

// ---------------------------------------------------------------------------
// Content length guard
// ---------------------------------------------------------------------------

describe("POST /api/query/save — content length guard", () => {
  it("returns 400 when content exceeds MAX_CONTENT_LENGTH", async () => {
    const longContent = "x".repeat(MAX_CONTENT_LENGTH + 1);
    const res = await postSave({
      title: "Normal title",
      content: longContent,
    });
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toContain(`${MAX_CONTENT_LENGTH.toLocaleString()}`);
    expect(mockedSaveAnswerToWiki).not.toHaveBeenCalled();
  });

  it("accepts content at exactly MAX_CONTENT_LENGTH", async () => {
    const exactContent = "x".repeat(MAX_CONTENT_LENGTH);
    const res = await postSave({
      title: "Normal title",
      content: exactContent,
    });
    expect(res.status).toBe(200);
    expect(mockedSaveAnswerToWiki).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Title length guard
// ---------------------------------------------------------------------------

describe("POST /api/query/save — title length guard", () => {
  it("returns 400 when title exceeds MAX_THREAD_TITLE_LENGTH", async () => {
    const longTitle = "t".repeat(MAX_THREAD_TITLE_LENGTH + 1);
    const res = await postSave({
      title: longTitle,
      content: "Normal content",
    });
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toContain(`${MAX_THREAD_TITLE_LENGTH}`);
    expect(mockedSaveAnswerToWiki).not.toHaveBeenCalled();
  });

  it("accepts a title at exactly MAX_THREAD_TITLE_LENGTH", async () => {
    const exactTitle = "t".repeat(MAX_THREAD_TITLE_LENGTH);
    const res = await postSave({
      title: exactTitle,
      content: "Normal content",
    });
    expect(res.status).toBe(200);
    expect(mockedSaveAnswerToWiki).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Sources array guard
// ---------------------------------------------------------------------------

describe("POST /api/query/save — sources array guard", () => {
  it("returns 400 when sources array exceeds 50 items", async () => {
    const tooManySources = Array.from({ length: 51 }, (_, i) => `slug-${i}`);
    const res = await postSave({
      title: "Normal title",
      content: "Normal content",
      sources: tooManySources,
    });
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toContain("51");
    expect(json.error).toContain("50");
    expect(mockedSaveAnswerToWiki).not.toHaveBeenCalled();
  });

  it("accepts exactly 50 sources", async () => {
    const exactSources = Array.from({ length: 50 }, (_, i) => `slug-${i}`);
    const res = await postSave({
      title: "Normal title",
      content: "Normal content",
      sources: exactSources,
    });
    expect(res.status).toBe(200);
    expect(mockedSaveAnswerToWiki).toHaveBeenCalled();
  });

  it("returns 400 when any source slug exceeds 200 chars", async () => {
    const longSlug = "s".repeat(201);
    const res = await postSave({
      title: "Normal title",
      content: "Normal content",
      sources: ["valid-slug", longSlug],
    });
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toContain("201");
    expect(json.error).toContain("200");
    expect(mockedSaveAnswerToWiki).not.toHaveBeenCalled();
  });

  it("accepts a source slug at exactly 200 chars", async () => {
    const exactSlug = "s".repeat(200);
    const res = await postSave({
      title: "Normal title",
      content: "Normal content",
      sources: [exactSlug],
    });
    expect(res.status).toBe(200);
    expect(mockedSaveAnswerToWiki).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Happy path — normal-sized save still works
// ---------------------------------------------------------------------------

describe("POST /api/query/save — happy path", () => {
  it("saves a normal-sized answer and returns 200", async () => {
    const res = await postSave({
      title: "My Answer",
      content: "Some answer content.",
      sources: ["page-a", "page-b"],
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.slug).toBe("test-page");
    expect(mockedSaveAnswerToWiki).toHaveBeenCalledOnce();
  });

  it("saves without sources when sources is omitted", async () => {
    const res = await postSave({
      title: "No Sources",
      content: "Answer without sources.",
    });
    expect(res.status).toBe(200);
    expect(mockedSaveAnswerToWiki).toHaveBeenCalledOnce();
  });
});
