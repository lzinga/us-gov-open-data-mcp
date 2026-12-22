/**
 * sec_concept_across_companies checks where each frame value came from (#51).
 *
 * SEC fills a frame with each company's most recently filed value, so many
 * rows come from proxy statements (DEF 14A pay-versus-performance tables) or
 * 10-K/A amendments that carry them. Fixtures mirror real cases from SEC's
 * data for NetIncomeLoss, CY2021.
 */

import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
beforeEach(async () => (await import("../src/apis/sec/sdk.js")).clearCache());

type Fact = { start?: string; end: string; val: number; accn: string; form: string; filed: string; fy?: number | null; fp?: string | null };
const fy = (form: string, accn: string, filed: string, val: number, start = "2021-01-01", end = "2021-12-31"): Fact =>
  ({ start, end, val, accn, form, filed, fy: form.startsWith("DEF") ? null : 2021, fp: form.startsWith("DEF") ? null : "FY" });

/** One frame row per company, and each company's companyconcept facts. */
const COMPANIES: Record<number, { name: string; frame: { accn: string; val: number; start?: string; end?: string }; facts: Fact[] | object }> = {
  // Apple: the frame's value is its own 10-K.
  320193: { name: "Apple Inc.", frame: { accn: "0000320193-21-000105", val: 94_680_000_000 },
    facts: [fy("10-K", "0000320193-21-000105", "2021-10-29", 94_680_000_000)] },
  // TheRealReal: a proxy tagged -236,107 thousand as +236,107 million.
  1573221: { name: "TheRealReal, Inc.", frame: { accn: "0001573221-26-000036", val: 236_107_000_000 },
    facts: [fy("10-K", "0001573221-22-000041", "2022-02-28", -236_107_000), fy("10-K", "0001573221-23-000022", "2023-02-28", -236_107_000),
      fy("DEF 14A", "0001573221-26-000036", "2026-04-27", 236_107_000_000)] },
  // Identiv: a 10-K/A carrying the pay-versus-performance table, 1,000,000x too large.
  1036044: { name: "IDENTIV, INC.", frame: { accn: "0001193125-24-122187", val: 1_620_000_000_000 },
    facts: [fy("10-K", "0001564590-22-009897", "2022-03-14", 1_620_000), fy("10-K/A", "0001193125-24-122187", "2024-04-29", 1_620_000_000_000)] },
  // JPMorgan: the proxy rounds to $48.3B.
  19617: { name: "JPMORGAN CHASE & CO", frame: { accn: "0000019617-26-000096", val: 48_300_000_000 },
    facts: [fy("10-K", "0000019617-24-000225", "2024-02-16", 48_334_000_000), fy("DEF 14A", "0000019617-26-000096", "2026-04-07", 48_300_000_000)] },
  // A 10-K/A that restates the figure by a normal amount is the company's latest word: kept.
  1001: { name: "Restated Co", frame: { accn: "0000001001-23-000002", val: 41_000_000 },
    facts: [fy("10-K", "0000001001-22-000001", "2022-03-01", 40_000_000), fy("10-K/A", "0000001001-23-000002", "2023-01-10", 41_000_000)] },
  // Universal: a proxy that tagged a thousands table as dollars (fiscal year ending March).
  102037: { name: "UNIVERSAL CORPORATION", frame: { accn: "0001628280-26-046310", val: 86_577, start: "2021-04-01", end: "2022-03-31" },
    facts: [fy("10-K", "0000102037-22-000015", "2022-05-27", 86_577_000, "2021-04-01", "2022-03-31"),
      fy("DEF 14A", "0001628280-26-046310", "2026-07-01", 86_577, "2021-04-01", "2022-03-31")] },
};

