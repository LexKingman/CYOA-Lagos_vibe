# Of Kin and Gold: The Lagos Interactive Thriller

An interactive Lagos thriller. Vite + React + TypeScript in the browser, a Cloudflare Worker
for the API boundary, and a story stored as plain JSON so the text can be
edited without touching code.

Every chapter is free. Money comes from tips and a one-time "full privileges" purchase.

## Running it

```bash
npm install
npm run dev        # dev server with the API mounted, on the port the preview gives you
npm run build      # lints the story, bundles it, type-checks, builds the app
npx wrangler deploy # serves dist/ and the Cloudflare Worker API
npm test           # engine reducer tests
npm run lint:story # story checks on their own
```

`npm run build` refuses to finish if the story has structural problems. That is on purpose.

## Where things live

| Path | What it is |
| --- | --- |
| `public/story/Lagos_thriller.json` | The Lagos thriller manuscript source. This is what you edit. |
| `public/icons/` | App icon artwork used by the browser and PWA install manifest. |
| `public/story/story.json` | Built from the act files on every build. Do not edit by hand. |
| `public/story/hints.json` | Built from node `hint` fields. Do not edit by hand. |\n| `public/story/achievements.json` | Achievement titles, unlock pages, descriptions, and optional image paths. Edit this file directly. |
| `src/story/meta.json` | Title, author, chapter order, and each chapter's entry scene. |
| `src/engine/` | The game engine and its tests. Pure functions, no storage. |
| `src/components/` | The reading screen, chapter bar, hint bulb, sheets. |
| `src/styles/` | Colors, type, and layout. |
| `server/lib/catalog.mjs` | Prices and products. Server-side only. |
| `server/lib/` | Ledger, entitlements, checkout, webhook. |
| `scripts/lint-story.mjs` | The story linter; checks passage structure, navigation targets, flags, chapter entries, and strict reachability. |
| `scripts/build-story.mjs` | Merges acts and extracts hints at build time. |

## Editing the story

