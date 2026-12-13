import meta from "./meta.json";
import type { Story, StoryNode } from "../engine/types";

/**
 * Every act is free, so the whole story ships as static JSON and is precached by
 * the service worker for full offline play. No story text is paid any more.
 */
export const storyMeta = meta as unknown as Story;

const nodeMap = new Map<string, StoryNode>();
let booted = false;

export async function bootStory(): Promise<void> {
  if (booted) return;
  const acts = await Promise.all(
    storyMeta.acts.map(async (act) => {
      const storyFile = act.file ?? `${act.id}.json`;
      const res = await fetch(`/story/${storyFile}`, { cache: "no-cache" });
      if (!res.ok) throw new Error(`Story failed to load (${res.status})`);
      return (await res.json()) as { nodes: StoryNode[] };
    })
  );
  for (const act of acts) for (const node of act.nodes) nodeMap.set(node.id, node);
  booted = true;
}

export function getNode(id: string): StoryNode | undefined {
  return nodeMap.get(id);
}

/** All loaded manuscript passages, ordered by their original printed page number. */
export function allStoryNodes(): StoryNode[] {
  return [...nodeMap.values()].sort((a, b) => {
    const pageA = Number(a.id.match(/\\d+/)?.[0] ?? 0);
    const pageB = Number(b.id.match(/\\d+/)?.[0] ?? 0);
    return pageA - pageB;
  });
}

export function actTitle(actId: string | undefined): string {
  return storyMeta.acts.find((a) => a.id === actId)?.title ?? "Kesh";
}

export function entryForAct(actId: string): string | undefined {
  return storyMeta.acts.find((a) => a.id === actId)?.entry;
}

/** All acts are bundled, so a saved node resolves locally once bootStory has run. */
export async function ensureActForNode(nodeId: string): Promise<boolean> {
  return nodeMap.has(nodeId);
}
