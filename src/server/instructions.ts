/**
 * Instructions builder — auto-generates the full MCP instructions string from module metadata.
 *
 * The routing table section is derived from each module's `crossRef` hints.
 * Curated content (Code Mode, Rules) is included unchanged.
 *
 * Order matters: some clients keep only the first 4,096 characters (or
 * 2,048), so what every answer needs comes first and per-module details last.
 */

import { QUESTION_TYPES, authEnvVars, type ApiModule } from "../shared/types.js";
import { CODE_MODE_GUIDE, RULES } from "./curated-guides.js";

/** One-line auth note for a module's instruction block. */
export function authNote(m: Pick<ApiModule, "auth">): string {
  if (!m.auth) return "No key required.";
  const vars = authEnvVars(m.auth).join(", ");
  return m.auth.optional
    ? `Works without a key; set ${vars} for higher rate limits.`
    : `Requires ${vars}.`;
}

/**
 * Build the full MCP instructions string from module metadata.
 *
 * Structure:
 *   1. Overview: every loaded source by category
 *   2. Rules (curated)
 *   3. Code Mode guide (curated)
 *   4. Auto-generated cross-reference routing table (from crossRef metadata)
 *   5. Per-module blocks (displayName, description, workflow, tips, auth)
 */
export function buildInstructions(
  modules: ApiModule[],
  opts: { discovery?: boolean; toolCount?: number } = {},
): string {
  const sections: string[] = [];

  if (opts.discovery) {
    sections.push(
      "== TOOL DISCOVERY ==\n" +
      `This server lists only find_tools, call_tool, code_mode and clear_cache. Its ${opts.toolCount ?? "data"} data tools ` +
      "are reached through them: find_tools searches by keyword and returns names, descriptions and input schemas, " +
      "and call_tool({ name, arguments }) runs one. Tool names mentioned below are run with call_tool.",
    );
  }

  // ── Sections 1-4: what applies to every question ──
  sections.push(buildOverview(modules), RULES, CODE_MODE_GUIDE, buildRoutingTable(modules));

  // ── Section 5: Per-module blocks ──
  // Tool names aren't listed: clients already get them, with descriptions,
  // from tools/list, and the lists were over 10% of these instructions.
  for (const m of modules) {
    sections.push(
      [
        `== ${m.displayName.toUpperCase()} ==`,
        m.description,
        m.workflow && `Workflow: ${m.workflow}`,
        m.tips,
        authNote(m),
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }

  return sections.join("\n\n");
}

/** The loaded sources by category, with the tool prefix where it isn't the source's name. */
function buildOverview(modules: ApiModule[]): string {
  const byCategory = new Map<string, string[]>();
  for (const m of modules) {
    const names = byCategory.get(m.category) ?? [];
    byCategory.set(m.category, names);
    const prefix = m.toolPrefix.replace(/_$/, "");
    names.push(prefix === m.name.replace(/-/g, "_") ? m.name : `${m.name} (${m.toolPrefix}*)`);
  }
  return [
    `U.S. government open data: ${modules.length} sources. Tool names start with their source. After the rules: which sources answer which question, then details per source.`,
    ...[...byCategory].map(([category, names]) => `${category}: ${names.join(", ")}`),
  ].join("\n");
}

/**
 * Auto-generate the cross-reference routing table from module `crossRef` metadata.
 *
 * Groups RouteHints by question type across all modules, producing lines like:
 *   DEBT/DEFICIT → FRED(FYFSGDA188S, GDP) + Treasury(debt_to_penny, avg_interest_rates)
 *
 * Question types are output in QUESTION_TYPES order (topic-clustered),
 * not alphabetically, to preserve the reader-friendly grouping.
 */
function buildRoutingTable(modules: ApiModule[]): string {
  // Collect all hints grouped by question type
  const questionMap = new Map<string, { displayName: string; route: string }[]>();

  for (const mod of modules) {
    if (!mod.crossRef) continue;
    for (const hint of mod.crossRef) {
      const key = hint.question;
      if (!questionMap.has(key)) questionMap.set(key, []);
      questionMap.get(key)!.push({
        displayName: mod.displayName,
        route: hint.route,
      });
    }
  }

  const lines: string[] = [
    "== CROSS-REFERENCING GUIDE ==",
    'Always cross-reference 2+ sources. Before responding: "What other data would make this more complete?"',
    "",
    "=== ROUTING TABLE ===",
    "Question type \u2192 Primary sources + Enrichment sources",
    "",
  ];

  // Output in QUESTION_TYPES order (topic-clustered, not alphabetical)
  for (const question of QUESTION_TYPES) {
    const entries = questionMap.get(question);
    if (!entries?.length) continue;

    const routeStr = entries
      .map((e) => `${e.displayName}(${e.route})`)
      .join(" + ");
    lines.push(`${question.toUpperCase()} \u2192 ${routeStr}`);
  }

  return lines.join("\n");
}
