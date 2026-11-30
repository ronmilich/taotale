# TAO-50 bilingual Azure release smoke

The smoke test runs on Windows with Docker Desktop in Linux container mode, the repository's pinned Node and pnpm versions, and Playwright Chromium. It builds the production `speech-runtime`, starts a separate loopback-only Compose project and removes its disposable volumes when it finishes. The live run reads backend credentials from the ignored `infra/.env` file or the current shell. It submits only the fixed synthetic Mandarin and Korean passages in the script.

From the repository root, rehearse the complete workflow using the mock provider.

```powershell
node frontend/scripts/speech-smoke.mjs --mock
```

With explicit owner approval for up to two billable requests, run the live smoke once. The command permits one explicit Generate Audio submission per language. A failed generation requires a new approval before another live run.

```powershell
node frontend/scripts/speech-smoke.mjs --live
```

For each language, the browser saves a draft, generates with the configured locale voice at 1×, waits for `READY`, and publishes the generated asset. The check compares highlights against the native audio clock, requires playback to reach the end and requires every timed segment to highlight. A second pass through the Reader after restarting the API and database verifies the same audio checksum and transcript, the language-specific vocabulary reference, and playable audio in a fresh browser context.

The command prints the evidence directory under `.work`. Its `report.json` records the generation outcome, IDs, timings, playback results and recording checksums. Each published recording is saved as a language-named MP3. If either live language fails alignment or synchronization, keep TAO-50 open and record the language and error in the release evidence.

## Human listening check

Listen to both saved recordings while following their source passages in `report.json`. Record the reviewer and date, whether the spoken words match and the phrases are intelligible, and the timestamp of any skipped, repeated or clipped speech. Keep the release gate open until both recordings have passed the automated checks and the human review.

## Results

On 29 November 2026, the mock rehearsal passed on Windows 10 build 19045 with Chromium 159.0.8154.6, Node 24.19.0 and PostgreSQL 17.11. Each language reached `READY`, played all three timed segments and retained its vocabulary reference after restart. The reported highlight mismatch was 0 ms at the sampled frames for both recordings. Both recording checksums and transcripts matched after restart.

The Linux amd64 `speech-runtime` image built successfully with Speech SDK 1.53.0. The build passed the tagged worker tests, and the installed worker resolved its native libraries in a network-disabled container.

The owner approved two live requests on 29 November 2026. The production run used one per language from 20:08:23 to 20:09:06 UTC at application commit `3114321`, schema revision 10. Both jobs reached READY, published, played to the end, highlighted all three phrases with 0 ms mismatch at sampled frames and reopened with the same transcript, recording bytes and vocabulary reference after restart.

| Locale | Azure voice | MP3 duration | Bytes | Recording SHA-256 |
| --- | --- | ---: | ---: | --- |
| zh-CN | zh-CN-XiaoxiaoNeural | 6.096 s | 36,576 | `de4eb6758058e99056d4b015703c9461f67ec9928b0d7cac2bd4c4ce3eb7e8ee` |
| ko-KR | ko-KR-SunHiNeural | 7.344 s | 44,064 | `39e540a4a80371257df9363c6111bacdc01da93090ccdf45f05b2cbf7b684b4f` |

The owner listened to both saved recordings on 29 November and confirmed, “Both sounded clear and complete.” The machine report and MP3s are under `.work/tao50-azure-9Eu09G/` on the release machine.
