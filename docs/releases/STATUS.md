# Release status — 14 November 2026

## Current source: 0.12.0

The current source combines the HUD redesign, playback/chat fixes, security hardening, default relay and 19-language interface. [Release notes](0.12.0.md) · [Changelog](../../CHANGELOG.md).

| Destination | Verified state |
| --- | --- |
| Chrome package | 0.12.0 ZIP prepared and uploaded to the existing Web Store draft |
| Chrome listing assets | New icon; two localized screenshots for each of 19 languages; two global fallback screenshots; saved and checked after reload |
| Privacy fields | Current purpose/permission justifications saved and read back; existing categories/certifications reviewed and retained |
| Chrome submission/publication | Not performed in the 0.12.0 preparation pass; the earlier public package was observed as 0.10.0 |
| Firefox | 0.12.0 build prepared; AMO signing and installed Firefox acceptance pending |
| Worker | Existing production relay updated; last recorded public-page deployment ID `3b95cfed-0ddd-47a6-9dff-cebb49a9b79d` |
| Published-release metadata | Deliberately separate from development/source version; do not advance until signed distribution exists |

Before store submission, resolve the last Arabic-description audit finding, review/enter current reviewer instructions, and decide whether to upload the optional promotional tiles. [Store kit](../../store-listing/README.md).

## Verification

Both package TypeScript checks and 532 unit tests pass: 424 extension and 108 Worker tests. Real-DOM and installed-Chrome harnesses cover private-frame isolation, fullscreen, keyboard flow, relay approval and language selection. Those harnesses use local fixtures and do not certify all live video sites or Firefox.

## GitHub automation

Existing active workflow files were retained unchanged because the current GitHub authorization lacks the `workflow` scope. Updated 0.12.0 templates are preserved in [docs/ci](../ci/README.md); they require separate maintainer application before current CI can be relied on. No access scope was expanded. This save/push is marked `[skip ci]` at the owner's request.

## Historical records

The repository preserves 0.8.0, 0.9.0 and 0.10.0 release notes, assets, deployment/submission evidence and their Git history. These records describe their dates and do not supersede this status. No old tags were replaced.
