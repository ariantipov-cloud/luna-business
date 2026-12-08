# luna-business
Personal AI business office for independent professionals.

## Local foundation

This repository currently contains a synthetic-only Telegram foundation. It
does not store business message text, send messages, call AI APIs, or connect to
Telegram during tests.

Requirements: Node.js 22.18 or newer and pnpm 11.25.0.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

The server listens on `127.0.0.1:3000` by default. `GET /health` is available
without credentials. Telegram webhook and Mini App validation routes remain
unavailable until their environment values are set. `.env.example` documents
the required variable names; it contains placeholders and is not loaded by the
server.

Run the project checks with:

```sh
pnpm lint
pnpm typecheck
pnpm test
```

See [Mission 000](docs/MISSION-000.md) for official Telegram findings, manual
synthetic-account steps, consent boundaries, and deployment blockers.
