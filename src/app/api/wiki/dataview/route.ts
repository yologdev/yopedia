import { NextResponse } from "next/server";
import {
  queryByFrontmatter,
  validateQuery,
  type DataviewQuery,
} from "@/lib/dataview";
import { getPrincipal } from "@/lib/auth";
import { enforceRateLimit } from "@/lib/rate-limit";
import { getErrorMessage, safeErrorMessage } from "@/lib/errors";

/**
 * POST /api/wiki/dataview
 *
 * Accepts a DataviewQuery body and returns matching wiki pages filtered and
 * sorted by frontmatter fields.
 *
 * Response: `{ results: DataviewResult[], total: number }`
 */
export async function POST(req: Request) {
  try {
    // Cost guard — dataview reads every page's frontmatter. Key by IP since
    // the endpoint is publicly accessible (no auth required).
    const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for") ?? "unknown";
    const rl = await enforceRateLimit("search", `ip:${ip}`);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Rate limit exceeded. Please wait before querying again." },
        { status: 429, headers: { "Retry-After": "60" } },
      );
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { error: "invalid JSON body" },
        { status: 400 },
      );
    }

    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "request body must be a JSON object" },
        { status: 400 },
      );
    }

    const query = body as DataviewQuery;

    // Validate the query — will throw on unknown ops, bad limits, etc.
    try {
      validateQuery(query);
    } catch (err) {
      return NextResponse.json(
        { error: getErrorMessage(err) },
        { status: 400 },
      );
    }

    const results = await queryByFrontmatter(query, await getPrincipal());

    return NextResponse.json({
      results,
      total: results.length,
    });
  } catch (err) {
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}
