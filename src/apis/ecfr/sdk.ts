/**
 * eCFR SDK — typed API client for the Electronic Code of Federal Regulations.
 *
 * Standalone — no MCP server required. Usage:
 *
 *   import { getRegulationText, searchRegulations } from "us-gov-open-data-mcp/sdk/ecfr";
 *
 *   const { text } = await getRegulationText({ title: 14, section: "107.51" });
 *
 * No API key required.
 * Docs: https://www.ecfr.gov/developers/documentation/api/v1
 */

import { createClient, qp } from "../../shared/client.js";
import { htmlToText } from "../../shared/html.js";
import { ecfrXmlToText } from "./text.js";

// ─── Clients ─────────────────────────────────────────────────────────

const BASE = { baseUrl: "https://www.ecfr.gov/api", name: "ecfr" };

/** Titles, agencies, search, and anything "current": the eCFR is updated daily. */
const api = createClient({ ...BASE, cacheTtlMs: 60 * 60 * 1000 });

/** Text as of a fixed date doesn't change, and older dates take the API several seconds. */
const datedApi = createClient({ ...BASE, cacheTtlMs: 7 * 24 * 60 * 60 * 1000 });

// ─── Types ───────────────────────────────────────────────────────────

/** One of the 50 CFR titles. */
export interface CfrTitle {
  number: number;
  name: string;
  latest_amended_on: string | null;
  latest_issue_date: string | null;
  /** The text is complete through this date; the newest date the API accepts for the title. */
  up_to_date_as_of: string | null;
  reserved: boolean;
}

/** An agency and the parts of the CFR it writes. */
export interface CfrAgency {
  name: string;
  short_name: string | null;
  slug: string;
  children?: CfrAgency[];
  cfr_references: { title: number; subtitle?: string; chapter?: string; subchapter?: string; part?: string }[];
}

/** Where something sits in the CFR. Values are identifiers, e.g. part "107", section "107.51". */
export interface CfrHierarchy {
  title: string | null;
  subtitle: string | null;
  chapter: string | null;
  subchapter: string | null;
  part: string | null;
  subpart: string | null;
  subject_group: string | null;
  section: string | null;
  appendix: string | null;
}

/** A section or appendix matching a search. */
export interface CfrSearchHit {
  citation: string;
  heading: string;
  part: string | null;
  chapter: string | null;
  excerpt: string;
  /** This version took effect. */
  startsOn: string;
  /** This version was replaced; null when it's in force. */
  endsOn: string | null;
  url: string;
}

/** A node in a title's table of contents. */
export interface CfrStructureNode {
  identifier: string;
  label: string;
  label_level: string;
  label_description: string;
  reserved: boolean;
  type: string;
  /** Size of the full text in bytes of XML. */
  size?: number;
  /** Range of what it contains, e.g. "107.1 – 107.205". */
  descendant_range?: string;
  children?: CfrStructureNode[];
}

/** One change to a section or appendix. */
export interface CfrVersion {
  date: string;
  amendment_date: string;
  issue_date: string;
  identifier: string;
  name: string;
  part: string;
  subpart: string | null;
  title: string;
  type: string;
  /** False for changes that don't affect meaning, such as corrected typography. */
  substantive: boolean;
  removed: boolean;
}

/** Which piece of a title to read. */
export interface CfrLocation {
  title: number;
  part?: string;
  subpart?: string;
  section?: string;
  appendix?: string;
}

// ─── Citations ───────────────────────────────────────────────────────

/**
 * Parse a citation such as "14 CFR 107.51", "40 C.F.R. Part 60",
 * "40 CFR part 60 subpart KKKK" or "29 CFR § 1910.134(c)(1)". Returns null
 * when it isn't one.
 */
export function parseCitation(citation: string): CfrLocation | null {
  const m = /^\s*(\d{1,2})\s*C\.?\s?F\.?\s?R\.?\s*(?:§+\s*)?(?:(parts?|pt\.?)\s+)?([0-9][\w.\-–()]*)(?:[,\s]+(?:subpart|subpt\.?)\s+([A-Za-z]+))?\s*$/i.exec(citation);
  if (!m) return null;
  const title = Number(m[1]);
  const id = m[3].replace(/–/g, "-").replace(/[.,]+$/, "");
  if (title < 1 || title > 50) return null;
  if (m[2] || !id.includes(".")) return { title, part: id, ...(m[4] ? { subpart: m[4].toUpperCase() } : {}) };
  return { title, section: id };
}

/** "14 CFR 107.51", "40 CFR Part 60 Subpart KKKK", "Appendix A-1 to Part 60 (40 CFR)". */
export function formatCitation(loc: CfrLocation): string {
  if (loc.appendix) return `${loc.appendix} (${loc.title} CFR)`;
  if (loc.section) return `${loc.title} CFR ${loc.section}`;
  return `${loc.title} CFR Part ${loc.part}${loc.subpart ? ` Subpart ${loc.subpart}` : ""}`;
}

