import { getWikiDir, wikiRelPath, validateSlug, tenantWikiRelPath } from "./wiki";
import { getStorage } from "./storage";
import { isEnoent, ClientInputError } from "./errors";
import { logger } from "./logger";
import { MAX_DIFF_LINES } from "./constants";

// ---------------------------------------------------------------------------
// Revision history — store full-page snapshots before every overwrite
// ---------------------------------------------------------------------------
//
// Revisions live in `wiki/.revisions/<slug>/` as timestamped markdown files.
// Each file is the complete page content (including frontmatter) at that
// point in time — simple, no diffs, easy to reason about.
//
// The founding vision says "the wiki is just a git repo… you get version
// history for free." This module provides that version history without
// requiring git on the server.

/** Metadata about a single page revision (the content itself is on disk). */
export interface Revision {
  /** Unix timestamp in milliseconds — also the filename stem. */
  timestamp: number;
  /** ISO 8601 date string for display. */
  date: string;
  /** Page slug this revision belongs to. */
  slug: string;
  /** Byte length of the revision content. */
  sizeBytes: number;
  /** Who made this change — undefined for legacy revisions without attribution. */
  author?: string;
  /** Edit summary — why this change was made. */
  reason?: string;
}

// ---------------------------------------------------------------------------
// Directory helpers
// ---------------------------------------------------------------------------

const REVISIONS_DIR_NAME = ".revisions";

/** Return the revisions directory for a given slug. */
export function getRevisionsDir(slug: string): string {
  return `${getWikiDir()}/${REVISIONS_DIR_NAME}/${slug}`;
}

/**
 * Compute a storage-relative path for a revision file.
 *
 * All revision files live under `wiki/.revisions/<slug>/`. This helper
 * builds the relative path that the StorageProvider expects.
 */
function revisionsRelPath(...segments: string[]): string {
  return wikiRelPath([REVISIONS_DIR_NAME, ...segments].join("/"));
}

/**
 * Compute a storage-relative path for a revision file in a tenant silo.
 *
 * Mirrors {@link revisionsRelPath} but routes through `tenantWikiRelPath`
 * so revisions land under `tenants/<tenant>/wiki/.revisions/<slug>/`.
 */
function tenantRevisionsRelPath(tenant: string, ...segments: string[]): string {
  return tenantWikiRelPath(tenant, [REVISIONS_DIR_NAME, ...segments].join("/"));
}

// ---------------------------------------------------------------------------
// Monotonic timestamp — ensures unique filenames even when multiple
// revisions are saved within the same millisecond.
// ---------------------------------------------------------------------------

let lastTimestamp = 0;

function uniqueTimestamp(): number {
  const now = Date.now();
  lastTimestamp = now > lastTimestamp ? now : lastTimestamp + 1;
  return lastTimestamp;
}

// ---------------------------------------------------------------------------
// Core API
// ---------------------------------------------------------------------------

/**
 * Save a snapshot of `content` as a revision for `slug`.
 *
 * Called by `writeWikiPage()` **before** the file is overwritten, so the
 * previous version is preserved. New pages (first write) skip this step
 * because there is no previous content to snapshot.
 *
 * When `author` or `reason` is provided, a JSON sidecar (`<timestamp>.meta.json`)
 * is written alongside the `.md` file to record attribution and edit summary
 * without changing the markdown file format.
 *
 * When `tenant` is provided, revisions are stored in the tenant silo path
 * (`tenants/<tenant>/wiki/.revisions/<slug>/`) instead of the flat path.
 */
