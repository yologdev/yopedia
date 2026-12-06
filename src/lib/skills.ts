/**
 * Shared skill catalog for the MCP Skills extension (SEP-2640).
 *
 * Both the stdio (`src/mcp.ts`) and HTTP (`src/lib/mcp-http.ts`) transports
 * serve the same skill catalog built from `skills/yopedia-mcp/SKILL.md`.
 * This module loads the file once and exposes helpers for both transports.
 */
import fs from "fs/promises";
import path from "path";
import {
  SkillCatalog,
  memorySkillFiles,
  type Skill,
} from "@modelcontextprotocol/server/ext/skills";

/** Extension id for skills capability declaration. */
export const SKILLS_EXTENSION_ID = "io.modelcontextprotocol/skills";

/** The skill prefix used in URIs: `skill://yopedia/…`. */
const SKILL_PREFIX = "yopedia";

/** Cached catalog singleton — built on first access. */
let catalogPromise: Promise<SkillCatalog> | null = null;

/**
 * Read the SKILL.md from the repo root (or project root in a build).
 * Falls back to an empty string if the file is missing (deploy without the
 * skills/ folder).
 */
async function readSkillFile(): Promise<string> {
  // In dev the cwd is the project root; in a build the file is copied or the
  // path is resolved relative to __dirname.
  const candidates = [
    path.resolve(process.cwd(), "skills/yopedia-mcp/SKILL.md"),
    path.resolve(__dirname, "../../skills/yopedia-mcp/SKILL.md"),
  ];
  for (const p of candidates) {
    try {
      return await fs.readFile(p, "utf-8");
    } catch {
      // try next
    }
  }
  return "";
}

/**
 * Build (or return cached) the SkillCatalog from the on-disk SKILL.md.
 * The catalog is immutable after load — safe to share across requests.
 */
export async function getSkillCatalog(): Promise<SkillCatalog> {
  if (!catalogPromise) {
    catalogPromise = (async () => {
      const content = await readSkillFile();
      const files = memorySkillFiles({
        [`${SKILL_PREFIX}/SKILL.md`]: content,
      });
      return SkillCatalog.load(files);
    })();
  }
  return catalogPromise;
}

/**
 * Return the skill entries the catalog serves. Convenience for the HTTP
 * transport which dispatches manually.
 */
export async function listSkillEntries(): Promise<readonly Skill[]> {
  const catalog = await getSkillCatalog();
  return catalog.entries;
}

/**
 * Find a skill by URI. Returns `undefined` if not found.
 */
export async function getSkillByUri(
  uri: string,
): Promise<Skill | undefined> {
  const entries = await listSkillEntries();
  return entries.find((s) => s.uri === uri);
}

/**
 * Read a skill resource file by URI. Returns the text content and mime type,
 * or `undefined` if the URI doesn't match a known skill resource.
 */
export async function readSkillResource(
  uri: string,
): Promise<{ text: string; mimeType: string } | undefined> {
  const entries = await listSkillEntries();
  // Check if the URI belongs to any skill's resources
  for (const skill of entries) {
    if (skill.resources === "dynamic") continue;
    const resource = skill.resources.find((r) => r.uri === uri);
    if (resource) {
      // Read the actual file content
      const content = await readSkillFile();
      if (content) {
        return { text: content, mimeType: "text/markdown" };
      }
    }
  }
  return undefined;
}

/** Reset the cached catalog (for tests). */
export function _resetSkillCatalog(): void {
  catalogPromise = null;
}
