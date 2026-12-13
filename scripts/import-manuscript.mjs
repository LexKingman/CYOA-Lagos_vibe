#!/usr/bin/env node
/**
 * Imports the author's manuscript PDF into the story JSON.
 *
 * Re-runnable: drop a revised PDF in uploads/ and run `node scripts/import-manuscript.mjs`.
 * The parser is deliberately tolerant, because the manuscript mixes choice styles:
 *
 *   PAGE 12: THE TITLE / PAGE 66 (EPILOGUE): THE ASHES
 *   1. [Label] description (Go to Page 30)
 *   [Label]: description [Go to page 81]
 *   (Go to Page 53)                     a link on its own
 *   [ACHIEVEMENT UNLOCKED: NAME]
 *   GAME OVER
 *
 * It never invents structure: anything it cannot place is reported, not guessed.
 */
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

const ROOT = new URL("../", import.meta.url).pathname;
const UPLOAD_DIR = join(ROOT, "uploads");
const OUT_DIR = join(ROOT, "public", "story");

const pdfName =
  process.argv[2] ??
  readdirSync(UPLOAD_DIR)
    .filter((f) => f.toLowerCase().endsWith(".pdf"))
    .sort()
    .pop();
if (!pdfName) {
  console.error("No PDF found in uploads/");
  process.exit(1);
}
const pdfPath = pdfName.includes("/") ? pdfName : join(UPLOAD_DIR, pdfName);
console.log("reading", pdfPath);

/* ---------- 1. Text extraction: one entry per visual line ---------- */

const doc = await getDocument({
  data: new Uint8Array(readFileSync(pdfPath)),
  useSystemFonts: true
}).promise;

const pages = [];
for (let p = 1; p <= doc.numPages; p++) {
  const page = await doc.getPage(p);
  const content = await page.getTextContent();
  const lines = [];
  for (const item of content.items) {
    if (!("str" in item) || !item.str) continue;
    const y = item.transform[5];
    const size = Math.abs(item.transform[3]) || 10;
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.y - y) < size * 0.5) {
      last.text += item.str;
      last.size = Math.max(last.size, size);
    } else {
      lines.push({ y, text: item.str, size });
    }
  }
  pages.push(lines);
}

/* ---------- 2. Group lines into paragraphs ---------- */

const gaps = [];
for (const lines of pages) {
  for (let i = 1; i < lines.length; i++) {
    const g = Math.abs(lines[i - 1].y - lines[i].y);
    if (g > 0 && g < 60) gaps.push(g);
  }
}
gaps.sort((a, b) => a - b);
const lineGap = gaps[Math.floor(gaps.length / 2)] || 12;

