import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { MAX_QUESTION_LENGTH } from "@/lib/constants";

// ---------------------------------------------------------------------------
// Mocks — shared across both query routes
// ---------------------------------------------------------------------------

vi.mock("@/lib/query", () => ({
  query: vi.fn(async () => ({ answer: "ok", sources: [] })),
  selectPagesForQuery: vi.fn(async () => ["concept-a"]),
  buildContext: vi.fn(async () => ({
    context: "ctx",
    slugs: ["concept-a"],
    sourceDetails: [{ slug: "concept-a", confidence: 0.85 }],
  })),
  buildQuerySystemPrompt: vi.fn(() => "system"),
}));
vi.mock("@/lib/auth", () => ({ getPrincipal: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({
  enforceRateLimit: vi.fn(),
}));
vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), info: vi.fn(), debug: vi.fn(), warn: vi.fn() },
}));
vi.mock("@/lib/wiki", () => ({
  listReadableWikiPages: vi.fn(async () => [
    { slug: "concept-a", title: "A", summary: "", type: undefined },
  ]),
  isAgentScopedType: (t: unknown) =>
    typeof t === "string" && t.startsWith("agent-"),
  isArtifactType: (t: unknown) => t === "html",
}));
vi.mock("@/lib/search", () => ({
  resolveScopeSlugs: vi.fn(async () => ({ scopeSlugs: undefined })),
}));
vi.mock("@/lib/llm", () => ({
  hasLLMKey: vi.fn(() => true),
  callLLMStream: vi.fn(() => ({
    textStream: (async function* () {
      yield "ok";
    })(),
  })),
}));

import { query } from "@/lib/query";
import { getPrincipal } from "@/lib/auth";
import { enforceRateLimit } from "@/lib/rate-limit";
import { POST as postQuery } from "@/app/api/query/route";
import { POST as postStream } from "@/app/api/query/stream/route";

const mockedQuery = vi.mocked(query);
const mockedGetPrincipal = vi.mocked(getPrincipal);
const mockedEnforceRateLimit = vi.mocked(enforceRateLimit);

beforeEach(() => {
  vi.clearAllMocks();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mockedGetPrincipal.mockResolvedValue({ id: "u", handle: "tester" } as any);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mockedEnforceRateLimit.mockResolvedValue({ allowed: true } as any);
});

function makeRequest(url: string, body: unknown): NextRequest {
  return new NextRequest(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

// ---------------------------------------------------------------------------
// POST /api/query — question length guard
// ---------------------------------------------------------------------------

describe("POST /api/query — question length guard (#1156)", () => {
  it("rejects a question exceeding MAX_QUESTION_LENGTH with 400", async () => {
    const longQuestion = "x".repeat(MAX_QUESTION_LENGTH + 1);
    const res = await postQuery(
      makeRequest("http://localhost/api/query", { question: longQuestion }),
    );
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toContain(`${MAX_QUESTION_LENGTH.toLocaleString()}`);
    expect(json.error).toContain(`${longQuestion.length.toLocaleString()}`);
    expect(mockedQuery).not.toHaveBeenCalled();
  });

  it("accepts a question at exactly MAX_QUESTION_LENGTH", async () => {
    const exactQuestion = "x".repeat(MAX_QUESTION_LENGTH);
    const res = await postQuery(
      makeRequest("http://localhost/api/query", { question: exactQuestion }),
    );
    expect(res.status).toBe(200);
    expect(mockedQuery).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// POST /api/query/stream — question length guard
// ---------------------------------------------------------------------------

describe("POST /api/query/stream — question length guard (#1156)", () => {
  it("rejects a question exceeding MAX_QUESTION_LENGTH with 400", async () => {
    const longQuestion = "x".repeat(MAX_QUESTION_LENGTH + 1);
    const res = await postStream(
      makeRequest("http://localhost/api/query/stream", {
        question: longQuestion,
      }),
    );
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toContain(`${MAX_QUESTION_LENGTH.toLocaleString()}`);
    expect(json.error).toContain(`${longQuestion.length.toLocaleString()}`);
  });

  it("accepts a question at exactly MAX_QUESTION_LENGTH", async () => {
    const exactQuestion = "x".repeat(MAX_QUESTION_LENGTH);
    const res = await postStream(
      makeRequest("http://localhost/api/query/stream", {
        question: exactQuestion,
      }),
    );
    // Should proceed to streaming (200), not 400
    expect(res.status).toBe(200);
  });
});

// ---------------------------------------------------------------------------
// MCP handleQueryWiki — question length guard
// ---------------------------------------------------------------------------

describe("MCP handleQueryWiki — question length guard (#1156)", () => {
  it("throws ClientInputError when question exceeds MAX_QUESTION_LENGTH", async () => {
    const { handleQueryWiki } = await import("@/mcp");
    const longQuestion = "x".repeat(MAX_QUESTION_LENGTH + 1);
    await expect(
      handleQueryWiki({ question: longQuestion }),
    ).rejects.toThrow(/Question too long/);
  });

  it("does not throw for a question at exactly MAX_QUESTION_LENGTH", async () => {
    const { handleQueryWiki } = await import("@/mcp");
    const exactQuestion = "x".repeat(MAX_QUESTION_LENGTH);
    // Should not throw — the query() mock will return a result.
    await expect(
      handleQueryWiki({ question: exactQuestion }),
    ).resolves.toBeDefined();
  });
});
