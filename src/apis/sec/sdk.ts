/**
 * SEC EDGAR SDK — typed API client for SEC EDGAR data.
 *
 * Standalone — no MCP server required. Usage:
 *
 *   import { getCompanyByCik, getCompanyFacts, searchEdgar } from "us-gov-open-data-mcp/sdk/sec";
 *
 * No API key required. Must include User-Agent with contact info.
 * Rate limit: 10 requests/second.
 */

import { createClient, type ApiClient, type Params } from "../../shared/client.js";
import { configuredEnv } from "../../shared/env.js";
import { PACKAGE_VERSION } from "../../shared/version.js";

// ─── Clients ─────────────────────────────────────────────────────────

const CONTACT_EMAIL = configuredEnv("SEC_CONTACT_EMAIL");

/**
 * SEC's fair access policy asks automated tools to put a contact email in the
 * User-Agent. Without SEC_CONTACT_EMAIL, only the tool name and version are
 * sent: no made-up address, and no repository URL either, since SEC's
 * firewall rejects User-Agents that mention GitHub (HTTP 403).
 */
const USER_AGENT = CONTACT_EMAIL
  ? `us-gov-open-data-mcp/${PACKAGE_VERSION} (${CONTACT_EMAIL})`
  : `us-gov-open-data-mcp/${PACKAGE_VERSION}`;

let warnedNoContact = false;

/** Warn once, on the first SEC request, when no contact email is configured. */
function warnIfNoContact(): void {
  if (CONTACT_EMAIL || warnedNoContact) return;
  warnedNoContact = true;
  console.error(
    "SEC EDGAR: SEC_CONTACT_EMAIL is not set. SEC asks automated tools to identify themselves with a contact " +
    "email (https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data) and may block requests without one.",
  );
}

/** A client whose requests trigger the missing-contact warning. */
function withContactWarning(client: ApiClient): ApiClient {
  return {
    ...client,
    get: (path, params) => { warnIfNoContact(); return client.get(path, params); },
  };
}

const dataApi = withContactWarning(createClient({
  baseUrl: "https://data.sec.gov",
  name: "sec-data",
  defaultHeaders: { "User-Agent": USER_AGENT, Accept: "application/json" },
  rateLimit: { perSecond: 10, burst: 10 },
  cacheTtlMs: 30 * 60 * 1000, // 30 min
}));

const SEARCH_DOWN = "SEC's search is temporarily unavailable";

const searchApi = withContactWarning(createClient({
  baseUrl: "https://efts.sec.gov/LATEST",
  name: "sec-search",
  defaultHeaders: { "User-Agent": USER_AGENT, Accept: "application/json" },
  rateLimit: { perSecond: 10, burst: 10 },
  cacheTtlMs: 30 * 60 * 1000,
  // When its own backend is unreachable, SEC's search answers HTTP 200 with { errorType, errorMessage } and no hits.
  checkError: d => {
    const type = (d as { errorType?: unknown } | null)?.errorType;
    return type ? `${SEARCH_DOWN} (${String(type)}). Try again in a moment.` : null;
  },
}));

/** Query EDGAR full-text search. SEC's internal errors come in short bursts, so those are retried twice. */
async function querySearchIndex<T>(params: Params): Promise<T> {
  for (const delayMs of [500, 2000]) {
    try {
      return await searchApi.get<T>("/search-index", params);
    } catch (e) {
      if (!(e instanceof Error && e.message.includes(SEARCH_DOWN))) throw e;
      await new Promise(r => setTimeout(r, delayMs));
    }
  }
  return searchApi.get<T>("/search-index", params);
}

// ─── Types ───────────────────────────────────────────────────────────

/** Sec Company. */
export interface SecCompany {
  cik: string;
  name: string;
  tickers: string[];
  exchanges: string[];
  sic: string;
  sicDescription: string;
  stateOfIncorporation: string;
  entityType: string;
  category: string;
  fiscalYearEnd: string;
  formerNames: { name: string; from: string; to: string }[];
  filings: {
    recent: {
      form: string[];
      filingDate: string[];
      primaryDocDescription: string[];
      accessionNumber: string[];
    };
  };
}

