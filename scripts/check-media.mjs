#!/usr/bin/env node
// Verifies every media file a node references exists, and that audio cues point
// at real paragraphs and sentences. Fails the build on anything that would 404.
import { readFile, stat, readdir } from "node:fs/promises";
import { join } from "node:path";

const ROOT = new URL("../", import.meta.url).pathname;
const PUBLIC = join(ROOT, "public");
const STORY = join(PUBLIC, "story");

const MAX_IMAGE = 400 * 1024;
const MAX_VIDEO = 4 * 1024 * 1024;
const MAX_AUDIO = 200 * 1024;

const errors = [];
const warnings = [];

const files = (await readdir(STORY)).filter((f) => /^act-\d+\.json$/.test(f));
const nodes = [];
for (const file of files) {
  const act = JSON.parse(await readFile(join(STORY, file), "utf8"));
  nodes.push(...act.nodes);
}

async function checkFile(src, kind, max) {
  if (typeof src !== "string" || !src) {
    errors.push(`${kind}: missing src`);
    return;
  }
  if (/^https?:/i.test(src)) {
    warnings.push(`${kind}: ${src} is remote; it will not be precached for offline play`);
    return;
  }
  if (!src.startsWith("/")) {
    errors.push(`${kind}: "${src}" must start with / so it resolves from the site root`);
    return;
  }
  const path = join(PUBLIC, src);
  try {
    const info = await stat(path);
    if (!info.isFile()) {
      errors.push(`${kind}: "${src}" is not a file`);
      return;
    }
    if (info.size > max) {
      warnings.push(`${kind}: "${src}" is ${Math.round(info.size / 1024)} KB, above the ${Math.round(max / 1024)} KB guidance`);
    }
  } catch {
    errors.push(`${kind}: "${src}" does not exist in public/`);
  }
}

const sentencesIn = (p) =>
  (p.match(/[^.!?…]+[.!?…]+["'”’)]*\s*|[^.!?…]+$/g) ?? [p]).filter((s) => s.trim()).length;

for (const node of nodes) {
  const media = node.media;
  if (!media) continue;

  if (media.image) {
    await checkFile(media.image.src, `${node.id} image`, MAX_IMAGE);
    if (!media.image.alt?.trim()) errors.push(`${node.id} image: alt text is required`);
  }
  if (media.video) {
    await checkFile(media.video.src, `${node.id} video`, MAX_VIDEO);
    if (media.video.poster) await checkFile(media.video.poster, `${node.id} video poster`, MAX_IMAGE);
  }

  const paras = (node.text ?? "").split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  for (const [i, cue] of (media.audio ?? []).entries()) {
    const where = `${node.id} audio[${i}]`;
    await checkFile(cue.src, where, MAX_AUDIO);
    if (!Number.isInteger(cue.paragraph)) {
      errors.push(`${where}: paragraph index is required`);
      continue;
    }
    if (cue.paragraph < 0 || cue.paragraph >= paras.length) {
      errors.push(`${where}: paragraph ${cue.paragraph} but the page has ${paras.length}`);
      continue;
    }
    const count = sentencesIn(paras[cue.paragraph]);
    if (cue.sentence !== undefined && (cue.sentence < 0 || cue.sentence >= count)) {
      errors.push(`${where}: sentence ${cue.sentence} but paragraph ${cue.paragraph} has ${count}`);
    }
    if (cue.delay !== undefined && (cue.delay < 0 || cue.delay > 10)) {
      warnings.push(`${where}: delay of ${cue.delay}s is unusual`);
    }
  }
}

const withMedia = nodes.filter((n) => n.media).length;
for (const w of warnings) console.warn(`warn  ${w}`);
if (errors.length) {
  for (const e of errors) console.error(`error ${e}`);
  console.error(`\nMedia check failed: ${errors.length} error(s).`);
  process.exit(1);
}
console.log(
  `Media check passed: ${withMedia} of ${nodes.length} pages carry media, ` +
    `${nodes.reduce((n, x) => n + (x.media?.audio?.length ?? 0), 0)} sound cues, ${warnings.length} warning(s).`
);
