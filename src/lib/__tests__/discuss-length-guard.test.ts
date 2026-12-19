import { describe, it, expect, beforeEach, vi } from "vitest";
import { MAX_COMMENT_LENGTH, MAX_THREAD_TITLE_LENGTH } from "@/lib/constants";

// ---------------------------------------------------------------------------
// Mocks — both route files share the same dependencies
// ---------------------------------------------------------------------------

vi.mock("@/lib/auth", () => ({
  getPrincipal: vi.fn(),
  getServicePrincipal: vi.fn(() => null),
}));
vi.mock("@/lib/authz", () => ({ canReadSlug: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({
  enforceRateLimit: vi.fn(),
}));
vi.mock("@/lib/talk", () => ({
  createThread: vi.fn(),
  addComment: vi.fn(),
}));

import { getPrincipal } from "@/lib/auth";
import { canReadSlug } from "@/lib/authz";
import { enforceRateLimit } from "@/lib/rate-limit";
import { createThread, addComment } from "@/lib/talk";

const mockedGetPrincipal = vi.mocked(getPrincipal);
const mockedCanReadSlug = vi.mocked(canReadSlug);
const mockedEnforceRateLimit = vi.mocked(enforceRateLimit);
const mockedCreateThread = vi.mocked(createThread);
const mockedAddComment = vi.mocked(addComment);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function postThread(slug: string, body: unknown) {
  const { POST } = await import(
    "@/app/api/wiki/[slug]/discuss/route"
  );
  const req = new Request("http://localhost", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return POST(req, { params: Promise.resolve({ slug }) });
}

async function postComment(slug: string, threadIndex: string, body: unknown) {
  const { POST } = await import(
    "@/app/api/wiki/[slug]/discuss/[threadIndex]/comments/route"
  );
  const req = new Request("http://localhost", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return POST(req, {
    params: Promise.resolve({ slug, threadIndex }),
  });
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.clearAllMocks();
  mockedGetPrincipal.mockResolvedValue({ id: "u-alice", handle: "alice" });
  mockedCanReadSlug.mockResolvedValue(true);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mockedEnforceRateLimit.mockResolvedValue({ allowed: true } as any);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mockedCreateThread.mockResolvedValue({ title: "ok", comments: [] } as any);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mockedAddComment.mockResolvedValue({ id: "c1", body: "ok" } as any);
});

// ---------------------------------------------------------------------------
// Thread creation — POST /api/wiki/[slug]/discuss
// ---------------------------------------------------------------------------

describe("POST /api/wiki/[slug]/discuss — length guards", () => {
  it("accepts a thread with normal-length title and body", async () => {
    const res = await postThread("test-page", {
      title: "Short title",
      body: "Short body",
    });
    expect(res.status).toBe(201);
    expect(mockedCreateThread).toHaveBeenCalled();
  });

  it("returns 400 when title exceeds MAX_THREAD_TITLE_LENGTH", async () => {
    const longTitle = "x".repeat(MAX_THREAD_TITLE_LENGTH + 1);
    const res = await postThread("test-page", {
      title: longTitle,
      body: "Normal body",
    });
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toContain(`${MAX_THREAD_TITLE_LENGTH}`);
    expect(mockedCreateThread).not.toHaveBeenCalled();
  });

  it("accepts a title at exactly MAX_THREAD_TITLE_LENGTH", async () => {
    const exactTitle = "x".repeat(MAX_THREAD_TITLE_LENGTH);
    const res = await postThread("test-page", {
      title: exactTitle,
      body: "Normal body",
    });
    expect(res.status).toBe(201);
    expect(mockedCreateThread).toHaveBeenCalled();
  });

  it("returns 400 when body exceeds MAX_COMMENT_LENGTH", async () => {
    const longBody = "y".repeat(MAX_COMMENT_LENGTH + 1);
    const res = await postThread("test-page", {
      title: "Normal title",
      body: longBody,
    });
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toContain(`${MAX_COMMENT_LENGTH}`);
    expect(mockedCreateThread).not.toHaveBeenCalled();
  });

  it("accepts a body at exactly MAX_COMMENT_LENGTH", async () => {
    const exactBody = "y".repeat(MAX_COMMENT_LENGTH);
    const res = await postThread("test-page", {
      title: "Normal title",
      body: exactBody,
    });
    expect(res.status).toBe(201);
    expect(mockedCreateThread).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Comment creation — POST /api/wiki/[slug]/discuss/[threadIndex]/comments
// ---------------------------------------------------------------------------

describe("POST /api/wiki/[slug]/discuss/[threadIndex]/comments — length guard", () => {
  it("accepts a comment with normal-length body", async () => {
    const res = await postComment("test-page", "0", {
      body: "Short comment",
    });
    expect(res.status).toBe(201);
    expect(mockedAddComment).toHaveBeenCalled();
  });

  it("returns 400 when body exceeds MAX_COMMENT_LENGTH", async () => {
    const longBody = "z".repeat(MAX_COMMENT_LENGTH + 1);
    const res = await postComment("test-page", "0", {
      body: longBody,
    });
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toContain(`${MAX_COMMENT_LENGTH}`);
    expect(mockedAddComment).not.toHaveBeenCalled();
  });

  it("accepts a body at exactly MAX_COMMENT_LENGTH", async () => {
    const exactBody = "z".repeat(MAX_COMMENT_LENGTH);
    const res = await postComment("test-page", "0", {
      body: exactBody,
    });
    expect(res.status).toBe(201);
    expect(mockedAddComment).toHaveBeenCalled();
  });
});