/** Sec Filing. */
export interface SecFiling {
  form: string;
  date: string;
  description: string;
  accessionNumber: string;
}

/** Sec Company Facts. */
export interface SecCompanyFacts {
  cik: number;
  entityName: string;
  facts: {
    "us-gaap"?: Record<string, SecXbrlConcept>;
    [namespace: string]: Record<string, SecXbrlConcept> | undefined;
  };
}

/** Sec Xbrl Concept. */
export interface SecXbrlConcept {
  label?: string;
  description?: string;
  units: Record<string, SecXbrlObservation[]>;
}

/** Sec Xbrl Observation. */
export interface SecXbrlObservation {
  start?: string;
  end?: string;
  val: number;
  accn: string;
  /** Null on facts from filings that aren't periodic reports (proxies, 8-Ks). */
  fy: number | null;
  fp: string | null;
  form: string;
  filed: string;
  frame?: string;
}

/** An observation of one company's concept, with a note when another filing contradicts its scale or sign. */
export interface SecConceptObservation extends SecXbrlObservation {
  note?: string;
}

/** Sec Search Result. */
export interface SecSearchResult {
  total: number;
  hits: {
    names: string[];
    form: string;
    date: string;
    description: string;
  }[];
}

/** A single XBRL concept's full time series for one company (companyconcept API). */
export interface SecCompanyConcept {
  cik: number;
  entityName: string;
  taxonomy: string;
  tag: string;
  label: string;
  description: string;
  unit: string;
  annual: SecConceptObservation[];
  quarterly: SecConceptObservation[];
}

/** One company's value for a concept in a reporting frame (frames API). */
export interface SecFrameDatum {
  accn: string;
  cik: number;
  entityName: string;
  loc: string | null;
  start?: string;
  end: string;
  val: number;
}

/** One XBRL concept across all reporting companies for a single period (frames API). */
export interface SecFrame {
  taxonomy: string;
  tag: string;
  label: string;
  description: string;
  unit: string;
  period: string; // ccp, e.g. "CY2023" or "CY2023Q1I"
  count: number;
  data: SecFrameDatum[];
}

// ─── Reference data ──────────────────────────────────────────────────

/** SEC XBRL financial concept codes to human-readable labels. */
export const xbrlConcepts = {
  Revenues: "Total revenue",
  RevenueFromContractWithCustomerExcludingAssessedTax: "Revenue from contracts (ASC 606)",
  NetIncomeLoss: "Net income (loss)",
  OperatingIncomeLoss: "Operating income",
  GrossProfit: "Gross profit",
  Assets: "Total assets",
  Liabilities: "Total liabilities",
  StockholdersEquity: "Total stockholders equity",
  CashAndCashEquivalentsAtCarryingValue: "Cash and cash equivalents",
  LongTermDebt: "Long-term debt",
  EarningsPerShareBasic: "Basic earnings per share",
  EarningsPerShareDiluted: "Diluted earnings per share",
  CommonStockSharesOutstanding: "Common shares outstanding",
  Goodwill: "Goodwill",
  ResearchAndDevelopmentExpense: "R&D expense",
  SellingGeneralAndAdministrativeExpense: "SG&A expense",
  InterestExpense: "Interest expense",
  IncomeTaxExpenseBenefit: "Income tax expense",
} as const;

// ─── Helpers ─────────────────────────────────────────────────────────

function padCik(cik: string): string {
  return cik.padStart(10, "0");
}

// ─── Public API ──────────────────────────────────────────────────────

/** Look up a company by CIK number. */
export async function getCompanyByCik(cik: string): Promise<SecCompany> {
  return dataApi.get<SecCompany>(`/submissions/CIK${padCik(cik)}.json`);
}

/** Get company financial facts (XBRL data). */
export async function getCompanyFacts(cik: string): Promise<SecCompanyFacts> {
  return dataApi.get<SecCompanyFacts>(`/api/xbrl/companyfacts/CIK${padCik(cik)}.json`);
}

