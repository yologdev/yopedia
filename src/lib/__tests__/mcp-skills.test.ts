import { describe, it, expect, beforeEach, vi } from "vitest";

// ---------------------------------------------------------------------------
// Test the skills module directly + the HTTP dispatch for skills/list,
// skills/get, and resources/read of skill URIs.
// ---------------------------------------------------------------------------

// Mock agents/auth/rate-limit the same way mcp-route.test.ts does.
vi.mock("@/lib/agents", () => ({
  verifyAgentToken: vi.fn(),
  getAgent: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({
  getServicePrincipal: vi.fn(() => null),
}));
vi.mock("@/lib/rate-limit", () => ({
  enforceRateLimit: vi.fn(async () => ({ allowed: true, remaining: 1 })),
}));
vi.mock("@/mcp", () => ({
  handleSearchWiki: vi.fn(async () => []),
  handleReadPage: vi.fn(),
  handleListPages: vi.fn(),
  handleQueryWiki: vi.fn(),
  handleIngestUrl: vi.fn(),
  handleIngestText: vi.fn(),
  handleReingest: vi.fn(),
  handleCreatePage: vi.fn(async () => ({ slug: "x", title: "X", created: true })),
  handleSaveQueryAnswer: vi.fn(),
  handleMaintenanceScan: vi.fn(async () => ({ tasks: [] })),
}));

import { POST } from "@/app/api/mcp/route";
import {
  listSkillEntries,
  getSkillByUri,
  readSkillResource,
  _resetSkillCatalog,
} from "@/lib/skills";

function post(body: unknown): Request {
  return new Request("http://localhost/api/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

// ---------------------------------------------------------------------------
// Unit tests for the skills module
// ---------------------------------------------------------------------------
describe("skills module", () => {
  it("listSkillEntries returns at least one skill entry", async () => {
    const entries = await listSkillEntries();
    expect(entries.length).toBeGreaterThanOrEqual(1);
  });

  it("the yopedia skill has the correct name and description", async () => {
    const entries = await listSkillEntries();
    const yopedia = entries.find(
      (s) => s.frontmatter.name === "yopedia",
    );
    expect(yopedia).toBeDefined();
    expect(yopedia!.frontmatter.description).toContain("yopedia");
    expect(yopedia!.uri).toMatch(/^skill:\/\//);
  });

  it("the yopedia skill has resources including SKILL.md", async () => {
    const entries = await listSkillEntries();
    const yopedia = entries.find(
      (s) => s.frontmatter.name === "yopedia",
    );
    expect(yopedia).toBeDefined();
    expect(yopedia!.resources).not.toBe("dynamic");
    if (yopedia!.resources !== "dynamic") {
      const uris = yopedia!.resources.map((r) => r.uri);
      const skillMd = uris.find((u) => u.endsWith("SKILL.md"));
      expect(skillMd).toBeDefined();
    }
  });

  it("getSkillByUri returns the skill when given its URI", async () => {
    const entries = await listSkillEntries();
    const yopedia = entries.find(
      (s) => s.frontmatter.name === "yopedia",
    );
    expect(yopedia).toBeDefined();
    const found = await getSkillByUri(yopedia!.uri);
    expect(found).toBeDefined();
    expect(found!.frontmatter.name).toBe("yopedia");
  });

  it("getSkillByUri returns undefined for unknown URIs", async () => {
    const found = await getSkillByUri("skill://nonexistent/SKILL.md");
    expect(found).toBeUndefined();
  });

  it("readSkillResource returns SKILL.md content", async () => {
    const entries = await listSkillEntries();
    const yopedia = entries.find(
      (s) => s.frontmatter.name === "yopedia",
    );
    expect(yopedia).toBeDefined();
    if (yopedia!.resources !== "dynamic") {
      const skillMdUri = yopedia!.resources.find((r) =>
        r.uri.endsWith("SKILL.md"),
      )?.uri;
      expect(skillMdUri).toBeDefined();
      const content = await readSkillResource(skillMdUri!);
      expect(content).toBeDefined();
      expect(content!.mimeType).toBe("text/markdown");
      expect(content!.text).toContain("yopedia");
    }
  });

  it("readSkillResource returns undefined for unknown URIs", async () => {
    const content = await readSkillResource(
      "skill://nonexistent/SKILL.md",
    );
    expect(content).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// HTTP dispatch tests — skills/list, skills/get, resources/read for skills
// ---------------------------------------------------------------------------
describe("POST /api/mcp — skills extension", () => {
  it("skills/list returns skill entries with yopedia", async () => {
    const res = await POST(
      post({ jsonrpc: "2.0", id: 1, method: "skills/list" }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result).toBeDefined();
    expect(body.result.skills).toBeInstanceOf(Array);
    expect(body.result.skills.length).toBeGreaterThanOrEqual(1);

    const yopedia = body.result.skills.find(
      (s: { frontmatter: { name: string } }) =>
        s.frontmatter.name === "yopedia",
    );
    expect(yopedia).toBeDefined();
    expect(yopedia.frontmatter.description).toContain("yopedia");
    expect(yopedia.uri).toMatch(/^skill:\/\//);
    // Should have resources array with SKILL.md
    expect(Array.isArray(yopedia.resources)).toBe(true);
  });

  it("skills/list includes cache hints", async () => {
    const res = await POST(
      post({ jsonrpc: "2.0", id: 2, method: "skills/list" }),
    );
    const body = await res.json();
    expect(body.result.ttlMs).toBe(3600000);
    expect(body.result.cacheScope).toBe("public");
  });

  it("skills/get returns the yopedia skill by URI", async () => {
    // First get the URI from skills/list
    const listRes = await POST(
      post({ jsonrpc: "2.0", id: 1, method: "skills/list" }),
    );
    const listBody = await listRes.json();
    const yopediaUri = listBody.result.skills.find(
      (s: { frontmatter: { name: string } }) =>
        s.frontmatter.name === "yopedia",
    )?.uri;
    expect(yopediaUri).toBeDefined();

    // Now get it
    const res = await POST(
      post({
        jsonrpc: "2.0",
        id: 2,
        method: "skills/get",
        params: { uri: yopediaUri },
      }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.skill).toBeDefined();
    expect(body.result.skill.frontmatter.name).toBe("yopedia");
  });

  it("skills/get returns error for unknown URI", async () => {
    const res = await POST(
      post({
        jsonrpc: "2.0",
        id: 3,
        method: "skills/get",
        params: { uri: "skill://nonexistent/SKILL.md" },
      }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.error).toBeDefined();
    expect(body.error.code).toBe(-32002);
  });

  it("skills/get returns error when uri is missing", async () => {
    const res = await POST(
      post({ jsonrpc: "2.0", id: 4, method: "skills/get", params: {} }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.error).toBeDefined();
    expect(body.error.code).toBe(-32602);
  });

  it("resources/read returns skill file content for skill:// URI", async () => {
    // Get the SKILL.md URI
    const listRes = await POST(
      post({ jsonrpc: "2.0", id: 1, method: "skills/list" }),
    );
    const listBody = await listRes.json();
    const yopedia = listBody.result.skills.find(
      (s: { frontmatter: { name: string } }) =>
        s.frontmatter.name === "yopedia",
    );
    const skillMdUri =
      yopedia.resources !== "dynamic"
        ? yopedia.resources.find(
            (r: { uri: string }) => r.uri.endsWith("SKILL.md"),
          )?.uri
        : undefined;
    expect(skillMdUri).toBeDefined();

    const res = await POST(
      post({
        jsonrpc: "2.0",
        id: 5,
        method: "resources/read",
        params: { uri: skillMdUri },
      }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.contents).toBeInstanceOf(Array);
    expect(body.result.contents[0].uri).toBe(skillMdUri);
    expect(body.result.contents[0].mimeType).toBe("text/markdown");
    expect(body.result.contents[0].text).toContain("yopedia");
  });

  it("initialize advertises skills extension in capabilities", async () => {
    const res = await POST(
      post({ jsonrpc: "2.0", id: 10, method: "initialize" }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(
      body.result.capabilities.extensions[
        "io.modelcontextprotocol/skills"
      ],
    ).toBeDefined();
  });

  it("server/discover advertises skills extension in capabilities", async () => {
    const res = await POST(
      post({ jsonrpc: "2.0", id: 11, method: "server/discover" }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(
      body.result.capabilities.extensions[
        "io.modelcontextprotocol/skills"
      ],
    ).toBeDefined();
  });
});
