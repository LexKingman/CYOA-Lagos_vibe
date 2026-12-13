# Account, device and Cloudflare migration decisions

## Approved account policy

- Anonymous reading remains available without signup.
- A reader may attach a verified email using a single-use magic link.
- Magic links expire after 15 minutes. Tokens are generated with cryptographic randomness, stored only as hashes, and consumed once.
- A verified email identifies the reader account. Purchases and entitlements belong to the account, not to a phone or browser.
- A reader account may have at most **three active trusted devices**.
- A device is represented by a random installation identifier and a revocable device credential. Do not use IP address, browser fingerprint, advertising ID or hardware serial as a permanent identity.
- Device sessions are separately revocable and expire. A user can revoke an individual device or all sessions.
- Existing restore codes remain a recovery fallback during and after migration. Store only a hash of each code.
- Anonymous saves remain local until the reader chooses to link an email. Cloud sync is an explicit account feature.
- The reader can browse the story for free. Payment only unlocks the paid reader controls; it does not purchase access to story text.

## Three-device enforcement

The Worker must enforce the limit inside a D1 transaction when registering a device:
1. Revoke expired sessions and stale device registrations according to the published inactivity policy.
2. Count active devices for the verified reader.
3. If an existing device ID is being refreshed, update it rather than creating a second device.
4. If three active devices already exist, return a conflict and show the account's device-management flow.
5. Never silently evict another device. The reader chooses which device to revoke.

A device ID is not proof by itself. Pair it with a random device secret; store only its hash. Rotate the device secret on re-authentication.

## Data model

The first D1 migration is `migrations/0001_initial_schema.sql`. It creates:
- `readers`: anonymous and verified reader identities.
- `devices`: trusted installations and revocation state.
- `sessions`: hashed session credentials and expiry.
- `email_tokens`: single-use magic-link tokens.
- `checkouts`: pending payment intent, not proof of payment.
- `purchase_events`: append-only payment/refund facts, idempotent by provider event ID.
- `restore_codes`: hashed recovery codes.
- `webhook_events`: webhook idempotency and processing audit.
- `privacy_consents`: purpose-specific, versioned consent.
- `reader_progress`: optional account-synced save slots.

Use prepared statements for all SQL values. Use D1 batch/transactions for multi-row identity, device, checkout and webhook operations. Never grant entitlements from a browser response or an unverified checkout callback.

## Magic-link flow

1. Reader enters an email address.
2. Worker normalises it, applies rate limits, creates a cryptographically random token, stores only its hash, and sends a 15-minute link.
3. The link is single-use. Worker validates expiry and hash, consumes the token, links the anonymous reader to the verified email (or safely merges into an existing account), then issues a session.
4. Session credentials are stored as hashes in D1 and sent to the browser in a Secure, HttpOnly, SameSite cookie. Avoid persistent bearer tokens in localStorage.
5. The reader can add/revoke trusted devices. Enforce the three-active-device cap in D1, not in client code.

Email address uniqueness and account merge behaviour need explicit collision handling: if the address already belongs to another reader, require authentication to that existing account before merging anonymous progress. Never overwrite the existing account's purchases.

## Migration and cutover

- Keep the current Node backend and append-only ledger operational until the D1 import has been validated.
- Export and checksum the full ledger before import. Preserve original event IDs/references, timestamps, restore codes (hash them on import), and provider metadata.
- Make import idempotent; record source ledger sequence/hash on imported records.
- Compare per-reader entitlements, lifetime totals, refunds and restore-code coverage between old ledger replay and D1 queries.
- Deploy the Worker to a staging hostname first. Test anonymous sessions, magic-link expiry/replay, device limit, device revocation, purchase webhook idempotency, refunds, restore, offline story reading and mobile PWA.
- Switch production DNS only after parity checks pass. Keep the old service and a tested rollback path available through the observation period.

## Required Cloudflare resources and secrets

- Workers application with static assets.
- D1 database bound as `DB`.
- Email Service sending domain and Worker binding named `EMAIL`.
- R2 bucket only if media assets are moved out of the static asset bundle; bind as `MEDIA`.
- Secrets: session signing secret, payment provider API key, payment webhook secret. Never put secrets in `vars`, frontend bundles or Git.

The account owner must create/authorise Cloudflare resources and provide provider credentials. A repository change cannot create production resources or perform DNS cutover without that access.
