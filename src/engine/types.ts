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
  /** A page with its own visual treatment, without changing its story text. */
  presentation?: "fourth-wall" | "epilogue";
  /** A single linear continuation across manuscript pagination, not a reader choice. */
  continuation?: { target: string; label?: string };
  /** A terminal screen can still offer an explicit manuscript restart link. */
  terminalLink?: { target: string; label: string };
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
  /** Optional image, video and sound for this page. */
  media?: NodeMedia;
}

export interface MediaImage {
  src: string;
  alt: string;
  caption?: string;
  /** Width / height. Defaults to 3/2 so nothing jumps while it loads. */
  aspect?: string;
}

export interface MediaVideo {
  src: string;
  poster?: string;
  caption?: string;
  aspect?: string;
  loop?: boolean;
}

/**
 * A sound cue. `sentence` is how many sentences into the paragraph the sound
 * starts, so cues survive reflow and different screen sizes. Falls back to the
 * whole paragraph entering view when `sentence` is absent.
 */
export interface AudioCueClip {
  src: string;
  volume?: number;
}

export interface AudioCue {
  src: string;
  paragraph: number;
  sentence?: number;
  /** Seconds to wait after the sentence is reached. */
  delay?: number;
  volume?: number;
  /** Additional clips played sequentially, immediately after the preceding clip ends. */
  then?: AudioCueClip[];
  /** Play once per visit rather than every time the line scrolls back. Default true. */
  once?: boolean;
}

export interface NodeMedia {
  image?: MediaImage;
  video?: MediaVideo;
  audio?: AudioCue[];
}

export interface Act {
  id: string;
  title: string;
  /** First node of the act, used by the privileged chapter bar. */
  entry: string;
  /** Actual public JSON filename; falls back to the act id when omitted. */
  file?: string;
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
  | { type: "CONTINUE" }
  | { type: "TERMINAL_LINK"; target: string }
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
