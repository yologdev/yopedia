import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as os from "node:os";
import { unzipSync, strFromU8 } from "fflate";
import { _resetStorage } from "../storage";
import {
  writeWikiPage,
  updateIndex,
  ensureDirectories,
  serializeFrontmatter,
} from "../wiki";
import { handleExportWiki } from "../../mcp";

// ---------------------------------------------------------------------------
// Shared setup: temp dirs + minimal wiki state
// ---------------------------------------------------------------------------

describe("handleExportWiki (MCP handler)", () => {
  let tmpDir: string;
  const saved: Record<string, string | undefined> = {};

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-export-test-"));
    for (const k of ["WIKI_DIR", "RAW_DIR", "DATA_DIR"]) saved[k] = process.env[k];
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

  /** Decode the base64 zip and return a map of filename → text content. */
  function decodeZip(b64: string): Record<string, string> {
    const buf = Buffer.from(b64, "base64");
    const files = unzipSync(new Uint8Array(buf));
    const out: Record<string, string> = {};
    for (const [name, data] of Object.entries(files)) out[name] = strFromU8(data);
    return out;
  }

  // -------------------------------------------------------------------------
  // Default (Obsidian) format
  // -------------------------------------------------------------------------

  it("exports Obsidian-compatible content by default", async () => {
    await writeWikiPage(
      "alpha",
      serializeFrontmatter({ owner: "test" }, "# Alpha\n\nSee [Beta](beta.md)."),
    );
    await writeWikiPage(
      "beta",
      serializeFrontmatter({ owner: "test" }, "# Beta"),
    );
    await updateIndex([
      { slug: "alpha", title: "Alpha", summary: "About alpha" },
      { slug: "beta", title: "Beta", summary: "About beta" },
    ]);

    const result = await handleExportWiki({});
    expect(result.format).toBe("obsidian");
    expect(result.pageCount).toBe(2);
    expect(result.filename).toContain("vault.zip");

    const files = decodeZip(result.zipBase64);
    expect(files["alpha.md"]).toContain("[[beta|Beta]]"); // wikilink conversion
    expect(files["index.md"]).toBeDefined();
  });

  // -------------------------------------------------------------------------
  // OKF format
  // -------------------------------------------------------------------------

  it("exports OKF-formatted content with format=okf", async () => {
    await writeWikiPage(
      "concept-a",
      serializeFrontmatter(
        { type: "entity", tags: ["ai"], owner: "test" },
        "# Concept A\n\nSome content.",
      ),
    );
    await updateIndex([
      { slug: "concept-a", title: "Concept A", summary: "An AI concept" },
    ]);

    const result = await handleExportWiki({ format: "okf" });
    expect(result.format).toBe("okf");
    expect(result.pageCount).toBe(1);
    expect(result.filename).toContain("okf.zip");

    const files = decodeZip(result.zipBase64);
    // OKF pages have transformed frontmatter
    expect(files["concept-a.md"]).toContain("type: entity");
    expect(files["concept-a.md"]).toContain("tags: [ai]");
    // OKF index has okf_version
    expect(files["index.md"]).toContain('okf_version: "0.3"');
  });

  // -------------------------------------------------------------------------
  // Scope filtering
  // -------------------------------------------------------------------------

  it("filters by owner scope", async () => {
    await writeWikiPage(
      "alice-page",
      serializeFrontmatter({ owner: "alice" }, "# Alice's Page"),
    );
    await writeWikiPage(
      "bob-page",
      serializeFrontmatter({ owner: "bob" }, "# Bob's Page"),
    );
    await updateIndex([
      { slug: "alice-page", title: "Alice Page", summary: "By alice" },
      { slug: "bob-page", title: "Bob Page", summary: "By bob" },
    ]);

    const result = await handleExportWiki({ scope: "owner:alice" });
    expect(result.pageCount).toBe(1);

    const files = decodeZip(result.zipBase64);
    expect(files["alice-page.md"]).toBeDefined();
    expect(files["bob-page.md"]).toBeUndefined();
  });

  // -------------------------------------------------------------------------
  // Error: no pages
  // -------------------------------------------------------------------------

  it("throws when no pages match the scope", async () => {
    await updateIndex([]);
    await expect(handleExportWiki({})).rejects.toThrow("No wiki pages to export");
  });

  // -------------------------------------------------------------------------
  // Default format falls back to 'obsidian' for unknown format values
  // -------------------------------------------------------------------------

  it("defaults to obsidian format for unknown format values", async () => {
    await writeWikiPage(
      "page-x",
      serializeFrontmatter({ owner: "test" }, "# X"),
    );
    await updateIndex([{ slug: "page-x", title: "X", summary: "x" }]);

    const result = await handleExportWiki({ format: "unknown" });
    expect(result.format).toBe("obsidian");
  });
});
