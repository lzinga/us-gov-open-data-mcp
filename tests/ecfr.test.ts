/**
 * eCFR: citations, XML-to-text conversion, and how the tools use the API.
 * XML samples are excerpts of real responses.
 */

import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { ecfrXmlToText } from "../src/apis/ecfr/text.js";
import { clearCache, ecfrUrl, getVersions, parseCitation } from "../src/apis/ecfr/sdk.js";
import { tools } from "../src/apis/ecfr/tools.js";

describe("parseCitation", () => {
  it.each([
    ["14 CFR 107.51", { title: 14, section: "107.51" }],
    ["29 C.F.R. § 1910.134(c)(1)", { title: 29, section: "1910.134(c)(1)" }],
    ["26 CFR 1.401(k)-1", { title: 26, section: "1.401(k)-1" }],
    ["40 CFR Part 60", { title: 40, part: "60" }],
    ["40 cfr part 60, subpart kkkk", { title: 40, part: "60", subpart: "KKKK" }],
    ["40 CFR 60", { title: 40, part: "60" }],
    ["17 CFR 240.10b-5", { title: 17, section: "240.10b-5" }],
    ["41 CFR 60-1.4", { title: 41, section: "60-1.4" }],
  ])("reads %s", (text, expected) => {
    expect(parseCitation(text)).toEqual(expected);
  });

  it.each(["", "banana", "107.51", "42 USC 1395", "51 CFR 1.1", "14 CFR"])("rejects %j", text => {
    expect(parseCitation(text)).toBeNull();
  });
});

describe("ecfrUrl", () => {
  it("links to the current text or to a date", () => {
    expect(ecfrUrl({ title: 14, section: "107.51" })).toBe("https://www.ecfr.gov/current/title-14/section-107.51");
    expect(ecfrUrl({ title: 40, part: "60", subpart: "KKKK" }, "2020-01-02")).toBe("https://www.ecfr.gov/on/2020-01-02/title-40/part-60/subpart-KKKK");
  });
});