export async function saveRevision(
  slug: string,
  content: string,
  author?: string,
  reason?: string,
  tenant?: string,
): Promise<void> {
  validateSlug(slug);
  const storage = getStorage();
  const timestamp = uniqueTimestamp();
  const relPath = tenant
    ? tenantRevisionsRelPath(tenant, slug, `${timestamp}.md`)
    : revisionsRelPath(slug, `${timestamp}.md`);
  await storage.writeFile(relPath, content);

  // Write attribution/reason as a JSON sidecar when provided.
  if (author !== undefined || reason !== undefined) {
    const meta: Record<string, string> = {};
    if (author !== undefined) meta.author = author;
    if (reason !== undefined) meta.reason = reason;
    const metaRelPath = tenant
      ? tenantRevisionsRelPath(tenant, slug, `${timestamp}.meta.json`)
      : revisionsRelPath(slug, `${timestamp}.meta.json`);
    await storage.writeFile(metaRelPath, JSON.stringify(meta));
  }
}

/**
 * List all revisions for a page, newest first.
 *
 * Returns an empty array when no revisions exist (new page or never edited).
 */
export async function listRevisions(slug: string, tenant?: string): Promise<Revision[]> {
  validateSlug(slug);
  const storage = getStorage();
  const dirPath = tenant
    ? tenantRevisionsRelPath(tenant, slug)
    : revisionsRelPath(slug);

  let entries: { name: string; isDirectory: boolean }[];
  try {
    entries = await storage.listFiles(dirPath);
  } catch (err) {
    // Directory doesn't exist → no revisions.
    if (!isEnoent(err)) {
      logger.warn("revisions", `unexpected error reading revision dir for "${slug}":`, err);
    }
    return [];
  }

  // Read each revision's stat + optional meta sidecar CONCURRENTLY. The old
  // serial loop did 2 sequential storage round-trips (stat, then meta) per
  // revision, so a heavily-revised page cost O(revisions) round-trips — which
  // dominated the user-profile activity trail (it scans up to 30 pages, gated by
  // the worst one). Mapping in parallel collapses each page to ~2 round-trips
  // DEEP (all stats overlap, then all metas) — the op COUNT is unchanged, only
  // the latency.
  const built = await Promise.all(
    entries.map(async (entry): Promise<Revision | null> => {
      if (entry.isDirectory || !entry.name.endsWith(".md")) return null;
      const stem = entry.name.slice(0, -3); // strip ".md"
      const timestamp = Number(stem);
      if (Number.isNaN(timestamp) || timestamp <= 0) return null;

      try {
        const stat = await storage.stat(
          tenant
            ? tenantRevisionsRelPath(tenant, slug, entry.name)
            : revisionsRelPath(slug, entry.name),
        );

        // Read the optional author/reason sidecar.
        let author: string | undefined;
        let reason: string | undefined;
        try {
          const metaRaw = await storage.readFile(
            tenant
              ? tenantRevisionsRelPath(tenant, slug, `${stem}.meta.json`)
              : revisionsRelPath(slug, `${stem}.meta.json`),
          );
          const meta = JSON.parse(metaRaw) as { author?: string; reason?: string };
          if (typeof meta.author === "string") {
            author = meta.author;
          }
          if (typeof meta.reason === "string") {
            reason = meta.reason;
          }
        } catch {
          // No sidecar → no author/reason attribution (backward compat).
        }

        return {
          timestamp,
          date: new Date(timestamp).toISOString(),
          slug,
          sizeBytes: stat.size,
          ...(author !== undefined && { author }),
          ...(reason !== undefined && { reason }),
        };
      } catch (err) {
        // File disappeared between listFiles and stat — skip.
        if (!isEnoent(err)) {
          logger.warn("revisions", `unexpected error stating revision file "${entry.name}":`, err);
        }
        return null;
      }
    }),
  );

  // Sort newest first.
  return built
    .filter((r): r is Revision => r !== null)
    .sort((a, b) => b.timestamp - a.timestamp);
}

/** Result of a paginated revision listing. */
export interface RevisionsPage {
  /** The slice of revisions for this page (newest first). */
  revisions: Revision[];
  /** Total number of revisions across all pages. */
  total: number;
}

/**
 * List revisions with offset/limit pagination.
 *
 * Unlike {@link listRevisions}, this only performs expensive per-file I/O
 * (stat + meta-read) for the requested slice — capping concurrent storage
 * operations to `limit` instead of the full revision set.  The total count
 * is derived from the cheap directory listing (filename parsing only).
 */