/** Full-text search across EDGAR filings. */
export async function searchEdgar(
  query: string,
  opts: { forms?: string; startDate?: string; endDate?: string } = {},
): Promise<SecSearchResult> {
  const params: Record<string, string | undefined> = {
    q: query,
    forms: opts.forms,
    startdt: opts.startDate,
    enddt: opts.endDate,
  };
  const raw = await querySearchIndex<Record<string, unknown>>(params);
  const hits = raw.hits as Record<string, unknown> | undefined;
  const total = (hits?.total as Record<string, unknown>)?.value as number || 0;
  const rawHits = (hits?.hits as Record<string, unknown>[]) || [];

  return {
    total,
    hits: rawHits.map(hit => {
      const source = hit._source as Record<string, unknown>;
      return {
        names: (source.display_names as string[]) || [],
        form: String(source.form || "?"),
        date: String(source.file_date || "?"),
        description: String(source.file_description || ""),
      };
    }),
  };
}

/**
 * Extract a specific XBRL concept from company facts.
 * Traverses facts["us-gaap"][concept].units.USD
 */
export function extractConceptData(
  facts: SecCompanyFacts,
  concept: string,
): { concept: string; label: string; description: string; unit: string; annual: SecXbrlObservation[]; quarterly: SecXbrlObservation[] } | null {
  const usgaap = facts.facts["us-gaap"];
  if (!usgaap) return null;

  // Try exact match, then case-insensitive
  let conceptData = usgaap[concept];
  let resolvedName = concept;
  if (!conceptData) {
    const key = Object.keys(usgaap).find(k => k.toLowerCase() === concept.toLowerCase());
    if (!key) return null;
    conceptData = usgaap[key];
    resolvedName = key;
  }

  const unitKey = Object.keys(conceptData.units)[0];
  if (!unitKey) return null;

  const allData = conceptData.units[unitKey];
  return {
    concept: resolvedName,
    label: conceptData.label || resolvedName,
    description: conceptData.description || "",
    unit: unitKey,
    annual: allData.filter(d => d.form === "10-K").slice(-20),
    quarterly: allData.filter(d => d.form === "10-Q").slice(-8),
  };
}

/**
 * Get a summary of key financial metrics from company facts.
 */
export function summarizeFinancials(facts: SecCompanyFacts): {
  entityName: string;
  totalMetrics: number;
  keyMetrics: { concept: string; label: string; value: number | null; unit: string | null; period: string | null }[];
} {
  const usgaap = facts.facts["us-gaap"];
  if (!usgaap) return { entityName: facts.entityName, totalMetrics: 0, keyMetrics: [] };

  const keyMetrics = Object.keys(xbrlConcepts)
    .filter(m => usgaap[m])
    .map(m => {
      const concept = usgaap[m];
      const unitKey = Object.keys(concept.units)[0];
      const data = unitKey ? concept.units[unitKey] : [];
      const latest = data[data.length - 1];
      return {
        concept: m,
        label: (xbrlConcepts as Record<string, string>)[m],
        value: latest ? latest.val : null,
        unit: unitKey || null,
        period: latest?.end || null,
      };
    });

  return {
    entityName: facts.entityName,
    totalMetrics: Object.keys(usgaap).length,
    keyMetrics,
  };
}

/**
 * One company's facts for one concept, by unit. Uses the companyconcept API,
 * and falls back to companyfacts when that answers with no facts: for some
 * filers (e.g. HDFC Bank) companyconcept sends every unit as {} although
 * companyfacts has the data.
 */
async function getConceptUnits(cik: string, tag: string, taxonomy: string): Promise<Record<string, SecXbrlObservation[]>> {
  const lists = (units: Record<string, unknown> | undefined) =>
    Object.fromEntries(Object.entries(units ?? {}).filter(([, v]) => Array.isArray(v))) as Record<string, SecXbrlObservation[]>;
  const raw = await dataApi.get<{ units?: Record<string, unknown> }>(`/api/xbrl/companyconcept/CIK${padCik(cik)}/${taxonomy}/${tag}.json`);
  const units = lists(raw?.units);
  if (Object.values(units).some(v => v.length)) return units;
  const facts = await getCompanyFacts(cik);
  return lists(facts.facts?.[taxonomy]?.[tag]?.units);
}

