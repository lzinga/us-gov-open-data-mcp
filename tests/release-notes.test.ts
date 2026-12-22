/**
 * scripts/release-notes.mjs: draft release notes credit contributors, not the repository's owner or bots.
 */

import { describe, it, expect } from "vitest";
import { creditOthers, draftNotes } from "../scripts/release-notes.mjs";

const PULL = "https://github.com/lzinga/us-gov-open-data-mcp/pull";

describe("creditOthers", () => {
  it("removes the owner's name from their own PRs and keeps everyone else's", () => {
    const notes = [
      "## What's Changed",
      `* Add eCFR module by @lzinga in ${PULL}/61`,
      `* fix(epa): filter by state by @richardadonnell in ${PULL}/38`,
      `* Another by @LZinga in ${PULL}/62`,
      "",
      "**Full Changelog**: https://github.com/lzinga/us-gov-open-data-mcp/compare/v2026.10.8...v2026.12.22",
    ].join("\n");
    expect(creditOthers(notes, "lzinga")).toBe([
      "## What's Changed",
      `* Add eCFR module in ${PULL}/61`,
      `* fix(epa): filter by state by @richardadonnell in ${PULL}/38`,
      `* Another in ${PULL}/62`,
      "",
      "**Full Changelog**: https://github.com/lzinga/us-gov-open-data-mcp/compare/v2026.10.8...v2026.12.22",
    ].join("\n"));
  });

  it("leaves mentions inside a title, and names that only start like the owner's", () => {
    const notes = `* Revert the change by @lzinga in main by @other in ${PULL}/1\n* Fix by @lzinga-fan in ${PULL}/2`;
    expect(creditOthers(notes, "lzinga")).toBe(notes);
  });

  it("lists only people other than the owner as new contributors", () => {
    const notes = [
      "## New Contributors",
      `* @chenyangsu made their first contribution in ${PULL}/44`,
      `* @dependabot[bot] made their first contribution in ${PULL}/63`,
      `* @lzinga made their first contribution in ${PULL}/1`,
      "",
      "**Full Changelog**: x",
    ].join("\n");
    expect(creditOthers(notes, "lzinga"))
      .toBe(`## New Contributors\n* @chenyangsu made their first contribution in ${PULL}/44\n\n**Full Changelog**: x`);
  });

  it("drops the New Contributors heading when nobody is left under it", () => {
    const notes = `* Fix in ${PULL}/2\n\n## New Contributors\r\n* @dependabot[bot] made their first contribution in ${PULL}/63\r\n\r\n**Full Changelog**: x`;
    expect(creditOthers(notes, "lzinga")).toBe(`* Fix in ${PULL}/2\n\n**Full Changelog**: x`);
  });
});

describe("draftNotes", () => {
  it("puts the upgrade notes first, or leaves them out when there are none", () => {
    const generated = `## What's Changed\n* Fix by @lzinga in ${PULL}/2\n`;
    expect(draftNotes("## Upgrading\n\n- Node 22.\n", generated, "lzinga"))
      .toBe(`## Upgrading\n\n- Node 22.\n\n## What's Changed\n* Fix in ${PULL}/2\n`);
    expect(draftNotes("", generated, "lzinga")).toBe(`## What's Changed\n* Fix in ${PULL}/2\n`);
  });
});
