# OKF (Open Knowledge Format) Export Compatibility Assessment

**Issue:** #1209
**Date:** 2026-12-27
**Status:** Research complete — recommendation: **adopt now** (OKF export mode)

---

## 1. What is OKF?

**Open Knowledge Format (OKF)** is a Google-backed open standard (v0.3, finalized
2026-11-18) for portable agent knowledge bundles. The spec defines a directory of
Markdown files with YAML frontmatter in a git-friendly structure. It standardizes
provenance, trust, freshness, lifecycle, and attestation as first-class frontmatter
families.

**Key ecosystem:**
- Spec: [`open-knowledge-format/open-knowledge-format`](https://github.com/open-knowledge-format/open-knowledge-format) (911★)
- Google's reference implementation: [`knowledge-compiler`](https://github.com/GoogleCloudPlatform/knowledge-compiler) (1,000★)
- Community: `serradura/okf` (Ruby impl + MCP server + CLI, 202★), `ekar-is/okf-skills` (Claude Code toolkit, 471★), `zosmaai/pi-llm-wiki` (OKF-native wiki, 653★)

**Relationship to yopedia:** Complementary, not competitive. OKF standardizes local
consumption of knowledge bundles; yopedia does collective accumulation, synthesis, and
maintenance. yopedia becomes the collective service that *feeds* local OKF bundles.

---

## 2. OKF v0.3 — Complete Field Inventory

Source: OKF SPEC.md §§3–10, read 2026-12-27.

### Required fields

| Field | Scope | Description |
|-------|-------|-------------|
| `type` | Every concept | A short string identifying the kind of concept. The *only* always-required field. |

### Optional core fields (§4.1)

| Field | Description |
|-------|-------------|
| `title` | Display name for humans. If absent, consumers may derive from filename. |
| `description` | One-line summary. |
| `resource` | Canonical URI of the underlying asset. |
| `tags` | YAML list of short strings for cross-cutting categories. |

### Provenance family (§5.1)

| Field | Description |
|-------|-------------|
| `sources[]` | List of source entries (block YAML, not JSON string). |
| `sources[].resource` | REQUIRED in an entry. URL or in-bundle path. |
| `sources[].id` | Stable key for per-claim attribution via footnotes. |
| `sources[].title` | Label for humans. |
| `sources[].author` | Actor convention: `producer/version` or `scheme:id`. |
| `sources[].usage_count` | Integer liveness/popularity signal. |
| `sources[].last_modified` | RFC 3339 timestamp. |
| `usage_window` | Sibling of `sources`. `{ from, to }` time range for usage counts. |

### Trust family (§5.2)

| Field | Description |
|-------|-------------|
| `generated` | `{ by, at }` mapping — who/what created the content and when. |
| `generated.by` | REQUIRED in `generated`. An actor (§7). |
| `generated.at` | Timestamp of last meaningful content change. |
| `verified[]` | List of verification events, each `{ by, at }`. |
| `verified[].by` | REQUIRED per event. An actor. |
| `verified[].at` | REQUIRED per event. Timestamp. |

### Lifecycle family (§5.4–5.5)

| Field | Description |
|-------|-------------|
| `status` | `draft \| stable \| deprecated`. Default: `stable`. |
| `superseded_by` | Path to replacement concept. Meaningful only with `status: deprecated`. |
| `stale_after` | Absolute RFC 3339 timestamp marking content as needing review. |

### Attested Computation fields (§10, type-specific)

| Field | Description |
|-------|-------------|
| `runtime` | REQUIRED for `type: Attested Computation`. |
| `parameters` | List of `{ name, type, required }`. |
| `computation` | Path to computation file. |
| `executor` | `{ resource, receipt }`. |
| `attester` | `{ resource }`. |

### Bundle metadata (§8.1, bundle-root `index.md` only)

| Field | Description |
|-------|-------------|
| `okf_version` | The OKF version string (e.g. `"0.3"`). |
| `title` | Bundle title. |
| `description` | Bundle description. |
| `license` | SPDX expression or path to license file. |

---

## 3. Field-by-Field Mapping: OKF ↔ yopedia

### 3.1 Core fields

| OKF field | yopedia equivalent | Gap | Effort |
|-----------|-------------------|-----|--------|
| `type` (REQUIRED) | `type` in frontmatter (`summary`, `entity`, `concept`, `comparison`, `agent-identity`, `html`, `slides`) | ✅ **Compatible.** yopedia already sets `type` on every page. OKF's `type` is a free string with no central registry, so yopedia's values are valid OKF types. | None |
| `title` | H1 heading in body; also in `IndexEntry.title` (derived at scan time) | ⚠️ **Gap.** OKF expects `title` in frontmatter. yopedia's title lives in the body H1 and the index, not in frontmatter. | **Small.** Mirror H1 to frontmatter `title` on export. |
| `description` | First paragraph of body; also `IndexEntry.summary` (derived at scan time) | ⚠️ **Gap.** OKF expects `description` in frontmatter. yopedia derives it at read time. | **Small.** Mirror first-paragraph summary to frontmatter `description` on export. |
| `resource` | `source_url` (legacy) or `sources[0].url` | ⚠️ **Shape gap.** OKF's `resource` is a single canonical URI of the *thing described*, not the source it was derived from. yopedia's `source_url` is the source it was ingested *from*. Semantically different: `resource` = "this page describes this asset"; `source_url` = "this page was made from this source". | **Small on export.** Map `source_url` to `resource` as a reasonable approximation, since most yopedia pages describe the thing at their source URL. Add an `x-yopedia-source-url` extension key for the original semantics. |
| `tags` | `tags` | ✅ **Compatible.** Both are YAML string arrays. | None |

### 3.2 Provenance: `sources`

| OKF field | yopedia equivalent | Gap | Effort |
|-----------|-------------------|-----|--------|
| `sources[]` (block YAML) | `sources` (JSON string in frontmatter) | ⚠️ **Format gap.** OKF uses standard YAML block/flow sequences with structured keys. yopedia stores sources as a JSON-encoded string because its frontmatter parser rejects nested YAML objects. | **Medium.** The export transform must parse the JSON string and emit proper YAML `sources` entries. This is export-only — internal storage stays JSON. |
| `sources[].resource` | `SourceEntry.url` | ⚠️ **Key name.** OKF uses `resource`; yopedia uses `url`. | **Trivial** rename on export. |
| `sources[].id` | Not present | ⚠️ **Gap.** yopedia has no stable per-source ID for footnote attribution. | **Small.** Generate a slug from the URL hostname on export (e.g. `github-com-1`). Not needed for basic conformance. |
| `sources[].title` | Not present | ⚠️ **Gap.** yopedia sources don't carry a title. | **Negligible.** Optional in OKF; omit on export. |
| `sources[].author` | `SourceEntry.triggered_by` | ⚠️ **Semantic gap.** OKF's `author` is who *created the source*; yopedia's `triggered_by` is who *triggered the ingest*. | **Small.** Map `triggered_by` to OKF actor convention (`human:<handle>` or `yopedia/<version>`) on export. Note the semantic difference in an `x-yopedia-triggered-by` extension. |
| `sources[].usage_count` | Not present | ❌ **No equivalent.** | None needed — optional. |
| `sources[].last_modified` | `SourceEntry.fetched` | ⚠️ **Semantic gap.** `fetched` is when yopedia ingested it, not when the source was last modified. | **Small.** Export `fetched` as `last_modified` with a note, or omit. |
| `usage_window` | Not present | ❌ **No equivalent.** | None needed — optional. |

### 3.3 Trust: `generated` and `verified`

| OKF field | yopedia equivalent | Gap | Effort |
|-----------|-------------------|-----|--------|
| `generated.by` | `authors[0]` + system context | ⚠️ **Shape gap.** OKF wants one `{ by, at }` mapping. yopedia has `authors[]` (a string array of handles). | **Small.** On export: `generated.by` = first author mapped to OKF actor convention. For `"system"` → `yopedia/ingest`; for user handles → `human:<handle>`. |
| `generated.at` | `updated` (ISO date) | ⚠️ **Precision gap.** yopedia stores `YYYY-MM-DD`; OKF prefers RFC 3339 date-time. OKF allows date-only but prefers date-time for `generated.at`. | **Trivial.** Append `T00:00:00Z` on export if needed. |
| `verified[]` | `contributors[]` + `valid_from` | ⚠️ **Partial overlap.** yopedia's `contributors` list who edited the page; `valid_from` records when content was last verified. OKF's `verified` is a list of explicit sign-off events with actor + timestamp. | **Medium.** On export: emit one `verified` entry with `by: human:<owner>` and `at: <valid_from>T00:00:00Z`. This is a reasonable approximation — yopedia doesn't track individual verification events. |

### 3.4 Lifecycle: `status`, `superseded_by`, `stale_after`

| OKF field | yopedia equivalent | Gap | Effort |
|-----------|-------------------|-----|--------|
| `status` | Not present (implicit: all pages are "stable") | ⚠️ **Gap.** yopedia has no explicit lifecycle status. All pages are live. The `disputed` flag is orthogonal (content accuracy, not lifecycle). | **Small.** Export as `status: stable` by default. If `supersedes` is set on another page pointing to this one, could mark as `deprecated`, but this is edge-case. |
| `superseded_by` | `supersedes` (inverted direction) | ⚠️ **Direction gap.** yopedia's `supersedes` field says "this page replaces <slug>". OKF's `superseded_by` says "this page is replaced by <path>". They point in opposite directions. | **Medium.** On export, need to invert: scan all pages for `supersedes` references, then set `superseded_by` on the target pages. |
| `stale_after` | `expiry` (ISO date `YYYY-MM-DD`) | ✅ **Semantic match.** Both mean "review this content after this date". | **Trivial.** Rename `expiry` → `stale_after` on export. Append `T00:00:00Z` for RFC 3339. |

### 3.5 Bundle metadata

| OKF field | yopedia equivalent | Gap | Effort |
|-----------|-------------------|-----|--------|
| `okf_version` | Not present | ⚠️ **Gap.** yopedia's exported `index.md` has no OKF version marker. | **Trivial.** Add `okf_version: "0.3"` to the exported `index.md` frontmatter. |
| bundle `title` | Vault name / "yopedia" | **Trivial.** Derive from scope. | Trivial. |
| bundle `description` | Not present | **Trivial.** Static description or derive from scope. | Trivial. |
| bundle `license` | Not present | ⚠️ **Policy decision.** What license applies to yopedia commons content? | Deferred — needs product decision. |

### 3.6 Fields yopedia has that OKF doesn't define

These are yopedia-specific fields. OKF's extension mechanism (§4.1) explicitly
allows producer-defined keys, recommending `x-<producer>-<name>` naming.

| yopedia field | OKF treatment |
|---------------|---------------|
| `confidence` | No equivalent. Export as `x-yopedia-confidence`. |
| `valid_from` | Consumed as part of `verified[].at` mapping. Keep as `x-yopedia-valid-from` for round-trip. |
| `owner` | No equivalent. Export as `x-yopedia-owner`. |
| `visibility` | No equivalent. Export as `x-yopedia-visibility` (private pages likely excluded from export). |
| `content_hash` | No equivalent. Export as `x-yopedia-content-hash` for dedup. |
| `disputed` | No equivalent. Export as `x-yopedia-disputed`. |
| `aliases` | No equivalent. Export as `x-yopedia-aliases`. Useful for consumers doing dedup. |
| `source_count` | No equivalent. Omit (derivable from `sources`). |
| `source_url` | Consumed as `resource` mapping. Keep as `x-yopedia-source-url` for the original semantics. |

### 3.7 Structural conventions

| Aspect | OKF | yopedia | Gap |
|--------|-----|---------|-----|
| **Frontmatter format** | Full YAML (nested objects, block arrays) | Restricted subset (scalars, inline arrays, JSON strings) | ⚠️ Export must serialize to full YAML. yopedia's internal parser stays restricted; the OKF exporter writes standard YAML. |
| **Links** | Standard Markdown `[text](target.md)`, relative from file or from bundle root with `/` | `[Title](slug.md)`, relative from wiki root | ✅ Compatible for flat bundles. Subdirectory bundles would need path adjustment. |
| **`index.md`** | Optional. Listings + bundle metadata in frontmatter. | Generated. Listings only, no frontmatter. | **Small.** Add OKF frontmatter block to exported index. |
| **`log.md`** | Optional. Reverse-chronological, no frontmatter. | Generated by `appendToLog()`. | ✅ Compatible format. |
| **Concept identification** | File has frontmatter with non-empty `type` → concept. | Every wiki page has frontmatter with `type`. | ✅ All yopedia pages are OKF concepts. |
| **Reserved filenames** | `index.md`, `log.md` | `index.md`, `log.md` | ✅ Identical. |
| **Actor convention** | `producer/version` or `scheme:id` (e.g. `human:alice`) | Bare handles (`alice`, `system`) | ⚠️ Export must map handles to OKF actor convention. |

---

## 4. Export-Side Changes Needed

### 4.1 Effort estimate: OKF export mode

An `?format=okf` query parameter on `GET /api/wiki/export` (or a new
`GET /api/wiki/export/okf` route) that transforms each page's frontmatter before
zipping. No changes to internal storage or the existing Obsidian export.

| Change | Effort | Files touched |
|--------|--------|--------------|
| **New OKF frontmatter serializer** — takes a yopedia `ParsedPage` + `IndexEntry` and emits OKF-compliant YAML (using a real YAML library for nested objects, or template strings for the small set of keys) | M | New `src/lib/okf-export.ts` |
| **Mirror `title` and `description`** into frontmatter from H1 and first paragraph | S | `okf-export.ts` |
| **Transform `sources`** from JSON string → YAML block sequence, rename `url` → `resource`, map `triggered_by` → actor convention | M | `okf-export.ts` |
| **Emit `generated` and `verified`** from `authors`, `updated`, `valid_from`, `owner` | S | `okf-export.ts` |
| **Rename `expiry` → `stale_after`**, add `T00:00:00Z` suffix | S | `okf-export.ts` |
| **Emit `status`** (default `stable`; `deprecated` + `superseded_by` from inverted `supersedes` scan) | S | `okf-export.ts` |
| **Emit `x-yopedia-*` extension keys** for yopedia-specific fields | S | `okf-export.ts` |
| **Bundle-root `index.md`** with `okf_version`, `title`, `description` in frontmatter | S | `src/app/api/wiki/export/route.ts` |
| **Standard Markdown links** (not Obsidian wikilinks) — skip the `convertToObsidianLinks` step for OKF | S | `src/app/api/wiki/export/route.ts` |
| **MCP tool** `export_okf_bundle` — optional, for agent consumers | S | `src/mcp.ts` |
| **Tests** | M | New `src/lib/__tests__/okf-export.test.ts` |

**Total estimate: ~2–3 sessions (M).** The hardest part is the `sources` transform
(JSON string → structured YAML). Everything else is straightforward key
renaming/mapping.

### 4.2 What stays unchanged

- **Internal storage format** — yopedia's frontmatter parser, JSON-encoded sources,
  and all internal APIs stay as they are. OKF is an *export* format, not a storage
  migration.
- **Obsidian export** — the existing `?format=obsidian` / default export stays
  untouched.
- **Ingest pipeline** — no changes. Importing OKF bundles is a separate, future
  feature (would need an OKF→yopedia frontmatter deserializer).

---

## 5. Conformance Analysis

**Would a yopedia OKF export be conformant with OKF v0.3?**

Per §11.1, a bundle is conformant when: (1) each frontmatter block parses as a YAML
mapping, and (2) reserved files agree with §8/§9.

After the export transform:
- ✅ Every page has `type` (the only required field)
- ✅ All frontmatter is valid YAML (the exporter emits standard YAML, not the
  restricted subset)
- ✅ `index.md` and `log.md` follow OKF conventions
- ✅ Extension keys use the `x-yopedia-*` prefix per §4.1
- ✅ Sources use the structured YAML format, not JSON strings
- ✅ Actor references follow the `scheme:id` convention
- ✅ Timestamps are RFC 3339 compliant

**Result: fully conformant.** OKF consumers (knowledge-compiler, okf CLI, any
MCP host expecting OKF) would be able to consume a yopedia export without
conversion.

---

## 6. Decision: Adopt Now

**Recommendation: Adopt now — add an OKF export mode.**

### Why adopt

1. **Low cost, high leverage.** The export transform is ~2–3 sessions of work, all
   in a new file (`okf-export.ts`) plus a route parameter. No internal storage
   changes, no migration, no risk to existing functionality.

2. **Ecosystem traction is real.** 911★ spec, Google backing, 1,000★ reference
   implementation, three independent community implementations (Ruby, Claude Code
   skills, another wiki). This is the first portable-bundle standard to gain real
   traction in the agent knowledge space.

3. **Complementary positioning.** OKF standardizes local consumption; yopedia does
   collective accumulation. An OKF export makes yopedia the collective service that
   feeds local OKF bundles — exactly the "commons that feeds vaults" model from
   `yopedia-concept.md`. Every OKF consumer becomes a potential yopedia user.

4. **Near-perfect schema overlap.** The gap analysis shows no fundamental
   incompatibilities. Every yopedia field either maps directly to an OKF field or
   fits cleanly into OKF's extension mechanism. The required field (`type`) is
   already present on every yopedia page.

5. **v0.3 is stable enough.** The spec is finalized (2026-11-18), has a clear
   versioning policy (§12), and the v0.2→v0.3 changes were small. Waiting for v1.0
   risks missing the ecosystem formation window while OKF consumers are establishing
   their tool chains.

### Why not wait

- v1.0 could change field names or add required fields, but §12 promises that
  post-1.0 minor versions won't break, and pre-1.0 changes are listed with
  consumer fallbacks. The export transform is cheap enough to update.
- The Attested Computation fields (§10) are irrelevant to yopedia today. If they
  become relevant, they're additive.

### What "adopt" means concretely

1. **File an implementation issue** for the OKF export mode (~M size).
2. **Scope:** export-only. No OKF import, no internal storage changes, no Attested
   Computation support.
3. **Surface:** `GET /api/wiki/export?format=okf` returns an OKF-conformant zip
   bundle. Optionally, an MCP tool `export_okf_bundle`.
4. **Deferred:** OKF import (reading OKF bundles into yopedia), `license` field
   (needs product decision on commons content licensing), Attested Computation
   support.

---

## Appendix: Reference — OKF v0.3 Example (from spec Appendix A)

A conformant concept looks like this:

```yaml
---
type: Metric
title: Income statement (fiscal year)
description: Headline income-statement figures for a fiscal year.
tags: [finance, income-statement]
status: stable
generated: { by: reference_agent/gemini-2.5-pro, at: "2026-06-20T22:53:05Z" }
verified: { by: "human:ahormati", at: "2026-06-25T09:00:00Z" }
stale_after: "2026-12-31T00:00:00Z"
sources:
  - id: fpa-handbook
    resource: https://wiki.acme/finance/fpa-handbook
    title: FP&A reporting handbook
---
```

A yopedia page after OKF export transform would look like:

```yaml
---
type: summary
title: Example Topic
description: A synthesized overview of example topic from multiple sources.
tags: [example, demo]
status: stable
generated: { by: "yopedia/ingest", at: "2026-12-15T00:00:00Z" }
verified: { by: "human:alice", at: "2026-12-15T00:00:00Z" }
stale_after: "2027-03-15T00:00:00Z"
sources:
  - resource: https://example.com/article
    author: "human:alice"
x-yopedia-confidence: 0.7
x-yopedia-owner: alice
x-yopedia-content-hash: "a1b2c3d4"
x-yopedia-disputed: false
x-yopedia-aliases: []
---
```
