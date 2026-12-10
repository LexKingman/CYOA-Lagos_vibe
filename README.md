# The Lantern at Kesh

A choose-your-own-adventure reader. Vite + React + TypeScript in the browser, a small
Node server for the payment boundary, and a story stored as plain JSON so the text can be
edited without touching code.

Every chapter is free. Money comes from tips and a one-time "full privileges" purchase.

## Running it

```bash
npm install
npm run dev        # dev server with the API mounted, on the port the preview gives you
npm run build      # lints the story, bundles it, type-checks, builds the app
npm start          # serves dist/ plus the API in production
npm test           # engine reducer tests
npm run lint:story # story checks on their own
```

`npm run build` refuses to finish if the story has structural problems. That is on purpose.

## Where things live

| Path | What it is |
| --- | --- |
| `public/story/act-*.json` | The manuscript, one file per chapter. This is what you edit. |
| `public/story/story.json` | Built from the act files on every build. Do not edit by hand. |
| `public/story/hints.json` | Built from node `hint` fields. Do not edit by hand. |
| `src/story/meta.json` | Title, author, chapter order, and each chapter's entry scene. |
| `src/engine/` | The game engine and its tests. Pure functions, no storage. |
| `src/components/` | The reading screen, chapter bar, hint bulb, sheets. |
| `src/styles/` | Colors, type, and layout. |
| `server/lib/catalog.mjs` | Prices and products. Server-side only. |
| `server/lib/` | Ledger, entitlements, checkout, webhook. |
| `scripts/lint-story.mjs` | The story linter. |
| `scripts/build-story.mjs` | Merges acts and extracts hints at build time. |

## Editing the story

The current text was imported from the author's manuscript PDF with
`node scripts/import-manuscript.mjs`. Drop a revised PDF into `uploads/` and run that again to
replace `public/story/act-1.json`. It prints anything it could not place (dangling links,
unreachable pages, nodes with no prose) instead of guessing. Re-importing overwrites the act
file, so make prose fixes in the manuscript, not only in the JSON.

Each file in `public/story/` looks like this:

```json
{
  "act": "act-1",
  "nodes": [
    {
      "id": "road-arrive",
      "act": "act-1",
      "opening": true,
      "title": "The Road In",
      "text": "First paragraph.\n\nSecond paragraph.",
      "hint": "Optional nudge, shown only to readers with full privileges.",
      "onEnter": [{ "setFlag": "met_keeper" }],
      "choices": [
        { "label": "Examine the lantern", "target": "lantern-bearer" },
        { "label": "Ask the keeper", "target": "inn-keeper", "when": [{ "flag": "met_keeper" }] }
      ]
    }
  ]
}
```

Node fields:

| Field | Meaning |
| --- | --- |
| `id` | Unique. **Changing it breaks existing saves.** Add new ids, do not rename old ones. |
| `title` | Shown above the prose. |
| `text` | The prose. A blank line starts a new paragraph. |
| `choices` | `label` is the button text, `target` is a node `id`. `when` hides the choice until the flags match. |
| `opening` | `true` sets the drop cap. Use it at chapter openings. |
| `kind` | `"ending"` for a resolution, `"gameover"` for a dead end. Required on any node with no choices. |
| `epitaph` | One line shown on a terminal screen. |
| `onEnter` | Sets or clears flags when the node is entered: `{ "setFlag": "x", "value": false }`. |
| `hint` | Optional. Shown by the hint bulb to readers with privileges. |
| `act` | Which chapter the node belongs to. Must match the file. |

Rules the linter enforces: every `target` must exist, every node must be reachable from the
start, every node without choices must have a `kind`, ids must be unique, every flag a choice
requires must be set somewhere, and every chapter in `meta.json` must have an `entry` node.

## Chapter order and names

`src/story/meta.json`:

```json
{
  "title": "The Lantern at Kesh",
  "author": "Author name",
  "start": "road-arrive",
  "acts": [
    { "id": "act-1", "title": "The Road In", "entry": "road-arrive" },
    { "id": "act-2", "title": "The Lamplit Market", "entry": "act2-open" }
  ]
}
```

`entry` is where the chapter bar jumps to. Reordering the array reorders the bar.

## Prices and products

`server/lib/catalog.mjs`. Amounts are in cents, in USD.

