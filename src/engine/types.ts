/** Story format, version 1. Everything here is data; nothing is executable. */

export interface Condition {
  /** Flag that must be set (true) or absent/false. */
  flag: string;
  /** Defaults to true. */
  is?: boolean;
}

export interface Effect {
  /** Flag to set or clear on entering a node. */
  setFlag: string;
  value?: boolean;
}

export interface Choice {
  label: string;
  target: string;
  /** All conditions must hold for the choice to be shown. */
  when?: Condition[];
  /** Optional stable id, useful for analytics and linter messages. */
  id?: string;
}

export type NodeKind = "scene" | "ending" | "gameover";

export interface StoryNode {
  id: string;
  title: string;
  text: string;
  choices?: Choice[];
  /** Marks an act opening so the renderer can set a drop cap and act palette. */
  opening?: boolean;
  /** Terminal dead end. Must have no choices. Distinct from a "good" ending. */
  kind?: NodeKind;
  act?: string;
  /** Short label for a terminal moment, e.g. "The lantern goes out". */
  epitaph?: string;
  onEnter?: Effect[];
  /** A nudge for the hint bulb. Free readers never see it; owners can reveal it. */
  hint?: string;
}

export interface Act {
  id: string;
  title: string;
  /** First node of the act, used by the privileged chapter bar. */
  entry: string;
}

export interface Story {
  formatVersion: 1;
  id: string;
  title: string;
  author: string;
  start: string;
  /** Ordered acts; each node's `act` must match one of these ids. */
  acts: Act[];
  /** Nodes live in the per-act JSON files; this is the optional combined form. */
  nodes?: StoryNode[];
  /** Nodes that wait on pages the author has not delivered yet. */
  awaitingPages?: string[];
}

/** Serializable game state. This is the whole save file. */
export interface GameState {
  nodeId: string;
  flags: Record<string, boolean>;
  /** Visited node ids, oldest first. `history[0]` is the start node. */
  history: string[];
  /** Monotonic counter, bumped on every transition so the UI can key animations. */
  revision: number;
}

export type Action =
  | { type: "CHOOSE"; target: string }
  | { type: "BACK" }
  | { type: "RESET" }
  /** Privileged chapter jump. Validates the node exists; entitlement is checked by the server. */
  | { type: "JUMP"; target: string }
  | { type: "HYDRATE"; state: GameState };

export interface ReducerContext {
  /** Resolves a node by id. */
  getNode: (id: string) => StoryNode | undefined;
  start: string;
}