export async function listRevisionsPage(
  slug: string,
  offset: number,
  limit: number,
  tenant?: string,
): Promise<RevisionsPage> {
  validateSlug(slug);
  const storage = getStorage();
  const dirPath = tenant
    ? tenantRevisionsRelPath(tenant, slug)
    : revisionsRelPath(slug);

  let entries: { name: string; isDirectory: boolean }[];
  try {
    entries = await storage.listFiles(dirPath);
  } catch (err) {
    if (!isEnoent(err)) {
      logger.warn("revisions", `unexpected error reading revision dir for "${slug}":`, err);
    }
    return { revisions: [], total: 0 };
  }

  // Parse timestamps from filenames (cheap — no I/O) and sort newest first.
  const timestamped = entries
    .filter((e) => !e.isDirectory && e.name.endsWith(".md"))
    .map((e) => {
      const stem = e.name.slice(0, -3);
      const ts = Number(stem);
      return Number.isNaN(ts) || ts <= 0 ? null : { name: e.name, stem, timestamp: ts };
    })
    .filter((x): x is { name: string; stem: string; timestamp: number } => x !== null)
    .sort((a, b) => b.timestamp - a.timestamp);

  const total = timestamped.length;

  // Slice to requested page — only these entries incur stat + meta reads.
  const page = timestamped.slice(offset, offset + limit);

  const built = await Promise.all(
    page.map(async ({ name, stem, timestamp }): Promise<Revision | null> => {
      try {
        const stat = await storage.stat(
          tenant
            ? tenantRevisionsRelPath(tenant, slug, name)
            : revisionsRelPath(slug, name),
        );

        let author: string | undefined;
        let reason: string | undefined;
        try {
          const metaRaw = await storage.readFile(
            tenant
              ? tenantRevisionsRelPath(tenant, slug, `${stem}.meta.json`)
              : revisionsRelPath(slug, `${stem}.meta.json`),
          );
          const meta = JSON.parse(metaRaw) as { author?: string; reason?: string };
          if (typeof meta.author === "string") author = meta.author;
          if (typeof meta.reason === "string") reason = meta.reason;
        } catch {
          // No sidecar → no attribution.
        }

        return {
          timestamp,
          date: new Date(timestamp).toISOString(),
          slug,
          sizeBytes: stat.size,
          ...(author !== undefined && { author }),
          ...(reason !== undefined && { reason }),
        };
      } catch (err) {
        if (!isEnoent(err)) {
          logger.warn("revisions", `unexpected error stating revision file "${name}":`, err);
        }
        return null;
      }
    }),
  );

  return {
    revisions: built.filter((r): r is Revision => r !== null),
    total,
  };
}

/** A revision's attribution, without the `stat`/`sizeBytes` an activity feed never shows. */
export interface RevisionAuthor {
  timestamp: number;
  date: string;
  author?: string;
  reason?: string;
}

/**
 * Lighter-weight revision lister for activity feeds (the trail). Unlike
 * {@link listRevisions} it does NOT `stat` each revision — feeds never show
 * `sizeBytes`, and that stat was a wasted round-trip per revision. The timestamp
 * is parsed from the filename, so ranking and the `max` cap need ZERO
 * per-revision reads (just the one directory listing). It then reads a
 * `.meta.json` sidecar ONLY for revisions whose sidecar appears in that same
 * listing (for author/reason) — an unattributed revision costs no read at all.
 *
 * Why it matters: the user-profile / recent trail scans many pages, each with
 * potentially many revisions. `listRevisions` cost O(total revisions × 2 reads);
 * this costs O(pages × min(ATTRIBUTED revisions, max)) reads — the dominant cost
 * of that scan. `max` bounds per-page work because a feed only surfaces a page's
 * most RECENT edits anyway (older ones can't out-rank other pages' in the cap).
 */
