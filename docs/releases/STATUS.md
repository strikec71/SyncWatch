# Release status — 28 November 2026

## Current version: 0.12.2

The owner reported publishing 0.12.2 on 28 November 2026. This is an owner-provided status; the store dashboard was not independently rechecked. Source and local Chrome/Firefox packages are 0.12.2. The official relay remains built in; these client fixes require no Worker deployment.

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

[0.12.0 preparation](0.12.0.md) and older release records remain historical evidence. Active workflows were not modified or triggered; review the documented [CI limitations](../ci/README.md) before relying on automation to publish a release.