- The item with `kind: "patron"` is full privileges. Keep exactly one, and keep that kind.
- Items with `kind: "tip"` are tips. Add, remove, or reprice them freely.
- Changing a price is a code change and a redeploy. Prices are never read from the browser.

## Colors and type

`src/styles/tokens.css`. The act accent colors are `--act-1`, `--act-2`, `--act-3`. Everything
else derives from the paper, ink, and rule variables, so changing those re-themes the app.
Light and dark are both defined; readers follow their device unless they have privileges.

## Media

Each page can carry an image, a video, and sound cues. Files live under `public/media/` and
are referenced by absolute path. The build checks every reference with
`node scripts/check-media.mjs` and fails if a file is missing or a cue points at a paragraph
that does not exist.

```json
{
  "media": {
    "image": {
      "src": "/media/demo/arrival-hall.png",
      "alt": "A dusk terminal window at Lagos airport.",
      "caption": "MMIA arrivals, 4:30 PM.",
      "aspect": "3 / 2"
    },
    "video": {
      "src": "/media/act1/river.mp4",
      "poster": "/media/act1/river.png",
      "caption": "The lagoon at night.",
      "aspect": "16 / 9"
    },
    "audio": [
      { "src": "/media/demo/arrival-hall.wav", "paragraph": 1, "sentence": 0, "volume": 0.7 }
    ]
  }
}
```

### Sound cues

A cue is anchored to a **sentence**, not a timestamp, so it survives reflow and different
screen sizes.

- `paragraph` is the paragraph index, counting from zero. Paragraphs are separated by a blank
  line in `text`.
- `sentence` is the sentence index inside that paragraph, also from zero. Omit it to fire
  when the whole paragraph is on screen.
- `delay` adds seconds after the sentence is reached.
- `volume` is 0 to 1.
- `once` defaults to true, so a cue plays the first time the line is seen on that page and not
  again when it scrolls back. Set `false` to replay on every pass.

Sound is on by default. Browsers block audio until the reader touches the page, so the first
tap or keypress unlocks it; cues before that are skipped rather than played late. There is a
mute button in the toolbar, and the choice is remembered.

### File guidance

Images around 150 KB at 1600 px wide, video under 3 MB, audio under 100 KB. Images and audio
are precached for offline play; video is not, and plays on demand. Video is always muted and
tap to play, because mobile browsers block autoplay.

## Payments

Environment variables the server reads:

| Variable | Purpose |
| --- | --- |
| `BACHS_SECRET_KEY` | Turns on the live checkout path. Without it, checkout is a stub. |
| `BACHS_WEBHOOK_SECRET` | Verifies webhook signatures. Without it, the webhook refuses everything. |
| `ALLOW_STUB` | Set to `1` to keep the stub checkout available in production. Never ship with it. |
| `DATA_DIR` | Where the ledger is written. Defaults to `./data`. |
| `PORT` | Port to listen on. |

How money works:

1. The browser asks the server to create a checkout for a product id.
2. The server creates it and records a pending checkout.
3. The payment provider calls `/api/webhooks/bachs`, signed.
4. Only an explicit success event grants anything. Refunds revoke it.
5. Entitlements are recomputed from the ledger every time, never stored twice.

A verified purchase gets a restore code, shown to the reader. It moves the purchase to a
new device. Email is optional, and only stored when the consent box is ticked; the consent
timestamp and policy version are recorded with it.

The ledger is append-only and hash-chained. Do not edit `data/ledger.jsonl` by hand.

## Before this takes real money

- Replace the placeholder story and the `author` field.
- Wire the live Bachs call in `server/lib/api.mjs` (`createCheckout`).
- Set the webhook secret and point the provider at `/api/webhooks/bachs`.
- Add a privacy policy and terms, and link them from the consent box.
- Keep backups of `DATA_DIR`.

## Publishing

The app builds to `dist/`. The Node server serves `dist/` and the API, and keeps its data
under `DATA_DIR`. A move to Cloudflare Workers replaces the server with D1 for the ledger
and R2 for media; the story, engine, and UI move unchanged.

## What is not tested

The live Bachs checkout call is a stub. The webhook signature check and the ledger are
tested against a stub secret, not against the real provider's payload shape, so confirm the
event names in `PURCHASE_SUCCESS_EVENTS` once you have their docs.
