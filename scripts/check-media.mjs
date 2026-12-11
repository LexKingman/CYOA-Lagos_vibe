#!/usr/bin/env node
// Verifies media references in the story files declared by src/story/meta.json.
// Also validates sentence/paragraph audio cue anchors before the production build.
import { readFile, stat } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";

const ROOT = new URL("../", import.meta.url).pathname;
const PUBLIC = join(ROOT, "public");
const STORY = join(PUBLIC, "story");
const META_PATH = join(ROOT, "src", "story", "meta.json");

const MAX_IMAGE = 400 * 1024;
const MAX_VIDEO = 4 * 1024 * 1024;
const MAX_AUDIO = 200 * 1024;

const errors = [];
const warnings = [];

let meta;
try {
  meta = JSON.parse(await readFile(META_PATH, "utf8"));
} catch (error) {
  console.error(`error Could not read src/story/meta.json: ${error.message}`);
  process.exit(1);
}

if (!Array.isArray(meta.acts) || meta.acts.length === 0) {
  console.error("error src/story/meta.json must define at least one act");
  process.exit(1);
}

// Use the same metadata-driven source-file list as build-story.mjs and lint-story.mjs.
// This supports custom filenames such as Lagos_thriller.json, not only act-1.json.
const sourceFiles = meta.acts.map((act) => {
  if (!act || typeof act.id !== "string" || !act.id.trim()) {
    errors.push("metadata: every act must have a non-empty id");
    return null;
  }
  const file = act.file ?? `${act.id}.json`;
  if (typeof file !== "string" || !file.trim() || file.includes("\\") || file.startsWith("/")) {
    errors.push(`metadata: invalid story source filename for act "${act.id}"`);
    return null;
  }
  const absolute = resolve(STORY, file);
  const rel = relative(STORY, absolute);
  if (rel === ".." || rel.startsWith(`..${sep}`) || resolve(absolute) === resolve(STORY)) {
    errors.push(`metadata: story source file "${file}" must stay inside public/story/`);
    return null;
  }
  return { id: act.id, file, absolute };
});

const nodes = [];
for (const source of sourceFiles.filter(Boolean)) {
  try {
    const act = JSON.parse(await readFile(source.absolute, "utf8"));
    if (!Array.isArray(act.nodes)) {
      errors.push(`${source.file}: expected a "nodes" array`);
      continue;
    }
    for (const node of act.nodes) {
      if (!node || typeof node !== "object" || Array.isArray(node)) {
        errors.push(`${source.file}: contains a malformed node`);
        continue;
      }
      nodes.push(node);
    }
  } catch (error) {
    errors.push(`${source.file}: could not read or parse story source (${error.message})`);
  }
}

async function checkFile(src, kind, max) {
  if (typeof src !== "string" || !src.trim()) {
    errors.push(`${kind}: missing src`);
    return;
  }
  if (/^https?:/i.test(src)) {
    warnings.push(`${kind}: ${src} is remote; it will not be precached for offline play`);
    return;
  }
  if (!src.startsWith("/") || src.startsWith("//")) {
    errors.push(`${kind}: "${src}" must be an absolute site-root path beginning with /`);
    return;
  }
  const path = resolve(PUBLIC, `.${src}`);
  const rel = relative(PUBLIC, path);
  if (rel === ".." || rel.startsWith(`..${sep}`)) {
    errors.push(`${kind}: "${src}" resolves outside public/`);
    return;
  }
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

const sentencesIn = (paragraph) =>
  (paragraph.match(/[^.!?…]+[.!?…]+["'”’)]*\\s*|[^.!?…]+$/g) ?? [paragraph])
    .filter((sentence) => sentence.trim()).length;

for (const node of nodes) {
  const media = node.media;
  if (!media) continue;
  if (typeof media !== "object" || Array.isArray(media)) {
    errors.push(`${node.id ?? "(unknown node)"}: media must be an object`);
    continue;
  }

  if (media.image) {
    await checkFile(media.image.src, `${node.id} image`, MAX_IMAGE);
    if (typeof media.image.alt !== "string" || !media.image.alt.trim()) {
      errors.push(`${node.id} image: alt text is required`);
    }
  }

  if (media.video) {
    await checkFile(media.video.src, `${node.id} video`, MAX_VIDEO);
    if (media.video.poster) await checkFile(media.video.poster, `${node.id} video poster`, MAX_IMAGE);
  }

  if (media.audio !== undefined && !Array.isArray(media.audio)) {
    errors.push(`${node.id} audio: expected an array of sound cues`);
    continue;
  }

  const paragraphs = (node.text ?? "").split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  for (const [i, cue] of (media.audio ?? []).entries()) {
    const where = `${node.id} audio[${i}]`;
    if (!cue || typeof cue !== "object" || Array.isArray(cue)) {
      errors.push(`${where}: cue must be an object`);
      continue;
    }
    await checkFile(cue.src, where, MAX_AUDIO);

    if (!Number.isInteger(cue.paragraph)) {
      errors.push(`${where}: paragraph index is required and must be an integer`);
      continue;
    }
    if (cue.paragraph < 0 || cue.paragraph >= paragraphs.length) {
      errors.push(`${where}: paragraph ${cue.paragraph} but the page has ${paragraphs.length}`);
      continue;
    }

    const count = sentencesIn(paragraphs[cue.paragraph]);
    if (cue.sentence !== undefined && (!Number.isInteger(cue.sentence) || cue.sentence < 0 || cue.sentence >= count)) {
      errors.push(`${where}: sentence must be an integer from 0 to ${count - 1} for paragraph ${cue.paragraph}`);
    }
    if (cue.delay !== undefined && (typeof cue.delay !== "number" || cue.delay < 0 || cue.delay > 10)) {
      warnings.push(`${where}: delay of ${cue.delay}s is unusual (expected 0–10 seconds)`);
    }
    if (cue.volume !== undefined && (typeof cue.volume !== "number" || cue.volume < 0 || cue.volume > 1)) {
      errors.push(`${where}: volume must be a number from 0 to 1`);
    }
    if (cue.once !== undefined && typeof cue.once !== "boolean") {
      errors.push(`${where}: once must be true or false`);
    }
  }
}

const withMedia = nodes.filter((node) => node.media).length;
for (const warning of warnings) console.warn(`warn  ${warning}`);
if (errors.length) {
  for (const error of errors) console.error(`error ${error}`);
  console.error(`\\nMedia check failed: ${errors.length} error(s).`);
  process.exit(1);
}

console.log(
  `Media check passed: ${withMedia} of ${nodes.length} pages carry media, ` +
    `${nodes.reduce((count, node) => count + (node.media?.audio?.length ?? 0), 0)} sound cues, ${warnings.length} warning(s).`
);