export async function listRevisionAuthors(
  slug: string,
  max: number,
  tenant?: string,
): Promise<RevisionAuthor[]> {
  validateSlug(slug);
  const storage = getStorage();
  const dirPath = tenant
    ? tenantRevisionsRelPath(tenant, slug)
    : revisionsRelPath(slug);

  let entries: { name: string; isDirectory: boolean }[];
  try {
    entries = await storage.listFiles(dirPath);
  } catch (err) {
    if (!isEnoent(err)) {
      logger.warn("revisions", `unexpected error reading revision dir for "${slug}":`, err);
    }
    return [];
  }

  // One `listFiles` gives us BOTH the revisions (`<ts>.md`) and which of them
  // carry an attribution sidecar (`<ts>.meta.json`). Build the sidecar set here
  // so we read attribution ONLY where it exists — never paying an ENOENT
  // round-trip for an unattributed (legacy/human) revision. Timestamps come from
  // the filenames, so ranking + the `max` cap need no reads at all.
  const sidecars = new Set<number>();
  const mdStems: number[] = [];
  for (const entry of entries) {
    if (entry.isDirectory) continue;
    if (entry.name.endsWith(".meta.json")) {
      const ts = Number(entry.name.slice(0, -".meta.json".length));
      if (Number.isFinite(ts) && ts > 0) sidecars.add(ts);
    } else if (entry.name.endsWith(".md")) {
      const ts = Number(entry.name.slice(0, -3));
      if (Number.isFinite(ts) && ts > 0) mdStems.push(ts);
    }
  }
  const stems = mdStems.sort((a, b) => b - a).slice(0, Math.max(0, max));

  return Promise.all(
    stems.map(async (timestamp): Promise<RevisionAuthor> => {
      const base: RevisionAuthor = { timestamp, date: new Date(timestamp).toISOString() };
      // No sidecar in the listing → unattributed; a valid event, but no read.
      if (!sidecars.has(timestamp)) return base;
      try {
        const raw = await storage.readFile(
          tenant
            ? tenantRevisionsRelPath(tenant, slug, `${timestamp}.meta.json`)
            : revisionsRelPath(slug, `${timestamp}.meta.json`),
        );
        const meta = JSON.parse(raw) as { author?: string; reason?: string };
        if (typeof meta.author === "string") base.author = meta.author;
        if (typeof meta.reason === "string") base.reason = meta.reason;
      } catch (err) {
        // The sidecar was in the listing but is unreadable/corrupt — NOT expected
        // (we just saw it): surface it (matching readRevisionMeta and this file's
        // convention) rather than silently dropping the attribution.
        if (!isEnoent(err)) {
          logger.warn(
            "revisions",
            `unexpected error reading revision meta "${slug}@${timestamp}":`,
            err,
          );
        }
      }
      return base;
    }),
  );
}

/**
 * Read a specific revision's content.
 *
 * Returns `null` when the revision does not exist.
 */
export async function readRevision(
  slug: string,
  timestamp: number,
  tenant?: string,
): Promise<string | null> {
  validateSlug(slug);
  try {
    return await getStorage().readFile(
      tenant
        ? tenantRevisionsRelPath(tenant, slug, `${timestamp}.md`)
        : revisionsRelPath(slug, `${timestamp}.md`),
    );
  } catch (err) {
    if (!isEnoent(err)) {
      logger.warn("revisions", `unexpected error reading revision "${slug}@${timestamp}":`, err);
    }
    return null;
  }
}

/** Metadata from a revision's `.meta.json` sidecar file. */
export interface RevisionMeta {
  author?: string;
  reason?: string;
}

/**
 * Read the metadata sidecar for a specific revision.
 *
 * Returns the parsed `{ author?, reason? }` when the sidecar exists,
 * or `null` when there is no sidecar (legacy revisions without attribution).
 */
