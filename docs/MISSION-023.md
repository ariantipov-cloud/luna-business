# Mission 023 — On-device dictation for assistant commands

Status: implemented, locally verified, CI-passed, and deployed to Railway
Development.

## Outcome

The owner can dictate into each of the assistant's editable fields: read-only
questions, availability commands, and manual ledger-entry commands. One shared
on-device speech flow handles the selected field. The transcript is limited to
500 characters, remains editable, and is never submitted automatically.

For availability and ledger commands, starting dictation clears any prepared
provider review or save draft. During recording or language-pack setup, the UI
blocks previews, provider requests, and saves. After dictation ends, the owner
must review the transcript, select the preview action, review any proposed
change, and complete the existing separate confirmation before calendar or
ledger data is changed.

The browser must support `SpeechRecognition`, local language-pack availability,
and `processLocally`. Audio is not sent to a remote recognition service. If
local recognition is unavailable, the owner can type the command instead.
The same Russian and English language choices are used across all three
fields. No transcript history is saved.

## Privacy and limits

Speech recognition runs on-device. The transcript stays in the browser until
the owner explicitly submits the relevant form. Local mock parsing makes no AI
provider request. A live provider command still requires review of the exact
command and a separate approval; existing privacy filters and workspace-bound
confirmations remain in force. Client, booking, appointment, and chat records
are not loaded by the assistant.

Browser and device support vary. No microphone, physical device, language-pack
download, or real owner session was tested for this mission. Automated checks
verify the page controls, local-only implementation guards, and that command
dictation does not call form submission. This does not verify transcription
accuracy or microphone behavior on a user's device.

## Changed files

- `public/assistant-dashboard.js`: shared local recognition lifecycle for all
  three assistant fields, 500-character bound, review-before-submit behavior,
  and action guards while recording.
- `public/owner-dashboard.html`: command-dictation buttons and accessible
  status text for availability and ledger commands.
- `test/dashboard.test.ts`: checks for the command controls, local transcript
  handling, and absence of automatic form submission.
- `README.md` and `docs/DEVELOPMENT.md`: mission index and feature overview.

## Verification

Local checks passed using synthetic data:

- `pnpm.cmd lint`: PASS.
- `pnpm.cmd typecheck`: PASS.
- `pnpm.cmd test`: PASS (66 tests).
- `pnpm.cmd check:browser`: PASS.
- `git diff --check`: PASS (Git printed only working-copy line-ending notices).
- Changed-file secret-pattern scan: PASS (0 matches).

Remote verification:

- GitHub Actions [CI run 31](https://github.com/ariantipov-cloud/luna-business/actions/runs/48209031105): PASS for commit `54c00c750f32f596c4431b4aef1dbbad84c4d2f7`.
- Railway Development [deployment `a93482d7-2ef6-478f-acd9-7ea8f40278c1`](https://railway.com/project/cd328378-8757-4d2a-bff6-dc2768805055/service/3e7f60e3-a42d-45c8-94c7-b27ad879a770?id=a93482d7-2ef6-478f-acd9-7ea8f40278c1&environmentId=b6694366-98d6-4be7-a2c7-2ddd3b1a0cb6): SUCCESS from `codex/owner-ai-assistant`, commit `54c00c7`.
- `/health`, `/owner`, `/owner-dashboard.js`, `/assistant-dashboard.js`, `/ledger-dashboard.js`, and `/owner-dashboard.css` returned HTTP 200.
- The deployed owner page includes both command-dictation controls. The deployed assistant script enforces `processLocally = true` and adds recognized schedule and ledger text to their editable fields without submitting them.

No live AI call, customer-data processing, database write, or Telegram message
was part of local verification.

## Rollback

Revert this mission document, dashboard controls and shared voice handling,
dashboard assertions, and the README/development-plan references. The mission
adds no endpoint, database change, external service, or saved transcript.