describe("ecfrXmlToText", () => {
  it("separates headings and paragraphs, and decodes entities once", () => {
    expect(ecfrXmlToText('<?xml version="1.0"?>\n<DIV8 N="1.1" TYPE="SECTION" hierarchy_metadata="{&quot;a&quot;:1}">\n<HEAD>&#xA7; 1.1 R&amp;D.</HEAD>\n<P>(a) <I>General.</I> Fewer than\n500 &lt;people&gt;.</P>\n<P>(b) Next.</P>\n</DIV8>'))
      .toBe("## § 1.1 R&D.\n\n(a) General. Fewer than 500 <people>.\n\n(b) Next.");
  });

  it("keeps exponents, subscripts and fractions distinct from the digits next to them", () => {
    expect(ecfrXmlToText('<P>0.071 m\n<SU>2</SU> (113 in.\n<SU>2</SU>), 1 × 10<sup>−6</sup>, k = yr<E T="51">−1</E>, D<E T="52">t</E>, H<sub>2</sub> O</P>'))
      .toBe("0.071 m^2 (113 in.^2), 1 × 10^−6, k = yr^−1, D_t, H_2 O");
    expect(ecfrXmlToText("<P>age 59\n<FR>1/2</FR>; or (\n<FR>3/16</FR> and\n<FR>3/8</FR> inch)</P>")).toBe("age 59 1/2; or (3/16 and 3/8 inch)");
    expect(ecfrXmlToText("<P>(Δp)<sup>1</sup>⁄<sub>2</sub></P>")).toBe("(Δp) 1/2");
  });

  it("writes tables as rows, repeating spanning headers and row spans, with footnotes below", () => {
    const xml = `<DIV class="gpotbl_div"><TABLE><CAPTION><P class="title">Table 1—Limits</P><P>[mg/l]</P></CAPTION>
<THEAD><TR><TH rowspan="2">Source</TH><TH colspan="2">Limit</TH></TR><TR><TH>1-hr</TH><TH>8-hr</TH></TR></THEAD>
<TBODY><TR><TD rowspan="2">Boiler</TD><TD>5<sup>1</sup></TD><TD>7</TD></TR><TR><TD>6</TD><TD>8</TD></TR><TR><TD>A|B</TD><TD></TD><TD>9</TD></TR></TBODY>
<TFOOT><TR><TD colspan="3"><sup>1</sup> New units only.</TD></TR></TFOOT></TABLE></DIV>`;
    expect(ecfrXmlToText(xml)).toBe([
      "Table 1—Limits [mg/l]",
      "",
      "| Source | Limit | Limit |",
      "| Source | 1-hr | 8-hr |",
      "| --- | --- | --- |",
      "| Boiler | 5^1 | 7 |",
      "| Boiler | 6 | 8 |",
      "| A\\|B |  | 9 |",
      "",
      "^1 New units only.",
    ].join("\n"));
  });

  it("escapes backslashes as well as pipes, so a cell can't break its row", () => {
    expect(ecfrXmlToText("<TABLE><THEAD><TR><TH>A\\|B</TH><TH>C</TH></TR></THEAD><TBODY><TR><TD>x\\</TD><TD>y</TD></TR></TBODY></TABLE>"))
      .toBe("| A\\\\\\|B | C |\n| --- | --- |\n| x\\\\ | y |");
  });

  it("marks formulas, which are published only as images", () => {
    expect(ecfrXmlToText('<DIV8><P>Calculate T:</P><MATH BORDER="NODRAW"><img src="/graphics/er17oc00.045.gif"></img></MATH></DIV8>'))
      .toBe("Calculate T:\n\n[formula image: https://www.ecfr.gov/graphics/er17oc00.045.gif]");
  });

  it("runs labels such as Note: and Source: into their text", () => {
    expect(ecfrXmlToText("<DIV5><AUTH>\n<HED>Authority:</HED><PSPACE>49 U.S.C. 106(f).\n</PSPACE></AUTH>\n<NOTE>\n<HED>Note:</HED>\n<P>See part 11.</P></NOTE></DIV5>"))
      .toBe("Authority: 49 U.S.C. 106(f).\n\nNote: See part 11.");
  });
});

// ─── Tools ───────────────────────────────────────────────────────────

const TITLES = {
  titles: [
    { number: 14, name: "Aeronautics and Space", latest_amended_on: "2026-12-11", latest_issue_date: "2026-12-11", up_to_date_as_of: "2026-12-18", reserved: false },
    { number: 26, name: "Internal Revenue", latest_amended_on: "2026-12-10", latest_issue_date: "2026-12-10", up_to_date_as_of: "2026-12-17", reserved: false },
    { number: 35, name: "Panama Canal", latest_amended_on: null, latest_issue_date: null, up_to_date_as_of: null, reserved: true },
  ],
};
const AGENCIES = {
  agencies: [{
    name: "Department of Transportation", short_name: "DOT", slug: "transportation-department", cfr_references: [{ title: 49, subtitle: "A" }],
    children: [
      { name: "Federal Aviation Administration", short_name: "FAA", slug: "federal-aviation-administration", cfr_references: [{ title: 14, chapter: "I" }] },
      { name: "Office of Secretary (Aviation Proceedings)", short_name: null, slug: "office-of-secretary-(aviation-proceedings)", cfr_references: [{ title: 14, chapter: "II" }] },
    ],
  }],
};

/** Stub the API. `routes` maps a path prefix to a body, or to a function of the URL; undefined is a 404. */
function stubApi(routes: Record<string, unknown>) {
  const urls: URL[] = [];
  const all: Record<string, unknown> = { "/versioner/v1/titles.json": TITLES, "/admin/v1/agencies.json": AGENCIES, ...routes };
  vi.stubGlobal("fetch", vi.fn(async (u: string) => {
    const url = new URL(u);
    urls.push(url);
    const key = Object.keys(all).find(k => url.pathname.startsWith(`/api${k}`));
    const route = key && all[key];
    const body = typeof route === "function" ? route(url) : route;
    if (body === undefined) return new Response('{"error":"No matching content found."}', { status: 404 });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status: 200 });
  }));
  return urls;
}

