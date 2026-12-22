import { NextResponse, type NextRequest } from "next/server";
import { buildWikiGraph } from "@/lib/graph-build";
import { getPrincipal } from "@/lib/auth";
import { enforceRateLimit } from "@/lib/rate-limit";
import { safeErrorMessage } from "@/lib/errors";
import { logger } from "@/lib/logger";

export async function GET(req: NextRequest) {
  try {
    // Cost guard — graph reads every page's body + frontmatter. Key by IP
    // since the endpoint is publicly accessible (no auth required).
    const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for") ?? "unknown";
    const rl = await enforceRateLimit("search", `ip:${ip}`);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Rate limit exceeded. Please wait before requesting the graph again." },
        { status: 429, headers: { "Retry-After": "60" } },
      );
    }

    // Unscoped → the public commons graph. Scoped (`?scope=mine|owner:<h>`) →
    // that silo's readable pages (incl. the viewer's own private pages). Unlike
    // query, an empty "mine" shows an empty graph (your silo), not the commons.
    const scopeParam =
      new URL(req.url).searchParams.get("scope") || undefined;
    const principal = await getPrincipal();

    const { nodes, edges } = await buildWikiGraph(
      scopeParam ?? null,
      principal,
    );

    return NextResponse.json({ nodes, edges });
  } catch (error) {
    logger.error("wiki", "Graph API error", error);
    return NextResponse.json(
      {
        error: safeErrorMessage(error),
      },
      { status: 500 },
    );
  }
}