/** The page for it on ecfr.gov, as in force now or on a date. */
export function ecfrUrl(loc: CfrLocation, date?: string): string {
  const at = date ? `on/${date}` : "current";
  const path = loc.section ? `section-${loc.section}`
    : loc.appendix ? `${loc.part ? `part-${loc.part}/` : ""}appendix-${loc.appendix}`
    : `part-${loc.part}${loc.subpart ? `/subpart-${loc.subpart}` : ""}`;
  return `https://www.ecfr.gov/${at}/title-${loc.title}/${encodeURI(path)}`;
}

// ─── Public API ──────────────────────────────────────────────────────

/** All 50 CFR titles, with when each was last amended and how current its text is. */
export async function listTitles(): Promise<CfrTitle[]> {
  return (await api.get<{ titles?: CfrTitle[] }>("/versioner/v1/titles.json")).titles ?? [];
}

/** Top-level agencies, each with its sub-agencies (`children`) and the CFR chapters they write. */
export async function listAgencies(): Promise<CfrAgency[]> {
  return (await api.get<{ agencies?: CfrAgency[] }>("/admin/v1/agencies.json")).agencies ?? [];
}

/** Agencies and sub-agencies as one list, each with its parent's name. */
export async function flattenAgencies(): Promise<(CfrAgency & { parent: string | null })[]> {
  return (await listAgencies()).flatMap(a => [{ ...a, parent: null }, ...(a.children ?? []).map(c => ({ ...c, parent: a.name }))]);
}

/** Find an agency by slug, acronym ("EPA") or name. Exact matches win over partial ones. */
export async function findAgencies(query: string): Promise<(CfrAgency & { parent: string | null })[]> {
  const all = await flattenAgencies();
  const q = query.trim().toLowerCase();
  const exact = all.filter(a => [a.slug, a.short_name, a.name].some(v => v?.toLowerCase() === q));
  return exact.length ? exact : all.filter(a => a.name.toLowerCase().includes(q) || a.slug.includes(q.replace(/\s+/g, "-")));
}

/**
 * Full-text search of sections and appendices. Searches the text in force
 * now unless `date` is given. `total` stops counting at 10,000.
 */
export async function searchRegulations(opts: {
  query: string;
  title?: number;
  part?: string;
  /** Agency slug, see `findAgencies`. */
  agency?: string;
  /** Search the text in force on this date, YYYY-MM-DD. */
  date?: string;
  /** Only sections changed on or after this date, YYYY-MM-DD. */
  changedSince?: string;
  limit?: number;
  page?: number;
}): Promise<{ total: number; page: number; totalPages: number; results: CfrSearchHit[] }> {
  const raw = await api.get<{
    results?: { starts_on: string; ends_on: string | null; hierarchy: CfrHierarchy; headings: CfrHierarchy; full_text_excerpt: string | null }[];
    meta?: { total_count?: number; total_pages?: number; current_page?: number };
  }>("/search/v1/results", qp({
    query: opts.query,
    // Without a date the API also returns versions that are no longer in force.
    date: opts.date ?? "current",
    "hierarchy[title]": opts.title,
    "hierarchy[part]": opts.part,
    "agency_slugs[]": opts.agency,
    last_modified_after: opts.changedSince,
    per_page: opts.limit ?? 20,
    page: opts.page ?? 1,
  }));
  const text = (s: string | null | undefined) => htmlToText(s ?? "", { whitespace: "collapse" });
  return {
    total: raw.meta?.total_count ?? 0,
    page: raw.meta?.current_page ?? 1,
    totalPages: raw.meta?.total_pages ?? 0,
    results: (raw.results ?? []).map(r => {
      const h = r.hierarchy;
      const loc: CfrLocation = {
        title: Number(h.title), part: h.part ?? undefined, subpart: h.subpart ?? undefined,
        section: h.section ?? undefined, appendix: h.appendix ?? undefined,
      };
      return {
        citation: formatCitation(loc),
        heading: text(r.headings.section ?? r.headings.appendix ?? r.headings.part),
        part: h.part && `Part ${h.part}: ${text(r.headings.part)}`,
        chapter: h.chapter && text(r.headings.chapter),
        excerpt: text(r.full_text_excerpt),
        startsOn: r.starts_on,
        endsOn: r.ends_on,
        url: ecfrUrl(loc, opts.date),
      };
    }),
  };
}

/**
 * The date to read a title at: the requested one, or the title's latest when
 * none is given or it's newer than the text available. Throws for reserved
 * (empty) titles.
 */
export async function resolveDate(title: number, date?: string): Promise<{ date: string; isCurrent: boolean }> {
  const t = (await listTitles()).find(x => x.number === title);
  if (!t) throw new Error(`ecfr: there is no CFR title ${title}. Titles run from 1 to 50.`);
  if (t.reserved || !t.up_to_date_as_of) throw new Error(`ecfr: CFR title ${title} is reserved; it has no regulations.`);
  if (date && date < t.up_to_date_as_of) return { date, isCurrent: false };
  return { date: t.up_to_date_as_of, isCurrent: true };
}