async function call(name: string, args: Record<string, unknown>) {
  const t = tools.find(x => x.name === name)!;
  return JSON.parse(await t.execute(t.parameters.parse(args), {} as never) as string);
}

beforeEach(() => clearCache());
afterEach(() => vi.unstubAllGlobals());

const SECTION = '<DIV8 N="107.51" TYPE="SECTION"><HEAD>§ 107.51 Limits.</HEAD><P>(a) 87 knots.</P><P>(b) 400 feet.</P></DIV8>';
const FULL = "/versioner/v1/full/";

describe("ecfr_section", () => {
  it("reads the text at the title's own latest date", async () => {
    const urls = stubApi({ [FULL]: SECTION });
    const out = await call("ecfr_section", { citation: "14 CFR 107.51" });
    expect(urls.at(-1)!.pathname).toBe("/api/versioner/v1/full/2026-12-18/title-14.xml");
    expect(urls.at(-1)!.searchParams.get("section")).toBe("107.51");
    expect(out.summary).toBe("14 CFR 107.51, in force as of 2026-12-18");
    expect(out.record.text).toBe("## § 107.51 Limits.\n\n(a) 87 knots.\n\n(b) 400 feet.");
    expect(out.record).not.toHaveProperty("nextOffset");
  });

  it("reads a past date, and treats a date past the latest text as current", async () => {
    const urls = stubApi({ [FULL]: SECTION });
    const past = await call("ecfr_section", { title: 14, section: "107.51", date: "2020-01-02" });
    expect(urls.at(-1)!.pathname).toContain("/full/2020-01-02/");
    expect(past.summary).toBe("14 CFR 107.51, as it was on 2020-01-02");
    expect(past.record.url).toBe("https://www.ecfr.gov/on/2020-01-02/title-14/section-107.51");
    await call("ecfr_section", { title: 14, section: "107.51", date: "2026-12-22" });
    expect(urls.at(-1)!.pathname).toContain("/full/2026-12-18/");
  });

  it("reads the section when the citation names a paragraph, and says so", async () => {
    stubApi({ [FULL]: (u: URL) => (u.searchParams.get("section") === "1.401(k)-1" ? SECTION : undefined) });
    const out = await call("ecfr_section", { citation: "26 CFR 1.401(k)-1(a)(3)" });
    expect(out.record.citation).toBe("26 CFR 1.401(k)-1");
    expect(out.record.note).toContain("26 CFR 1.401(k)-1(a)(3) is a paragraph of this section");
  });

  it("returns long text in pieces that join back into the whole", async () => {
    const paragraphs = Array.from({ length: 60 }, (_, i) => `(${i}) ${"word ".repeat(20).trim()}.`);
    stubApi({ [FULL]: `<DIV8><HEAD>H</HEAD>${paragraphs.map(p => `<P>${p}</P>`).join("")}</DIV8>` });
    const pieces: string[] = [];
    let offset: number | undefined = 0;
    while (offset !== undefined) {
      const out = await call("ecfr_section", { title: 14, part: "107", max_length: 1000, offset });
      expect(out.record.text.length).toBeLessThanOrEqual(1000);
      pieces.push(out.record.text);
      offset = out.record.nextOffset;
    }
    expect(pieces.length).toBeGreaterThan(5);
    expect(pieces.join("\n\n")).toBe(["## H", ...paragraphs].join("\n\n"));
  });

  it("explains what's missing instead of asking for a whole title", async () => {
    const urls = stubApi({ [FULL]: SECTION });
    expect((await call("ecfr_section", { title: 14 })).summary).toContain("too large to read at once");
    expect((await call("ecfr_section", { citation: "banana" })).summary).toContain("Couldn't read \"banana\"");
    expect((await call("ecfr_section", {})).summary).toContain("Give a citation");
    expect(urls).toHaveLength(0);
  });

  it("reports a section that doesn't exist, and a reserved title", async () => {
    stubApi({});
    expect(await call("ecfr_section", { citation: "14 CFR 107.999" })).toMatchObject({ dataType: "empty", summary: expect.stringContaining("14 CFR 107.999 wasn't found") });
    await expect(call("ecfr_section", { title: 35, part: "1" })).rejects.toThrow("title 35 is reserved");
  });

  it("doesn't report an outage as a missing section", async () => {
    stubApi({});
    vi.stubGlobal("fetch", vi.fn(async (u: string) => (u.includes("titles.json") ? new Response(JSON.stringify(TITLES)) : new Response("nope", { status: 400 }))));
    await expect(call("ecfr_section", { citation: "14 CFR 107.51" })).rejects.toThrow("HTTP 400");
  });
});

