/** Live checks for the eCFR API (no key). */

import { describe, it, expect } from "vitest";
import { callTool } from "./helpers.js";

describe("eCFR (live)", () => {
  it("finds a regulation and reads its text", async () => {
    const found = await callTool("ecfr", "ecfr_search", { query: "small unmanned aircraft operating limitations", agency: "FAA", limit: 20 });
    expect(found.data.items.map((i: { citation: string }) => i.citation)).toContain("14 CFR 107.51");
    const reg = await callTool("ecfr", "ecfr_section", { citation: "14 CFR 107.51(b)" });
    expect(reg.record.citation).toBe("14 CFR 107.51");
    expect(reg.record.text).toContain("400 feet above ground level");
  }, 60_000);

  it("reads a past version, a part's contents and its amendment history", async () => {
    const [past, contents, versions] = await Promise.all([
      callTool("ecfr", "ecfr_section", { title: 14, section: "107.39", date: "2018-01-02" }),
      callTool("ecfr", "ecfr_structure", { title: 14, part: "107" }),
      callTool("ecfr", "ecfr_versions", { title: 14, section: "107.39" }),
    ]);
    expect(past.record.date).toBe("2018-01-02");
    expect(contents.data.rows.map((r: unknown[]) => r[1])).toContain("107.51");
    expect(versions.data.rows.length).toBeGreaterThan(1); // rewritten in 2021
  }, 60_000);

  it("lists 50 titles and 100+ agencies", async () => {
    const [titles, agencies] = await Promise.all([callTool("ecfr", "ecfr_titles"), callTool("ecfr", "ecfr_agencies")]);
    expect(titles.data.rows).toHaveLength(50);
    expect(agencies.data.rows.length).toBeGreaterThan(100);
  }, 60_000);
});