The current text was imported from the author's manuscript PDF with
`node scripts/import-manuscript.mjs`. Drop a revised PDF into `uploads/` and run that again to
replace `public/story/Lagos_thriller.json`. It prints anything it could not place (dangling links,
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

## Achievements

Edit `public/story/achievements.json` directly. Each achievement has an `id`, `name`, and
`node` (the page that unlocks it). The optional `description` is the wording shown on the
unlock card. Add an optional `image` path, such as `/media/achievements/fastest-fingers.png`,
and an `imageAlt` description when you have artwork. Leave `image` empty for the text-and-emblem
card; no image is required.

When a reader reaches an achievement's `node` for the first time, the unlock card appears with
the title, description, optional artwork, Share, Save, and a close button. Share uses the
device's native share sheet when available; Save exports a PNG achievement card. Unlocks are
remembered in that browser's local storage and are not repeated when the reader revisits the
page. This currently follows the reader's local save scope; cross-device account synchronisation
is not implemented.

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

## Cloudflare D1 setup

The SQL migrations in `migrations/` create and evolve the reader, device, session,
checkout, purchase-event, restore-code, webhook-event, consent, and reader-progress tables.
Committing a migration does not run it against D1.

This repository is currently configured to use the `of-kin-and-gold-db2` database with
binding name `DB`. Apply all pending migrations to that configured remote database before
deploying Worker code that depends on them:

```bash
npx wrangler d1 migrations apply of-kin-and-gold-db2 --remote
```

Migration `0006_checkout_device_binding.sql` associates each new checkout with the device
session that initiated it. Existing purchases remain associated with their original reader
record, and existing recovery-code records are used to backfill a device association where
one is already known.

The database and migrations are separate from Worker deployment. Deploying the Worker does
not automatically apply SQL migrations. Confirm the database binding before applying
migrations to production.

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

## Project completion tracker

This section is the working requirements list for completing the project. Update it on every
push to `review/codex-work`: compare the branch against this list, check off only work that
is implemented and verified, add newly discovered requirements, and remove completed items
from the outstanding list. Keep this README consistent with the actual code and story data.
Do not mark a task complete merely because code was committed; record whether it was tested.

### Completed in the current branch (implementation present; verification still required)

- [x] Import the Lagos manuscript into editable, numbered story nodes.
- [x] Add page-level image, video, and sentence/paragraph-anchored audio support.
- [x] Add a dedicated fourth-wall presentation for Page 10, positioned between Page 9 and Page 53.
- [x] Add a direct Continue control from Page 166 to Page 167.
- [x] Support a distinct epilogue presentation and explicit terminal-page links.
- [x] Preserve Page 291 as a GAME OVER page.
- [x] Extend story linting to validate special continuation and terminal-link targets and include them in reachability checks.
- [x] Replace the lantern placeholder app icon with stealth-themed interactive-fiction branding and update browser/PWA icon references. The PNG generator now draws the operative/reticle mark; generated assets and device rendering still require verification.
- [x] Rename the Lagos source manuscript to `Lagos_thriller.json` and update metadata, build, import, and lint paths. Implementation present; build/linter verification still required.
- [x] Add a dedicated 180×180 PNG Apple touch icon and include PNG/SVG assets in the PWA manifest. Implementation present; iOS device rendering still needs verification.\n- [x] Implement achievement unlock cards with optional artwork, editable descriptions, native sharing, PNG saving, dismissal, and browser-local unlock persistence. Implementation present; functional and device verification still required.

### Outstanding: story and manuscript

- [x] Add the 11 passages previously tracked as awaiting pages (10, 36, 134, 141, 167, 213, 283, 323, 330, 338, and 344) to the story source. All 11 are present and reachable in the current graph; editorial verification against the latest manuscript remains part of the full manuscript audit.
- [ ] Complete page-by-page editorial reconciliation against the V6 manuscript. A first comparison is documented in `docs/manuscript-reconciliation-v6.md`; all 205 source passages are present, four generic titles and the Page 54 continuation were corrected, and route/text differences requiring author confirmation are listed.
- [ ] Confirm the V6 route differences on Pages 51, 75, and 97, plus the purpose and destinations of application-added pages 52, 346, 348, 350, 352, and 353. See `docs/manuscript-reconciliation-v6.md`.
- [ ] Confirm all endings, GAME OVER states, epilogues, and special reading-order exceptions
  against the manuscript. Preserve the Page 10 fourth-wall sequence and the Page 166 → 167
  direct continuation.
- [ ] Review achievements and hints against the manuscript and ensure their unlock/display
  conditions are correct.
- [ ] Replace placeholder author metadata and confirm the final public title and chapter
  structure with the author.

### Outstanding: reader experience

- [ ] Run the reader on desktop and mobile; check typography, passage spacing, choice
  navigation, chapter navigation, terminal screens, and special passage presentations.
- [ ] Verify save/resume and navigation behaviour, including browser refresh, back/forward,
  and returning to a saved passage.
- [ ] Verify accessibility: keyboard operation, visible focus, semantic controls, image
  alternative text, readable contrast, and reduced-motion behaviour.
- [ ] Verify media loading, captions, mobile playback, mute behaviour, and graceful handling
  when a media file cannot load.
- [ ] Verify PWA installation and offline behaviour on supported mobile and desktop browsers.

### Outstanding: payments, privacy, and operations

- [ ] Complete and test the live Bachs checkout integration using the provider's current API
  documentation and real sandbox payloads.
- [ ] Verify webhook signature validation, success/refund event names, idempotency, restore
  codes, and entitlement changes against provider test events.
- [ ] Add and publish the privacy policy and terms; verify consent wording, optional email
  handling, retention, and data deletion procedures.
- [ ] Configure production secrets and persistent `DATA_DIR`; test backup and restore.
- [ ] Confirm production hosting, HTTPS, domain, monitoring, error reporting, and deployment
  rollback procedures.
- [ ] Complete a real-device purchase/restore test before accepting payments.

### Verification gate for every push

Before calling a push complete, run and record the result of:

```bash
npm test
npm run lint:story
npm run check:media
npx tsc --noEmit
npm run build
```

Also inspect the changed story nodes and their source-manuscript references. A failed or
unrun check must remain explicitly marked as unverified; do not report the project as
production-ready until the relevant story, reader, payment, privacy, and deployment checks
have passed.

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
