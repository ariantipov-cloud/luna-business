# Mission 044 — Scan repository files for exposed credentials

## Scope

Add a no-dependency check for common credentials before changes pass GitHub CI.
Cover OpenAI and xAI API key formats, Telegram bot tokens, GitHub tokens,
AWS/Google/Slack keys, private-key headers, password-bearing Postgres URLs,
and long values assigned to secret-named settings. Keep the scan read-only and
avoid printing credential contents.

## Outcome

`pnpm check:secrets` scans Git-tracked and non-ignored untracked repository
files. GitHub pull-request and main-branch CI runs the same check. Findings
contain only the file path and credential category. Binary files, symlinks,
and ignored files are skipped; documented placeholders are allowed, including
provider-token-shaped examples with a clear placeholder prefix.

The scanner is intentionally pattern-based. It does not inspect Git history,
issue/PR text, Railway settings, or provider accounts, and it cannot identify
unknown credential formats. It supplements protected secret storage and key
rotation; it does not replace them.

## Verification

- `pnpm.cmd check:secrets`: passed on the current working tree.
- `pnpm.cmd test test/secret-scan.test.ts`: 3 passed, 0 failed; the fixtures
  are constructed at runtime and contain no usable credentials.
- `pnpm.cmd typecheck`: passed.
- `pnpm.cmd lint`: passed.
- The scanner itself is read-only: it makes no provider request or database or
  Railway configuration change.

## Rollback

Remove `scripts/check-secrets.ts`, `test/secret-scan.test.ts`, the
`check:secrets` package script and CI step, and the related documentation.