describe("ecfr_search", () => {
  const hit = {
    starts_on: "2021-04-21", ends_on: null, type: "Section",
    hierarchy: { title: "14", chapter: "I", part: "107", subpart: "B", section: "107.51", appendix: null },
    headings: { title: "Aeronautics and Space", chapter: "Federal Aviation Administration", part: "Small <strong>Unmanned</strong> Aircraft Systems", section: "Operating limits for <strong>unmanned</strong> aircraft." },
    full_text_excerpt: "The <strong>altitude</strong> of the small…",
  };

  it("searches only the text in force unless a date is given", async () => {
    const urls = stubApi({ "/search/v1/results": { results: [hit], meta: { total_count: 1, total_pages: 1, current_page: 1 } } });
    const out = await call("ecfr_search", { query: "unmanned altitude", title: 14 });
    expect(urls[0].searchParams.get("date")).toBe("current");
    expect(urls[0].searchParams.get("hierarchy[title]")).toBe("14");
    expect(out.data.items[0]).toMatchObject({
      citation: "14 CFR 107.51", heading: "Operating limits for unmanned aircraft.", part: "Part 107: Small Unmanned Aircraft Systems",
      excerpt: "The altitude of the small…", startsOn: "2021-04-21", url: "https://www.ecfr.gov/current/title-14/section-107.51",
    });
    await call("ecfr_search", { query: "unmanned altitude", date: "2020-01-02" });
    expect(urls.at(-1)!.searchParams.get("date")).toBe("2020-01-02");
  });

  it("turns an agency acronym into eCFR's slug, and asks when a name is ambiguous or unknown", async () => {
    const urls = stubApi({ "/search/v1/results": { results: [hit], meta: { total_count: 1 } } });
    await call("ecfr_search", { query: "x", agency: "faa" });
    expect(urls.at(-1)!.searchParams.get("agency_slugs[]")).toBe("federal-aviation-administration");
    const before = urls.length;
    expect((await call("ecfr_search", { query: "x", agency: "aviation" })).summary).toMatch(/matches 2 agencies: .*federal-aviation-administration/);
    expect((await call("ecfr_search", { query: "x", agency: "NOPE" })).summary).toContain('No agency matches "NOPE"');
    expect(urls.slice(before).filter(u => u.pathname.includes("/search/"))).toHaveLength(0);
  });

  it("suggests formal wording when nothing matches", async () => {
    stubApi({ "/search/v1/results": { results: [], meta: { total_count: 0 } } });
    expect((await call("ecfr_search", { query: "drone" })).summary).toContain("formal wording");
  });
});

