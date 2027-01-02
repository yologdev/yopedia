import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { dispatchMcp } from "../mcp-http";
import {
  ensureDirectories,
  writeWikiPage,
  updateIndex,
  serializeFrontmatter,
} from "../wiki";
import { _resetStorage } from "../storage";
import { MAX_CONTENT_LENGTH } from "../constants";
import type { Principal } from "../auth";

/**
 * Verifies that MCP tool handlers surface user-facing error messages
 * (validation, not-found, permission, content-size, frontmatter parse)
 * through the safeErrorMessage gate as ClientInputError, not the generic
 * "An unexpected error occurred" fallback.
 *
 * Closes #1239.
 */

let tmpDir: string;
const saved: Record<string, string | undefined> = {};

/** A test principal for write-tool calls. */
const TEST_PRINCIPAL: Principal = { id: "test-user-1", handle: "tester" };

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-client-err-"));
  for (const k of ["WIKI_DIR", "RAW_DIR", "DATA_DIR"])
    saved[k] = process.env[k];
  process.env.WIKI_DIR = path.join(tmpDir, "wiki");
  process.env.RAW_DIR = path.join(tmpDir, "raw");
  process.env.DATA_DIR = tmpDir;
  _resetStorage();
  await ensureDirectories();
});

afterEach(async () => {
  for (const k of ["WIKI_DIR", "RAW_DIR", "DATA_DIR"]) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  _resetStorage();
  await fs.rm(tmpDir, { recursive: true, force: true });
});

/** Helper: call an MCP tool by name and return the error text (or null). */
async function callTool(
  name: string,
  args: Record<string, unknown> = {},
  principal: Principal | null = null,
): Promise<{ text: string; isError: boolean } | null> {
  const res = await dispatchMcp(
    {
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    },
    principal,
  );
  if (!res) return null;
  const result = res.result as Record<string, unknown>;
  const content = result.content as Array<{ text: string }> | undefined;
  return {
    text: content?.[0]?.text ?? "",
    isError: !!result.isError,
  };
}

const GENERIC_FALLBACK = "An unexpected error occurred";

describe("MCP handler ClientInputError surface (closes #1239)", () => {
  // -----------------------------------------------------------------------
  // Validation errors (read tools — no auth needed)
  // -----------------------------------------------------------------------
  it("read_page: not-found slug surfaces 'Page not found'", async () => {
    const res = await callTool("read_page", { slug: "nonexistent-page-xyz" });
    expect(res).not.toBeNull();
    expect(res!.isError).toBe(true);
    expect(res!.text).toContain("Page not found");
    expect(res!.text).not.toContain(GENERIC_FALLBACK);
  });

  // -----------------------------------------------------------------------
  // Validation errors (write tools — need auth principal)
  // -----------------------------------------------------------------------
  it("create_discussion: missing pageSlug surfaces actual message", async () => {
    const res = await callTool(
      "create_discussion",
      { title: "Test", body: "test body", author: "tester" },
      TEST_PRINCIPAL,
    );
    expect(res).not.toBeNull();
    expect(res!.isError).toBe(true);
    expect(res!.text).toContain("pageSlug is required");
    expect(res!.text).not.toContain(GENERIC_FALLBACK);
  });

  // -----------------------------------------------------------------------
  // Not-found errors
  // -----------------------------------------------------------------------
  it("update_page: page not found surfaces actual slug", async () => {
    const res = await callTool(
      "update_page",
      { slug: "does-not-exist", content: "hello" },
      TEST_PRINCIPAL,
    );
    expect(res).not.toBeNull();
    expect(res!.isError).toBe(true);
    expect(res!.text).toContain("Page not found");
    expect(res!.text).toContain("does-not-exist");
    expect(res!.text).not.toContain(GENERIC_FALLBACK);
  });

  it("delete_page: page not found surfaces actual slug", async () => {
    const res = await callTool(
      "delete_page",
      { slug: "ghost-page" },
      TEST_PRINCIPAL,
    );
    expect(res).not.toBeNull();
    expect(res!.isError).toBe(true);
    expect(res!.text).toContain("page not found");
    expect(res!.text).not.toContain(GENERIC_FALLBACK);
  });

  // -----------------------------------------------------------------------
  // Permission errors
  // -----------------------------------------------------------------------
  it("update_page: permission denied surfaces the reason", async () => {
    // Create a public page owned by someone else — readable but not writable
    await writeWikiPage(
      "owned-page",
      serializeFrontmatter(
        { owner: "someone-else" },
        "Public content owned by someone else",
      ),
    );
    await updateIndex([
      { slug: "owned-page", title: "Owned", summary: "Public" },
    ]);

    // Try to update as a different user
    const res = await callTool(
      "update_page",
      { slug: "owned-page", content: "hacked" },
      TEST_PRINCIPAL,
    );
    expect(res).not.toBeNull();
    expect(res!.isError).toBe(true);
    expect(res!.text).toContain("permission");
    expect(res!.text).not.toContain(GENERIC_FALLBACK);
  });

  // -----------------------------------------------------------------------
  // Content-size errors
  // -----------------------------------------------------------------------
  it("create_page: oversized content surfaces the size limit", async () => {
    const oversized = "x".repeat(MAX_CONTENT_LENGTH + 1);
    const res = await callTool(
      "create_page",
      { slug: "big-page", content: oversized },
      TEST_PRINCIPAL,
    );
    expect(res).not.toBeNull();
    expect(res!.isError).toBe(true);
    expect(res!.text).toContain("Content too large");
    expect(res!.text).not.toContain(GENERIC_FALLBACK);
  });

  // -----------------------------------------------------------------------
  // Frontmatter parse errors in create_page / update_page
  // -----------------------------------------------------------------------
  it("create_page: malformed frontmatter surfaces parse error", async () => {
    const badContent = "---\ntitle\n---\nBody text";
    const res = await callTool(
      "create_page",
      { slug: "bad-fm", content: badContent },
      TEST_PRINCIPAL,
    );
    expect(res).not.toBeNull();
    expect(res!.isError).toBe(true);
    expect(res!.text).toContain("Invalid frontmatter");
    expect(res!.text).not.toContain(GENERIC_FALLBACK);
  });

  it("update_page: malformed frontmatter surfaces parse error", async () => {
    // Create a private page owned by the test user — writable and bypasses
    // the commons realm gate.
    await writeWikiPage(
      "valid-page",
      serializeFrontmatter(
        { owner: "tester", visibility: "private" },
        "# Valid\n\nContent",
      ),
    );
    await updateIndex([
      { slug: "valid-page", title: "Valid", summary: "Content" },
    ]);

    // Try to update with bad frontmatter
    const badContent = "---\ntitle\n---\nUpdated body";
    const res = await callTool(
      "update_page",
      { slug: "valid-page", content: badContent },
      TEST_PRINCIPAL,
    );
    expect(res).not.toBeNull();
    expect(res!.isError).toBe(true);
    expect(res!.text).toContain("Invalid frontmatter");
    expect(res!.text).not.toContain(GENERIC_FALLBACK);
  });
});
