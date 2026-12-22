/**
 * Builds the draft release's notes, for the Prepare Release workflow.
 *
 *   node scripts/release-notes.mjs --upgrade upgrade.md --generated generated.md --owner lzinga --out notes.md
 *
 * The upgrade notes come first, then GitHub's generated list of merged PRs. That list
 * credits every PR; here the owner's own PRs lose the "by @owner", and the owner and
 * bots are left out of New Contributors, so the names that remain are contributors'.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const PR_LINE = /^(\* .*) by @(\S+) in (https:\/\/\S+)$/;
const FIRST_PR_LINE = /^\* @(\S+) made their first contribution in /;
const NEW_CONTRIBUTORS = "## New Contributors";

/**
 * Takes the owner's and bots' credits out of GitHub's generated notes.
 *
 * @param {string} notes body from the releases/generate-notes API
 * @param {string} owner GitHub login, matched in any letter case
 * @returns {string}
 */
export function creditOthers(notes, owner) {
  const isOwner = login => login.toLowerCase() === owner.toLowerCase();
  const lines = notes.replace(/\r\n/g, "\n").split("\n").flatMap(line => {
    const first = FIRST_PR_LINE.exec(line);
    if (first) return isOwner(first[1]) || first[1].endsWith("[bot]") ? [] : [line];
    const pr = PR_LINE.exec(line);
    return [pr && isOwner(pr[2]) ? `${pr[1]} in ${pr[3]}` : line];
  });
  const heading = lines.indexOf(NEW_CONTRIBUTORS);
  if (heading !== -1 && !lines[heading + 1]?.startsWith("* ")) lines.splice(heading, lines[heading + 1] === "" ? 2 : 1);
  return lines.join("\n");
}

/**
 * @param {string} upgrade the changelog's upgrade notes; may be empty
 * @param {string} generated body from the releases/generate-notes API
 * @param {string} owner GitHub login
 * @returns {string} the draft release's body
 */
export function draftNotes(upgrade, generated, owner) {
  return `${[upgrade.trim(), creditOthers(generated, owner).trim()].filter(Boolean).join("\n\n")}\n`;
}

function arg(argv, name) {
  const i = argv.indexOf(name);
  const value = i === -1 ? undefined : argv[i + 1];
  if (!value) throw new Error("Usage: node scripts/release-notes.mjs --upgrade <file> --generated <file> --owner <login> --out <file>");
  return value;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [upgrade, generated, owner, out] = ["--upgrade", "--generated", "--owner", "--out"].map(n => arg(process.argv.slice(2), n));
    writeFileSync(out, draftNotes(readFileSync(upgrade, "utf8"), readFileSync(generated, "utf8"), owner));
  } catch (err) {
    console.error(`::error::${err.message}`);
    process.exit(1);
  }
}
