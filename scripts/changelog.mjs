/**
 * Rolls CHANGELOG.md's "## Unreleased" section into a release, for the
 * Prepare Release workflow.
 *
 *   node scripts/changelog.mjs --release 2026.12.14 [--date 2026-12-14] [--notes-file notes.md]
 *
 * Renames the Unreleased section's content to "## <version> (<date>)", leaves
 * an empty "## Unreleased" above it, and writes that content to --notes-file
 * (empty when there was nothing to note) for the draft GitHub release.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const UNRELEASED = /^## Unreleased[ \t]*$/m;
const VERSION = /^\d+\.\d+\.\d+$/;

/**
 * Moves the Unreleased section under a version heading.
 *
 * @param {string} text CHANGELOG.md contents
 * @param {string} version e.g. "2026.12.14"
 * @param {string} date ISO date, e.g. "2026-12-14"
 * @returns {{ changelog: string, notes: string }} the new file and the released section's body
 */
export function releaseChangelog(text, version, date) {
  if (!VERSION.test(version)) throw new Error(`"${version}" is not a plain X.Y.Z version.`);
  const m = UNRELEASED.exec(text);
  if (!m) throw new Error('CHANGELOG.md has no "## Unreleased" heading.');
  const heading = `## ${version}`;
  if (text.split("\n").some(line => line === heading || line.startsWith(`${heading} `))) {
    throw new Error(`CHANGELOG.md already has a section for ${version}.`);
  }
  const bodyStart = m.index + m[0].length;
  const next = text.slice(bodyStart).search(/^## /m);
  const bodyEnd = next === -1 ? text.length : bodyStart + next;
  const notes = text.slice(bodyStart, bodyEnd).trim();
  const head = text.slice(0, m.index);
  const tail = text.slice(bodyEnd);
  const released = notes ? `## ${version} (${date})\n\n${notes}\n\n` : "";
  return { changelog: `${head}## Unreleased\n\n${released}${tail}`.replace(/\n*$/, "\n"), notes };
}

function arg(argv, name) {
  const i = argv.indexOf(name);
  return i === -1 ? undefined : argv[i + 1];
}

function main(argv) {
  const version = arg(argv, "--release");
  if (!version) throw new Error("Usage: node scripts/changelog.mjs --release <version> [--date YYYY-MM-DD] [--notes-file <path>]");
  const date = arg(argv, "--date") ?? new Date().toISOString().slice(0, 10);
  const file = arg(argv, "--file") ?? "CHANGELOG.md";
  const { changelog, notes } = releaseChangelog(readFileSync(file, "utf8"), version, date);
  writeFileSync(file, changelog);
  const notesFile = arg(argv, "--notes-file");
  if (notesFile) writeFileSync(notesFile, notes ? `## Upgrading\n\n${notes}\n` : "");
  console.log(notes ? `CHANGELOG.md: moved Unreleased to ${version}.` : "CHANGELOG.md: nothing under Unreleased.");
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`::error::${err.message}`);
    process.exit(1);
  }
}