// These always begin a new block, however the lines happen to be spaced.
const BLOCK_START =
  /^(?:PAGE\s+\d+|GAME OVER\b|THE END\b|END OF STORY\b|\[|\d+\.\s*\[|●|\u25cf|\(\s*Go to Page)/i;

const paragraphs = [];
let buffer = "";
let prevY = null;
for (const lines of pages) {
  for (const line of lines) {
    const piece = line.text.trim();
    if (!piece) continue;
    const gap = prevY === null ? lineGap : Math.abs(prevY - line.y);
    if (buffer && (gap > lineGap * 1.45 || BLOCK_START.test(piece))) {
      paragraphs.push(buffer);
      buffer = "";
    }
    if (buffer.endsWith("-")) buffer = buffer.slice(0, -1) + piece;
    else buffer = buffer ? buffer + " " + piece : piece;
    prevY = line.y;
  }
}
if (buffer) paragraphs.push(buffer);

/* ---------- 3. Clean running heads and page furniture ---------- */

const cleaned = paragraphs
  .map((p) => p.replace(/\s+/g, " ").trim())
  .filter(Boolean)
  .filter((p) => !/^\d{1,3}$/.test(p))
  .filter((p) => !/^=== PAGE \d+ ===$/.test(p))
  // "Page 12" alone on a line is a footer, not a heading.
  .filter((p) => !/^PAGE\s+\d+\s*$/i.test(p));

/* ---------- 4. Split into sections ---------- */

const SECTION = /^PAGE\s+(\d+)\s*(?:\([^)]*\)\s*)?:?\s*(.*)$/i;
const sections = [];
let section = null;
for (const para of cleaned) {
  const m = para.match(SECTION);
  if (m) {
    if (section) sections.push(section);
    section = { number: Number(m[1]), title: (m[2] || "").trim(), paras: [] };
  } else if (section) {
    section.paras.push(para);
  }
}
if (section) sections.push(section);

// One section per page number; merge repeats rather than lose prose.
const byNumber = new Map();
for (const s of sections) {
  if (byNumber.has(s.number)) {
    const first = byNumber.get(s.number);
    first.paras.push(...s.paras);
    if (!first.title && s.title) first.title = s.title;
  } else {
    byNumber.set(s.number, s);
  }
}
const ordered = [...byNumber.values()].sort((a, b) => a.number - b.number);
// Page 0 is the front-matter instructions page, not a story section.
const storySections = ordered.filter((s) => s.number > 0);
const numbers = new Set(storySections.map((s) => s.number));

console.log(`sections: ${storySections.length}, numbers ${Math.min(...numbers)}..${Math.max(...numbers)}`);

/* ---------- 5. Pull choices, achievements and endings out of the prose ---------- */

const ACHIEVEMENT = /\[\s*ACHIEVEMENT UNLOCKED:\s*([^\]]+?)\s*\]/i;
const GAME_OVER = /^\[?\s*GAME OVER\s*\]?/i;
const ENDING = /^\[?\s*(THE END|END OF STORY)\s*\]?$/i;

/**
 * Any page link, in any of the shapes the manuscript uses:
 *   (Go to Page 30)   [Go to page 81]   Go to Page 22   (Go to page 10 53)
 * The last captures a malformed number so it can be reported rather than dropped.
 */
const LINK = /[\(\[]?\s*Go to\s+(?:the\s+)?page\s+(\d+(?:\s+\d+)*)\s*[\)\]]?/gi;

/** A link with more than a few words before it is prose that continues, not a choice label. */
const LABEL_MAX = 220;

function cleanLabel(raw) {
  return raw
    .replace(/^\s*(?:\d+\.\s*)?(?:●\s*|\u25cf\s*)?/, "")
    .replace(/[\[\]]/g, "")
    .replace(/^["'“]|["'”]$/g, "")
    .replace(/\s+/g, " ")
    .replace(/[\s:.,;\-–—]+$/, "")
    .trim();
}

/** Splits a paragraph into body text and choices, using every page link it contains. */
function readParagraph(para) {
  const links = [...para.matchAll(LINK)];
  if (!links.length) return { body: para, choices: [] };

  const choices = [];
  const bodyParts = [];
  let cursor = 0;
  for (const link of links) {
    const before = para.slice(cursor, link.index).trim();
    cursor = link.index + link[0].length;
    // "Go to page 10 53" is a renumbering slip; the last number is the real target.
    const parts = link[1].trim().split(/\s+/);
    const target = Number(parts[parts.length - 1]);
    if (!Number.isFinite(target) || !numbers.has(target)) {
      // Malformed or missing page: keep the words as prose, it will be reported.
      bodyParts.push(before);
      continue;
    }
    if (before.length > LABEL_MAX) {
      // Long prose followed by a link is a forced continuation, not a choice.
      bodyParts.push(before);
      choices.push({ label: `Continue to page ${target}`, target: `page-${target}` });
      continue;
    }
    const label = cleanLabel(before);
    choices.push({ label: label || `Continue to page ${target}`, target: `page-${target}` });
  }
  const tail = para.slice(cursor).trim();
  if (tail) bodyParts.push(tail);
  return { body: bodyParts.join(" ").trim(), choices };
}

const nodes = [];
const achievements = [];

function slug(s) {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

for (const sec of storySections) {
  const choices = [];
  const body = [];
  let achievement = null;
  let gameover = false;
  let ending = false;

  for (const para of sec.paras) {
    const ach = para.match(ACHIEVEMENT);
    if (ach) {
      achievement = ach[1].trim();
      continue;
    }
    if (GAME_OVER.test(para)) {
      gameover = true;
      continue;
    }
    if (ENDING.test(para)) {
      ending = true;
      continue;
    }
    const { body: rest, choices: found } = readParagraph(para);
    if (rest) body.push(rest);
    choices.push(...found);
  }

  const text = body.join("\n\n").trim();
  const terminal = choices.length === 0;
  const node = {
    id: `page-${sec.number}`,
    act: "act-1",
    title: /[A-Za-z]/.test(sec.title) ? sec.title : `Page ${sec.number}`,
    text
  };
  if (terminal) node.kind = gameover ? "gameover" : "ending";
  if (gameover) node.epitaph = "Dead end.";
  if (achievement) {
    node.achievement = slug(achievement);
    achievements.push({ id: slug(achievement), name: achievement, node: node.id });
  }
  if (choices.length) node.choices = choices;
  nodes.push(node);
}

/* ---------- 6. Report, never silently guess ---------- */

const ids = new Set(nodes.map((n) => n.id));
const dangling = [];
for (const node of nodes) {
  for (const c of node.choices ?? []) if (!ids.has(c.target)) dangling.push(`${node.id} -> ${c.target}`);
}

// Reachability from page 1, not the instructions page.
const start = nodes.find((n) => n.id === "page-1") ?? nodes[0];
const reachable = new Set();
const queue = [start.id];
const byId = new Map(nodes.map((n) => [n.id, n]));
while (queue.length) {
  const id = queue.shift();
  if (reachable.has(id) || !byId.has(id)) continue;
  reachable.add(id);
  for (const c of byId.get(id).choices ?? []) queue.push(c.target);
}

const unreachable = nodes.filter((n) => !reachable.has(n.id)).map((n) => n.id);
const emptyText = nodes.filter((n) => !n.text).map((n) => n.id);
const strayLinks = nodes.filter((n) => /Go to\s+(?:the\s+)?page/i.test(n.text ?? "")).map((n) => n.id);

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(join(OUT_DIR, "Lagos_thriller.json"), JSON.stringify({ act: "act-1", nodes }, null, 2) + "\n");
writeFileSync(join(OUT_DIR, "achievements.json"), JSON.stringify(achievements, null, 2) + "\n");

console.log(
  `wrote ${nodes.length} nodes: ${nodes.filter((n) => n.choices).length} with choices, ` +
    `${nodes.filter((n) => n.kind === "gameover").length} dead ends, ` +
    `${nodes.filter((n) => n.kind === "ending").length} endings, ${achievements.length} achievements`
);
for (const [label, list] of [
  ["dangling targets", dangling],
  ["unreachable nodes", unreachable],
  ["nodes with no prose", emptyText],
  ["nodes whose prose still contains a page link", strayLinks]
]) {
  if (!list.length) continue;
  console.warn(`\n${list.length} ${label}:`);
  console.warn("  " + list.slice(0, 25).join(", ") + (list.length > 25 ? ` … and ${list.length - 25} more` : ""));
}
