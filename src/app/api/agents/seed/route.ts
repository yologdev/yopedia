import { NextResponse } from "next/server";
import { seedAgent, assertCanMutateAgent, AgentOwnershipError, agentIdFor } from "@/lib/agents";
import { getPrincipal, getServicePrincipal } from "@/lib/auth";
import { ClientInputError, getErrorMessage, safeErrorMessage } from "@/lib/errors";
import { MAX_CONTENT_LENGTH, MAX_AGENT_NAME_LENGTH, MAX_AGENT_DESCRIPTION_LENGTH } from "@/lib/constants";
import { enforceRateLimit } from "@/lib/rate-limit";

const VALID_SECTION_TYPES = new Set(["identity", "learnings", "social"]);

/**
 * POST /api/agents/seed
 *
 * Seed an agent by creating wiki pages for each content section and registering
 * the agent profile. Idempotent — re-seeding an existing agent updates its
 * pages (seedAgent preserves original registration date and owner).
 *
 * The first seed claims ownership (`owner` = the principal); only that owner
 * may re-seed. Anyone signed in can seed a brand-new agent id.
 *
 * This route is exempt from the middleware write-gate and authenticates here,
 * accepting EITHER a Clerk session OR a service token (for the scheduled
 * seed-yoyo job). Both resolve to a principal whose handle becomes the owner.
 *
 * Body: { id, name, description, sections: [{ slug, title, type, content }] }
 * Returns 201 with { agent: AgentProfile } on success.
 */
export async function POST(req: Request) {
  try {
    // Clerk session (human) OR service token (automation) — never the body.
    const principal = (await getPrincipal()) ?? getServicePrincipal(req);
    if (!principal) {
      return NextResponse.json(
        { error: "Sign in or a valid service token is required to seed an agent." },
        { status: 401 },
      );
    }

    const body = await req.json();

    // --- Rate limit (cost guard — seed creates wiki pages + embeddings) ---
    const rl = await enforceRateLimit("wiki", principal.id);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Rate limit exceeded. Please wait before seeding an agent." },
        { status: 429 },
      );
    }

    // --- Validate top-level fields ---
    const { id, name, description, sections } = body ?? {};

    if (!id || typeof id !== "string") {
      return NextResponse.json(
        { error: "Missing or invalid 'id' — must be a non-empty string" },
        { status: 400 },
      );
    }
    if (!name || typeof name !== "string") {
      return NextResponse.json(
        { error: "Missing or invalid 'name' — must be a non-empty string" },
        { status: 400 },
      );
    }
    if (name.length > MAX_AGENT_NAME_LENGTH) {
      return NextResponse.json(
        { error: `Agent name too long: ${name.length.toLocaleString()} chars exceeds the ${MAX_AGENT_NAME_LENGTH.toLocaleString()} char limit.` },
        { status: 400 },
      );
    }
    if (!description || typeof description !== "string") {
      return NextResponse.json(
        { error: "Missing or invalid 'description' — must be a non-empty string" },
        { status: 400 },
      );
    }
    if (description.length > MAX_AGENT_DESCRIPTION_LENGTH) {
      return NextResponse.json(
        { error: `Agent description too long: ${description.length.toLocaleString()} chars exceeds the ${MAX_AGENT_DESCRIPTION_LENGTH.toLocaleString()} char limit.` },
        { status: 400 },
      );
    }
    if (!Array.isArray(sections) || sections.length === 0) {
      return NextResponse.json(
        { error: "Missing or empty 'sections' — must be a non-empty array" },
        { status: 400 },
      );
    }

    // --- Validate each section ---
    for (let i = 0; i < sections.length; i++) {
      const s = sections[i];
      if (!s || typeof s !== "object") {
        return NextResponse.json(
          { error: `Section at index ${i} is invalid` },
          { status: 400 },
        );
      }
      if (!s.slug || typeof s.slug !== "string") {
        return NextResponse.json(
          { error: `Section at index ${i} is missing 'slug'` },
          { status: 400 },
        );
      }
      if (!s.title || typeof s.title !== "string") {
        return NextResponse.json(
          { error: `Section at index ${i} is missing 'title'` },
          { status: 400 },
        );
      }
      if (!s.type || !VALID_SECTION_TYPES.has(s.type)) {
        return NextResponse.json(
          {
            error: `Section at index ${i} has invalid 'type' — must be one of: identity, learnings, social`,
          },
          { status: 400 },
        );
      }
      if (!s.content || typeof s.content !== "string") {
        return NextResponse.json(
          { error: `Section at index ${i} is missing 'content'` },
          { status: 400 },
        );
      }
      if (s.content.length > MAX_CONTENT_LENGTH) {
        return NextResponse.json(
          { error: `Section at index ${i} content too large: ${s.content.length.toLocaleString()} chars exceeds the ${MAX_CONTENT_LENGTH.toLocaleString()} char limit.` },
          { status: 400 },
        );
      }
    }

    // --- Ownership: only the owner may re-seed their agent ---
    // The stored agent is owner-namespaced (agentIdFor), so the body `id` is
    // just the short name; check ownership of the composite id.
    await assertCanMutateAgent(agentIdFor(principal.handle, id), principal.handle);

    // --- Call seedAgent (owner from session, never from the body) ---
    const profile = await seedAgent({
      id,
      name,
      description,
      owner: principal.handle,
      sections,
    });

    return NextResponse.json({ agent: profile }, { status: 201 });
  } catch (err) {
    if (err instanceof AgentOwnershipError) {
      return NextResponse.json({ error: err.message }, { status: 403 });
    }
    if (err instanceof ClientInputError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    const message = getErrorMessage(err);
    // Surface validation errors from the lib layer as 400s
    if (
      message.includes("Invalid agent ID") ||
      message.includes("requires a non-empty")
    ) {
      return NextResponse.json({ error: message }, { status: 400 });
    }
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 });
  }
}
