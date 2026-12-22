/**
 * Size budget for the MCP instructions, which stay in the model's context
 * for the whole session. If a change needs more room, trim something else
 * or raise the budget deliberately in the same change.
 */

import { describe, it, expect } from "vitest";
import { CODE_MODE_GUIDE, RULES } from "../src/server/curated-guides.js";
import { buildInstructions } from "../src/server/instructions.js";
import type { ApiModule } from "../src/shared/types.js";
import { moduleDirs, getModule } from "./helpers.js";

/**
 * All 43 modules measured 66,901 characters (~16K tokens) when this budget was
 * last raised, for the overview that now opens the instructions. This leaves
 * room for one or two more modules.
 */
const TOTAL_BUDGET_CHARS = 69_000;
/** The largest module block (congress) measured 1,493 characters. */
const MODULE_BLOCK_BUDGET_CHARS = 1_600;

const modules = moduleDirs.map(d => getModule(d) as unknown as ApiModule);

describe("instructions size", () => {
  it(`stays under ${TOTAL_BUDGET_CHARS} characters with every module loaded`, () => {
    expect(buildInstructions(modules).length).toBeLessThanOrEqual(TOTAL_BUDGET_CHARS);
  });

  it.each(modules.map(m => [m.name, m] as const))(`%s: module block stays under ${MODULE_BLOCK_BUDGET_CHARS} characters`, (_name, mod) => {
    const block = buildInstructions([mod]).split(`== ${mod.displayName.toUpperCase()} ==`)[1];
    expect(block.length).toBeGreaterThan(0);
    expect(block.length).toBeLessThanOrEqual(MODULE_BLOCK_BUDGET_CHARS);
  });

  // Some clients keep only the first 4,096 characters, older versions 2,048.
  it("puts the list of sources and the rules in the first 2,048 characters, and the code-mode guide in the first 4,096", () => {
    const text = buildInstructions(modules);
    const start = text.slice(0, 2048);
    expect(modules.filter(m => !start.includes(m.name)).map(m => m.name)).toEqual([]);
    expect(start).toContain(RULES);
    expect(text.slice(0, 4096)).toContain(CODE_MODE_GUIDE);
  });

  it("starts with how to call tools in discovery mode, where tools/list doesn't show them", () => {
    expect(buildInstructions(modules, { discovery: true, toolCount: 360 })).toMatch(/^== TOOL DISCOVERY ==/);
  });

  it("doesn't repeat tool names that tools/list already provides", () => {
    const text = buildInstructions(modules);
    expect(text).not.toMatch(/^Tools: /m);
  });
});
