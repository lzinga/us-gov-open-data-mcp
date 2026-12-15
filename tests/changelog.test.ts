/**
 * scripts/changelog.mjs: the Unreleased section moves under the release's heading.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { releaseChangelog } from "../scripts/changelog.mjs";

const INTRO = "# Changelog\n\nWhat upgrading requires.\n\n";

describe("releaseChangelog", () => {
  it("moves Unreleased under the version and leaves an empty Unreleased", () => {
    const text = `${INTRO}## Unreleased\n\n### Breaking changes\n\n- Node 22.\n\n## 2026.9.1 (2026-09-01)\n\n- Old.\n`;
    const { changelog, notes } = releaseChangelog(text, "2026.12.14", "2026-12-14");
    expect(notes).toBe("### Breaking changes\n\n- Node 22.");
    expect(changelog).toBe(
      `${INTRO}## Unreleased\n\n## 2026.12.14 (2026-12-14)\n\n### Breaking changes\n\n- Node 22.\n\n## 2026.9.1 (2026-09-01)\n\n- Old.\n`,
    );
  });

  it("works when Unreleased is the last section", () => {
    const { changelog } = releaseChangelog(`${INTRO}## Unreleased\n\n- A.\n`, "2026.12.14", "2026-12-14");
    expect(changelog).toBe(`${INTRO}## Unreleased\n\n## 2026.12.14 (2026-12-14)\n\n- A.\n`);
  });

  it("adds no version section when Unreleased is empty", () => {
    const text = `${INTRO}## Unreleased\n\n## 2026.9.1 (2026-09-01)\n\n- Old.\n`;
    const { changelog, notes } = releaseChangelog(text, "2026.12.14", "2026-12-14");
    expect(notes).toBe("");
    expect(changelog).toBe(text);
  });

  it("refuses a file without Unreleased, or a version it already has", () => {
    expect(() => releaseChangelog(`${INTRO}## 2026.9.1\n`, "2026.12.14", "2026-12-14")).toThrow(/no "## Unreleased"/);
    expect(() => releaseChangelog(`${INTRO}## Unreleased\n\n- A.\n\n## 2026.12.14 (2026-12-14)\n`, "2026.12.14", "2026-12-14"))
      .toThrow(/already has a section for 2026\.12\.14/);
  });

  it("refuses a version that isn't plain X.Y.Z", () => {
    for (const v of ["2026.12", "v2026.12.14", "2026.12.14-2", "(a+)+$", "2026.12.14\\"]) {
      expect(() => releaseChangelog(`${INTRO}## Unreleased\n\n- A.\n`, v, "2026-12-14")).toThrow(/not a plain X\.Y\.Z/);
    }
  });

  it("does not mistake a longer version for the one being released", () => {
    const text = `${INTRO}## Unreleased\n\n- A.\n\n## 2026.12.141 (2026-12-01)\n\n- Old.\n`;
    expect(() => releaseChangelog(text, "2026.12.14", "2026-12-14")).not.toThrow();
  });

  it("the repository's CHANGELOG.md has an Unreleased section", () => {
    expect(() => releaseChangelog(readFileSync("CHANGELOG.md", "utf8"), "9999.1.1", "9999-01-01")).not.toThrow();
  });
});
