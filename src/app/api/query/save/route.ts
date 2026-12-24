import { NextRequest, NextResponse } from "next/server";
import { saveAnswerToWiki } from "@/lib/query";
import { getPrincipal } from "@/lib/auth";
import { commonsPath, pagePath, ownerToTenant } from "@/lib/links";
import { enforceRateLimit } from "@/lib/rate-limit";
import { MAX_CONTENT_LENGTH, MAX_THREAD_TITLE_LENGTH } from "@/lib/constants";
import { safeErrorMessage } from "@/lib/errors";
import { logger } from "@/lib/logger";

/** Maximum number of source slugs allowed in a single save request. */
const MAX_SOURCES = 50;

/** Maximum character length of each source slug. */
const MAX_SOURCE_SLUG_LENGTH = 200;

export async function POST(request: NextRequest) {
  try {
    // Resolve principal once — reused for rate limiting and artifact ownership.
    const principal = await getPrincipal();

    // Cost guard — saves mutate storage + rebuild indexes.
    if (principal) {
      const rl = await enforceRateLimit("wiki", principal.id);
      if (!rl.allowed) {
        return NextResponse.json(
          { error: "Rate limit exceeded. Please wait before saving again." },
          { status: 429 },
        );
      }
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "invalid JSON body" },
        { status: 400 },
      );
    }

    const { title, content, sources, format } = body as Record<string, unknown>;

    if (!title || typeof title !== "string" || title.trim().length === 0) {
      return NextResponse.json(
        { error: "title is required and must be a non-empty string" },
        { status: 400 },
      );
    }

    if (title.length > MAX_THREAD_TITLE_LENGTH) {
      return NextResponse.json(
        {
          error: `Title too long: ${title.length.toLocaleString()} chars exceeds the ${MAX_THREAD_TITLE_LENGTH} char limit.`,
        },
        { status: 400 },
      );
    }

    if (
      !content ||
      typeof content !== "string" ||
      content.trim().length === 0
    ) {
      return NextResponse.json(
        { error: "content is required and must be a non-empty string" },
        { status: 400 },
      );
    }

    // Content-length guard — reject before any processing or storage I/O.
    if (content.length > MAX_CONTENT_LENGTH) {
      return NextResponse.json(
        {
          error: `Content too large: ${content.length.toLocaleString()} chars exceeds the ${MAX_CONTENT_LENGTH.toLocaleString()} char limit. Please shorten the content.`,
        },
        { status: 400 },
      );
    }

    // Validate sources if provided — must be an array of strings
    let validatedSources: string[] | undefined;
    if (sources !== undefined) {
      if (
        Array.isArray(sources) &&
        sources.every((s: unknown) => typeof s === "string")
      ) {
        validatedSources = sources as string[];
      } else {
        return NextResponse.json(
          { error: "sources must be an array of strings (wiki page slugs)" },
          { status: 400 },
        );
      }

      if (validatedSources.length > MAX_SOURCES) {
        return NextResponse.json(
          {
            error: `Too many sources: ${validatedSources.length} exceeds the limit of ${MAX_SOURCES}.`,
          },
          { status: 400 },
        );
      }

      const oversizedSlug = validatedSources.find(
        (s) => s.length > MAX_SOURCE_SLUG_LENGTH,
      );
      if (oversizedSlug) {
        return NextResponse.json(
          {
            error: `Source slug too long: ${oversizedSlug.length} chars exceeds the ${MAX_SOURCE_SLUG_LENGTH} char limit.`,
          },
          { status: 400 },
        );
      }
    }

    // HTML and slides answers are saved as personal, owned artifacts (a sandboxed
    // iframe / a slide deck) attributed to the asker. Writes are middleware-gated
    // to a signed-in user; if the principal can't be resolved here (a transient
    // auth failure) we must NOT silently write a mis-attributed system-owned page
    // — surface it. Prose/table save as markdown (unchanged, system-owned commons).
    const isArtifact = format === "html" || format === "slides";
    let owner: string | undefined;
    if (isArtifact) {
      if (!principal) {
        logger.error("query", "Artifact save: could not resolve principal despite write-gate");
        return NextResponse.json(
          { error: "Could not resolve your account — sign in again and retry." },
          { status: 401 },
        );
      }
      owner = principal.handle;
    }

    const contentType =
      format === "html" ? "html" : format === "slides" ? "slides" : "markdown";

    const result = await saveAnswerToWiki(
      title.trim(),
      content.trim(),
      undefined,
      validatedSources,
      contentType,
      owner,
      owner,  // author — same as owner for web saves
    );

    // Return the CANONICAL url so the client links correctly. An owned artifact
    // (html/slides) lives at `/u/<tenant>/<slug>` and 404s at the commons
    // `/wiki/<slug>`. A markdown save is a public commons page.
    const url =
      isArtifact && owner
        ? pagePath(ownerToTenant(owner), result.slug)
        : commonsPath(result.slug);

    return NextResponse.json({ slug: result.slug, url, success: true });
  } catch (error) {
    logger.error("query", "Save answer error", error);
    return NextResponse.json(
      {
        error: safeErrorMessage(error),
      },
      { status: 500 },
    );
  }
}