/** Regulation text, or null when that location doesn't exist on that date. */
export interface RegulationText {
  citation: string;
  /** The location the text is for (a paragraph such as 107.51(b) is read as its section). */
  location: CfrLocation;
  date: string;
  isCurrent: boolean;
  url: string;
  text: string;
}

const isNotFound = (e: unknown) => e instanceof Error && /HTTP 404/.test(e.message);

/**
 * Text of a section, appendix, subpart or part, as in force now or on a past
 * date (back to January 2017; some titles go a little further). Tables and
 * exponents are kept, see text.ts.
 *
 * Whole titles run to tens of megabytes, so a part, section or appendix is
 * required. Large parts are megabytes too: check `size` in `getStructure`.
 */
export async function getRegulationText(loc: CfrLocation & { date?: string }): Promise<RegulationText | null> {
  if (!loc.part && !loc.section && !loc.appendix) {
    throw new Error("ecfr: give a part, section or appendix; a whole title is too large to read at once.");
  }
  const { date, isCurrent } = await resolveDate(loc.title, loc.date);
  const read = async (l: CfrLocation): Promise<RegulationText | null> => {
    let xml: string;
    try {
      xml = await datedApi.getText(`/versioner/v1/full/${encodeURIComponent(date)}/title-${l.title}.xml`, qp({
        part: l.part, subpart: l.subpart, section: l.section, appendix: l.appendix,
      }));
    } catch (e) {
      if (isNotFound(e)) return null;
      throw e;
    }
    return { citation: formatCitation(l), location: l, date, isCurrent, url: ecfrUrl(l, isCurrent ? undefined : date), text: ecfrXmlToText(xml) };
  };

  const { date: _date, ...location } = loc;
  let found = await read(location);
  // "107.51(b)" names a paragraph, which the API doesn't know, but "1.401(k)-1" is a section:
  // drop trailing "(…)" groups one at a time until a section matches.
  let section = location.section;
  while (!found && section && /\([^()]*\)$/.test(section)) {
    section = section.replace(/\([^()]*\)$/, "");
    found = await read({ ...location, section });
  }
  return found;
}

/**
 * Table of contents of a title, or of one chapter or part of it. Returns the
 * title node with only the requested branch, or null when it doesn't exist.
 */
export async function getStructure(opts: { title: number; chapter?: string; part?: string; date?: string }): Promise<{
  date: string; isCurrent: boolean; root: CfrStructureNode;
} | null> {
  const { date, isCurrent } = await resolveDate(opts.title, opts.date);
  try {
    const root = await datedApi.get<CfrStructureNode>(
      `/versioner/v1/structure/${encodeURIComponent(date)}/title-${opts.title}.json`,
      qp({ chapter: opts.chapter, part: opts.part }),
    );
    return root?.type ? { date, isCurrent, root } : null;
  } catch (e) {
    if (isNotFound(e)) return null;
    throw e;
  }
}

/** Most version pages (1,000 changes each) read for one request. */
const MAX_VERSION_PAGES = 10;

/**
 * Changes to a section, a part, or a whole title since a date, newest first.
 * The API's record starts around the beginning of 2017. `complete` is false when
 * a very long history was cut off.
 */
export async function getVersions(opts: {
  title: number; part?: string; section?: string; appendix?: string;
  /** Issue date range, YYYY-MM-DD. */
  since?: string; until?: string;
}): Promise<{ complete: boolean; versions: CfrVersion[] }> {
  const page = (n: number) => api.get<{
    content_versions?: CfrVersion[]; meta?: { result_count?: string; total_pages?: string };
  }>(`/versioner/v1/versions/title-${opts.title}.json`, qp({
    part: opts.part, section: opts.section, appendix: opts.appendix,
    "issue_date[gte]": opts.since, "issue_date[lte]": opts.until,
    page: n > 1 ? n : undefined,
  }));
  const first = await page(1);
  const pages = Number(first.meta?.total_pages ?? 1);
  const rest = await Promise.all(Array.from({ length: Math.min(pages, MAX_VERSION_PAGES) - 1 }, (_, i) => page(i + 2)));
  // One amendment can be listed several times (e.g. once per paragraph) with nothing to tell the entries apart.
  const seen = new Set<string>();
  const versions = [first, ...rest].flatMap(p => p.content_versions ?? []).filter(v => {
    const key = [v.date, v.type, v.identifier, v.substantive, v.removed].join("|");
    return seen.has(key) ? false : seen.add(key);
  });
  versions.sort((a, b) => b.date.localeCompare(a.date) || a.identifier.localeCompare(b.identifier, "en", { numeric: true }));
  return { complete: pages <= MAX_VERSION_PAGES, versions };
}

/** Clear cached responses. */
export function clearCache(): void {
  api.clearCache();
  datedApi.clearCache();
}
