/**
 * Vaquill AI SDK: typed client for US statutes, regulations and case law text.
 *
 * Standalone: no MCP server required. Usage:
 *
 *   import { searchStatutes, getStatuteSectionBody } from "us-gov-open-data-mcp/sdk/vaquill";
 *
 *   const hits = await searchStatutes({ query: "notice of termination residential lease", limit: 5 });
 *   const body = await getStatuteSectionBody(hits.results[0].actId);
 *
 * Requires VAQUILL_API_KEY env var (sent as a Bearer token). Without it the
 * module stays inactive and nothing is requested.
 * Docs: https://docs.vaquill.ai
 */

import { createClient } from "../../shared/client.js";

// ─── Client ──────────────────────────────────────────────────────────

const api = createClient({
  baseUrl: "https://api.vaquill.ai",
  name: "vaquill",
  auth: { type: "header", envParams: { Authorization: "VAQUILL_API_KEY" }, prefix: "Bearer " },
  rateLimit: { perSecond: 3, burst: 6 },
  cacheTtlMs: 60 * 60 * 1000, // 1 hour
});

// ─── Types ───────────────────────────────────────────────────────────

/** One statute or regulation section hit. */
export interface VaquillStatuteHit {
  actId: string;
  citation?: string;
  title?: string;
  sectionTitle?: string;
  excerpt?: string;
  sourceUrl?: string;
  htmlUrl?: string;
  [key: string]: unknown;
}

export interface VaquillStatuteSearchResponse {
  results: VaquillStatuteHit[];
  [key: string]: unknown;
}

/** One passage of a case opinion matching the query. */
export interface VaquillCasePassage {
  opinionId?: string | number;
  text?: string;
  [key: string]: unknown;
}

/** One case search hit. */
export interface VaquillCaseHit {
  citation?: string;
  title?: string;
  passages?: VaquillCasePassage[];
  url?: string;
  [key: string]: unknown;
}

export interface VaquillCaseSearchResponse {
  results: VaquillCaseHit[];
  [key: string]: unknown;
}

// ─── Public API ──────────────────────────────────────────────────────

/** Search US statutes and regulations by meaning or keyword. */
export async function searchStatutes(params: {
  query: string;
  limit?: number;
  excerptChars?: number;
}): Promise<VaquillStatuteSearchResponse> {
  const body: Record<string, unknown> = { query: params.query };
  if (params.limit !== undefined) body.limit = params.limit;
  if (params.excerptChars !== undefined) body.excerptChars = params.excerptChars;
  return api.post<VaquillStatuteSearchResponse>("/api/v1/us/statutes/search", body);
}

/** Get the full text of one statute or regulation section by its actId. */
export async function getStatuteSectionBody(actId: string): Promise<Record<string, unknown>> {
  return api.get<Record<string, unknown>>(`/api/v1/us/statutes/section/${encodeURIComponent(actId)}/body`);
}

/** Search US court opinions; each hit carries matching passages. */
export async function searchCases(params: {
  query: string;
  limit?: number;
  passages?: number;
}): Promise<VaquillCaseSearchResponse> {
  const body: Record<string, unknown> = { query: params.query };
  if (params.limit !== undefined) body.limit = params.limit;
  if (params.passages !== undefined) body.passages = params.passages;
  return api.post<VaquillCaseSearchResponse>("/api/v1/us/cases/search", body);
}

/** Get the full text of one court opinion by its opinion ID. */
export async function getOpinion(opinionId: string): Promise<Record<string, unknown>> {
  return api.get<Record<string, unknown>>(`/api/v1/us/opinions/${encodeURIComponent(opinionId)}`);
}

export function clearCache(): void {
  api.clearCache();
}
