// Merges every public act into one file and extracts hints, both served to the client.
// The act files stay the authoring source; this runs on every build.
import { readFile, writeFile, readdir } from "node:fs/promises";
import { join } from "node:path";

const ROOT = new URL("../", import.meta.url).pathname;
const storyDir = join(ROOT, "public", "story");
const outDir = join(ROOT, "public", "story");

const meta = JSON.parse(await readFile(join(ROOT, "src", "story", "meta.json"), "utf8"));
const files = (await readdir(storyDir)).filter((f) => /^act-\d+\.json$/.test(f)).sort();

const nodes = [];
const hints = {};
for (const file of files) {
  const act = JSON.parse(await readFile(join(storyDir, file), "utf8"));
  for (const node of act.nodes) {
    nodes.push(node);
    if (typeof node.hint === "string" && node.hint.trim()) hints[node.id] = node.hint.trim();
  }
}

await writeFile(
  join(outDir, "story.json"),
  JSON.stringify({ formatVersion: meta.formatVersion, title: meta.title, start: meta.start, nodes }, null, 0)
);
await writeFile(join(outDir, "hints.json"), JSON.stringify(hints, null, 2));
console.log(`story bundle: ${nodes.length} nodes, ${Object.keys(hints).length} hints`);
