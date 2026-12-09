/**
 * vaquill MCP tools.
 */

import { z } from "zod";
import type { Tool } from "fastmcp";
import { searchStatutes, getStatuteSectionBody, searchCases, getOpinion } from "./sdk.js";
import { listResponse, recordResponse, emptyResponse } from "../../shared/response.js";

export const tools: Tool<any, any>[] = [
  {
    name: "vaquill_search_statutes",
    description:
      "Search US statutes and regulations by meaning or keyword. Returns the matching sections with citation, title, an excerpt and a source link.\n" +
      "Use the returned actId with vaquill_statute_section to read the full section text.",
    annotations: { title: "Vaquill AI: Search Statutes", readOnlyHint: true },
    parameters: z.object({
      query: z.string().describe("What to find, in plain words or keywords (e.g. 'notice required to terminate a residential lease')"),
      limit: z.number().int().min(1).max(25).optional().describe("Maximum results to return (default 10)"),
      excerptChars: z.number().int().min(0).max(2000).optional().describe("Characters of excerpt text per result (default 400)"),
    }),
    execute: async ({ query, limit, excerptChars }) => {
      const data = await searchStatutes({ query, limit: limit ?? 10, excerptChars: excerptChars ?? 400 });
      if (!data.results?.length) return emptyResponse(`No statute or regulation sections found for '${query}'.`);
      return listResponse(`Found ${data.results.length} statute or regulation sections matching '${query}'`, {
        items: data.results.map(r => ({
          actId: r.actId,
          citation: r.citation,
          title: r.title,
          sectionTitle: r.sectionTitle,
          excerpt: r.excerpt,
          url: r.sourceUrl ?? r.htmlUrl,
        })),
      });
    },
  },

  {
    name: "vaquill_statute_section",
    description: "Get the full text of one statute or regulation section by its actId (from vaquill_search_statutes).",
    annotations: { title: "Vaquill AI: Statute Section Text", readOnlyHint: true },
    parameters: z.object({
      actId: z.string().describe("actId of the section, as returned by vaquill_search_statutes"),
    }),
    execute: async ({ actId }) => {
      const data = await getStatuteSectionBody(actId);
      return recordResponse(`Statute or regulation section: ${actId}`, data);
    },
  },

  {
    name: "vaquill_search_cases",
    description:
      "Search US court opinions by meaning or keyword. Returns cases with citation, title, a link and the passages that match.\n" +
      "Use an opinionId from a passage with vaquill_get_opinion to read the full opinion.",
    annotations: { title: "Vaquill AI: Search Cases", readOnlyHint: true },
    parameters: z.object({
      query: z.string().describe("The legal question or phrase to find (e.g. 'implied warranty of habitability tenant remedy')"),
      limit: z.number().int().min(1).max(25).optional().describe("Maximum cases to return (default 10)"),
      passages: z.number().int().min(1).max(10).optional().describe("Matching passages per case (default 2)"),
    }),
    execute: async ({ query, limit, passages }) => {
      const data = await searchCases({ query, limit: limit ?? 10, passages: passages ?? 2 });
      if (!data.results?.length) return emptyResponse(`No cases found for '${query}'.`);
      return listResponse(`Found ${data.results.length} cases matching '${query}'`, {
        items: data.results.map(r => ({
          citation: r.citation,
          title: r.title,
          url: r.url,
          passages: (r.passages ?? []).map(p => ({ opinionId: p.opinionId, text: p.text })),
        })),
      });
    },
  },

  {
    name: "vaquill_get_opinion",
    description: "Get the full text of one US court opinion by its opinionId (from the passages in vaquill_search_cases).",
    annotations: { title: "Vaquill AI: Opinion Text", readOnlyHint: true },
    parameters: z.object({
      opinionId: z.string().describe("opinionId of the opinion, as returned in vaquill_search_cases passages"),
    }),
    execute: async ({ opinionId }) => {
      const data = await getOpinion(opinionId);
      return recordResponse(`Court opinion: ${opinionId}`, data);
    },
  },
];
