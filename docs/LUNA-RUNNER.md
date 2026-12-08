# Local LUNA Runner

The runner watches this repository for open issues labeled `codex:ready`. It accepts only issues authored by `ariantipov-cloud`, changes the issue to `codex:working`, and starts Codex in a separate Git worktree based on the latest `origin/codex/luna-runner-bootstrap`.

Codex runs with `--approve-for-me` (which routes approvals through the `workspace-write` sandbox) and `--ephemeral`. The runner checks publishable worktree files for common credential patterns and `.env` files, requires a passing test report, commits and pushes a uniquely named mission branch, then fast-forwards the cumulative `codex/luna-runner-bootstrap` branch and updates its existing draft PR to `main`. Each mission therefore builds on the prior mission in one reviewable draft PR. The runner never merges that PR, deploys, or sends customer messages. Press Ctrl+C to stop the polling loop.

## Start

Check out the cumulative branch with its open draft PR, then from the repository root in the LUNA PowerShell window, run:

```powershell
.\scripts\luna-runner\Run-LunaRunner.ps1
```

Use `-Once` to check the queue once, or `-PollSeconds 120` to change the polling interval. GitHub CLI must be logged in as `ariantipov-cloud`; `git.exe` and `codex.cmd` must be available.

## Issue labels

Create these labels in the repository before starting the runner:

- `codex:ready` — eligible for processing
- `codex:working` — claimed by the runner
- `codex:blocked` — stopped for manual review
- `codex:pr-open` — draft pull request opened

The runner ignores issues by other authors even if they have `codex:ready`. To requeue a blocked issue, review the local result and worktree first, then remove `codex:blocked` and add `codex:ready` in GitHub. A successful mission remains referenced by the cumulative draft PR until a human reviews it.

## Local results and limits

Worktrees, Codex final reports, and JSONL run logs are stored under `%LOCALAPPDATA%\LunaBusinessRunner`, outside the public repository. A blocked issue keeps its worktree for inspection. Dependency and build caches such as `.pnpm-store` are ignored by the scanner; tracked and other publishable files are checked for common token formats, `.env` filenames, and oversized content. The scanner cannot prove that content is secret-free, so review every draft pull request before merging.

The runner checkout must be clean, be on `codex/luna-runner-bootstrap`, and have exactly one remote, `origin`, whose fetch and push URLs point to `ariantipov-cloud/luna-business`. It rejects alternate remotes and will not force-push. Each mission branch must still be based on the latest cumulative branch before integration; otherwise the mission is stopped for review.
