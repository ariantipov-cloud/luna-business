# Local LUNA Runner

The runner watches this repository for open issues labeled `codex:ready`. It accepts only issues authored by `ariantipov-cloud`, changes the issue to `codex:working`, and starts Codex in a separate Git worktree based on `origin/main`.

Codex runs with `--approve-for-me` (which routes approvals through the `workspace-write` sandbox) and `--ephemeral`. The runner checks the worktree for common credential patterns and `.env` files, requires a passing test report, commits and pushes a uniquely named `codex/mission-N-<timestamp>` branch, and opens a draft pull request. It never merges, deploys, or sends customer messages. Press Ctrl+C to stop the polling loop.

## Start

From the repository root in the LUNA PowerShell window, run:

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

The runner ignores issues by other authors even if they have `codex:ready`. To requeue a blocked issue, review the local result and worktree first, then remove `codex:blocked` and add `codex:ready` in GitHub. Do not requeue while a branch or pull request from that issue is still open.

## Local results and limits

Worktrees, Codex final reports, and JSONL run logs are stored under `%LOCALAPPDATA%\LunaBusinessRunner`, outside the public repository. A blocked issue keeps its worktree for inspection. The scanner catches common token formats and `.env` filenames; it cannot prove that content is secret-free, so review every draft pull request before merging.

The runner checkout must be clean and have exactly one remote, `origin`, whose fetch and push URLs point to `ariantipov-cloud/luna-business`. It rejects alternate remotes and will not force-push. The runner may leave a pushed branch for review if draft PR creation fails.
