/**
 * Live: FRED unit transformations and release calendar.
 */

import { describe, expect } from "vitest";
import { callTool, itWithKeys } from "./helpers.js";

const rowsOf = (res: { data?: { columns: string[]; rows: unknown[][] } }) =>
  (res.data?.rows ?? []).map(r => Object.fromEntries((res.data?.columns ?? []).map((c, i) => [c, r[i]])));

describe("FRED (live)", () => {
  itWithKeys(["FRED_API_KEY"])("fred_series_data units=pc1 returns CPI inflation in percent", async () => {
    const res = await callTool("fred", "fred_series_data", { series_id: "CPIAUCSL", units: "pc1", limit: 6 });
    expect(res.meta?.units).toBe("pc1");
    const rows = rowsOf(res as never);
    // FRED marks a missing observation with "." (e.g. a delayed release), so check the newest published one.
    const latest = rows.find(r => r.value !== "." && r.value !== null && Number.isFinite(Number(r.value)));
    const seen = JSON.stringify(rows.map(r => [r.date, r.value]));
    expect(latest, `no numeric CPI observation in ${seen}`).toBeDefined();
    const value = Number(latest!.value);
    expect(value, `CPI pc1 ${latest!.date} = ${latest!.value}`).toBeGreaterThan(-5); // a year-over-year rate, not an index level (~300+)
    expect(value, `CPI pc1 ${latest!.date} = ${latest!.value}`).toBeLessThan(20);
  }, 60_000);

  // A single release can have no future dates late in the year, until FRED loads the next schedule
  // (Employment Situation after its early-December release), so upcoming dates are checked across all releases.
  itWithKeys(["FRED_API_KEY"])("fred_release_calendar lists the next two weeks of releases", async () => {
    const res = await callTool("fred", "fred_release_calendar", { limit: 20 });
    const dates = rowsOf(res as never).map(r => String(r.date));
    expect(dates.length, res.summary).toBeGreaterThan(0);
    const today = new Date().toISOString().slice(0, 10);
    for (const d of dates) expect(d >= today, `${d} is before ${today}`).toBe(true);
  }, 60_000);

  itWithKeys(["FRED_API_KEY"])("fred_release_calendar lists a past year of Employment Situation dates", async () => {
    const res = await callTool("fred", "fred_release_calendar", { release_id: 50, start_date: "2025-01-01", end_date: "2025-12-31" });
    const dates = rowsOf(res as never).map(r => String(r.date));
    expect(dates.length, `${res.summary} ${JSON.stringify(dates)}`).toBeGreaterThanOrEqual(10); // monthly, less any cancelled
    for (const d of dates) expect(d.startsWith("2025-"), d).toBe(true);
  }, 60_000);
});
