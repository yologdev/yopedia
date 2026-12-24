import { describe, it, expect, vi } from "vitest";

// clerkMiddleware runs at module load (`export default clerkMiddleware(...)`);
// stub it so importing the middleware doesn't require a Clerk runtime.
vi.mock("@clerk/nextjs/server", () => ({
  clerkMiddleware: (fn: unknown) => fn,
}));

import { authenticatesInRoute } from "@/middleware";

describe("write-gate in-route auth exemptions", () => {
  it("exempts the service-token-authenticated routes", () => {
    // These authenticate in-route with a token (no Clerk session) — a missing
    // entry silently 401s the caller before it reaches the route.
    expect(authenticatesInRoute("/api/tasks/run")).toBe(true); // task-consumer
    expect(authenticatesInRoute("/api/tasks/scan")).toBe(true); // maintenance cron
    expect(authenticatesInRoute("/api/ingest")).toBe(true);
    expect(authenticatesInRoute("/api/ingest/x-mention")).toBe(true);
    expect(authenticatesInRoute("/api/ingest/batch")).toBe(true);
    expect(authenticatesInRoute("/api/ingest/image")).toBe(true);
    expect(authenticatesInRoute("/api/ingest/pdf")).toBe(true);
    expect(authenticatesInRoute("/api/ingest/reingest")).toBe(true);
    expect(authenticatesInRoute("/api/agents/seed")).toBe(true);
    expect(authenticatesInRoute("/api/agents/alice--yoyo/ingest")).toBe(true);
    expect(authenticatesInRoute("/api/agents/alice--yoyo/publish")).toBe(true);
    expect(authenticatesInRoute("/api/admin/migrate")).toBe(true);
    expect(authenticatesInRoute("/api/admin/reset")).toBe(true);
    expect(authenticatesInRoute("/api/admin/rebuild-embeddings")).toBe(true);
    expect(authenticatesInRoute("/api/admin/tenant/alice")).toBe(true);
    // Wiki routes: POST /api/wiki (create) and PUT/PATCH/DELETE /api/wiki/:slug
    expect(authenticatesInRoute("/api/wiki")).toBe(true);
    expect(authenticatesInRoute("/api/wiki/transformers")).toBe(true);
    // Remote MCP — Bearer token (per-user agent token / service token).
    expect(authenticatesInRoute("/api/mcp")).toBe(true);
    // Dataview query — read-only POST, in-route via getPrincipal() + IP rate limit.
    expect(authenticatesInRoute("/api/wiki/dataview")).toBe(true);
  });

  it("does NOT exempt normal write paths (they need a Clerk session)", () => {
    expect(authenticatesInRoute("/api/vaults")).toBe(false);
    expect(authenticatesInRoute("/api/tasks/run/extra")).toBe(false);
    // Sub-paths beyond /api/wiki/:slug still go through Clerk (except revisions)
    expect(authenticatesInRoute("/api/wiki/transformers/discuss")).toBe(false);
  });

  it("does NOT exempt fixed wiki sub-routes that are not slugs", () => {
    // These match the WIKI_SLUG_RE pattern but are fixed routes, not page slugs.
    // They must NOT be exempted from the Clerk write-gate.
    expect(authenticatesInRoute("/api/wiki/browse")).toBe(false);
    expect(authenticatesInRoute("/api/wiki/export")).toBe(false);
    expect(authenticatesInRoute("/api/wiki/graph")).toBe(false);
    expect(authenticatesInRoute("/api/wiki/routes")).toBe(false);
    expect(authenticatesInRoute("/api/wiki/search")).toBe(false);
    expect(authenticatesInRoute("/api/wiki/templates")).toBe(false);
  });

  it("does NOT exempt the LLM query endpoints — they stay signed-in-only", () => {
    // Querying costs a real LLM call. These are POST routes that must NOT be
    // added to the in-route exemption list, or the write-gate would stop 401ing
    // anonymous callers and free querying would open up. (The routes also self-
    // guard on a null principal as defense-in-depth.) The only public query path
    // is GET /api/query/demo — whitelisted to 3 questions + KV-cached.
    expect(authenticatesInRoute("/api/query")).toBe(false);
    expect(authenticatesInRoute("/api/query/stream")).toBe(false);
  });

  it("exempts wiki revisions sub-route for service-token callers", () => {
    expect(authenticatesInRoute("/api/wiki/transformers/revisions")).toBe(true);
    expect(authenticatesInRoute("/api/wiki/test-slug/revisions")).toBe(true);
    // Must not overmatch other sub-routes or deeper paths
    expect(authenticatesInRoute("/api/wiki/transformers/revisions/extra")).toBe(false);
    expect(authenticatesInRoute("/api/wiki/transformers/discuss")).toBe(false);
  });
});
