/**
 * ecfr MCP tools.
 */

import { z } from "zod";
import type { Tool } from "fastmcp";
import {
  searchRegulations,
  getRegulationText,
  getStructure,
  getVersions,
  listTitles,
  flattenAgencies,
  findAgencies,
  parseCitation,
  formatCitation,
  ecfrUrl,
  type CfrAgency,
  type CfrLocation,
  type CfrStructureNode,
} from "./sdk.js";
import { emptyResponse, listResponse, recordResponse, tableResponse } from "../../shared/response.js";

const titleParam = z.number().int().min(1).max(50);
const dateParam = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

/** "14 CFR Chapter I; 49 CFR Subtitle B". */
const cfrRefs = (a: CfrAgency) => a.cfr_references.map(r => [
  `${r.title} CFR`,
  r.subtitle && `Subtitle ${r.subtitle}`, r.chapter && `Chapter ${r.chapter}`,
  r.subchapter && `Subchapter ${r.subchapter}`, r.part && `Part ${r.part}`,
].filter(Boolean).join(" ")).join("; ");

/** The labels eCFR sends sometimes start with a space or hold line breaks. */
const label = (n: CfrStructureNode) => n.label.replace(/\s+/g, " ").trim();

/** A contents node's rows, down to `stopAt`, leaving out reserved entries. */
function contents(node: CfrStructureNode, stopAt: ReadonlySet<string>, parent: string | null, out: Record<string, unknown>[]): void {
  for (const child of node.children ?? []) {
    if (child.reserved) continue;
    out.push({ level: child.type, id: child.identifier, heading: label(child), contains: child.descendant_range ?? null, sizeKB: child.size ? Math.max(1, Math.round(child.size / 1024)) : null, in: parent });
    if (!stopAt.has(child.type)) contents(child, stopAt, child.type === "subject_group" ? parent : child.label_level.trim(), out);
  }
}

/** The location from a citation, or from title/part/section parameters. A string is an error for the caller. */
function locate(args: { citation?: string; title?: number; part?: string; subpart?: string; section?: string; appendix?: string }): CfrLocation | string {
  if (args.citation) {
    const parsed = parseCitation(args.citation);
    if (!parsed) return `Couldn't read "${args.citation}" as a citation. Use e.g. '14 CFR 107.51' or '40 CFR Part 60 Subpart KKKK', or pass title with part or section.`;
    // A subpart or appendix can be given alongside the citation of its part.
    return { ...parsed, ...(args.subpart ? { subpart: args.subpart } : {}), ...(args.appendix ? { appendix: args.appendix } : {}) };
  }
  if (!args.title) return "Give a citation (e.g. '14 CFR 107.51'), or a title with a part, section or appendix.";
  if (!args.part && !args.section && !args.appendix) return `Title ${args.title} is too large to read at once. Add a part, section or appendix; ecfr_structure lists them.`;
  const { title, part, subpart, section, appendix } = args;
  return { title, part, subpart, section, appendix };
}