export async function readRevisionMeta(
  slug: string,
  timestamp: number,
  tenant?: string,
): Promise<RevisionMeta | null> {
  validateSlug(slug);
  try {
    const raw = await getStorage().readFile(
      tenant
        ? tenantRevisionsRelPath(tenant, slug, `${timestamp}.meta.json`)
        : revisionsRelPath(slug, `${timestamp}.meta.json`),
    );
    const meta = JSON.parse(raw) as Record<string, unknown>;
    const result: RevisionMeta = {};
    if (typeof meta.author === "string") result.author = meta.author;
    if (typeof meta.reason === "string") result.reason = meta.reason;
    return result;
  } catch (err) {
    if (!isEnoent(err)) {
      logger.warn("revisions", `unexpected error reading revision meta "${slug}@${timestamp}":`, err);
    }
    return null;
  }
}

/**
 * Delete all revisions for a page.
 *
 * Called when a page is permanently deleted so we don't leave orphaned
 * revision data on disk.
 */
export async function deleteRevisions(slug: string, tenant?: string): Promise<void> {
  validateSlug(slug);
  try {
    await getStorage().deleteDirectory(
      tenant
        ? tenantRevisionsRelPath(tenant, slug)
        : revisionsRelPath(slug),
    );
  } catch (err) {
    // Already gone — nothing to do.
    if (!isEnoent(err)) {
      logger.warn("revisions", `unexpected error deleting revisions for "${slug}":`, err);
    }
  }
}

// ---------------------------------------------------------------------------
// Line-level diff between two revisions
// ---------------------------------------------------------------------------

/** A single line in a structured diff output. */
export interface DiffLine {
  /** "add" = present only in B, "remove" = present only in A, "context" = unchanged. */
  type: "add" | "remove" | "context";
  /** The text content of the line (without trailing newline). */
  content: string;
}

/** Result of comparing two revisions. */
export interface DiffResult {
  slug: string;
  timestampA: number;
  timestampB: number;
  lines: DiffLine[];
}

/**
 * Compute the longest common subsequence (LCS) table using a simple
 * dynamic-programming approach. Pure JS, no native deps — runs on
 * Cloudflare Workers.
 *
 * Returns an array of `DiffLine` entries representing the line-level diff.
 */
export function computeLineDiff(textA: string, textB: string): DiffLine[] {
  const linesA = textA.split("\n");
  const linesB = textB.split("\n");
  const m = linesA.length;
  const n = linesB.length;

  // Guard against O(m×n) DoS — return a sentinel instead of computing
  // the full DP table when either input is too large.
  if (m > MAX_DIFF_LINES || n > MAX_DIFF_LINES) {
    return [
      {
        type: "context",
        content: `Diff too large to display — revisions have ${m} and ${n} lines`,
      },
    ];
  }

  // Build LCS length table (DP).
  // dp[i][j] = LCS length of linesA[0..i-1] and linesB[0..j-1].
  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(n + 1).fill(0),
  );

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (linesA[i - 1] === linesB[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
      }
    }
  }

  // Backtrack through the DP table to produce the diff.
  const result: DiffLine[] = [];
  let i = m;
  let j = n;

  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && linesA[i - 1] === linesB[j - 1]) {
      result.push({ type: "context", content: linesA[i - 1] });
      i--;
      j--;
    } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
      result.push({ type: "add", content: linesB[j - 1] });
      j--;
    } else {
      result.push({ type: "remove", content: linesA[i - 1] });
      i--;
    }
  }

  return result.reverse();
}

/**
 * Compare two revisions of a wiki page and return a structured line-level diff.
 *
 * Both timestamps must refer to existing revisions; throws if either is missing.
 */
export async function diffRevisions(
  slug: string,
  tsA: number,
  tsB: number,
  tenant?: string,
): Promise<DiffResult> {
  validateSlug(slug);

  const [contentA, contentB] = await Promise.all([
    readRevision(slug, tsA, tenant),
    readRevision(slug, tsB, tenant),
  ]);

  if (contentA === null) {
    throw new ClientInputError(`revision not found: ${tsA}`);
  }
  if (contentB === null) {
    throw new ClientInputError(`revision not found: ${tsB}`);
  }

  return {
    slug,
    timestampA: tsA,
    timestampB: tsB,
    lines: computeLineDiff(contentA, contentB),
  };
}
