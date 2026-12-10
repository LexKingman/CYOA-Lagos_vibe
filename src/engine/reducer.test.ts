import { test } from "node:test";
import assert from "node:assert/strict";
import { reduce, createInitialState, offeredChoices, flagsSatisfy, isTerminal } from "./reducer.ts";
import type { StoryNode } from "./types.ts";

const nodes: StoryNode[] = [
  {
    id: "a",
    title: "A",
    text: "…",
    choices: [
      { label: "to b", target: "b" },
      { label: "gated", target: "c", when: [{ flag: "key" }] }
    ]
  },
  { id: "b", title: "B", text: "…", onEnter: [{ setFlag: "key" }], choices: [{ label: "to c", target: "c" }] },
  { id: "c", title: "C", text: "…", kind: "ending" },
  { id: "d", title: "D", text: "…", continuation: { target: "e", label: "Continue" } },
  { id: "e", title: "E", text: "…", kind: "gameover" },
  { id: "f", title: "F", text: "…", kind: "gameover", terminalLink: { target: "a", label: "Return to start" } }
];

const ctx = { getNode: (id: string) => nodes.find((n) => n.id === id), start: "a" };

test("CHOOSE moves, records history and applies onEnter flags", () => {
  const s = reduce(createInitialState("a"), { type: "CHOOSE", target: "b" }, ctx);
  assert.equal(s.nodeId, "b");
  assert.deepEqual(s.history, ["a", "b"]);
  assert.equal(s.flags.key, true);
  assert.equal(s.revision, 1);
});

test("CHOOSE rejects a target that is not currently offered", () => {
  const s = createInitialState("a");
  assert.equal(reduce(s, { type: "CHOOSE", target: "c" }, ctx), s);
});

test("CHOOSE accepts a choice once its flag is set", () => {
  const atB = reduce(createInitialState("a"), { type: "CHOOSE", target: "b" }, ctx);
  const atA = reduce(atB, { type: "BACK" }, ctx);
  const toC = reduce(atA, { type: "CHOOSE", target: "c" }, ctx);
  assert.equal(toC.nodeId, "c");
});

test("CHOOSE rejects unknown targets", () => {
  const s = createInitialState("a");
  assert.equal(reduce(s, { type: "CHOOSE", target: "nope" }, ctx), s);
});

test("CONTINUE follows a direct continuation without presenting a choice", () => {
  const s = createInitialState("d");
  assert.equal(isTerminal(nodes[3]), false);
  const next = reduce(s, { type: "CONTINUE" }, ctx);
  assert.equal(next.nodeId, "e");
  assert.deepEqual(next.history, ["d", "e"]);
});

test("TERMINAL_LINK follows only the declared terminal link", () => {
  const s = createInitialState("f");
  assert.equal(isTerminal(nodes[5]), true);
  assert.equal(reduce(s, { type: "TERMINAL_LINK", target: "e" }, ctx), s);
  const next = reduce(s, { type: "TERMINAL_LINK", target: "a" }, ctx);
  assert.equal(next.nodeId, "a");
  assert.deepEqual(next.history, ["f", "a"]);
});

test("BACK pops one step and stops at the start", () => {
  const b = reduce(createInitialState("a"), { type: "CHOOSE", target: "b" }, ctx);
  const back = reduce(b, { type: "BACK" }, ctx);
  assert.equal(back.nodeId, "a");
  assert.deepEqual(back.history, ["a"]);
  assert.equal(reduce(back, { type: "BACK" }, ctx), back);
});

test("RESET returns a clean start state", () => {
  const b = reduce(createInitialState("a"), { type: "CHOOSE", target: "b" }, ctx);
  const reset = reduce(b, { type: "RESET" }, ctx);
  assert.deepEqual(reset, createInitialState("a"));
});

test("reducer never mutates its input", () => {
  const s = createInitialState("a");
  const frozen = JSON.stringify(s);
  reduce(s, { type: "CHOOSE", target: "b" }, ctx);
  assert.equal(JSON.stringify(s), frozen);
});

test("offeredChoices hides unset flags", () => {
  assert.deepEqual(
    offeredChoices(createInitialState("a"), ctx).map((c) => c.target),
    ["b"]
  );
  assert.equal(flagsSatisfy({}, [{ flag: "key" }]), false);
  assert.equal(flagsSatisfy({ key: true }, [{ flag: "key" }]), true);
  assert.equal(flagsSatisfy({ key: true }, [{ flag: "key", is: false }]), false);
});