export const tools: Tool<any, any>[] = [
  {
    name: "ecfr_search",
    description:
      "Search the text of federal regulations in force (all 50 CFR titles). Returns matching sections with citation, " +
      "heading, excerpt and effective date; read one with ecfr_section.\n" +
      "Regulations use formal terms: search 'unmanned aircraft' rather than 'drone'. Put exact phrases in double quotes.",
    annotations: { title: "eCFR: Search Regulations", readOnlyHint: true },
    parameters: z.object({
      query: z.string().trim().min(1).describe("Words or a \"quoted phrase\", e.g. 'overtime exemption salary', '\"maximum contaminant level\" lead'"),
      title: titleParam.optional().describe("Limit to one CFR title, e.g. 40 (environment), 21 (food and drugs)"),
      part: z.string().optional().describe("Limit to one part of that title, e.g. '141'"),
      agency: z.string().optional().describe("Agency acronym, name or slug, e.g. 'EPA', 'FAA', 'Food and Drug Administration'"),
      changed_since: dateParam.optional().describe("Only sections amended on or after this date"),
      date: dateParam.optional().describe("Search the regulations as they were on this date (default: now)"),
      limit: z.number().int().min(1).max(100).default(20).describe("Results per page (default 20)"),
      page: z.number().int().min(1).default(1).describe("Page number (default 1)"),
    }),
    execute: async ({ query, title, part, agency, changed_since, date, limit, page }) => {
      if (part && !title) return emptyResponse("A part needs its title: part numbers repeat across titles.");
      let slug: string | undefined;
      let agencyName: string | undefined;
      if (agency) {
        const found = await findAgencies(agency);
        if (found.length !== 1) {
          return emptyResponse(found.length
            ? `"${agency}" matches ${found.length} agencies: ${found.slice(0, 8).map(a => `${a.name} (${a.slug})`).join("; ")}. Use one of the slugs.`
            : `No agency matches "${agency}". ecfr_agencies lists them.`);
        }
        slug = found[0].slug;
        agencyName = found[0].name;
      }
      const res = await searchRegulations({ query, title, part, agency: slug, changedSince: changed_since, date, limit, page });
      const scope = [title && `title ${title}`, part && `part ${part}`, agencyName, changed_since && `changed since ${changed_since}`, date && `as of ${date}`].filter(Boolean).join(", ");
      if (!res.results.length) {
        return emptyResponse(`No regulations match "${query}"${scope ? ` (${scope})` : ""}${page > 1 && res.total ? ` on page ${page} of ${res.totalPages}` : ". Regulations use formal wording: try synonyms or fewer words"}.`);
      }
      return listResponse(
        `eCFR search "${query}"${scope ? ` (${scope})` : ""}: ${res.total >= 10_000 ? "10,000+" : res.total} sections, showing ${res.results.length}${res.totalPages > 1 ? ` (page ${res.page} of ${res.totalPages})` : ""}`,
        { items: res.results, total: res.total, meta: { page: res.page, totalPages: res.totalPages } },
      );
    },
  },

  {
    name: "ecfr_section",
    description:
      "Get the text of a federal regulation: a section ('14 CFR 107.51'), a part or subpart ('40 CFR Part 60 Subpart KKKK'), " +
      "or an appendix. Returns the text in force now, or on a past date (back to 2017) with `date`.\n" +
      "Prefer a section or subpart; whole parts can be very long. Long text comes in pieces: pass nextOffset as `offset` to go on.",
    annotations: { title: "eCFR: Regulation Text", readOnlyHint: true },
    parameters: z.object({
      citation: z.string().optional().describe("E.g. '14 CFR 107.51', '29 CFR 1910.134(c)', '40 CFR Part 60 Subpart KKKK'. Or use the fields below"),
      title: titleParam.optional().describe("CFR title, 1-50"),
      section: z.string().optional().describe("Section, e.g. '107.51'"),
      part: z.string().optional().describe("Part, e.g. '107'"),
      subpart: z.string().optional().describe("Subpart letter within the part, e.g. 'B'"),
      appendix: z.string().optional().describe("Appendix name as ecfr_structure gives it, e.g. 'Appendix A-1 to Part 60'"),
      date: dateParam.optional().describe("Text as it was on this date (default: now)"),
      max_length: z.number().int().min(500).max(140_000).default(40_000).describe("Most characters to return (default 40000)"),
      offset: z.number().int().min(0).default(0).describe("Character to start from, for continuing long text"),
    }),
    execute: async ({ citation, title, section, part, subpart, appendix, date, max_length, offset }) => {
      const loc = locate({ citation, title, section, part, subpart, appendix });
      if (typeof loc === "string") return emptyResponse(loc);
      const reg = await getRegulationText({ ...loc, date });
      if (!reg) {
        return emptyResponse(
          `${formatCitation(loc)} wasn't found${date ? ` as of ${date} (it may not have existed yet, and text before 2017 isn't available)` : ""}. ` +
          "Check it with ecfr_structure, or find it with ecfr_search.",
        );
      }
      const full = reg.text;
      if (offset >= full.length) return emptyResponse(`${reg.citation} has ${full.length} characters; offset ${offset} is past the end.`);
      let end = Math.min(full.length, offset + max_length);
      if (end < full.length) {
        // Stop at a paragraph break when there's one in the last fifth.
        const at = full.lastIndexOf("\n\n", end);
        if (at > offset + max_length * 0.8) end = at + 2;
      }
      const truncated = end < full.length;
      const asked = loc.section && reg.location.section !== loc.section ? loc.section : null;
      return recordResponse(
        `${reg.citation}, ${reg.isCurrent ? "in force" : "as it was on"} ${reg.isCurrent ? `as of ${reg.date}` : reg.date}` +
          (truncated || offset ? `: characters ${offset}-${end} of ${full.length}` : ""),
        {
          citation: reg.citation,
          ...(asked ? { note: `${loc.title} CFR ${asked} is a paragraph of this section; the whole section is shown.` } : {}),
          date: reg.date,
          url: reg.url,
          length: full.length,
          ...(truncated ? { nextOffset: end } : {}),
          text: full.slice(offset, end).trimEnd(),
        },
      );
    },
  },

  {
    name: "ecfr_structure",
    description:
      "Table of contents of a CFR title: its chapters and parts, or with `part` the subparts, sections and appendices of that part. " +
      "Shows the section range and text size of each, to pick what to read with ecfr_section.",
    annotations: { title: "eCFR: Table of Contents", readOnlyHint: true },
    parameters: z.object({
      title: titleParam.describe("CFR title, 1-50 (ecfr_titles lists them)"),
      part: z.string().optional().describe("List this part's subparts, sections and appendices, e.g. '107'"),
      chapter: z.string().optional().describe("Only this chapter (Roman numeral), e.g. 'I'. Ignored when part is given"),
      match: z.string().optional().describe("Only entries whose heading contains this text, e.g. 'drinking water'"),
      date: dateParam.optional().describe("Contents as of this date (default: now)"),
    }),
    execute: async ({ title, part, chapter, match, date }) => {
      const res = await getStructure({ title, part, chapter: part ? undefined : chapter, date });
      const where = `title ${title}${part ? ` part ${part}` : chapter ? ` chapter ${chapter}` : ""}`;
      if (!res) return emptyResponse(`No ${where} in the CFR${date ? ` as of ${date}` : ""}. ecfr_structure with only a title lists its parts.`);
      let rows: Record<string, unknown>[] = [];
      let heading = label(res.root);
      if (part) {
        const find = (n: CfrStructureNode): CfrStructureNode | undefined =>
          n.type === "part" ? n : (n.children ?? []).map(find).find(Boolean);
        const node = find(res.root);
        if (!node) return emptyResponse(`No ${where} in the CFR.`);
        heading = `${title} CFR ${label(node)}`;
        contents(node, new Set(["section", "appendix"]), null, rows);
      } else {
        contents(res.root, new Set(["part", "section", "appendix"]), null, rows);
      }
      const all = rows.length;
      if (match) rows = rows.filter(r => String(r.heading).toLowerCase().includes(match.toLowerCase()));
      if (!rows.length) return emptyResponse(match ? `None of the ${all} entries in ${where} contain "${match}". ecfr_search looks in the text itself.` : `${heading} has no contents (it's reserved).`);
      return tableResponse(
        `${heading}: ${match ? `${rows.length} of ${all} entries matching "${match}"` : `${rows.length} entries`} as of ${res.date}`,
        { rows, meta: { date: res.date } },
      );
    },
  },

  {
    name: "ecfr_versions",
    description:
      "Amendment history of federal regulations since 2017: which sections of a title, part or section changed, when, and whether the " +
      "change was substantive. Read an older version with ecfr_section and `date`; find the notice that made the change with fr_search_rules.",
    annotations: { title: "eCFR: Amendment History", readOnlyHint: true },
    parameters: z.object({
      title: titleParam.describe("CFR title, 1-50"),
      part: z.string().optional().describe("Part, e.g. '107'"),
      section: z.string().optional().describe("Section, e.g. '107.51'"),
      since: dateParam.optional().describe("Changes issued on or after this date. Needed when only a title is given"),
      until: dateParam.optional().describe("Changes issued on or before this date"),
      substantive_only: z.boolean().default(false).describe("Leave out changes that don't affect meaning"),
      limit: z.number().int().min(1).max(1000).default(100).describe("Most changes to return, newest first (default 100)"),
    }),
    execute: async ({ title, part, section, since, until, substantive_only, limit }) => {
      if (!part && !section && !since) return emptyResponse("Give a part or section, or a `since` date to see what changed across the title.");
      const res = await getVersions({ title, part, section, since, until });
      const versions = substantive_only ? res.versions.filter(v => v.substantive) : res.versions;
      const range = [since && `since ${since}`, until && `until ${until}`].filter(Boolean).join(" ");
      const where = part || section ? formatCitation({ title, part, section }) : `Title ${title}`;
      if (!versions.length) return emptyResponse(`No ${substantive_only ? "substantive " : ""}changes recorded for ${where}${range ? ` ${range}` : ""}.`);
      const shown = versions.slice(0, limit);
      return tableResponse(
        `${where}: ${versions.length}${res.complete ? "" : "+"} ${substantive_only ? "substantive " : ""}change(s)${range ? ` ${range}` : " since 2017"}, latest ${versions[0].date}` +
          (shown.length < versions.length ? `; showing the newest ${shown.length}` : ""),
        {
          rows: shown.map(v => ({
            date: v.date,
            [v.type === "appendix" ? "appendix" : "section"]: v.identifier,
            heading: v.name.replace(/\s+/g, " ").trim(),
            subpart: v.subpart,
            substantive: v.substantive,
            removed: v.removed || null,
          })),
          total: versions.length,
          meta: { url: ecfrUrl({ title, part: part ?? section?.split(".")[0], section }), ...(res.complete ? {} : { note: "Only part of a very long history was read; narrow it with since/until." }) },
        },
      );
    },
  },

  {
    name: "ecfr_titles",
    description: "List the 50 titles of the Code of Federal Regulations with their subjects and when each was last amended.",
    annotations: { title: "eCFR: Titles", readOnlyHint: true },
    parameters: z.object({}),
    execute: async () => {
      const titles = await listTitles();
      if (!titles.length) return emptyResponse("eCFR returned no titles.");
      const latest = titles.filter(t => t.latest_amended_on).sort((a, b) => b.latest_amended_on!.localeCompare(a.latest_amended_on!))[0];
      return tableResponse(
        `${titles.length} CFR titles${latest ? `; most recently amended: title ${latest.number} (${latest.name}) on ${latest.latest_amended_on}` : ""}`,
        { rows: titles.map(t => ({ title: t.number, name: t.name, lastAmended: t.latest_amended_on, upToDateAsOf: t.up_to_date_as_of, reserved: t.reserved || null })) },
      );
    },
  },

  {
    name: "ecfr_agencies",
    description: "List federal agencies and the CFR titles and chapters each one writes. Filter by name or acronym with `query`.",
    annotations: { title: "eCFR: Agencies", readOnlyHint: true },
    parameters: z.object({
      query: z.string().optional().describe("Agency acronym or part of its name, e.g. 'EPA', 'aviation'"),
    }),
    execute: async ({ query }) => {
      const agencies = query ? await findAgencies(query) : await flattenAgencies();
      if (!agencies.length) return emptyResponse(query ? `No agency matches "${query}".` : "eCFR returned no agencies.");
      return tableResponse(
        `${agencies.length} agenc${agencies.length === 1 ? "y" : "ies"}${query ? ` matching "${query}"` : ""}`,
        { rows: agencies.map(a => ({ name: a.name, acronym: a.short_name, slug: a.slug, parent: a.parent, regulations: cfrRefs(a) })) },
      );
    },
  },
];
