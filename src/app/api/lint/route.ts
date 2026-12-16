import { NextRequest, NextResponse } from "next/server";
import { lint, ALL_CHECK_TYPES } from "@/lib/lint";
import { safeErrorMessage } from "@/lib/errors";
import { getPrincipal } from "@/lib/auth";
import { isOwnerHandle } from "@/lib/owner";
import { enforceRateLimit } from "@/lib/rate-limit";
import type { LintOptions, LintIssue } from "@/lib/types";
import { logger } from "@/lib/logger";

const VALID_CHECK_TYPES = new Set<string>(ALL_CHECK_TYPES);
const VALID_SEVERITIES = new Set(["error", "warning", "info"]);

export async function POST(req: NextRequest) {
  try {
    // Lint is an owner-only admin tool.
    const principal = await getPrincipal();
    if (!principal || !isOwnerHandle(principal.handle)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    // Cost guard — lint triggers LLM calls (same budget as reconcile).
    const rl = await enforceRateLimit("reconcile", principal.id);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Rate limit exceeded. Please wait before running more lint checks." },
        { status: 429 },
      );
    }

    let options: LintOptions | undefined;

    // Parse optional body (empty body is fine — runs all checks)
    try {
      const body = await req.json();
      if (body && typeof body === "object") {
        const parsed: LintOptions = {};

        if (Array.isArray(body.checks)) {
          const invalid = body.checks.filter(
            (c: unknown) => typeof c !== "string" || !VALID_CHECK_TYPES.has(c),
          );
          if (invalid.length > 0) {
            return NextResponse.json(
              { error: `Invalid check type(s): ${invalid.join(", ")}. Valid types: ${ALL_CHECK_TYPES.join(", ")}` },
              { status: 400 },
            );
          }
          parsed.checks = body.checks as LintIssue["type"][];
        }

        if (body.minSeverity !== undefined) {
          if (typeof body.minSeverity !== "string" || !VALID_SEVERITIES.has(body.minSeverity)) {
            return NextResponse.json(
              { error: `Invalid minSeverity: "${body.minSeverity}". Valid values: error, warning, info` },
              { status: 400 },
            );
          }
          parsed.minSeverity = body.minSeverity as LintOptions["minSeverity"];
        }

        if (parsed.checks || parsed.minSeverity) {
          options = parsed;
        }
      }
    } catch {
      // No body or invalid JSON — that's fine, run with defaults
    }

    const result = await lint(options);
    return NextResponse.json(result);
  } catch (error) {
    logger.error("lint", "Lint error", error);
    return NextResponse.json(
      {
        error: safeErrorMessage(error),
      },
      { status: 500 },
    );
  }
}
