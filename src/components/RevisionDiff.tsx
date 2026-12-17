"use client";

import { formatRelativeTime } from "@/lib/format";
import { UserLink } from "@/components/UserLink";
import type { Revision } from "./RevisionItem";

/** A single line in a structured diff output (matches server DiffLine). */
export interface DiffLine {
  type: "add" | "remove" | "context";
  content: string;
}

interface RevisionDiffProps {
  revisionA: Revision;
  revisionB: Revision;
  lines: DiffLine[];
  onClose: () => void;
}

/** Inline metadata for one side of the comparison. */
function RevisionMeta({
  revision,
  label,
}: {
  revision: Revision;
  label: string;
}) {
  return (
    <div className="flex items-center gap-2 text-xs flex-wrap">
      <span className="font-semibold text-foreground/70 uppercase tracking-wide">
        {label}
      </span>
      {revision.author && (
        <span className="text-foreground/60">
          by{" "}
          <UserLink handle={revision.author} className="hover:underline" />
        </span>
      )}
      <span className="text-foreground/50">
        {formatRelativeTime(revision.date)}
      </span>
      <span className="text-foreground/40">
        {new Date(revision.timestamp).toLocaleString()}
      </span>
      {revision.reason && (
        <span className="italic text-foreground/40">— {revision.reason}</span>
      )}
    </div>
  );
}

/**
 * Renders a unified inline diff between two wiki revisions.
 *
 * Lines are colored by type: green for additions, red for removals,
 * neutral for context. Mobile-friendly (single-column, no side-by-side).
 */
export function RevisionDiff({
  revisionA,
  revisionB,
  lines,
  onClose,
}: RevisionDiffProps) {
  const adds = lines.filter((l) => l.type === "add").length;
  const removes = lines.filter((l) => l.type === "remove").length;

  // Detect the "too large" sentinel returned by computeLineDiff when
  // either side exceeds MAX_DIFF_LINES.
  const isTruncated =
    lines.length === 1 &&
    lines[0].type === "context" &&
    lines[0].content.startsWith("Diff too large");

  return (
    <div className="mt-4 rounded-lg border border-foreground/10 overflow-hidden">
      {/* Header: revision metadata for both sides + close button */}
      <div className="bg-foreground/[0.03] border-b border-foreground/10 px-4 py-3 space-y-1.5">
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-1 min-w-0">
            <RevisionMeta revision={revisionA} label="Older" />
            <RevisionMeta revision={revisionB} label="Newer" />
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded border border-foreground/20 px-2.5 py-1 text-xs font-medium text-foreground hover:bg-foreground/5 transition-colors"
            aria-label="Close diff view"
          >
            Close
          </button>
        </div>

        {/* Summary line */}
        <p className="text-xs text-foreground/50">
          {isTruncated ? (
            <span className="text-amber-600 dark:text-amber-400">
              {lines[0].content}
            </span>
          ) : (
            <>
              {adds > 0 && (
                <span className="text-green-600 dark:text-green-400">
                  +{adds} added
                </span>
              )}
              {adds > 0 && removes > 0 && <span> · </span>}
              {removes > 0 && (
                <span className="text-red-600 dark:text-red-400">
                  −{removes} removed
                </span>
              )}
              {adds === 0 && removes === 0 && (
                <span>No differences</span>
              )}
            </>
          )}
        </p>
      </div>

      {/* Diff lines */}
      {isTruncated ? (
        <div className="px-4 py-6 text-center text-sm text-foreground/60">
          <p className="font-medium text-amber-600 dark:text-amber-400">
            ⚠ Diff too large to display
          </p>
          <p className="mt-1">
            The revisions are too large to compare inline. You can view each
            revision individually using the history panel.
          </p>
        </div>
      ) : (
        <div className="max-h-[32rem] overflow-auto">
          <pre className="text-xs font-mono leading-relaxed">
            {lines.map((line, i) => (
              <div
                key={i}
                className={
                  line.type === "add"
                    ? "diff-line-add"
                    : line.type === "remove"
                      ? "diff-line-remove"
                      : "diff-line-context"
                }
              >
                <span className="diff-line-prefix select-none" aria-hidden="true">
                  {line.type === "add" ? "+" : line.type === "remove" ? "−" : " "}
                </span>
                {line.content}
              </div>
            ))}
          </pre>
        </div>
      )}
    </div>
  );
}
