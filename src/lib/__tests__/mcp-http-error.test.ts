import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { dispatchMcp, MCP_TOOLS } from "../mcp-http";
import { ensureDirectories } from "../wiki";
import { _resetStorage } from "../storage";
import { ClientInputError } from "../errors";

/**
 * Tests that the MCP HTTP tool-call catch block uses safeErrorMessage,
 * so generic Error internals are never leaked to callers, while
 * ClientInputError messages (agent input mistakes) remain visible.
 *
 * Part of #1116 (error-detail leak class). Closes #1131.
 */

let tmpDir: string;
let prevWiki: string | undefined;
let prevRaw: string | undefined;
let prevData: string | undefined;
let origToolsLength: number;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-http-err-"));
  prevWiki = process.env.WIKI_DIR;
  prevRaw = process.env.RAW_DIR;
  prevData = process.env.DATA_DIR;
  process.env.WIKI_DIR = path.join(tmpDir, "wiki");
  process.env.RAW_DIR = path.join(tmpDir, "raw");
  process.env.DATA_DIR = tmpDir;
  _resetStorage();
  await ensureDirectories();
  origToolsLength = MCP_TOOLS.length;
});

afterEach(async () => {
  // Remove any injected test tools
  MCP_TOOLS.length = origToolsLength;
  process.env.WIKI_DIR = prevWiki;
  process.env.RAW_DIR = prevRaw;
  process.env.DATA_DIR = prevData;
  _resetStorage();
  await fs.rm(tmpDir, { recursive: true, force: true });
});

/** Push a fake read-only tool that throws the given error. */
function injectThrowingTool(name: string, error: unknown) {
  MCP_TOOLS.push({
    name,
    description: "test tool",
    inputSchema: { type: "object", properties: {} },
    write: false,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    run: async () => {
      throw error;
    },
  });
}

describe("MCP HTTP tool-call error sanitisation", () => {
  it("generic Error returns the safe fallback, not the raw message", async () => {
    injectThrowingTool(
      "__test_throw_generic",
      new Error("internal path /r2/bucket/xyz"),
    );

    const res = await dispatchMcp(
      { id: 1, method: "tools/call", params: { name: "__test_throw_generic" } },
      null,
    );

    expect(res).not.toBeNull();
    const text = (res!.result as Record<string, unknown[]>).content?.[0] as
      | { text: string }
      | undefined;
    expect(text?.text).toContain("An unexpected error occurred");
    expect(text?.text).not.toContain("/r2/bucket/xyz");
    expect((res!.result as Record<string, unknown>).isError).toBe(true);
  });

  it("ClientInputError surfaces its message to the caller", async () => {
    injectThrowingTool(
      "__test_throw_client",
      new ClientInputError("slug must not be empty"),
    );

    const res = await dispatchMcp(
      { id: 2, method: "tools/call", params: { name: "__test_throw_client" } },
      null,
    );

    expect(res).not.toBeNull();
    const text = (res!.result as Record<string, unknown[]>).content?.[0] as
      | { text: string }
      | undefined;
    expect(text?.text).toContain("slug must not be empty");
    expect((res!.result as Record<string, unknown>).isError).toBe(true);
  });

  it("string throw is passed through", async () => {
    injectThrowingTool("__test_throw_string", "bad input format");

    const res = await dispatchMcp(
      { id: 3, method: "tools/call", params: { name: "__test_throw_string" } },
      null,
    );

    expect(res).not.toBeNull();
    const text = (res!.result as Record<string, unknown[]>).content?.[0] as
      | { text: string }
      | undefined;
    expect(text?.text).toContain("bad input format");
  });
});
