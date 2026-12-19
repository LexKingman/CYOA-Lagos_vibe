# Vatar edition deployment

The Vatar edition is built separately from the standalone edition. Do not use the main `wrangler.jsonc` for this deployment.

## Current settings

- Git branch: `review/codex-work`
- Worker: `cyoa-lagos-vatar`
- Custom domain: `vatar.of-gold-and-kin.online`
- Webhook: `https://vatar.of-gold-and-kin.online/api/vatar/webhook`
- Product ID expected by the frontend and Worker: `full_privileges`
- D1 database: shared `of-kin-and-gold-db2`; Vatar player IDs remain separate from standalone reader IDs.

## Before the first deployment

1. In the Vatar developer dashboard, create a product whose exact product ID is `full_privileges`. Configure its name and price in Vatar; the game does not set prices.
2. Add the Vatar sandbox secret and webhook signing secret as Cloudflare Worker secrets. Never put either in source code or Vite variables:
   - `VATAR_SECRET` = the `vtr_test_…` secret
   - `VATAR_WEBHOOK_SECRET` = the `vtr_whsec_test_…` signing secret
3. Confirm the dashboard webhook address is `https://vatar.of-gold-and-kin.online/api/vatar/webhook`.
4. Apply the new D1 migration. The Vatar worker config points at the same D1 database as the standalone edition; migration files already applied to that database will not be reapplied.

## Build and deploy

From Codespaces, on the Vatar branch:

```bash
git pull origin review/codex-work
npm install
npm run build:vatar
npx wrangler d1 migrations apply of-kin-and-gold-db2 --remote --config wrangler.vatar.jsonc
npx wrangler secret put VATAR_SECRET --config wrangler.vatar.jsonc
npx wrangler secret put VATAR_WEBHOOK_SECRET --config wrangler.vatar.jsonc
npx wrangler deploy --config wrangler.vatar.jsonc
```

When prompted, paste the test secrets from the Vatar dashboard. Do not paste them into chat or commit them.

After deployment, attach `vatar.of-gold-and-kin.online` to Worker `cyoa-lagos-vatar` in Cloudflare Workers & Pages → Settings → Domains & Routes.

## Sandbox verification

Open the game's sandbox page from the Vatar developer dashboard. Verify:

- SDK initialises and displays the Vatar player.
- Achievements persist under the Vatar player ID.
- A test purchase for `full_privileges` is verified server-side and marked delivered.
- The webhook test returns HTTP 2xx and duplicate deliveries do not duplicate benefits.
- Hints and full-privilege controls work after purchase.
- The game is framed by Vatar and pause/resume silences/restores audio.
- Standalone registration, account, Bachs checkout, restore and device endpoints are unavailable on this Worker.

The config is deliberately set to `VATAR_MODE: test`. Do not switch it to `live` until Vatar approves the game and issues live keys. The live deployment must use the live secret and live webhook signing secret.