function stubSec(companies = COMPANIES, opts: { failCik?: number; companyFacts?: Record<number, Fact[]> } = {}) {
  const urls: URL[] = [];
  vi.spyOn(console, "error").mockImplementation(() => {}); // missing-contact warning
  vi.stubGlobal("fetch", vi.fn(async (u: string) => {
    const url = new URL(u);
    urls.push(url);
    if (url.pathname.startsWith("/api/xbrl/frames/")) {
      const data = Object.entries(companies).map(([cik, c]) => ({
        accn: c.frame.accn, cik: Number(cik), entityName: c.name, loc: "US-CA",
        start: c.frame.start ?? "2021-01-01", end: c.frame.end ?? "2021-12-31", val: c.frame.val,
      }));
      return new Response(JSON.stringify({ taxonomy: "us-gaap", tag: "NetIncomeLoss", ccp: "CY2021", uom: "USD", label: "Net Income (Loss)", description: "", pts: data.length, data }), { status: 200 });
    }
    const cik = Number(/CIK(\d+)/.exec(url.pathname)![1]);
    if (cik === opts.failCik) return new Response("not found", { status: 404 });
    if (url.pathname.startsWith("/api/xbrl/companyfacts/")) {
      return new Response(JSON.stringify({ cik, entityName: companies[cik].name,
        facts: { "us-gaap": { NetIncomeLoss: { label: "Net Income", units: { USD: opts.companyFacts?.[cik] ?? [] } } } } }), { status: 200 });
    }
    const c = companies[cik];
    const unit = url.pathname.includes("EarningsPerShare") ? "USD/shares" : "USD";
    return new Response(JSON.stringify({ cik, entityName: c.name, units: { [unit]: c.facts } }), { status: 200 });
  }));
  return urls;
}

async function frames(args: Record<string, unknown>) {
  const { tools } = await import("../src/apis/sec/tools.js");
  const t = tools.find(x => x.name === "sec_concept_across_companies")!;
  const out = JSON.parse(await t.execute(t.parameters.parse({ concept: "NetIncomeLoss", period: "CY2021", ...args }), {} as never) as string);
  const rows = (out.data?.rows ?? []).map((r: unknown[]) => Object.fromEntries(out.data.columns.map((c: string, i: number) => [c, r[i]])));
  return { out, rows, byName: (name: string) => rows.find((r: { company: string }) => r.company === name) };
}

