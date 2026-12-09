/**
 * vaquill module metadata.
 */

import type { ModuleMeta } from "../../shared/types.js";

export default {
  name: "vaquill",
  displayName: "Vaquill AI",
  category: "Legislative",
  description: "Full text of US statutes, regulations and court opinions, searchable by meaning, with source links. Optional: active only when VAQUILL_API_KEY is set",
  toolPrefix: "vaquill_",
  auth: { envVar: "VAQUILL_API_KEY", signup: "https://www.vaquill.ai" },
  workflow: "vaquill_search_statutes to find sections then vaquill_statute_section for full text; vaquill_search_cases to find opinions then vaquill_get_opinion for full text",
  tips: "Use statutes search for what a law says and cases search for how courts read it. Pass the actId from a statute hit to vaquill_statute_section, and an opinionId from a case passage to vaquill_get_opinion. Hits carry source links; quote the citation shown.",
  domains: ["legislation", "justice"],
  crossRef: [
    { question: "legislation", route: "vaquill_search_statutes, vaquill_statute_section (enacted statute and regulation text behind a bill or rule)" },
    { question: "executive actions", route: "vaquill_search_statutes (codified regulation text), vaquill_search_cases (court opinions on agency action)" },
  ],
  reference: {
    docs: {
      "API Docs": "https://docs.vaquill.ai",
      "Vaquill AI": "https://www.vaquill.ai",
    },
  },
} satisfies ModuleMeta;
