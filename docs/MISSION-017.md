# Mission 017 — Branded campaign image cards

Status: implemented and locally verified; Railway development deployment is pending.

## Outcome

The owner can create and download a square PNG card from either the current
campaign draft or a saved campaign. The owner chooses one service and one of
three built-in color palettes. The card displays the business name, service,
catalog price, and—when present—the deterministic discount and promotional
price. It includes a neutral availability prompt and a reminder to confirm
current price and availability.

The image is rendered in the browser using a local canvas. It uses no image
provider, external font, remote asset, upload, automatic post, or additional API
request. The UI reports the selected facts next to the preview and offers a PNG
download. The card intentionally omits customer data, appointment details,
calendar periods, provider-generated marketing copy, and any unverified
business claims.

## Changed files

- Card model, fixed palettes, and canvas renderer: `public/marketing-visuals.js`.
- Owner controls, preview, and PNG download: `public/owner-dashboard.html`,
  `public/owner-dashboard.js`, and `public/owner-dashboard.css`.
- Same-origin static asset route and browser syntax check:
  `src/app.ts` and `package.json`.
- Synthetic card-model and renderer tests: `test/marketing-visuals.test.ts`.
- Static dashboard asset assertions: `test/dashboard.test.ts`.

## Privacy and provider boundary

Only an already returned or explicitly saved campaign brief is used as local
input. A single selected service's display name and price are drawn in the
browser; the brief is not submitted again. The canvas output is generated from
fixed, local code. No client, chat, or appointment information is read or
included.

## Verification and limits

Local checks passed:

- `pnpm.cmd lint`: PASS.
- `pnpm.cmd typecheck`: PASS.
- `pnpm.cmd test`: PASS (53 tests).
- `pnpm.cmd check:browser`: PASS.
- `git diff --check`: PASS.
- Secret-pattern scan of changed files: no matches.

Railway development deployment is pending. `AI_LIVE_REQUESTS_ENABLED` was
explicitly set to `false` before deployment; no paid AI request was made.

The visual is a simple, editable-by-code template with three palettes; it does
not generate images or copy. Russian copy and additional aspect ratios remain
future product work.

## Rollback

Revert Mission 017 to remove the card UI and renderer. It adds no database
migration, stored data, or external service.
