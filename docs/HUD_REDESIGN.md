# HUD redesign implementation

Implemented from the 13 November 2026 brief. Design direction and tokens are recorded in [DESIGN.md](../DESIGN.md); product behavior is in [PRODUCT.md](../PRODUCT.md).

## Changes

| Before | Now |
| --- | --- |
| Quick-message wheel, friends and theme controls | Removed from UI, runtime contracts, storage and server routes |
| Room creation separate from connection | Five-character random code followed immediately by connection |
| Unbounded custom room input | 1–20 safe ASCII characters, checked in client and relay |
| Widget-bound notifications and separate overlay implementations | Shared HUD lifecycle, independent sleep, countdown toasts and text captions |
| Single compact widget in fullscreen | Participant, room and chat surfaces occupy separate corners |
| Quick-message chat | Plain text history, fullscreen Enter composer, isolated player shortcuts |
| Fixed event suppression window for playback | Expected remote-event matching; rapid pause/resume regression coverage |

EN is the fresh-install default; The 19-language selector updates the mounted interface and utility pages. Custom codes remain case-sensitive. Five-character codes limit input size but are not a security boundary; the relay retains connection and message limits.

## Validation scope

Extension unit/integration tests cover playback convergence, connection lifecycle and cancellation, room-code validation, settings migration, chat ordering, caption lifetime and iframe keyboard forwarding. Server tests cover relay constraints, text chat and public routes.

`extension/scripts/test-hud.mjs` renders the actual content modules in headless Chrome using a mocked WebExtension transport. It exercises form actions, keyboard composition, independent sleep, fullscreen transitions, real pointer input, native-video container promotion, Enter composition, original media-style restoration, toast expiry and narrow-window bounds. Screenshots use a synthetic video backdrop and fictional participants. Public utility-page captures use the actual generated HTML.

The native-video path uses a fresh user gesture rather than patching the website’s fullscreen API. Custom player containers keep their existing fullscreen behavior.

The fixture does not replace live testing of an installed extension across supported player sites, two remote clients or Firefox. Build and relay dry-run checks do not publish anything. The updated extension and relay must be released together; the server's v3 migration removes the retired Presence Durable Object.

## Historical checks at the initial HUD checkpoint

These counts predate security hardening and localization. Current validation and release state are recorded in [0.12.0 release preparation](releases/0.12.0.md).

- Extension: 279 tests across 17 files; TypeScript clean.
- Server: 56 tests across 5 files; TypeScript clean.
- Chrome integration: all browser checks passed, including iframe pointer input, native video first interaction, Enter focus after fullscreen promotion, style restoration and actual toast expiry.
- Chrome and Firefox bundles built successfully.
- Worker deployment dry-run succeeded; no deployment performed.
- `git diff --check` passed.

Agent effort allocation: core/relay HIGH, playback synchronization HIGH, chat/components MEDIUM; root integrated the shared visual system and browser verification. All requested design skills informed the work; no unavailable automated design checker is reported as passed.

## Review artifacts

Final captures are stored in [redesign/after](https://github.com/strikec71/SyncWatch/tree/70768ef127e0f411ac41381936c4e4b91a99068c/docs/redesign/after). Original assessment and captures remain in [REDESIGN_ASSESSMENT.md](archive/0.11.0/REDESIGN_ASSESSMENT.md) and [redesign/current](https://github.com/strikec71/SyncWatch/tree/70768ef127e0f411ac41381936c4e4b91a99068c/docs/redesign/current).


- [Normal first use](https://github.com/strikec71/SyncWatch/blob/70768ef127e0f411ac41381936c4e4b91a99068c/docs/redesign/after/normal-first-use.png)
- [Fullscreen composition with incoming messages](https://github.com/strikec71/SyncWatch/blob/70768ef127e0f411ac41381936c4e4b91a99068c/docs/redesign/after/fullscreen-hud.png)
- [Real cross-origin iframe](https://github.com/strikec71/SyncWatch/blob/70768ef127e0f411ac41381936c4e4b91a99068c/docs/redesign/after/fullscreen-iframe.png)
- [Native fullscreen video and settings](https://github.com/strikec71/SyncWatch/blob/70768ef127e0f411ac41381936c4e4b91a99068c/docs/redesign/after/fullscreen-native-video.png)
- [Narrow normal window](https://github.com/strikec71/SyncWatch/blob/70768ef127e0f411ac41381936c4e4b91a99068c/docs/redesign/after/normal-390.png)
- [Invitation page, EN](https://github.com/strikec71/SyncWatch/blob/70768ef127e0f411ac41381936c4e4b91a99068c/docs/redesign/after/join-390.png), [RU](https://github.com/strikec71/SyncWatch/blob/70768ef127e0f411ac41381936c4e4b91a99068c/docs/redesign/after/join-ru-320.png), [privacy](https://github.com/strikec71/SyncWatch/blob/70768ef127e0f411ac41381936c4e4b91a99068c/docs/redesign/after/privacy-390.png)
