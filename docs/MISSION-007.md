# Mission 007 — Mobile owner dashboard

## Status and scope

The local Node HTTP server now serves a responsive owner dashboard and its
browser assets from the same origin. The dashboard covers the existing owner
APIs for services, pending booking requests, explicit availability windows,
appointments, and logout. It adds no framework, external app asset, API route,
database migration, or production service.

The page checks the existing hashed owner-session cookie first. If there is no
live session and Telegram's Mini App bootstrap has supplied `initData`, it
posts that value to `POST /api/mini-app/login`; the backend validates it and
sets the existing `HttpOnly`, `SameSite=Strict` session cookie. The dashboard
does not trust `initDataUnsafe`, persist initData or session tokens in browser
storage, or send workspace IDs. Outside Telegram with no valid session, it
shows an instruction to open the owner's Mini App. There is no demo login or
fake production identity.

Owner actions use relative same-origin API URLs, and the server derives tenant
context from the authenticated cookie. The UI supports service creation and
editing, availability creation and removal, pending request review and
confirmation at an explicitly selected offset-aware time, appointment display
and cancellation. It asks for confirmation before cancellation. API failures
and expired sessions are shown in a live status region; failed saves leave the
form values in place. A browser leave warning also protects unsaved form
entries.

Displayed service descriptions, client names, contact values and other server
text use DOM `textContent`; editable values go into form controls. The browser
script does not use `innerHTML`, inline event handlers, local storage, or
session storage. The server applies a
restrictive Content-Security-Policy, `X-Content-Type-Options: nosniff`, and
`Referrer-Policy: no-referrer`. The CSP allows the official Telegram bootstrap
from `telegram.org`; all dashboard HTML, CSS, JavaScript, fonts and imagery are
local (no remote font or image is used).

## Official Telegram documentation

Checked on 2026-12-08 against the official
[Telegram Mini Apps documentation](https://core.telegram.org/bots/webapps).
Telegram documents loading `https://telegram.org/js/telegram-web-app.js` to
provide `Telegram.WebApp`, sending `Telegram.WebApp.initData` to the backend for
validation, and treating `initDataUnsafe` as untrusted. That documentation
supports the bootstrap and backend-authentication flow used here. It does not
establish that a live Telegram account or Mini App client was tested.

## Local launch and preview limits

From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open `http://127.0.0.1:3000/` to see the dashboard shell and its outside-
Telegram instruction. With no `DATABASE_URL`, the default in-memory server
does not enable owner login because its sessions would not persist. For an
authenticated local flow, create a private PostgreSQL database, expose
`DATABASE_URL` and `TELEGRAM_BOT_TOKEN` only in the process environment, apply
the migrations with `pnpm db:migrate`, then run `pnpm dev` and open the
configured app from the owner's Telegram Mini App. The application does not
load `.env` files.

An ordinary browser cannot produce Telegram-signed `initData`, so it cannot
preview the full Telegram login flow without an existing valid owner cookie.
The automated tests verify local HTTP behavior with synthetic initData and
synthetic sessions only. No Telegram account, client, or production identity
was used.

## Verification and limits

The dashboard tests cover local static asset delivery and content types,
security headers, absence of inline handlers and browser storage, an
unauthenticated owner API response, and service API access after synthetic
initData login. The browser JavaScript syntax check is `pnpm check:browser`.
Local verification on 2026-12-08:

- `pnpm install --frozen-lockfile`: PASS.
- `pnpm lint`: PASS.
- `pnpm typecheck`: PASS.
- `pnpm test`: PASS (33 tests).
- `pnpm check:browser`: PASS.
- `git diff --check`: PASS.

No live Telegram client, external PostgreSQL service, customer data, paid API,
messaging, Railway resource, deployment, merge or push was used. The dashboard
depends on the existing owner API and session implementation; it does not add
session renewal, recurring availability, appointment rescheduling, reminders,
notifications, or real-device visual verification.
