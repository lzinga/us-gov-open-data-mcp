/**
 * Vaquill AI module: requests go to the documented endpoints with a Bearer
 * key, tools shape the responses, and nothing is requested without a key.
 * All HTTP is mocked; no network and no real key.
 */

import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { searchStatutes, getStatuteSectionBody, searchCases, getOpinion, clearCache } from "../src/apis/vaquill/sdk.js";
import { tools } from "../src/apis/vaquill/tools.js";
import meta from "../src/apis/vaquill/meta.js";

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
type Call = [string, RequestInit];
const callOf = (fn: ReturnType<typeof vi.fn>, i = 0) => fn.mock.calls[i] as unknown as Call;
const headerOf = (init: RequestInit, name: string) => new Headers(init.headers).get(name);
const tool = (name: string) => tools.find(t => t.name === name)!;
const run = async (name: string, args: Record<string, unknown>) =>
  JSON.parse(String(await tool(name).execute!(tool(name).parameters.parse(args) as never, {} as never)));

beforeEach(() => {
  clearCache();
  vi.stubEnv("VAQUILL_API_KEY", "test-key");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("vaquill sdk", () => {
  it("POSTs statute search with a Bearer header", async () => {
    const fetchFn = vi.fn(async () => json({ results: [{ actId: "a1", citation: "X § 1", sourceUrl: "https://example.test/1" }] }));
    vi.stubGlobal("fetch", fetchFn);

    const res = await searchStatutes({ query: "lease notice", limit: 3, excerptChars: 200 });

    const [url, init] = callOf(fetchFn);
    expect(url).toBe("https://api.vaquill.ai/api/v1/us/statutes/search");
    expect(init.method).toBe("POST");
    expect(headerOf(init, "Authorization")).toBe("Bearer test-key");
    expect(JSON.parse(String(init.body))).toEqual({ query: "lease notice", limit: 3, excerptChars: 200 });
    expect(res.results[0].actId).toBe("a1");
  });

  it("GETs a section body and encodes the id", async () => {
    const fetchFn = vi.fn(async () => json({ plain: "text" }));
    vi.stubGlobal("fetch", fetchFn);
    await getStatuteSectionBody("a/b 1");
    expect(callOf(fetchFn)[0]).toBe("https://api.vaquill.ai/api/v1/us/statutes/section/a%2Fb%201/body");
  });

  it("POSTs case search and GETs an opinion", async () => {
    const fetchFn = vi.fn(async () => json({ results: [] }));
    vi.stubGlobal("fetch", fetchFn);
    await searchCases({ query: "habitability", limit: 2, passages: 1 });
    await getOpinion("42");
    expect(callOf(fetchFn, 0)[0]).toBe("https://api.vaquill.ai/api/v1/us/cases/search");
    expect(JSON.parse(String(callOf(fetchFn, 0)[1].body))).toEqual({ query: "habitability", limit: 2, passages: 1 });
    expect(callOf(fetchFn, 1)[0]).toBe("https://api.vaquill.ai/api/v1/us/opinions/42");
  });

  it("sends no Authorization header when the key is unset", async () => {
    vi.stubEnv("VAQUILL_API_KEY", "");
    const fetchFn = vi.fn(async () => json({ results: [] }));
    vi.stubGlobal("fetch", fetchFn);
    await searchStatutes({ query: "no key" });
    expect(headerOf(callOf(fetchFn)[1], "Authorization")).toBeNull();
  });
});

describe("vaquill tools", () => {
  it("shapes statute hits and falls back from sourceUrl to htmlUrl", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ results: [
      { actId: "a1", citation: "C1", title: "T", sectionTitle: "S", excerpt: "E", sourceUrl: "https://example.test/s" },
      { actId: "a2", citation: "C2", htmlUrl: "https://example.test/h" },
    ] })));
    const out = await run("vaquill_search_statutes", { query: "q" });
    expect(out.dataType).toBe("list");
    expect(out.data.items[0].url).toBe("https://example.test/s");
    expect(out.data.items[1].url).toBe("https://example.test/h");
  });

  it("shapes case hits with passages", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ results: [
      { citation: "1 U.S. 1", title: "A v. B", url: "https://example.test/c", passages: [{ opinionId: "9", text: "held" }] },
    ] })));
    const out = await run("vaquill_search_cases", { query: "q" });
    expect(out.data.items[0].passages[0]).toEqual({ opinionId: "9", text: "held" });
  });

  it("returns an empty response for no hits", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ results: [] })));
    expect((await run("vaquill_search_statutes", { query: "zzz" })).dataType).toBe("empty");
  });

  it("is key-gated in metadata and uses the vaquill_ prefix", () => {
    expect(meta.auth.envVar).toBe("VAQUILL_API_KEY");
    expect("optional" in meta.auth).toBe(false);
    for (const t of tools) expect(t.name.startsWith(meta.toolPrefix)).toBe(true);
  });
});
