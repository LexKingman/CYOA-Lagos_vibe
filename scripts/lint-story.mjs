#!/usr/bin/env node
// Story linter. Fails the build on structural defects the author cannot see in prose.
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

const ROOT = new URL("../", import.meta.url).pathname;
const readJson = async (p) => JSON.parse(await readFile(join(ROOT, p), "utf8"));

async function loadActs(dir, actDefinitions) {
  const files = actDefinitions.map((act) => act.file ?? `${act.id}.json`);
  return Promise.all(files.map((f) => readJson(join(dir, f))));
}

const errors = [];
const warnings = [];
const fail = (msg) => errors.push(msg);

const meta = await readJson("src/story/meta.json");
// Every act is free now; story.json and hints.json are build output, not authoring input.
const acts = await loadActs("public/story", meta.acts);

const actById = new Map(meta.acts.map((a) => [a.id, a]));
const nodes = new Map();
const nodeAct = new Map();

function collect(actFile, source) {
  const act = actById.get(actFile.act);
  if (!act) {
    fail(`${source}: act "${actFile.act}" is not declared in meta.json`);
    return;
  }
  for (const node of actFile.nodes ?? []) {
    if (nodes.has(node.id)) {
      fail(`duplicate node id "${node.id}" (in ${source})`);
      continue;
    }
    if (!node.id || typeof node.id !== "string") fail(`${source}: node without an id`);
    if (!node.title?.trim()) fail(`node "${node.id}": missing title`);
    if (!node.text?.trim()) fail(`node "${node.id}": missing text`);
    if (node.act && node.act !== actFile.act) {
      fail(`node "${node.id}": act "${node.act}" does not match file act "${actFile.act}"`);
    }
    if (node.gated) fail(`node "${node.id}": "gated" is no longer part of the format; every chapter is free`);
    if (node.hint !== undefined && (typeof node.hint !== "string" || !node.hint.trim())) {
      fail(`node "${node.id}": hint must be a non-empty string when present`);
    }
    if (node.kind && !["scene", "ending", "gameover"].includes(node.kind)) {
      fail(`node "${node.id}": unknown kind "${node.kind}"`);
    }
    const hasContinuation = Boolean(node.continuation?.target);
    const terminal = (!node.choices || node.choices.length === 0) && !hasContinuation;
    if (node.continuation && !node.continuation.target) {
      fail("node " + node.id + ": continuation has no target");
    }
    if (node.terminalLink && (!node.terminalLink.target || !node.terminalLink.label?.trim())) {
      fail("node " + node.id + ": terminalLink needs a target and label");
    }
    if (terminal && !node.kind) {
      fail(
        `node "${node.id}": terminal node has no "kind". Mark it "ending" or "gameover" so dead ends are designed, not accidental`
      );
    }
    if (!terminal && node.kind) {
      fail(`node "${node.id}": node marked "${node.kind}" but has choices`);
    }
    if (!terminal && node.epitaph) {
      warnings.push(`node "${node.id}": epitaph on a non-terminal node will not be shown`);
    }
    const seenTargets = new Set();
    for (const choice of node.choices ?? []) {
      if (!choice.label?.trim()) fail(`node "${node.id}": choice without a label`);
      if (!choice.target) fail(`node "${node.id}": choice "${choice.label}" has no target`);
      if (seenTargets.has(choice.target)) {
        warnings.push(`node "${node.id}": two choices point at "${choice.target}"`);
      }
      seenTargets.add(choice.target);
      for (const cond of choice.when ?? []) {
        if (!cond.flag) fail(`node "${node.id}": choice "${choice.label}" has a condition without a flag`);
      }
    }
    for (const effect of node.onEnter ?? []) {
      if (!effect.setFlag) fail(`node "${node.id}": onEnter effect without a setFlag`);
    }
    nodes.set(node.id, node);
    nodeAct.set(node.id, actFile.act);
  }
}

