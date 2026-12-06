import { listVaults } from "@/lib/vault";
import { baseAgentId, listAgents } from "@/lib/agents";
import { getPrincipal } from "@/lib/auth";
import { searchCommons, BROWSE_PAGE_SIZE } from "@/lib/browse";
import { BrowseClient } from "@/components/BrowseClient";

export default async function WikiIndex({
  searchParams,
}: {
  searchParams: Promise<{
    scope?: string;
    tag?: string | string[];
    q?: string | string[];
    sort?: string | string[];
    page?: string | string[];
  }>;
}) {
  const {
    scope: scopeParam,
    tag: tagRaw,
    q: qRaw,
    sort: sortRaw,
    page: pageRaw,
  } = await searchParams;
  // A repeated `?tag=a&tag=b` arrives as string[] at runtime despite the type —
  // take the first so the filter never compares against an array.
  const tagParam = Array.isArray(tagRaw) ? tagRaw[0] : tagRaw;
  const qParam = (Array.isArray(qRaw) ? qRaw[0] : qRaw) ?? "";
  const sortParam = (Array.isArray(sortRaw) ? sortRaw[0] : sortRaw) ?? "recent";
  const validSorts = ["recent", "confidence", "sources"] as const;
  const effectiveSort = validSorts.includes(sortParam as (typeof validSorts)[number])
    ? (sortParam as "recent" | "confidence" | "sources")
    : "recent";
  const pageNum = Math.max(1, parseInt((Array.isArray(pageRaw) ? pageRaw[0] : pageRaw) ?? "1", 10) || 1);

  const principal = await getPrincipal();
  const myHandle = principal?.handle ?? null;

  // Default scope = the public commons ("Public") for everyone — a soft VIEW
  // filter over public content, not access control. A `vault:<id>` scope is a
  // curated reference lens (public vaults only resolve via scope).
  const effectiveScope = scopeParam ?? "all";

  // The signed-in user's own vaults drive the lens pills (and the per-row Remove
  // when viewing one of their own vaults).
  const myVaults = myHandle ? await listVaults(myHandle) : [];

  // Server-rendered initial page — honours all URL params so SSR matches the
  // bookmarked / shared URL state. The client takes over from here, re-fetching
  // `/api/wiki/browse` on every search / sort / tag / page change.
  const initial = await searchCommons(qParam || null, {
    scope: effectiveScope,
    tag: tagParam ?? null,
    sort: effectiveSort,
    page: pageNum,
    pageSize: BROWSE_PAGE_SIZE,
    principal,
  });

  // The rail's tender block: yoyo (the canonical root agent) plus how many
  // other agents tend the commons, and when anything was last touched. The
  // initial page is sorted by recency, so its first row carries the scope's
  // most recent `updated` — an honest "last sweep" signal without a separate
  // maintenance log.
  const agents = await listAgents();
  const rootId = baseAgentId();
  const tenderAgents = agents.filter((a) => a.id !== rootId).length;
  const lastTended = initial.results[0]?.updated ?? null;

  return (
    <BrowseClient
      myHandle={myHandle}
      activeScope={effectiveScope}
      myVaults={myVaults.map((v) => ({
        id: v.id,
        name: v.name,
        visibility: v.visibility,
      }))}
      initialResults={initial.results}
      initialTotal={initial.total}
      initialTags={initial.tags}
      initialDiscussionStats={initial.discussionStats}
      pageSize={BROWSE_PAGE_SIZE}
      initialTag={tagParam ?? null}
      initialQ={qParam}
      initialSort={effectiveSort}
      initialPage={pageNum}
      tenderAgents={tenderAgents}
      lastTended={lastTended}
    />
  );
}