/**
 * Get the full reported time series of a single XBRL concept for one company
 * (companyconcept API). Smaller and faster than getCompanyFacts when you only
 * need one metric, and includes the `frame` field linking to the frames API.
 */
export async function getCompanyConcept(
  cik: string,
  tag: string,
  taxonomy = "us-gaap",
): Promise<SecCompanyConcept | null> {
  const raw = await dataApi.get<{
    cik: number; entityName: string; taxonomy?: string; tag?: string;
    label?: string; description?: string; units: Record<string, unknown>;
  }>(`/api/xbrl/companyconcept/CIK${padCik(cik)}/${taxonomy}/${tag}.json`);
  if (!raw) return null;
  const units = await getConceptUnits(cik, tag, taxonomy); // cached: no second companyconcept request
  // Prefer USD when a concept reports multiple units (e.g. EPS); else first with facts.
  const hasFacts = (u: string) => (units[u]?.length ?? 0) > 0;
  const unit = hasFacts("USD") ? "USD" : Object.keys(units).find(hasFacts);
  if (!unit) return null;
  const obs = units[unit];
  // Annual: 10-K (domestic), 20-F/40-F (foreign filers), plus amendments (e.g. 10-K/A).
  const isAnnual = (f: string) => /^(10-K|20-F|40-F)/.test(f);
  const isQuarterly = (f: string) => /^10-Q/.test(f);
  return {
    cik: raw.cik,
    entityName: raw.entityName,
    taxonomy: raw.taxonomy ?? taxonomy,
    tag: raw.tag ?? tag,
    label: raw.label ?? tag,
    description: raw.description ?? "",
    unit,
    annual: noteTaggingErrors(obs.filter(d => isAnnual(d.form)).slice(-20), obs),
    quarterly: noteTaggingErrors(obs.filter(d => isQuarterly(d.form)).slice(-12), obs),
  };
}

/**
 * Get a single XBRL concept reported by every company for one calendar period
 * (frames API) — the basis for cross-company comparison and screening.
 *
 * Period formats:
 *   - "CY2023"      annual (calendar year, duration concept like Revenues)
 *   - "CY2023Q1"    quarterly duration
 *   - "CY2023Q1I"   instantaneous / point-in-time (balance-sheet concepts like Assets)
 *
 * Units: "USD" (default), "shares", "USD-per-shares" (e.g. EarningsPerShareBasic).
 *
 * Each row is the company's most recently filed value for the period, from
 * whatever filing that was, and the row doesn't say which form. It can differ
 * from the company's 10-K in sign or by 1,000x: pass rows to `checkFrameRows`
 * before relying on a single value.
 */
export async function getFrame(opts: {
  tag: string;
  period: string;
  taxonomy?: string;
  unit?: string;
}): Promise<SecFrame> {
  const taxonomy = opts.taxonomy ?? "us-gaap";
  const unit = opts.unit ?? "USD";
  const raw = await dataApi.get<{
    taxonomy: string; tag: string; label?: string; description?: string;
    ccp: string; uom: string; pts?: number; data: SecFrameDatum[];
  }>(`/api/xbrl/frames/${taxonomy}/${opts.tag}/${unit}/${opts.period}.json`);
  const data = raw.data ?? [];
  return {
    taxonomy: raw.taxonomy ?? taxonomy,
    tag: raw.tag ?? opts.tag,
    label: raw.label ?? opts.tag,
    description: raw.description ?? "",
    unit: raw.uom ?? unit,
    period: raw.ccp ?? opts.period,
    count: raw.pts ?? data.length,
    data,
  };
}

/**
 * Reports whose XBRL values are the company's own financial statements. 8-K is
 * included because its tagged financials are recast statements (earnings
 * releases on 8-K aren't tagged).
 */
