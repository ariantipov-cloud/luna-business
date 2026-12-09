# Mission 020 — On-device voice input for the owner assistant

Status: implemented, locally verified, CI-passed, and deployed to Railway
`development`.

## Outcome

The owner can dictate a question for the read-only business assistant in a
browser that supports on-device speech recognition. The transcript is placed
in the existing editable question field. LUNA does not submit it until the
owner separately selects the existing preview action.

Voice input is fail-closed: it is enabled only when the browser exposes the
on-device recognition controls and reports the selected language pack as
available. The recognizer sets `processLocally = true`; it never falls back to
a remote speech service. If the language pack is missing, the owner can install
it on the device and start dictation again. If the browser or device cannot
provide on-device recognition, the text field remains available.

The recognizer handles one utterance at a time. The owner can choose Russian or
English, edit the transcript, and review it before use. Voice input does not
change records or cause any assistant/provider request by itself. The assistant
continues to use the same tenant-scoped, read-only services and ledger tools.

## Privacy and limits

The app requests microphone access only after the owner clicks the voice-input
button. Supported on-device recognition keeps both audio and transcript on the
device during transcription. If the owner later submits the transcript, LUNA
uses it only for local intent classification and excludes it from OpenAI and
xAI/Grok inputs. No client records, messages, bookings, or appointment data are
loaded.

Browser support for `SpeechRecognition` and on-device language packs is
limited. Dictation was not exercised with a real microphone or real owner
account in this mission. Language-pack downloads and microphone access depend
on the browser and device. See [MDN's Web Speech API guide](https://developer.mozilla.org/en-US/docs/Web/API/Web_Speech_API/Using_the_Web_Speech_API#on-device_speech_recognition)
and [SpeechRecognition compatibility notes](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition#browser_compatibility).

## Changed files

- On-device recognition controls and transcript lifecycle:
  `public/assistant-dashboard.js`.
- Language selector, start button, and privacy explanation:
  `public/owner-dashboard.html`.
- Dashboard assertions for the local-only speech path:
  `test/dashboard.test.ts`.
- Mission index and overview: `docs/DEVELOPMENT.md` and `README.md`.

## Verification

Local checks passed:

- `pnpm.cmd lint`: PASS.
- `pnpm.cmd typecheck`: PASS.
- `pnpm.cmd test`: PASS (62 tests).
- `pnpm.cmd check:browser`: PASS.
- `git diff --check`: PASS.
- Changed-file secret-pattern scan: 0 matches.

Deployment verification:

- GitHub Actions CI run [25](https://github.com/ariantipov-cloud/luna-business/actions/runs/48199706203): PASS for commit `542ab22669d482f89aa1b32eb9014a1fbfeb74a2`.
- Railway Development deployment `ef09ef55-d69c-4b8b-b55c-2c0a586a6a17`: SUCCESS from that commit on `codex/owner-ai-assistant`.
- Direct HTTP GET checks for `/health`, `/owner`, `/owner-dashboard.js`, and `/assistant-dashboard.js`: all returned 200. The deployed assistant script contains the `processLocally = true` enforcement.

The HTTP checks confirm the page and script are served; they do not verify
microphone permission, device language packs, or recognition quality.

No live AI-provider request, microphone recording, customer-data access, or
database write is part of this mission.

## Rollback

Revert the voice controls, their dashboard script handlers and assertions, and
this mission document. The feature adds no server endpoint, database field,
external service, or retained transcript.
