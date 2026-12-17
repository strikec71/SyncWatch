# Release status — 8 December 2026

## Stable packages prepared — 0.12.3

Chrome and Firefox packages are prepared locally. The latest owner-reported public version is 0.12.2. See [0.12.3 release notes](0.12.3.md).

## Previous local beta: 0.12.3-beta.2

Prepared 5 December 2026 with the shared focus-outline fix for chat controls and language selection in window/fullscreen layouts. Chrome and Firefox archives and checksums are in `extension/dist/packages/`. Local only: no store submission, Worker redeployment or GitHub push. See [beta.2 notes](0.12.3-beta.2.md). The beta.1 preparation record below is historical.

## Local beta: 0.12.3-beta.1

Prepared for local beta testing only; not uploaded to any store or GitHub release. Numeric manifest version: 0.12.3 on both browsers; Chrome display label: 0.12.3-beta.1. Firefox beta label is in the archive filename. The latest owner-reported public release remains 0.12.2.

- `extension/dist/packages/syncwatch-chrome-0.12.3-beta.1.zip` — 293,552 bytes.
- `extension/dist/packages/syncwatch-firefox-0.12.3-beta.1.zip` — 293,623 bytes, unsigned.
- `extension/dist/packages/SHA256SUMS-0.12.3-beta.1` — checksums.
- TypeScript/build, archive CRC, exact equality to built files, both manifest versions, 19 locales and built-in relay were verified. Automated test suites were not run.

See [beta notes and installation](0.12.3-beta.1.md).

## Relay update — 29 November 2026

The existing `syncwatch-signal` Worker was deployed at the owner’s request. Endpoint unchanged: `wss://syncwatch-signal.strikec71.workers.dev`.

- Deployment ID: `663afdec-a638-4e94-b911-ad7622b72d32`.
- Server TypeScript and Wrangler dry-run completed successfully.
- Public `/version`, `/privacy?lang=en` and `/updates.json` returned HTTP 200; a temporary isolated room completed the v2 JOIN/SESSION handshake and explicit Leave (1000). Final deployment checks confirmed v1 and v2 room entry and normal client-initiated close (1000). The close response was corrected during deployment verification.
- New extension features remain unreleased; extension source/manifests still use 0.12.2. No store upload, new package or GitHub push was performed.
- `/version` remains 0.2.0 because signed-distribution metadata was not advanced. It is not the Worker deployment version.

See [reliability behavior and limits](../ROOM_RELIABILITY.md).

## Current version: 0.12.2

The owner reported publishing 0.12.2 on 28 November 2026. This is an owner-provided status; the store dashboard was not independently rechecked. That publication checkpoint used 0.12.2; current source and local beta packages are described above. The official relay remains built in; these client fixes require no Worker deployment.

TypeScript, builds and archive integrity were checked. Automated tests were not run for 0.12.2 at the owner's request; the live-site reproduction remains unverified. See [patch notes](0.12.2.md). Firefox AMO signing and installed-Firefox acceptance have not been confirmed.

The records below describe earlier preparation checkpoints.


## Earlier checkpoint: 0.12.1

Widget settings, mouse/chat fixes, dragging/minimization, fullscreen layout improvements and stricter video detection are included. [Release notes](0.12.1.md) · [Changelog](../../CHANGELOG.md).

| Destination | Verified state |
| --- | --- |
| Chrome package | Local `syncwatch-chrome-0.12.1.zip` prepared for upload |
| Firefox package | Local unsigned `syncwatch-firefox-0.12.1.zip` prepared for AMO signing; installed Firefox acceptance pending |
| Checksums | `extension/dist/packages/SHA256SUMS`; both ZIPs match the unpacked builds |
| Store submission/publication | Not performed during this preparation; current public store state was not rechecked |
| Listing assets | Existing 0.12.0 store kit preserved; screenshots/copy were not regenerated for 0.12.1 |
| Worker and published-update metadata | Unchanged; local extension package preparation does not advance production distribution metadata |
| GitHub release/tag | Not created or pushed during this preparation |

## Verification at the 0.12.1 checkpoint

Extension and server TypeScript checks passed. All 565 tests passed: 457 extension and 108 server. Real-DOM browser checks and installed-Chrome smoke checks passed for 0.12.1, including settings without new tabs, private chat input, fullscreen/iframe controls, dragging/minimization, narrow layouts and the actual video detector. These local fixtures do not certify every live site or installed Firefox.

Both archives have root-level version 0.12.1 manifests, 19 locale directories and private chat resources. The standalone settings page is absent. ZIP integrity and exact equality to the unpacked builds were verified.

## Previous releases and automation

[0.12.0 preparation](0.12.0.md) and older release records remain historical evidence. See [GitHub workflows](../ci/README.md) for draft release preparation.
