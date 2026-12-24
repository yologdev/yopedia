import { NextRequest, NextResponse } from "next/server";
import { appendQuery, listQueries, markSaved } from "@/lib/query-history";
import { getPrincipal } from "@/lib/auth";
import { MAX_CONTENT_LENGTH, MAX_QUESTION_LENGTH } from "@/lib/constants";
import { safeErrorMessage } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { isQueryFormat } from "@/lib/query-format";

/**
 * GET /api/query/history?limit=20
 *
 * Returns recent query history entries, most recent first.
 */
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const limitParam = searchParams.get("limit");
    const limit = limitParam ? parseInt(limitParam, 10) : undefined;

    if (limit !== undefined && (isNaN(limit) || limit < 1)) {
      return NextResponse.json(
        { error: "limit must be a positive integer" },
        { status: 400 },
      );
    }

    // History is per-asker — anonymous callers get nothing.
    const entries = await listQueries(limit, (await getPrincipal())?.handle);
    return NextResponse.json({ entries });
  } catch (error) {
    logger.error("query", "Query history GET error", error);
    return NextResponse.json(
      { error: safeErrorMessage(error) },
      { status: 500 },
    );
  }
}

/**
 * POST /api/query/history
 *
 * Append a new query to history, or mark an existing entry as saved.
 *
 * Body for appending:
 *   { question: string, answer: string, sources: string[], format?: "prose" | "table" | "slides" | "html" }
 *
 * Body for marking saved:
 *   { action: "markSaved", id: string, slug: string }
 */
export async function POST(request: NextRequest) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "invalid JSON body" },
        { status: 400 },
      );
    }

    // Handle markSaved action
    const b = body as Record<string, unknown>;
    if (b.action === "markSaved") {
      const { id, slug } = b;
      if (!id || typeof id !== "string") {
        return NextResponse.json(
          { error: "id is required for markSaved" },
          { status: 400 },
        );
      }
      if (!slug || typeof slug !== "string") {
        return NextResponse.json(
          { error: "slug is required for markSaved" },
          { status: 400 },
        );
      }
      await markSaved(id, slug, (await getPrincipal())?.handle);
      return NextResponse.json({ success: true });
    }

    // Default: append a new query entry
    const { question, answer, sources, format } = b;
    // Persist only a format that changes how a restored answer renders. "prose"
    // is the default, so it (and anything unrecognized) is stored as absent and
    // defaults back to "prose" on restore.
    const validFormat =
      isQueryFormat(format) && format !== "prose" ? format : undefined;

    if (!question || typeof question !== "string" || !question.trim()) {
      return NextResponse.json(
        { error: "question is required and must be a non-empty string" },
        { status: 400 },
      );
    }
    if (!answer || typeof answer !== "string" || !answer.trim()) {
      return NextResponse.json(
        { error: "answer is required and must be a non-empty string" },
        { status: 400 },
      );
    }

    if (question.trim().length > MAX_QUESTION_LENGTH) {
      return NextResponse.json(
        {
          error: `Question too long: ${question.trim().length.toLocaleString()} chars exceeds the ${MAX_QUESTION_LENGTH.toLocaleString()} char limit.`,
        },
        { status: 400 },
      );
    }
    if (answer.trim().length > MAX_CONTENT_LENGTH) {
      return NextResponse.json(
        {
          error: `Answer too long: ${answer.trim().length.toLocaleString()} chars exceeds the ${MAX_CONTENT_LENGTH.toLocaleString()} char limit.`,
        },
        { status: 400 },
      );
    }

    const entry = await appendQuery({
      question: question.trim(),
      answer: answer.trim(),
      sources: Array.isArray(sources) ? sources : [],
      timestamp: new Date().toISOString(),
      owner: (await getPrincipal())?.handle,
      format: validFormat,
    });

    return NextResponse.json({ entry, success: true });
  } catch (error) {
    logger.error("query", "Query history POST error", error);
    return NextResponse.json(
      { error: safeErrorMessage(error) },
      { status: 500 },
    );
  }
}
