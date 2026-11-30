/**
 * openFDA search syntax uses "+" as a URL-encoded space outside quoted phrases,
 * e.g. `report_date:[20200101+TO+20231231]` or `state:"CA"+AND+NOT+state:"NY"`.
 * The shared client encodes "+" as %2B, so normSearch must turn "+" outside
 * double-quoted phrases into spaces while keeping "+" inside quoted phrases.
 */

import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
});

beforeEach(async () => {
  (await import("../src/apis/fda/sdk.js")).clearCache();
});

function stubFda() {
  const calls: URL[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string) => {
    calls.push(new URL(u));
    return new Response(JSON.stringify({ meta: { results: { total: 0 } }, results: [] }), { status: 200 });
  }));
  return calls;
}

describe("openFDA search normalization", () => {
  it("sends +TO+ ranges as spaces, not %2B", async () => {
    const calls = stubFda();
    const { searchDrugRecalls } = await import("../src/apis/fda/sdk.js");
    await searchDrugRecalls({ search: "report_date:[20200101+TO+20231231]", limit: 1 });

    expect(calls[0].searchParams.get("search")).toBe("report_date:[20200101 TO 20231231]");
    expect(calls[0].search).not.toContain("%2B");
  });

  it("handles a range combined with +AND+", async () => {
    const calls = stubFda();
    const { searchDrugRecalls } = await import("../src/apis/fda/sdk.js");
    await searchDrugRecalls({ search: 'classification:"Class I"+AND+report_date:[20200101+TO+20231231]' });

    expect(calls[0].searchParams.get("search")).toBe('classification:"Class I" AND report_date:[20200101 TO 20231231]');
  });

  it("handles +AND+NOT+ without leaving a literal + before the next term", async () => {
    const calls = stubFda();
    const { searchDrugRecalls } = await import("../src/apis/fda/sdk.js");
    await searchDrugRecalls({ search: 'state:"CA"+AND+NOT+state:"NY"' });

    expect(calls[0].searchParams.get("search")).toBe('state:"CA" AND NOT state:"NY"');
    expect(calls[0].search).not.toContain("%2B");
  });

  it("preserves + inside quoted phrases, including escaped quotes", async () => {
    const calls = stubFda();
    const { searchDrugRecalls } = await import("../src/apis/fda/sdk.js");
    await searchDrugRecalls({
      search: 'product_description:"Vitamin B12+C"+AND+recalling_firm:"A+\\"B+C\\""+OR+state:"CA"',
    });

    expect(calls[0].searchParams.get("search")).toBe(
      'product_description:"Vitamin B12+C" AND recalling_firm:"A+\\"B+C\\"" OR state:"CA"',
    );
  });
});
