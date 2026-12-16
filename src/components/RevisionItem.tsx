"use client";

import { formatRelativeTime } from "@/lib/format";
import { UserLink } from "@/components/UserLink";

export interface Revision {
  timestamp: number;
  date: string;
  slug: string;
  sizeBytes: number;
  author?: string;
  reason?: string;
}

export interface RevisionItemProps {
  revision: Revision;
  isViewing: boolean;
  viewContent: string | null;
  viewLoading: boolean;
  reverting: boolean;
  onView: (timestamp: number) => void;
  onRevert: (timestamp: number) => void;
  /** Whether compare mode is active (show radio buttons). */
  compareMode?: boolean;
  /** Which side this revision is selected for ("A" = older, "B" = newer, null = neither). */
  compareSelected?: "A" | "B" | null;
  /** Called when user selects this revision for a comparison side. */
  onCompareSelect?: (timestamp: number, side: "A" | "B") => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  return `${kb.toFixed(1)} KB`;
}

export function RevisionItem({
  revision: rev,
  isViewing,
  viewContent,
  viewLoading,
  reverting,
  onView,
  onRevert,
  compareMode = false,
  compareSelected = null,
  onCompareSelect,
}: RevisionItemProps) {
  return (
    <li>
      <div className="flex items-center gap-3 flex-wrap">
        {/* Compare radio buttons — shown when compare mode is active */}
        {compareMode && onCompareSelect && (
          <div className="flex items-center gap-1.5 shrink-0">
            <label
              className="flex items-center gap-0.5 text-[10px] text-foreground/50 cursor-pointer"
              title="Select as older revision (left side)"
            >
              <input
                type="radio"
                name="diff-side-a"
                checked={compareSelected === "A"}
                onChange={() => onCompareSelect(rev.timestamp, "A")}
                className="accent-red-500 w-3.5 h-3.5"
              />
              <span className="sr-only">Older</span>
            </label>
            <label
              className="flex items-center gap-0.5 text-[10px] text-foreground/50 cursor-pointer"
              title="Select as newer revision (right side)"
            >
              <input
                type="radio"
                name="diff-side-b"
                checked={compareSelected === "B"}
                onChange={() => onCompareSelect(rev.timestamp, "B")}
                className="accent-green-500 w-3.5 h-3.5"
              />
              <span className="sr-only">Newer</span>
            </label>
          </div>
        )}

        <span className="text-sm text-foreground/70">
          {rev.author ? (
            <>
              by{" "}
              <UserLink handle={rev.author} className="hover:underline" /> ·{" "}
            </>
          ) : null}
          {formatRelativeTime(rev.date)}
        </span>
        <span className="text-xs text-foreground/40">
          {formatBytes(rev.sizeBytes)}
        </span>
        <span className="text-xs text-foreground/30">
          {new Date(rev.timestamp).toLocaleString()}
        </span>
        <div className="flex gap-2 ml-auto">
          <button
            type="button"
            onClick={() => onView(rev.timestamp)}
            disabled={viewLoading && isViewing}
            aria-label={`View revision from ${new Date(rev.timestamp).toLocaleString()}`}
            className="rounded border border-foreground/20 px-2.5 py-1 text-xs font-medium text-foreground hover:bg-foreground/5 disabled:opacity-50 transition-colors"
          >
            {isViewing && viewContent !== null
              ? "Hide"
              : viewLoading && isViewing
                ? "Loading…"
                : "View"}
          </button>
          <button
            type="button"
            onClick={() => onRevert(rev.timestamp)}
            disabled={reverting}
            aria-label={`Restore revision from ${new Date(rev.timestamp).toLocaleString()}`}
            className="rounded border border-amber-500/30 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700 hover:bg-amber-100 disabled:opacity-50 dark:border-amber-500/20 dark:bg-amber-900/20 dark:text-amber-300 dark:hover:bg-amber-900/30 transition-colors"
          >
            {reverting ? "Reverting…" : "Revert"}
          </button>
        </div>
      </div>

      {/* Edit summary / reason */}
      {rev.reason && (
        <p className="mt-1 text-xs italic text-foreground/50">
          {rev.reason}
        </p>
      )}

      {/* Inline content viewer */}
      {isViewing && viewContent !== null && (
        <div className="mt-2 max-h-96 overflow-auto rounded border border-foreground/10 bg-foreground/[0.02] p-4">
          <pre className="whitespace-pre-wrap text-xs text-foreground/80 font-mono">
            {viewContent}
          </pre>
        </div>
      )}
    </li>
  );
}
