# TAO-46 legacy migration rehearsal

On 29 November 2026, the verified November 25 snapshot and the converted backup matched with zero differences in the imported data. The comparison covered one owner, two published items and their pins, two audio assets, two covers, 11 Topics, two article–Topic links, 20 vocabulary entries, 21 provenance references and five vocabulary–Topic links. Both active generation records matched. The four original files had the same SHA-256 hashes as the converted files and restored database. Three retired generation records and 17 expired replay records remain in the original bundle under the approved TAO-45 policy.

The Windows restore workflow reported zero media integrity findings. Playwright Chromium 159.0.8154.6 sought to all 187 historical timed phrases across the two recordings and checked their displayed UTF-16 offsets. Both recordings played and highlighted the original phrases, and both oversized covers decoded. The rehearsal exposed Chromium's submillisecond truncation at some MP3 seeks. The Reader now keeps the requested boundary when the native clock lands within half a millisecond.

## Reproduce the comparison

Use the original TAO-01 verified bundle and the approved TAO-45 converted bundle. The comparator restores both dumps into an isolated PostgreSQL 17.11 container and prints aggregate results. It checks both directions for row differences, including exact source text, cover IDs and metadata, active pins, fingerprint identity, and the complete stored timing arrays. It also checks each original and converted media file against the SHA-256 stored in TaoTale.

```powershell
python scripts/verify-legacy.py $legacy $converted
$project = powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File scripts/backup-data.ps1 -Restore -Path $converted -Port 18447
node frontend/scripts/verify-legacy-reader.mjs http://127.0.0.1:18447
```

The browser step checks rendered UTF-16 offsets and source text, seeks to every timed phrase, samples real playback and active highlighting in each recording, and decodes every imported cover. It uses the Chromium installed by the frontend Playwright setup.

## Rollback

1. Keep the verified legacy database and media bundle together. Keep the original Mandarin Reader volumes and legacy configuration available. Record the last time the old app accepted a write before switching.
2. If verification fails, stop the restored TaoTale project by name so both volume sets stay available. For example, run `docker compose --env-file infra/.env -f infra/compose.yaml -p $project stop`.
3. If TaoTale accepted edits, take a paired backup of that project before resuming work in Mandarin Reader. Keep those edits with that backup for review.
4. Start Mandarin Reader at the original revision and configuration with its original database and media. If those volumes need recovery, restore the original TAO-01 dump and media together to a fresh legacy instance, following the [TAO-01 rehearsal](tao-01-legacy-inventory.md#restore-verification).
5. Confirm the legacy Library counts and open both pinned recordings on the original app before resuming writes. Keep the converted backup and the retired project volumes available for investigation.