describe("ecfr_structure", () => {
  const node = (type: string, identifier: string, label: string, children: unknown[] = [], extra = {}) =>
    ({ type, identifier, label, label_level: ` ${type[0].toUpperCase()}${type.slice(1)} ${identifier}`, reserved: false, size: 2048, children, ...extra });
  const root = node("title", "14", "Title 14—Aeronautics and Space", [node("chapter", "I", " Chapter I—FAA", [
    node("part", "107", "Part 107—Small Unmanned Aircraft Systems", [
      node("subpart", "A", "Subpart A—General", [node("section", "107.1", "§ 107.1 Applicability."), node("section", "107.5", "§ 107.5 [Reserved]", [], { reserved: true })]),
      node("subpart", "B", "Subpart B—Operating Rules", [node("subject_group", "g1", "Limits", [node("section", "107.51", "§ 107.51 Limits.")])]),
    ]),
  ])]);

  it("lists chapters and parts for a title, and sections for a part", async () => {
    const urls = stubApi({ "/versioner/v1/structure/": root });
    const title = await call("ecfr_structure", { title: 14 });
    expect(title.data.rows.map((r: unknown[]) => r[1])).toEqual(["I", "107"]);
    const part = await call("ecfr_structure", { title: 14, part: "107" });
    expect(urls.at(-1)!.searchParams.get("part")).toBe("107");
    expect(part.summary).toMatch(/^14 CFR Part 107—Small Unmanned Aircraft Systems: 5 entries/);
    expect(part.data.rows.map((r: unknown[]) => r[1])).toEqual(["A", "107.1", "B", "g1", "107.51"]);
    expect(part.data.rows.at(-1).at(-1)).toBe("Subpart B"); // not the unnamed subject group
  });

  it("filters by heading", async () => {
    stubApi({ "/versioner/v1/structure/": root });
    expect((await call("ecfr_structure", { title: 14, match: "UNMANNED" })).summary).toContain('1 of 2 entries matching "UNMANNED"');
    expect((await call("ecfr_structure", { title: 14, match: "zebra" })).summary).toContain('None of the 2 entries in title 14 contain "zebra"');
  });

  it("reports a part that doesn't exist", async () => {
    stubApi({});
    expect((await call("ecfr_structure", { title: 14, part: "9999" })).summary).toContain("No title 14 part 9999 in the CFR");
  });
});

describe("ecfr_versions", () => {
  const v = (date: string, identifier: string, extra = {}) =>
    ({ date, amendment_date: date, issue_date: date, identifier, name: `§ ${identifier} X.`, part: "107", subpart: "B", title: "14", type: "section", substantive: true, removed: false, ...extra });

  it("reads every page, newest first, without duplicate entries", async () => {
    const pages: Record<string, unknown[]> = {
      1: [v("2021-01-15", "107.9"), v("2021-01-15", "107.9"), v("2021-01-15", "107.51")],
      2: [v("2025-11-03", "107.5"), v("2022-12-09", "107.9", { substantive: false })],
    };
    const urls = stubApi({ "/versioner/v1/versions/": (u: URL) => ({ content_versions: pages[u.searchParams.get("page") ?? "1"], meta: { result_count: "5", total_pages: "2" } }) });
    const res = await getVersions({ title: 14, part: "107" });
    expect(urls).toHaveLength(2);
    expect(res.complete).toBe(true);
    expect(res.versions.map(x => [x.date, x.identifier])).toEqual([["2025-11-03", "107.5"], ["2022-12-09", "107.9"], ["2021-01-15", "107.9"], ["2021-01-15", "107.51"]]);
    expect((await call("ecfr_versions", { title: 14, part: "107", substantive_only: true })).summary).toBe("14 CFR Part 107: 3 substantive change(s) since 2017, latest 2025-11-03");
  });

  it("needs a part, a section or a start date", async () => {
    const urls = stubApi({ "/versioner/v1/versions/": { content_versions: [v("2026-12-11", "1206.100")] } });
    expect((await call("ecfr_versions", { title: 14 })).summary).toContain("Give a part or section");
    expect(urls).toHaveLength(0);
    await call("ecfr_versions", { title: 14, since: "2026-12-01" });
    expect(urls[0].searchParams.get("issue_date[gte]")).toBe("2026-12-01");
  });
});

describe("ecfr_agencies and ecfr_titles", () => {
  it("list sub-agencies with their parent and the chapters they write", async () => {
    stubApi({});
    const out = await call("ecfr_agencies", { query: "FAA" });
    expect(out.data.rows).toEqual([["Federal Aviation Administration", "FAA", "federal-aviation-administration", "Department of Transportation", "14 CFR Chapter I"]]);
    expect((await call("ecfr_titles", {})).summary).toContain("most recently amended: title 14");
  });
});
