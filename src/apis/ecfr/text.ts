/**
 * eCFR XML → plain text.
 *
 * The full-text endpoint returns GPO's XML. Dropping its tags would change
 * what it says: "m<SU>2</SU>" would become "m2" and "10<sup>6</sup>" "106",
 * and table cells would run together. So superscripts, subscripts and
 * fractions are written out (m^2, H_2 O, 59 1/2), tables become Markdown rows,
 * and formulas, which are only published as images, are marked with their URL.
 */

import { XMLParser } from "fast-xml-parser";
import { decode } from "he";

/** A node in fast-xml-parser's ordered output: `{ TAG: children, ":@": attributes }` or `{ "#text": … }`. */
type Node = Record<string, unknown>;

const parser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: "",
  trimValues: false,
  parseTagValue: false,
  parseAttributeValue: false,
  processEntities: false, // decoded with `he` below; the parser caps how many entities it will expand
});

const IMAGE_HOST = "https://www.ecfr.gov";

const tagOf = (n: Node) => Object.keys(n).find(k => k !== ":@") ?? "";
const kids = (n: Node) => (Array.isArray(n[tagOf(n)]) ? (n[tagOf(n)] as Node[]) : []);
const attr = (n: Node, name: string) => (n[":@"] as Record<string, string> | undefined)?.[name];

/** Structural divisions: DIV1 (title) … DIV8 (section), DIV9 (appendix). Plain <DIV> is an HTML wrapper. */
const DIVISION = /^DIV\d$/;
/** Containers whose children are blocks of their own. */
const CONTAINERS = new Set(["DIV", "EXTRACT", "NOTE", "EDNOTE", "EFFDNOT", "EXAMPLE", "AUTH", "SOURCE", "CROSSREF", "FTNT", "BOXTXT", "LEGEND", "SCOL2", "APPRO", "PARAUTH", "SECAUTH", "WIDTH", "#document"]);
const HEADINGS = /^(HEAD|HD\d)$/;

/** "^2", "_t", or "^(a b)" when the content isn't a single token. */
const mark = (symbol: string, text: string) => (/^[\p{L}\p{N}.,+\-−–*′]+$/u.test(text) ? symbol + text : `${symbol}(${text})`);

function inline(nodes: Node[]): string {
  let out = "";
  for (const n of nodes) {
    const tag = tagOf(n);
    if (tag === "#text") { out += decode(String(n["#text"])).replace(/\s+/g, " "); continue; }
    const inner = inline(kids(n)).trim();
    const type = attr(n, "T");
    if (tag === "SU" || tag === "sup" || (tag === "E" && type === "51")) {
      if (inner) out = out.trimEnd() + mark("^", inner);
    } else if (tag === "sub" || (tag === "E" && (type === "52" || type === "54"))) {
      if (inner) out = out.trimEnd() + mark("_", inner);
    } else if (tag === "FR") {
      out = out.trimEnd();
      out += (/[\p{L}\p{N})]$/u.test(out) ? " " : "") + inner; // "59 1/2", but "(3/16 in.)"
    } else if (tag === "br") {
      out += " ";
    } else if (tag === "img") {
      out += `[image: ${imageUrl(attr(n, "src"))}]`;
    } else {
      out += inline(kids(n)); // untrimmed: <I>Note: </I>text
    }
  }
  // Fractions in tables are set as <sup>1</sup>⁄<sub>2</sub>.
  return out.replace(/(^|[\p{L}\p{N})])?\^(\d+)⁄_(\d+)/gu, (_, before, a, b) => `${before ? `${before} ` : ""}${a}/${b}`);
}

const imageUrl = (src: string | undefined) => (src?.startsWith("/") ? IMAGE_HOST + src : src ?? "unknown");
const tidy = (s: string) => s.replace(/[ \t\n]+/g, " ").trim();

function images(nodes: Node[]): string[] {
  return nodes.flatMap(n => (tagOf(n) === "img" ? [imageUrl(attr(n, "src"))] : images(kids(n))));
}

function find(nodes: Node[], tag: string): Node[] {
  return nodes.flatMap(n => (tagOf(n) === tag ? [n] : find(kids(n), tag)));
}

