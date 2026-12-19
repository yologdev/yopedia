"use client";

import { useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { RevisionItem } from "./RevisionItem";
import { RevisionDiff } from "./RevisionDiff";
import type { Revision } from "./RevisionItem";
import type { DiffLine } from "./RevisionDiff";

interface RevisionHistoryProps {
  slug: string;
}

/** Diff API response shape. */
interface DiffResponse {
  slug: string;
  timestampA: number;
  timestampB: number;
  lines: DiffLine[];
}

/**
 * Collapsible revision history panel rendered at the bottom of a wiki page.
 *
 * Fetches revisions on-demand when the user expands the section — keeps the
 * server component thin and avoids unnecessary API calls for pages the user
 * is just reading.
 */
export function RevisionHistory({ slug }: RevisionHistoryProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [revisions, setRevisions] = useState<Revision[] | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Viewing a specific revision
  const [viewingTimestamp, setViewingTimestamp] = useState<number | null>(null);
  const [viewContent, setViewContent] = useState<string | null>(null);
  const [viewLoading, setViewLoading] = useState(false);

  // Revert state
  const [reverting, setReverting] = useState(false);

  // Compare mode state
  const [compareMode, setCompareMode] = useState(false);
  const [compareA, setCompareA] = useState<number | null>(null); // older
  const [compareB, setCompareB] = useState<number | null>(null); // newer
  const [diffResult, setDiffResult] = useState<DiffResponse | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);

  const PAGE_SIZE = 50;

  const fetchRevisions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/wiki/${slug}/revisions?limit=${PAGE_SIZE}&offset=0`);
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `Failed to load revisions (${res.status})`);
      }
      const data = (await res.json()) as { revisions: Revision[]; total: number };
      setRevisions(data.revisions);
      setTotal(data.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  }, [slug]);

  const fetchMore = useCallback(async () => {
    if (!revisions) return;
    setLoadingMore(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/wiki/${slug}/revisions?limit=${PAGE_SIZE}&offset=${revisions.length}`,
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `Failed to load revisions (${res.status})`);
      }
      const data = (await res.json()) as { revisions: Revision[]; total: number };
      setRevisions((prev) => [...(prev ?? []), ...data.revisions]);
      setTotal(data.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setLoadingMore(false);
    }
  }, [slug, revisions]);

  function handleToggle() {
    const willOpen = !open;
    setOpen(willOpen);
    if (willOpen && revisions === null && !loading) {
      fetchRevisions();
    }
  }

  async function handleView(timestamp: number) {
    if (viewingTimestamp === timestamp) {
      // Toggle off
      setViewingTimestamp(null);
      setViewContent(null);
      return;
    }

    setViewLoading(true);
    setViewingTimestamp(timestamp);
    setViewContent(null);
    try {
      const res = await fetch(`/api/wiki/${slug}/revisions?timestamp=${timestamp}`);
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `Failed to load revision (${res.status})`);
      }
      const data = (await res.json()) as { content: string };
      setViewContent(data.content);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
      setViewingTimestamp(null);
    } finally {
      setViewLoading(false);
    }
  }

  async function handleRevert(timestamp: number) {
    const dateStr = new Date(timestamp).toLocaleString();
    if (!window.confirm(`Revert this page to the version from ${dateStr}? The current content will be saved as a revision first.`)) {
      return;
    }

    setReverting(true);
    setError(null);
    try {
      const res = await fetch(`/api/wiki/${slug}/revisions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "revert", timestamp }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `Revert failed (${res.status})`);
      }
      // Refresh the page to show the reverted content.
      router.refresh();
      // Re-fetch revisions to show the new state.
      setViewingTimestamp(null);
      setViewContent(null);
      await fetchRevisions();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setReverting(false);
    }
  }

  // --- Compare mode ---

  function handleToggleCompareMode() {
    const entering = !compareMode;
    setCompareMode(entering);
    if (!entering) {
      // Exiting compare mode — clear selection and results
      setCompareA(null);
      setCompareB(null);
      setDiffResult(null);
    }
  }

  function handleCompareSelect(timestamp: number, side: "A" | "B") {
    if (side === "A") {
      // Don't allow both sides to be the same revision
      setCompareA(timestamp === compareB ? null : timestamp);
    } else {
      setCompareB(timestamp === compareA ? null : timestamp);
    }
    // Clear previous diff result when selection changes
    setDiffResult(null);
  }

  async function handleCompare() {
    if (compareA === null || compareB === null) return;

    setDiffLoading(true);
    setError(null);
    setDiffResult(null);
    try {
      // Always pass the smaller (older) timestamp first
      const tsA = Math.min(compareA, compareB);
      const tsB = Math.max(compareA, compareB);
      const res = await fetch(
        `/api/wiki/${slug}/revisions?diff=${tsA},${tsB}`,
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `Failed to load diff (${res.status})`);
      }
      const data = (await res.json()) as DiffResponse;
      setDiffResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setDiffLoading(false);
    }
  }

  function handleCloseDiff() {
    setDiffResult(null);
  }

  /** Look up a Revision object by timestamp. */
  function findRevision(timestamp: number): Revision | undefined {
    return revisions?.find((r) => r.timestamp === timestamp);
  }

  const canCompare = compareA !== null && compareB !== null && compareA !== compareB;

  return (
    <section className="mt-10 border-t border-foreground/10 pt-6">
      <button
        type="button"
        onClick={handleToggle}
        aria-expanded={open}
        aria-controls="revision-history-panel"
        className="flex items-center gap-2 text-sm font-medium text-foreground/50 uppercase tracking-wide hover:text-foreground/70 transition-colors"
      >
        {/* Clock icon */}
        <svg
          xmlns="http://www.w3.org/2000/svg"
          className="h-4 w-4"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <circle cx="12" cy="12" r="10" />
          <polyline points="12 6 12 12 16 14" />
        </svg>
        History
        <span className="text-xs font-normal">
          {open ? "▲" : "▼"}
        </span>
      </button>

      {open && (
        <div id="revision-history-panel" className="mt-4">
          {loading && (
            <p className="text-sm text-foreground/50">Loading revisions…</p>
          )}

          {error && (
            <p className="text-sm text-red-600 dark:text-red-400">
              Error: {error}
            </p>
          )}

          {!loading && revisions !== null && revisions.length === 0 && (
            <p className="text-sm text-foreground/50">
              No previous revisions for this page.
            </p>
          )}

          {!loading && revisions !== null && revisions.length > 0 && (
            <>
              {/* Compare mode toolbar */}
              {revisions.length >= 2 && (
                <div className="flex items-center gap-3 mb-3 flex-wrap">
                  <button
                    type="button"
                    onClick={handleToggleCompareMode}
                    className={`rounded border px-3 py-1.5 text-xs font-medium transition-colors ${
                      compareMode
                        ? "border-accent/40 bg-accent-soft text-accent"
                        : "border-foreground/20 text-foreground/60 hover:bg-foreground/5"
                    }`}
                  >
                    {compareMode ? "Cancel Compare" : "Compare"}
                  </button>

                  {compareMode && (
                    <>
                      <span className="text-xs text-foreground/40">
                        Select two revisions to compare
                      </span>
                      <button
                        type="button"
                        onClick={handleCompare}
                        disabled={!canCompare || diffLoading}
                        className="rounded border border-accent/40 bg-accent px-3 py-1.5 text-xs font-medium text-on-accent hover:bg-accent-2 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                      >
                        {diffLoading ? "Loading diff…" : "Compare"}
                      </button>
                    </>
                  )}
                </div>
              )}

              {/* Diff result */}
              {diffResult && (
                <RevisionDiff
                  revisionA={
                    findRevision(diffResult.timestampA) ?? {
                      timestamp: diffResult.timestampA,
                      date: new Date(diffResult.timestampA).toISOString(),
                      slug,
                      sizeBytes: 0,
                    }
                  }
                  revisionB={
                    findRevision(diffResult.timestampB) ?? {
                      timestamp: diffResult.timestampB,
                      date: new Date(diffResult.timestampB).toISOString(),
                      slug,
                      sizeBytes: 0,
                    }
                  }
                  lines={diffResult.lines}
                  onClose={handleCloseDiff}
                />
              )}

              {/* Revision list */}
              <ul className="space-y-3">
                {revisions.map((rev) => (
                  <RevisionItem
                    key={rev.timestamp}
                    revision={rev}
                    isViewing={viewingTimestamp === rev.timestamp}
                    viewContent={viewingTimestamp === rev.timestamp ? viewContent : null}
                    viewLoading={viewLoading && viewingTimestamp === rev.timestamp}
                    reverting={reverting}
                    onView={handleView}
                    onRevert={handleRevert}
                    compareMode={compareMode}
                    compareSelected={
                      compareA === rev.timestamp
                        ? "A"
                        : compareB === rev.timestamp
                          ? "B"
                          : null
                    }
                    onCompareSelect={handleCompareSelect}
                  />
                ))}
              </ul>

              {/* Load more */}
              {revisions.length < total && (
                <div className="mt-4 text-center">
                  <button
                    type="button"
                    onClick={fetchMore}
                    disabled={loadingMore}
                    className="rounded border border-foreground/20 px-4 py-2 text-sm text-foreground/60 hover:bg-foreground/5 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    {loadingMore
                      ? "Loading…"
                      : `Load more (${revisions.length} of ${total})`}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
