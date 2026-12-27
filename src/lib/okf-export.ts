// ---------------------------------------------------------------------------
// OKF (Open Knowledge Format) v0.3 export transform
// ---------------------------------------------------------------------------
//
// Converts yopedia frontmatter into OKF v0.3-conformant frontmatter for the
// `?format=okf` export mode. OKF uses full YAML (nested objects, block arrays),
// unlike yopedia's restricted subset, so this module has its own serializer.
//
// Reference: OKF v0.3 SPEC.md §§3–10 (inventory in
// docs/research/okf-export-assessment.md §2).

import type { Frontmatter } from "./frontmatter";
import type { IndexEntry, SourceEntry } from "./types";
import { parseSources } from "./sources";

// ---------------------------------------------------------------------------
// OKF frontmatter types (output of the transform)
// ---------------------------------------------------------------------------

/** An OKF source entry (§5.1). */
interface OkfSource {
  resource: string;
  author?: string;
}

/** An OKF generated mapping (§5.2). */
interface OkfGenerated {
  by: string;
  at: string;
}

/**
 * The OKF v0.3 frontmatter shape we emit.  Uses an index signature so callers
 * can iterate keys generically while still getting autocomplete for known keys.
 */
export interface OkfFrontmatter {
  type: string;
  title?: string;
  description?: string;
  resource?: string;
  tags?: string[];
  status?: string;
  stale_after?: string;
  superseded_by?: string;
  generated?: OkfGenerated;
  sources?: OkfSource[];
  [key: string]:
    | string
    | number
    | boolean
    | string[]
    | OkfGenerated
    | OkfSource[]
    | undefined;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Draft-confidence threshold: pages below this are marked `draft`. */
const DRAFT_CONFIDENCE_THRESHOLD = 0.3;

/**
 * Map a yopedia actor handle to the OKF actor convention (§7).
 *
 *   - `"system"` / `""` → `"yopedia/ingest"`
 *   - anything else      → `"human:<handle>"`
 */
export function toOkfActor(handle: string): string {
  if (!handle || handle === "system") return "yopedia/ingest";
  return `human:${handle}`;
}

/**
 * Ensure a date string is RFC 3339 (`YYYY-MM-DDTHH:MM:SSZ`).
 * If only a date is given (`YYYY-MM-DD`), appends `T00:00:00Z`.
 */
export function toRfc3339(date: string | undefined): string | undefined {
  if (!date) return undefined;
  if (date.includes("T")) return date;
  return `${date}T00:00:00Z`;
}

// ---------------------------------------------------------------------------
// Transform
// ---------------------------------------------------------------------------

/**
 * Transform yopedia frontmatter + index entry into OKF v0.3 frontmatter.
 *
 * The result is a plain object ready for {@link serializeOkfFrontmatter}.
 */
export function transformToOkf(
  data: Frontmatter,
  indexEntry: IndexEntry,
): OkfFrontmatter {
  const result: OkfFrontmatter = {
    type: (data.type as string) || "summary",
  };

  // --- Core fields ---
  result.title = indexEntry.title;
  if (indexEntry.summary) result.description = indexEntry.summary;
  if (data.source_url) result.resource = String(data.source_url);
  if (Array.isArray(data.tags) && data.tags.length > 0) {
    result.tags = data.tags as string[];
  }

  // --- Lifecycle ---
  const hasSupersedes =
    typeof data.supersedes === "string" && data.supersedes.length > 0;
  const confidence =
    typeof data.confidence === "number" ? data.confidence : undefined;

  if (hasSupersedes) {
    result.status = "deprecated";
    result.superseded_by = `${data.supersedes}.md`;
  } else if (confidence !== undefined && confidence < DRAFT_CONFIDENCE_THRESHOLD) {
    result.status = "draft";
  } else {
    result.status = "stable";
  }

  const stale = toRfc3339(
    typeof data.expiry === "string" ? data.expiry : undefined,
  );
  if (stale) result.stale_after = stale;

  // --- Provenance: generated ---
  const updated = toRfc3339(
    typeof data.updated === "string" ? data.updated : undefined,
  );
  const authors = Array.isArray(data.authors)
    ? (data.authors as string[])
    : undefined;
  const generatedBy = authors?.[0] ? toOkfActor(authors[0]) : "yopedia/ingest";
  if (updated) {
    result.generated = { by: generatedBy, at: updated };
  }

  // --- Provenance: sources ---
  const rawSources = data.sources;
  if (rawSources !== undefined) {
    const parsed: SourceEntry[] = parseSources(
      rawSources as string | string[] | undefined,
    );
    const okfSources: OkfSource[] = [];
    for (const s of parsed) {
      // Skip sources without a real URL (text-paste, upload sentinels)
      if (!s.url || s.url === "text-paste" || s.url === "upload") continue;
      const entry: OkfSource = { resource: s.url };
      if (s.triggered_by) entry.author = toOkfActor(s.triggered_by);
      okfSources.push(entry);
    }
    if (okfSources.length > 0) result.sources = okfSources;
  }

  // --- Extension keys: x-yopedia-* ---
  if (confidence !== undefined) result["x-yopedia-confidence"] = confidence;
  if (data.disputed !== undefined) result["x-yopedia-disputed"] = data.disputed;
  if (data.content_hash !== undefined)
    result["x-yopedia-content-hash"] = data.content_hash;
  if (data.aliases !== undefined) result["x-yopedia-aliases"] = data.aliases;
  if (data.owner !== undefined)
    result["x-yopedia-owner"] = data.owner;
  if (data.visibility !== undefined)
    result["x-yopedia-visibility"] = data.visibility;

  return result;
}

// ---------------------------------------------------------------------------
// OKF-aware YAML serializer
// ---------------------------------------------------------------------------
//
// OKF requires full YAML (nested objects in `generated`, block arrays in
// `sources`). The existing yopedia serializer only supports scalars and inline
// arrays. This serializer handles the OKF output shapes:
//
//   - Scalars (strings, numbers, booleans)
//   - Inline arrays of strings (tags, x-yopedia-aliases)
//   - Inline object mappings (generated: { by, at })
//   - Block arrays of objects (sources)

/** Returns true when a YAML scalar value needs double quoting. */
function needsQuoting(s: string): boolean {
  return (
    s.includes(":") ||
    s.includes("#") ||
    s.includes('"') ||
    s.includes("'") ||
    s.startsWith("[") ||
    s.startsWith("{") ||
    s.startsWith("&") ||
    s.startsWith("*") ||
    s.startsWith("!") ||
    s !== s.trim() ||
    s === ""
  );
}

/** Quote a scalar for YAML output. */
function quoteScalar(s: string): string {
  if (needsQuoting(s)) {
    return `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  }
  return s;
}

/**
 * Serialize an OKF frontmatter object + markdown body into a full document.
 *
 * Output uses standard YAML that any YAML parser can read:
 *   - `generated` → inline flow mapping `{ by: ..., at: ... }`
 *   - `sources`   → block sequence of mappings
 *   - arrays      → inline `[a, b]`
 *   - scalars     → quoted only when necessary
 */
export function serializeOkfFrontmatter(
  okf: Record<string, unknown>,
  body: string,
): string {
  const lines: string[] = ["---"];

  for (const [key, value] of Object.entries(okf)) {
    if (value === undefined || value === null) continue;

    if (key === "generated" && typeof value === "object" && !Array.isArray(value)) {
      const gen = value as OkfGenerated;
      lines.push(
        `generated: {by: ${quoteScalar(gen.by)}, at: ${quoteScalar(gen.at)}}`,
      );
      continue;
    }

    if (key === "sources" && Array.isArray(value)) {
      lines.push("sources:");
      for (const src of value as OkfSource[]) {
        const entries = Object.entries(src);
        if (entries.length === 0) continue;
        const [firstKey, firstVal] = entries[0];
        lines.push(
          `  - ${firstKey}: ${quoteScalar(String(firstVal))}`,
        );
        for (let i = 1; i < entries.length; i++) {
          const [k, v] = entries[i];
          lines.push(`    ${k}: ${quoteScalar(String(v))}`);
        }
      }
      continue;
    }

    if (Array.isArray(value)) {
      const items = (value as (string | number | boolean)[]).map((v) =>
        typeof v === "string" ? quoteScalar(v) : String(v),
      );
      lines.push(`${key}: [${items.join(", ")}]`);
      continue;
    }

    if (typeof value === "number" || typeof value === "boolean") {
      lines.push(`${key}: ${String(value)}`);
      continue;
    }

    // String scalar
    lines.push(`${key}: ${quoteScalar(String(value))}`);
  }

  lines.push("---");
  return `${lines.join("\n")}\n\n${body}`;
}

// ---------------------------------------------------------------------------
// Bundle index
// ---------------------------------------------------------------------------

/**
 * Build the OKF bundle `index.md` with §8.1 frontmatter.
 */
export function buildOkfIndex(
  pages: IndexEntry[],
  vaultName: string,
): string {
  const fmLines = [
    "---",
    'okf_version: "0.3"',
    `title: ${vaultName} knowledge bundle`,
    `description: OKF v0.3 bundle exported from yopedia (${pages.length} pages)`,
    "---",
  ];

  const bodyLines = [`# ${vaultName} Knowledge Bundle`, ""];
  for (const p of pages) {
    bodyLines.push(`- [${p.title}](${p.slug}.md) — ${p.summary}`);
  }
  bodyLines.push("");

  return `${fmLines.join("\n")}\n\n${bodyLines.join("\n")}`;
}
