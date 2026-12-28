/**
 * tests/smoke/helpers.ts: a known firewall block skips a live check; anything else still fails it.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { knownBlock, moduleRegistry } from "./smoke/helpers.js";

// What GitHub's runners get from api.eia.gov (#59), and what EIA's API itself answers to a bad key.
const BLOCKED = `<HTML><HEAD>\n<TITLE>Access Denied</TITLE>\n</HEAD><BODY>\n<H1>Access Denied</H1>\nYou don't have permission to access "http&#58;&#47;&#47;api&#45;a&#46;eia&#46;gov&#47;v2&#47;" on this server.<P>\nReference&#32;&#35;18&#46;d237cb17\n</BODY>\n</HTML>`;
const BAD_KEY = `{"error":{"code":"API_KEY_INVALID","message":"An invalid api_key was supplied."}}`;

/** The error eia_browse reports when EIA answers with this. */
async function eiaError(status: number, body: string, type: string): Promise<string> {
  vi.stubEnv("EIA_API_KEY", "smoke-helper-key");
  vi.stubGlobal("fetch", async () => new Response(body, { status, headers: { "content-type": type } }));
  const res = await (await moduleRegistry("eia")).invoke("eia_browse", {});
  if (res.ok) throw new Error("expected eia_browse to fail");
  return res.message;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("knownBlock", () => {
  it("recognizes EIA's firewall page", async () => {
    expect(knownBlock("eia", await eiaError(403, BLOCKED, "text/html"))).toMatch(/eia.*firewall.*#59/);
  });

  it("does not excuse an error from EIA's API", async () => {
    expect(knownBlock("eia", await eiaError(403, BAD_KEY, "application/json"))).toBeNull();
    expect(knownBlock("eia", await eiaError(404, `{"error":"Not found."}`, "application/json"))).toBeNull();
    expect(knownBlock("eia", await eiaError(404, "<html><head><title>404 Not Found</title></head><body>gone</body></html>", "text/html"))).toBeNull();
  });

  it("does not excuse a provider that isn't known to block GitHub", async () => {
    expect(knownBlock("noaa", await eiaError(403, BLOCKED, "text/html"))).toBeNull();
  });
});
