import type { Action, GameState, ReducerContext, StoryNode } from "./types";

export function createInitialState(start: string): GameState {
  return { nodeId: start, flags: {}, history: [start], revision: 0 };
}

function applyOnEnter(flags: Record<string, boolean>, node: StoryNode): Record<string, boolean> {
  if (!node.onEnter?.length) return flags;
  const next = { ...flags };
  for (const effect of node.onEnter) {
    const value = effect.value ?? true;
    if (value) next[effect.setFlag] = true;
    else delete next[effect.setFlag];
  }
  return next;
}

export function flagsSatisfy(
  flags: Record<string, boolean>,
  conditions?: { flag: string; is?: boolean }[]
): boolean {
  if (!conditions?.length) return true;
  return conditions.every((c) => (flags[c.flag] ?? false) === (c.is ?? true));
}

/** A node is terminal when it has no choices at all (endings and dead ends). */
export function isTerminal(node: StoryNode): boolean {
  return (!node.choices || node.choices.length === 0) && !node.continuation;
}

/**
 * Pure reducer. No I/O, no time, no randomness, no storage.
 * CHOOSE is rejected when the target does not exist, or when the choice is not
 * currently offered (so a tampered UI cannot skip conditions).
 */
export function reduce(
  state: GameState,
  action: Action,
  ctx: ReducerContext
): GameState {
  switch (action.type) {
    case "HYDRATE":
      return action.state;

    case "RESET":
      return createInitialState(ctx.start);

    case "CONTINUE": {
      const current = ctx.getNode(state.nodeId);
      const target = current?.continuation?.target;
      const next = target ? ctx.getNode(target) : undefined;
      if (!next) return state;
      return {
        nodeId: next.id,
        flags: applyOnEnter(state.flags, next),
        history: [...state.history, next.id],
        revision: state.revision + 1
      };
    }

    case "TERMINAL_LINK": {
      const current = ctx.getNode(state.nodeId);
      if (!current?.terminalLink || current.terminalLink.target !== action.target) return state;
      const next = ctx.getNode(action.target);
      if (!next) return state;
      return {
        nodeId: next.id,
        flags: applyOnEnter(state.flags, next),
        history: [...state.history, next.id],
        revision: state.revision + 1
      };
    }

    case "BACK": {
      if (state.history.length <= 1) return state;
      const history = state.history.slice(0, -1);
      return {
        ...state,
        nodeId: history[history.length - 1],
        history,
        revision: state.revision + 1
      };
    }

    case "CHOOSE": {
      const current = ctx.getNode(state.nodeId);
      if (!current) return state;
      const offered = (current.choices ?? []).filter((c) => flagsSatisfy(state.flags, c.when));
      if (!offered.some((c) => c.target === action.target)) return state;
      const next = ctx.getNode(action.target);
      if (!next) return state;
      return {
        nodeId: next.id,
        flags: applyOnEnter(state.flags, next),
        history: [...state.history, next.id],
        revision: state.revision + 1
      };
    }

    case "JUMP": {
      const next = ctx.getNode(action.target);
      if (!next) return state;
      return {
        nodeId: next.id,
        flags: applyOnEnter(state.flags, next),
        history: [...state.history, next.id],
        revision: state.revision + 1
      };
    }

    default:
      return state;
  }
}

export function offeredChoices(state: GameState, ctx: ReducerContext) {
  const node = ctx.getNode(state.nodeId);
  if (!node) return [];
  return (node.choices ?? []).filter((c) => flagsSatisfy(state.flags, c.when));
}