const PERIODIC_FORM = /^(10-K|10-Q|10-KT|10-QT|20-F|40-F|6-K|8-K)(\/A)?$/;

/** Annual reports: the audited, primary source for a full year. */
const ANNUAL_FORM = /^(10-K|10-KT|20-F|40-F)(\/A)?$/;

/** How a frame row's value was checked against the company's own reports. */
export type FrameCheck =
  | "filed"       // from a 10-K/10-Q-type report, used as filed
  | "confirmed"   // from another filing (e.g. a proxy), equal to the company's 10-K/10-Q value
  | "corrected"   // replaced by the company's 10-K/10-Q value
  | "disputed"    // kept, but another 10-K/10-Q reports it with the opposite sign or exactly 1,000x (or 1,000,000x) different
  | "unverified"; // nothing to check it against, or the check failed

/** A frame row, checked against the company's own periodic reports. */
export interface CheckedFrameDatum extends SecFrameDatum {
  /** Form of the filing `val` comes from. */
  form: string;
  check: FrameCheck;
  /** Form of the filing the frame took its value from, when that's not `form`. */
  frameForm?: string;
  /** The frame's value, when `val` was replaced. */
  frameValue?: number;
  note?: string;
}

const isScaleError = (a: number, b: number) =>
  a !== 0 && b !== 0 && [1000, 1_000_000].some(f => Math.abs(Math.abs(a / b) - f) < 1e-6 * f || Math.abs(Math.abs(b / a) - f) < 1e-6 * f);

const fmt = (n: number) => n.toLocaleString("en-US");

/**
 * Checks frame rows against each company's own periodic reports. SEC fills a
 * frame with the most recently filed value for each company ("last filed"),
 * so since 2023 many rows come from proxy statements (DEF 14A pay-versus-
 * performance tables, which restate five years of net income) or 10-K/A
 * amendments that carry those tables. Those are sometimes rounded, defined
 * differently, or tagged at the wrong scale (1,000x off, sometimes with the
 * sign lost).
 *
 * A value from any filing other than a periodic report (10-K, 10-Q, 20-F,
 * 40-F, 6-K, an 8-K's recast statements, their amendments) is replaced by the company's latest periodic-
 * report value for the same period. So is a 10-K/A value that is exactly
 * 1,000x or 1,000,000x off it: those amendments are mostly Part III filings
 * that add the proxy's pay-versus-performance table. Any other periodic
 * report's value is kept: a different value can be a genuine restatement, and
 * when two 10-K/10-Q reports are exactly 1,000x apart either one can be the
 * wrong one (scale errors happen in original reports too), so the row is
 * marked "disputed" with both values in the note. The same goes for a value
 * whose sign is the opposite of another annual report's (or, for a period no
 * annual report covers, of another 10-Q's): companies do drop the minus sign
 * of a loss, and later 10-Qs repeat it. One companyconcept request per row
 * (companyfacts when that comes back empty).
 */
