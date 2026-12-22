/**
 * ecfr module metadata.
 */

import type { ModuleMeta } from "../../shared/types.js";

export default {
  name: "ecfr",
  displayName: "eCFR (Code of Federal Regulations)",
  category: "Legislative",
  description: "The regulations in force: current text of all 50 CFR titles, updated daily, with past versions back to 2017",
  toolPrefix: "ecfr_",
  workflow: "ecfr_search → ecfr_section for the text; ecfr_structure to browse a title or part; ecfr_versions for what changed",
  tips:
    "Cite as '14 CFR 107.51'. Regulations use formal terms ('unmanned aircraft', not 'drone'). " +
    "The CFR is the rule in force; fr_search_rules finds the notices that changed it, congress_* the statute behind it.",
  domains: ["legislation"],
  crossRef: [
    { question: "legislation", route: "ecfr_search, ecfr_section (text of the regulations in force), ecfr_versions (amendments)" },
    { question: "health", route: "ecfr_search with agency 'FDA' or 'CMS' (drug, device, Medicare rules)" },
    { question: "energy/climate", route: "ecfr_search with agency 'EPA' (40 CFR emission and water limits)" },
    { question: "banking", route: "ecfr_search in title 12 (bank capital, lending, consumer credit rules)" },
    { question: "workplace safety", route: "ecfr_section 29 CFR 1910 and 1926 (OSHA standards behind dol_osha_* citations)" },
    { question: "transportation", route: "ecfr_search in titles 14 (aviation) and 49 (road, rail)" },
  ],
  reference: {
    commonTitles: {
      7: "Agriculture", 12: "Banks and Banking", 14: "Aeronautics and Space (FAA, NASA)", 16: "Commercial Practices (FTC, CPSC)",
      17: "Commodity and Securities Exchanges (CFTC, SEC)", 20: "Employees' Benefits (Social Security)", 21: "Food and Drugs (FDA, DEA)",
      24: "Housing and Urban Development", 26: "Internal Revenue (IRS)", 29: "Labor (OSHA, wage and hour)",
      40: "Protection of Environment (EPA)", 42: "Public Health (CMS, HHS)", 45: "Public Welfare (HHS, HIPAA)",
      47: "Telecommunication (FCC)", 48: "Federal Acquisition Regulations (FAR)", 49: "Transportation (DOT)",
    },
    docs: {
      "API Docs": "https://www.ecfr.gov/developers/documentation/api/v1",
      "About the eCFR": "https://www.ecfr.gov/reader-aids/using-ecfr",
    },
  },
} satisfies ModuleMeta;