acts.forEach((a) => collect(a, `public/story/${actById.get(a.act)?.file ?? `${a.act}.json`}`));

// Every act needs an entry node that exists and belongs to that act.
for (const act of meta.acts) {
  if (!act.entry) fail(`meta.json: act "${act.id}" has no entry node for the chapter bar`);
  else if (!nodes.has(act.entry)) fail(`meta.json: act "${act.id}" entry "${act.entry}" does not exist`);
  else if (nodeAct.get(act.entry) !== act.id) {
    fail(`meta.json: act "${act.id}" entry "${act.entry}" belongs to ${nodeAct.get(act.entry)}`);
  }
}

// Dangling targets.
for (const node of nodes.values()) {
  const targets = [
    ...(node.choices ?? []).map((choice) => ({ target: choice.target, label: choice.label })),
    ...(node.continuation ? [{ target: node.continuation.target, label: "continuation" }] : []),
    ...(node.terminalLink ? [{ target: node.terminalLink.target, label: node.terminalLink.label }] : [])
  ];
  for (const link of targets) {
    if (link.target && !nodes.has(link.target)) {
      fail("node " + node.id + ": " + link.label + " points at missing node " + link.target);
    }
  }
}

// Start node.
if (!nodes.has(meta.start)) {
  fail(`meta.json: start node "${meta.start}" does not exist`);
} else if (nodeAct.get(meta.start) !== meta.acts[0].id) {
  fail(`meta.json: start node "${meta.start}" is not in the first act`);
}

// Reachability, ignoring flag conditions (a flag may be set on any path).
const reachable = new Set();
if (nodes.has(meta.start)) {
  const queue = [meta.start];
  reachable.add(meta.start);
  while (queue.length) {
    const node = nodes.get(queue.shift());
    const targets = [
      ...(node.choices ?? []).map((choice) => choice.target),
      ...(node.continuation ? [node.continuation.target] : []),
      ...(node.terminalLink ? [node.terminalLink.target] : [])
    ];
    for (const target of targets) {
      if (nodes.has(target) && !reachable.has(target)) {
        reachable.add(target);
        queue.push(target);
      }
    }
  }
}
// Nodes the author still owes pages for are listed in meta.json rather than hidden.
const awaiting = new Set(meta.awaitingPages ?? []);
for (const id of nodes.keys()) {
  if (reachable.has(id)) continue;
  if (awaiting.has(id)) {
    warnings.push(`node "${id}" is unreachable until the remaining manuscript pages arrive`);
    continue;
  }
  fail(`node "${id}" is unreachable from the start node`);
}

// Every act should be entered at least once.
for (const act of meta.acts) {
  if (![...nodeAct.values()].includes(act.id)) fail(`act "${act.id}" has no nodes`);
}

// Flags read but never set.
const setFlags = new Set();
for (const node of nodes.values()) for (const e of node.onEnter ?? []) setFlags.add(e.setFlag);
for (const node of nodes.values()) {
  for (const choice of node.choices ?? []) {
    for (const cond of choice.when ?? []) {
      if (!setFlags.has(cond.flag)) {
        fail(`node "${node.id}": choice "${choice.label}" requires flag "${cond.flag}" which nothing sets`);
      }
    }
  }
}

const terminalCount = [...nodes.values()].filter((n) => !n.choices?.length && !n.continuation).length;
const gameovers = [...nodes.values()].filter((n) => n.kind === "gameover").length;

for (const w of warnings) console.warn(`warn  ${w}`);
if (errors.length) {
  for (const e of errors) console.error(`error ${e}`);
  console.error(`\nStory lint failed: ${errors.length} error(s), ${warnings.length} warning(s).`);
  process.exit(1);
}
console.log(
  `Story lint passed: ${nodes.size} nodes across ${meta.acts.length} acts, ` +
    `${terminalCount} terminal (${gameovers} dead ends), ${warnings.length} warning(s).`
);