export async function checkFrameRows(
  rows: SecFrameDatum[],
  opts: { tag: string; taxonomy?: string; unit?: string },
): Promise<CheckedFrameDatum[]> {
  const taxonomy = opts.taxonomy ?? "us-gaap";
  const unitKey = (opts.unit ?? "USD").replace(/-per-/g, "/"); // frames "USD-per-shares" = companyconcept "USD/shares"
  return Promise.all(rows.map(async (row): Promise<CheckedFrameDatum> => {
    let facts: SecXbrlObservation[];
    try {
      facts = (await getConceptUnits(String(row.cik), opts.tag, taxonomy))[unitKey] ?? [];
    } catch {
      return { ...row, form: "?", check: "unverified", note: "Couldn't read the company's filings to check this value." };
    }
    const samePeriod = (f: SecXbrlObservation) => f.end === row.end && (f.start ?? null) === (row.start ?? null);
    const form = (facts.find(f => f.accn === row.accn && samePeriod(f)) ?? facts.find(f => f.accn === row.accn))?.form;
    if (!form) return { ...row, form: "?", check: "unverified", note: "The frame's filing isn't among the company's reported facts, so the value couldn't be checked." };
    const periodic = PERIODIC_FORM.test(form);
    // What the company's other periodic reports say for the same period, oldest first.
    const others = facts.filter(f => f.accn !== row.accn && PERIODIC_FORM.test(f.form) && samePeriod(f))
      .sort((a, b) => a.filed.localeCompare(b.filed));
    const own = others.at(-1);
    if (!own) {
      // An original report with nothing else to compare is normal (e.g. the latest year); amendments and proxies aren't.
      if (periodic && !form.endsWith("/A")) return { ...row, form, check: "filed" };
      return { ...row, form, check: "unverified", note: `Only reported in a ${form}: the company's 10-K/10-Q don't report ${opts.tag} ` +
        "for this period (some use another tag, e.g. ProfitLoss), so there's nothing to check it against." };
    }
    const scaled = isScaleError(own.val, row.val);
    if (periodic && !(scaled && form === "10-K/A")) {
      const annual = others.filter(f => ANNUAL_FORM.test(f.form));
      const opposite = (annual.length ? annual : others).filter(f => f.val * row.val < 0).at(-1);
      if (opposite) {
        return { ...row, form, check: "disputed", note: `The ${opposite.form} filed ${opposite.filed} (${opposite.accn}) reports ${fmt(opposite.val)} for this period, ` +
          `the opposite sign from this ${form}'s value. ${opposite.val === -row.val ? "One of them has the sign wrong" : "One of them has the sign wrong, or the company restated the figure"}; ` +
          "SEC's data doesn't say which, so the value is shown as filed." };
      }
      // A periodic report can restate a figure, so any other different value stands.
      if (!scaled) return { ...row, form, check: "filed" };
    }
    if (own.val === row.val) return { ...row, form: own.form, frameForm: form, check: "confirmed" };
    // Two periodic reports exactly 1,000x apart: replaying published 1,000x conflicts showed the frame's value
    // was the wrong one only about half the time, except for 10-K/As (Part III amendments with the proxy's
    // pay-versus-performance table), which were the wrong one every time.
    if (periodic && form !== "10-K/A") {
      return { ...row, form, check: "disputed", note: `The ${own.form} filed ${own.filed} (${own.accn}) reports ${fmt(own.val)} for this period, ` +
        `exactly ${fmt(Math.round(Math.max(Math.abs(own.val / row.val), Math.abs(row.val / own.val))))}x different from this ${form}'s value. ` +
        "One of them is a scale error in the company's own filing; SEC's data doesn't say which, so the value is shown as filed." };
    }
    return {
      ...row,
      val: own.val,
      form: own.form,
      frameForm: form,
      frameValue: row.val,
      check: "corrected",
      note: `The frame's ${fmt(row.val)} is from a ${form}${scaled ? " and is a scale error" : ""}; ` +
        `the ${own.form} filed ${own.filed} (${own.accn}) reports ${fmt(own.val)}.`,
    };
  }));
}

/**
 * Notes on observations that another of the company's periodic reports gives
 * for the same period with only the scale (exactly 1,000x or 1,000,000x) or
 * only the sign changed. Those are tagging mistakes and their corrections
 * (e.g. an amendment that just refiles the XBRL), not restatements.
 */
function noteTaggingErrors(shown: SecXbrlObservation[], all: SecXbrlObservation[]): SecConceptObservation[] {
  return shown.map(o => {
    const other = all.filter(f => f.accn !== o.accn && f.end === o.end && f.start === o.start && PERIODIC_FORM.test(f.form) &&
      (isScaleError(f.val, o.val) || (o.val !== 0 && f.val === -o.val)))
      .sort((a, b) => a.filed.localeCompare(b.filed)).at(-1);
    if (!other) return o;
    return { ...o, note: `The ${other.form} filed ${other.filed} reports ${fmt(other.val)} for this period: ` +
      `a ${isScaleError(other.val, o.val) ? "scale" : "sign"} error in one of the filings, not a restatement.` };
  });
}

/** Clear cached responses from both clients. */
export function clearCache(): void {
  dataApi.clearCache();
  searchApi.clearCache();
}