/** A table as Markdown rows. Spanning header cells and rowspans repeat their value; footers become notes. */
function table(node: Node): string[] {
  const out: string[] = [];
  for (const caption of find(kids(node), "CAPTION")) {
    const parts: string[] = [];
    blocks(kids(caption), parts);
    if (parts.length) out.push(parts.join(" "));
  }

  const notes = find(kids(node), "TFOOT").flatMap(f => find(kids(f), "TR"));
  const headRows = new Set(find(kids(node), "THEAD").flatMap(h => find(kids(h), "TR")));
  const rows = find(kids(node), "TR").filter(r => !notes.includes(r));
  const lines: string[] = [];
  const held: { value: string; left: number }[] = []; // cells carried down by rowspan, by column
  let columns = 0;
  let headerDone = false;

  for (const row of rows) {
    const isHead = headRows.has(row);
    const cells: string[] = [];
    const takeHeld = () => {
      while (held[cells.length]?.left > 0) { held[cells.length].left--; cells.push(held[cells.length].value); }
    };
    for (const cell of kids(row).filter(c => /^T[DH]$/.test(tagOf(c)))) {
      takeHeld();
      const value = tidy(inline(kids(cell))).replace(/[\\|]/g, "\\$&");
      const colspan = Math.min(Number(attr(cell, "colspan")) || 1, 50);
      const rowspan = Math.min(Number(attr(cell, "rowspan")) || 1, 500);
      for (let i = 0; i < colspan; i++) {
        const v = i === 0 || isHead ? value : "";
        if (rowspan > 1) held[cells.length] = { value: v, left: rowspan - 1 };
        cells.push(v);
      }
    }
    takeHeld();
    if (!isHead && !headerDone && lines.length) { lines.push(`|${" --- |".repeat(columns)}`); headerDone = true; }
    if (!isHead) headerDone = true;
    if (!lines.length) columns = cells.length;
    if (cells.some(Boolean)) lines.push(`| ${cells.join(" | ")} |`);
  }
  if (lines.length) out.push(lines.join("\n"));
  for (const r of notes) {
    const text = tidy(inline(kids(r)));
    if (text) out.push(text);
  }
  return out;
}

function blocks(nodes: Node[], out: string[]): void {
  let loose: Node[] = []; // inline content sitting directly in a container
  const flush = () => {
    const text = tidy(inline(loose));
    if (text) out.push(text);
    loose = [];
  };
  let runIn = ""; // <HED>Note:</HED> leads into the next paragraph
  for (const n of nodes) {
    const tag = tagOf(n);
    if (tag === "#text") { loose.push(n); continue; }
    if (tag === "?xml") continue;
    if (tag === "HED") { flush(); runIn = `${tidy(inline(kids(n)))} `; continue; }
    const start = out.length;
    if (DIVISION.test(tag)) { flush(); blocks(kids(n), out); }
    else if (HEADINGS.test(tag)) { flush(); const text = tidy(inline(kids(n))); if (text) out.push(tag === "HEAD" ? `## ${text}` : text); }
    else if (tag === "TABLE") { flush(); out.push(...table(n)); }
    else if (tag === "MATH") { flush(); for (const src of images(kids(n))) out.push(`[formula image: ${src}]`); }
    else if (tag === "img") { flush(); out.push(`[image: ${imageUrl(attr(n, "src"))}]`); }
    else if (CONTAINERS.has(tag)) { flush(); blocks(kids(n), out); }
    else if (/^(E|I|B|SU|sup|sub|FR|AC|br|a|XREF)$/.test(tag)) { loose.push(n); continue; }
    else if (kids(n).some(k => /^(TABLE|MATH|P|DIV)$/.test(tagOf(k)))) { flush(); blocks(kids(n), out); }
    else { flush(); const text = tidy(inline(kids(n))); if (text) out.push(text); }
    if (runIn && out.length > start) { out[start] = runIn + out[start]; runIn = ""; }
  }
  flush();
  if (runIn) out.push(runIn.trim());
}

/** Convert an eCFR full-text XML document to plain text, one blank line between paragraphs. */
export function ecfrXmlToText(xml: string): string {
  const out: string[] = [];
  blocks(parser.parse(xml) as Node[], out);
  return out.join("\n\n");
}