describe("sec_concept_across_companies source checks", () => {
  it("corrects proxy and amended values and re-ranks: no trillion-dollar Identiv above Apple", async () => {
    stubSec();
    const { out, rows, byName } = await frames({ limit: 6 });
    // Frame order was Identiv ($1.62T), TheRealReal (+$236B), Apple, JPMorgan, Restated Co, Universal ($86,577).
    expect(rows.map((r: { company: string }) => r.company)).toEqual(
      ["Apple Inc.", "JPMORGAN CHASE & CO", "UNIVERSAL CORPORATION", "Restated Co", "IDENTIV, INC.", "TheRealReal, Inc."]);
    expect(byName("Apple Inc.")).toMatchObject({ value: 94_680_000_000, form: "10-K", check: "filed", frameForm: null });
    expect(byName("IDENTIV, INC.")).toMatchObject({ value: 1_620_000, form: "10-K", check: "corrected", frameValue: 1_620_000_000_000, frameForm: "10-K/A" });
    expect(byName("IDENTIV, INC.").note).toMatch(/from a 10-K\/A and is a scale error; the 10-K filed 2022-03-14 \(0001564590-22-009897\) reports 1,620,000\./);
    expect(byName("JPMORGAN CHASE & CO")).toMatchObject({ value: 48_334_000_000, form: "10-K", check: "corrected", frameValue: 48_300_000_000, frameForm: "DEF 14A" });
    expect(byName("JPMORGAN CHASE & CO").note).not.toMatch(/scale/);
    expect(byName("Restated Co")).toMatchObject({ value: 41_000_000, form: "10-K/A", check: "filed" }); // a real restatement is kept
    expect(byName("Restated Co").frameValue).toBeNull();
    expect(out.summary).toMatch(/4 frame value\(s\) replaced by the company's 10-K\/10-Q value/); // TheRealReal and Universal too
    expect(out.meta).toMatchObject({ checkedRows: 6, corrected: 4, disputed: 0, unverified: 0 });
  });

  it("keeps a 10-K/10-Q value that another 10-K/10-Q puts 1,000x away, and says so", async () => {
    // Scale errors happen in original reports too, and the wrong one can be either: the frame's value is kept.
    stubSec({
      // The frame's 10-K is right; a later 10-K/A tagged the same table in thousands as dollars.
      3001: { name: "Small Bank Co", frame: { accn: "0000003001-22-000004", val: -183_000 },
        facts: [fy("10-K", "0000003001-22-000004", "2022-03-30", -183_000), fy("10-K/A", "0000003001-24-000002", "2024-01-15", -183)] },
      // The frame's 10-Q is the wrong one; nothing in SEC's data says so.
      3002: { name: "Quarterly Co", frame: { accn: "0000003002-23-000020", val: 2_528 },
        facts: [fy("10-Q", "0000003002-22-000011", "2022-05-10", 2_528_000), fy("10-Q", "0000003002-23-000020", "2023-05-09", 2_528)] },
    });
    const { out, byName } = await frames({ limit: 2 });
    expect(byName("Small Bank Co")).toMatchObject({ value: -183_000, form: "10-K", check: "disputed" });
    expect(byName("Small Bank Co").frameValue ?? null).toBeNull();
    expect(byName("Small Bank Co").note).toMatch(/^The 10-K\/A filed 2024-01-15 \(0000003001-24-000002\) reports -183 for this period, exactly 1,000x different from this 10-K's value\./);
    expect(byName("Quarterly Co")).toMatchObject({ value: 2_528, form: "10-Q", check: "disputed" });
    expect(byName("Quarterly Co").note).toMatch(/reports 2,528,000 for this period, exactly 1,000x different/);
    expect(out.summary).toMatch(/2 where the company's own reports conflict \(see check and note\)/);
    expect(out.meta).toMatchObject({ corrected: 0, disputed: 2 });
  });

  it("treats an 8-K's recast statements as the company's own report", async () => {
    stubSec({
      // Recast for a merger accounted for as if it had always happened: the 8-K is the company's latest word.
      4001: { name: "Recast Co", frame: { accn: "0000004001-23-000031", val: 52_000_000 },
        facts: [fy("10-K", "0000004001-22-000010", "2022-02-20", 50_000_000), fy("8-K", "0000004001-23-000031", "2023-06-01", 52_000_000)] },
      // A recast that matches the 10-K.
      4002: { name: "Same Co", frame: { accn: "0000004002-23-000040", val: 30_000_000 },
        facts: [fy("10-K", "0000004002-22-000012", "2022-02-25", 30_000_000), fy("8-K", "0000004002-23-000040", "2023-05-15", 30_000_000)] },
      // A recast exactly 1,000x off the 10-K: kept, but flagged.
      4003: { name: "Scaled Recast Co", frame: { accn: "0000004003-23-000050", val: 12_000 },
        facts: [fy("10-K", "0000004003-22-000014", "2022-03-01", 12_000_000), fy("8-K", "0000004003-23-000050", "2023-04-20", 12_000)] },
    });
    const { out, byName } = await frames({ limit: 3 });
    expect(byName("Recast Co")).toMatchObject({ value: 52_000_000, form: "8-K", check: "filed" });
    expect(byName("Same Co")).toMatchObject({ value: 30_000_000, form: "8-K", check: "filed" });
    expect(byName("Scaled Recast Co")).toMatchObject({ value: 12_000, form: "8-K", check: "disputed" });
    expect(out.meta).toMatchObject({ corrected: 0, disputed: 1, unverified: 0 });
  });

  it("brings a value that was too small back to its real size", async () => {
    stubSec();
    const { byName } = await frames({ order: "asc", limit: 6 });
    expect(byName("TheRealReal, Inc.")).toMatchObject({ value: -236_107_000, form: "10-K", check: "corrected", frameValue: 236_107_000_000, frameForm: "DEF 14A" });
    expect(byName("UNIVERSAL CORPORATION")).toMatchObject({ value: 86_577_000, check: "corrected", frameValue: 86_577 });
    expect(byName("UNIVERSAL CORPORATION").note).toMatch(/from a DEF 14A and is a scale error; the 10-K filed 2022-05-27 \(0000102037-22-000015\) reports 86,577,000\./);
  });

  it("checks a few rows past the limit so corrected rows leave no gap", async () => {
    const urls = stubSec();
    const { rows } = await frames({ limit: 2 });
    expect(rows.map((r: { company: string }) => r.company)).toEqual(["Apple Inc.", "JPMORGAN CHASE & CO"]);
    expect(urls.filter(u => u.pathname.includes("companyconcept"))).toHaveLength(4); // limit + min(limit, 10)
  });

  it("notes values it can't check instead of changing them", async () => {
    stubSec({
      1845337: { name: "DAY ONE BIOPHARMACEUTICALS, INC.", frame: { accn: "0001193125-26-161471", val: -72_754_000_000 },
        facts: [fy("10-K/A", "0001193125-26-161471", "2026-04-17", -72_754_000_000)] },
      2001: { name: "Missing Filing Co", frame: { accn: "0000002001-22-000009", val: 9 }, facts: [fy("10-K", "0000002001-22-000001", "2022-03-01", 9)] },
      2002: { name: "Unreachable Co", frame: { accn: "0000002002-22-000001", val: 5 }, facts: [] },
      2003: { name: "New Co", frame: { accn: "0000002003-22-000001", val: 7 }, facts: [fy("10-K", "0000002003-22-000001", "2022-03-01", 7)] },
    }, { failCik: 2002 });
    const { out, byName } = await frames({ limit: 4 });
    expect(byName("DAY ONE BIOPHARMACEUTICALS, INC.")).toMatchObject({ value: -72_754_000_000, form: "10-K/A", check: "unverified" });
    expect(byName("DAY ONE BIOPHARMACEUTICALS, INC.").note).toMatch(/Only reported in a 10-K\/A: the company's 10-K\/10-Q don't report NetIncomeLoss for this period/);
    expect(byName("Missing Filing Co")).toMatchObject({ value: 9, form: "?", check: "unverified" });
    expect(byName("Missing Filing Co").note).toMatch(/isn't among the company's reported facts/);
    expect(byName("Unreachable Co")).toMatchObject({ check: "unverified" });
    expect(byName("Unreachable Co").note).toMatch(/Couldn't read the company's filings/);
    expect(byName("New Co")).toMatchObject({ value: 7, form: "10-K", check: "filed", note: null });
    expect(out.summary).toMatch(/3 couldn't be checked/);
  });

  it("falls back to companyfacts when companyconcept sends every unit as {} (HDFC Bank)", async () => {
    const urls = stubSec({ 1144967: { name: "HDFC BANK LIMITED", frame: { accn: "0001193125-23-177990", val: 6_027_900_000, start: "2022-04-01", end: "2023-03-31" }, facts: {} } },
      { companyFacts: { 1144967: [fy("20-F", "0001193125-23-177990", "2023-07-31", 6_027_900_000, "2022-04-01", "2023-03-31")] } });
    const { rows } = await frames({ limit: 1 });
    expect(rows[0]).toMatchObject({ company: "HDFC BANK LIMITED", value: 6_027_900_000, form: "20-F", check: "filed" });
    expect(urls.map(u => u.pathname)).toContain("/api/xbrl/companyfacts/CIK0001144967.json");
  });

  it("asks companyconcept for the frame's unit, spelled the way it lists units", async () => {
    const urls = stubSec({ 320193: { name: "Apple Inc.", frame: { accn: "0000320193-21-000105", val: 5.67 },
      facts: [fy("10-K", "0000320193-21-000105", "2021-10-29", 5.67)] } });
    const { tools } = await import("../src/apis/sec/tools.js");
    const t = tools.find(x => x.name === "sec_concept_across_companies")!;
    const out = JSON.parse(await t.execute(t.parameters.parse({ concept: "EarningsPerShareBasic", period: "CY2021", unit: "USD-per-shares" }), {} as never) as string);
    expect(urls[0].pathname).toBe("/api/xbrl/frames/us-gaap/EarningsPerShareBasic/USD-per-shares/CY2021.json");
    expect(out.data.rows[0][out.data.columns.indexOf("check")]).toBe("filed"); // found under "USD/shares"
  });

  it("check_sources: false returns the frame as-is with one request", async () => {
    const urls = stubSec();
    const { out, rows } = await frames({ limit: 2, check_sources: false });
    expect(urls).toHaveLength(1);
    expect(rows[0]).toMatchObject({ company: "IDENTIV, INC.", value: 1_620_000_000_000 });
    expect(out.data.columns).not.toContain("form");
    expect(out.meta.corrected).toBeUndefined();
  });
});

describe("sec_concept_across_companies sign checks (#55)", () => {
  const y24 = ["2024-01-01", "2024-12-31"] as const;
  const y23 = ["2023-01-01", "2023-12-31"] as const;

  it("flags a 10-Q that reports the opposite sign from the company's 10-K", async () => {
    stubSec({
      // Spirit lost $2.14B in 2024; a later 10-Q left out the minus sign.
      1364885: { name: "Spirit AeroSystems Holdings, Inc.", frame: { accn: "0001364885-25-000011", val: 2_139_800_000, start: y24[0], end: y24[1] },
        facts: [fy("10-K", "0001628280-25-009088", "2025-02-28", -2_139_800_000, ...y24), fy("10-Q", "0001364885-25-000011", "2025-10-31", 2_139_800_000, ...y24)] },
    });
    const { out, rows } = await frames({ limit: 1 });
    expect(rows[0]).toMatchObject({ value: 2_139_800_000, form: "10-Q", check: "disputed" });
    expect(rows[0].frameValue ?? null).toBeNull();
    expect(rows[0].note).toMatch(/^The 10-K filed 2025-02-28 \(0001628280-25-009088\) reports -2,139,800,000 for this period, the opposite sign from this 10-Q's value\./);
    expect(out.summary).toMatch(/1 where the company's own reports conflict \(see check and note\)/);
    expect(out.meta).toMatchObject({ corrected: 0, disputed: 1 });
  });

  it("flags it when the company's later 10-Qs repeat the wrong sign", async () => {
    stubSec({
      1389002: { name: "Marin Software Incorporated", frame: { accn: "0000950170-24-125387", val: 21_917_000, start: y23[0], end: y23[1] },
        facts: [fy("10-K", "0000950170-24-019131", "2024-02-23", -21_917_000, ...y23), fy("10-K/A", "0000950170-24-027322", "2024-03-06", -21_917_000, ...y23),
          fy("10-Q", "0000950170-24-089330", "2024-08-01", 21_917_000, ...y23), fy("10-Q", "0000950170-24-125387", "2024-11-12", 21_917_000, ...y23)] },
    });
    const { rows } = await frames({ limit: 1 });
    expect(rows[0]).toMatchObject({ value: 21_917_000, check: "disputed" });
    expect(rows[0].note).toMatch(/^The 10-K\/A filed 2024-03-06 .* reports -21,917,000/);
  });

  it("flags 10-Ks that disagree on the sign, whatever the size", async () => {
    stubSec({
      814585: { name: "MBIA Inc.", frame: { accn: "0001193125-26-076834", val: 435_000_000, start: y24[0], end: y24[1] },
        facts: [fy("10-K", "0000950170-25-029081", "2025-02-27", -447_000_000, ...y24), fy("10-K", "0001193125-26-076834", "2026-02-26", 435_000_000, ...y24)] },
    });
    const { rows } = await frames({ limit: 1 });
    expect(rows[0]).toMatchObject({ value: 435_000_000, form: "10-K", check: "disputed" });
    expect(rows[0].note).toMatch(/reports -447,000,000 for this period, the opposite sign/);
  });

  it("doesn't flag a value that matches every 10-K when only a 10-Q has the sign wrong", async () => {
    stubSec({
      1983736: { name: "EVA LIVE INC.", frame: { accn: "0001493152-26-051766", val: -3_753_268, start: y24[0], end: y24[1] },
        facts: [fy("10-K", "0001641172-25-004026", "2025-04-14", -3_753_268, ...y24), fy("10-K", "0001493152-26-010305", "2026-03-16", -3_753_268, ...y24),
          fy("10-Q", "0001493152-26-035818", "2026-08-03", 3_753_268, ...y24), fy("10-Q", "0001493152-26-051766", "2026-11-13", -3_753_268, ...y24)] },
    });
    const { rows } = await frames({ limit: 1 });
    expect(rows[0]).toMatchObject({ value: -3_753_268, check: "filed" });
    expect(rows[0].note ?? null).toBeNull();
  });

  it("compares 10-Qs with each other for a quarter no 10-K reports", async () => {
    const q = ["2024-04-01", "2024-06-30"] as const;
    stubSec({
      5001: { name: "Quarter Co", frame: { accn: "0000005001-25-000020", val: 900, start: q[0], end: q[1] },
        facts: [fy("10-Q", "0000005001-24-000010", "2024-08-01", -900, ...q), fy("10-Q", "0000005001-25-000020", "2025-08-01", 900, ...q)] },
    });
    expect((await frames({ limit: 1 })).rows[0]).toMatchObject({ value: 900, check: "disputed" });
  });
});

describe("sec_company_concept", () => {
  async function concept(facts: Fact[]) {
    stubSec({ 1048268: { name: "IES HOLDINGS, INC.", frame: { accn: "x", val: 1 }, facts } });
    const { tools } = await import("../src/apis/sec/tools.js");
    const t = tools.find(x => x.name === "sec_company_concept")!;
    return JSON.parse(await t.execute(t.parameters.parse({ cik: "1048268", concept: "NetIncomeLoss" }), {} as never) as string);
  }

  it("says when two filings differ only by scale, so it isn't read as a restatement (#57)", async () => {
    const out = await concept([
      // The amendment only refiled the XBRL, which had been in thousands without saying so.
      fy("10-K", "0001193125-13-476228", "2013-12-17", -3_573, "2012-10-01", "2013-09-30"),
      fy("10-K/A", "0001193125-14-002884", "2014-01-06", -3_573_000, "2012-10-01", "2013-09-30"),
      // A real restatement: no note.
      fy("10-K", "0001193125-11-346104", "2011-12-20", -37_693_000, "2010-10-01", "2011-09-30"),
      fy("10-K/A", "0001193125-12-143671", "2012-03-30", -37_823_000, "2010-10-01", "2011-09-30"),
    ]);
    const [first, amended, original, restated] = out.record.annual;
    expect(first).toMatchObject({ value: -3_573, form: "10-K" });
    expect(first.note).toBe("The 10-K/A filed 2014-01-06 reports -3,573,000 for this period: a scale error in one of the filings, not a restatement.");
    expect(amended.note).toBe("The 10-K filed 2013-12-17 reports -3,573 for this period: a scale error in one of the filings, not a restatement.");
    expect(original).not.toHaveProperty("note");
    expect(restated).not.toHaveProperty("note");
    expect(out.summary).toContain("2 marked where filings differ only by scale or sign (see note)");
  });

  it("says when two filings differ only by sign", async () => {
    const out = await concept([
      fy("10-K", "0001628280-25-009088", "2025-02-28", -2_139_800_000, "2024-01-01", "2024-12-31"),
      fy("10-Q", "0001364885-25-000011", "2025-10-31", 2_139_800_000, "2024-01-01", "2024-12-31"),
    ]);
    expect(out.record.annual[0].note).toBe("The 10-Q filed 2025-10-31 reports 2,139,800,000 for this period: a sign error in one of the filings, not a restatement.");
    expect(out.record.quarterly[0].note).toMatch(/^The 10-K filed 2025-02-28 reports -2,139,800,000/);
  });

  it("doesn't compare different periods that end on the same day", async () => {
    const out = await concept([
      fy("10-Q", "a-1", "2025-08-01", 5_000, "2025-04-01", "2025-06-30"),
      fy("10-Q", "a-2", "2025-08-20", 5_000_000, "2025-01-01", "2025-06-30"),
    ]);
    expect(out.record.quarterly.every((r: object) => !("note" in r))).toBe(true);
    expect(out.summary).not.toContain("marked");
  });

  it("reads companyfacts when companyconcept sends every unit as {} (HDFC Bank)", async () => {
    stubSec({ 1144967: { name: "HDFC BANK LIMITED", frame: { accn: "x", val: 1 }, facts: {} } },
      { companyFacts: { 1144967: [fy("20-F", "0001193125-23-177990", "2023-07-31", 6_027_900_000, "2022-04-01", "2023-03-31")] } });
    const { tools } = await import("../src/apis/sec/tools.js");
    const t = tools.find(x => x.name === "sec_company_concept")!;
    const out = JSON.parse(await t.execute(t.parameters.parse({ cik: "1144967", concept: "NetIncomeLoss" }), {} as never) as string);
    expect(out.summary).toMatch(/HDFC BANK LIMITED .* 1 annual \+ 0 quarterly observations \[USD\]/);
  });
});