// ─── Company lookup and insider filings (EDGAR full-text search) ─────

/** A company or person known to EDGAR. */
export interface EdgarEntity {
  cik: string;
  name: string;
  tickers: string[];
}

/**
 * Find companies by ticker or name using EDGAR's entity search (the same
 * index as the EDGAR search box). Works without SEC_CONTACT_EMAIL.
 */
export async function lookupCompanies(text: string, limit = 5): Promise<EdgarEntity[]> {
  const raw = await querySearchIndex<{ hits?: { hits?: { _id?: string; _source?: { entity?: string; tickers?: string } }[] } }>({ keysTyped: text.trim() });
  return (raw.hits?.hits ?? []).slice(0, limit).map(h => ({
    cik: padCik(String(h._id ?? "")),
    name: String(h._source?.entity ?? "").replace(/\s*\([^)]*\)\s*$/, "").trim(),
    tickers: String(h._source?.tickers ?? "").split(",").map(t => t.trim()).filter(Boolean),
  })).filter(e => /^\d{10}$/.test(e.cik));
}

/** A CIK from a CIK, ticker ("AAPL", "BRK-B") or company name. */
export async function resolveCik(input: string): Promise<string> {
  const raw = input.trim();
  if (/^\d{1,10}$/.test(raw)) return padCik(raw);
  const matches = await lookupCompanies(raw, 10);
  const ticker = raw.toUpperCase();
  const best = matches.find(m => m.tickers.some(t => t.toUpperCase() === ticker)) ?? matches[0];
  if (!best) throw new Error(`No SEC registrant found for "${input}". Try the exact ticker or legal name.`);
  return best.cik;
}

/** An insider ownership filing (Form 3, 4 or 5) about a company. */
export interface InsiderFiling {
  form: string;
  filedDate: string;
  /** Date of the earliest reported transaction (period of report). */
  transactionDate: string | null;
  insider: string | null;
  insiderCik: string | null;
  accessionNumber: string;
  /** EDGAR filing index page. */
  url: string;
}

/**
 * Insider ownership filings where the company is the issuer: Form 4
 * (changes in ownership) by default, or 3/5. Newest first, from EDGAR
 * full-text search. The transaction details are in the linked filing.
 */
export async function getInsiderFilings(issuerCik: string, opts: {
  forms?: string; startDate?: string; endDate?: string; limit?: number;
} = {}): Promise<{ total: number; filings: InsiderFiling[] }> {
  const cik = padCik(issuerCik);
  const raw = await querySearchIndex<{ hits?: { total?: { value?: number }; hits?: { _id?: string; _source?: Record<string, unknown> }[] } }>({
    forms: opts.forms ?? "4", ciks: cik, startdt: opts.startDate, enddt: opts.endDate,
  });
  const hits = raw.hits?.hits ?? [];
  const filings = hits
    .map(h => {
      const src = h._source ?? {};
      const names = (src.display_names as string[] | undefined) ?? [];
      const ciks = (src.ciks as string[] | undefined) ?? [];
      // Display names look like "Newstead Jennifer  (CIK 0001780525)"; the insider is the one that isn't the issuer.
      const ownerIndex = ciks.findIndex(c => c !== cik);
      const adsh = String(src.adsh ?? String(h._id ?? "").split(":")[0]);
      return {
        form: String(src.form ?? "?"),
        filedDate: String(src.file_date ?? ""),
        transactionDate: (src.period_ending as string | undefined) ?? null,
        insider: ownerIndex >= 0 ? (names[ownerIndex] ?? "").replace(/\s*\(CIK \d+\)\s*$/, "").trim() || null : null,
        insiderCik: ownerIndex >= 0 ? ciks[ownerIndex] : null,
        accessionNumber: adsh,
        url: `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${adsh.replace(/-/g, "")}/${adsh}-index.htm`,
      };
    })
    .sort((a, b) => b.filedDate.localeCompare(a.filedDate));
  return { total: raw.hits?.total?.value ?? filings.length, filings: filings.slice(0, opts.limit ?? 20) };
}
