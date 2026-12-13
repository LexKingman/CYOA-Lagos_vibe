# Story format

`meta.json` names the acts, the start node, and each act's `entry` node (where the chapter
bar jumps to). Every act lives in `public/story/*.json`, ships as a static file and is
precached by the service worker. Every chapter is free. `scripts/build-story.mjs` merges
them into `story.json` and extracts `hints.json` at build time.

Everything under this folder is placeholder prose for the sample chapter. Replace the
`text`, `title`, `label` and `epitaph` strings with the manuscript. Keep the `id` values
stable once saves exist, or old saves will point at nodes that no longer exist.

Node fields:

- `id` unique string.
- `title` shown above the prose.
- `text` prose; blank lines split paragraphs.
- `choices` array of `{ label, target, when? }`. `when` is a list of `{ flag, is? }`
  conditions that must all hold for the choice to appear. A node with no choices is
  terminal.
- `opening` true at an act opening, which turns on the drop cap.
- `kind` `"ending"` for a resolution, `"gameover"` for a dead end. A terminal node
  without `kind` fails the linter.
- `epitaph` one line shown on the terminal screen.
- `onEnter` list of `{ setFlag, value? }` applied when the node is entered.
- `hint` an optional nudge shown by the hint bulb to readers with full privileges.

Run `npm run lint:story` after editing. It fails on dangling targets, unreachable nodes,
terminal nodes missing `kind`, duplicate ids, missing act entries and malformed hints.
