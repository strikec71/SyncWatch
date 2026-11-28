# Verification — 2026-11-14

## Platform sources checked

- https://developer.chrome.com/docs/webstore/cws-dashboard-listing — separate native metadata and dashboard descriptions; per-locale copy/screenshots; global promos. The current dashboard showed the long-description limit as 16000 characters.
- https://developer.chrome.com/docs/webstore/images — screenshot dimensions, icon geometry, small and marquee sizes. Current dashboard additionally specifies JPEG or 24-bit PNG with no alpha for screenshots/promos.
- https://developer.chrome.com/docs/extensions/reference/manifest/description — native short-description maximum 132 characters.
- https://developer.chrome.com/docs/webstore/cws-dashboard-privacy — purpose, permissions, remote code and data disclosure mapping.

Repository and existing support page both returned HTTP 200 in direct checks: https://github.com/strikec71/SyncWatch and https://github.com/strikec71/SyncWatch/issues. No new publisher website or support contact was invented.

## Prepared copy

19 locales: en, ru, es, pt-BR, de, fr, ja, ko, tr, pl, uk, it, id, vi, th, hi, ar, zh-CN, zh-TW. Each contains a measured description.txt and a listing.md mapping its destination. Counts use Python len over Unicode code points, excluding the final newline; the dashboard validator is the final authority. See source/lengths.md. English dashboard count was observed matching 2015 and Russian 2166.

The same claim set is used in all languages. Localization is machine-assisted; independent native-editor review is not claimed. Existing UI translation review reports are under docs/localization/. New listing copy keeps capabilities, access requirements and relay/no-E2EE disclosures consistent.

Reviewer instructions: 474 characters, within the observed 500-character limit. No account credentials included.

## Images

- assets/01-room.png — 1280×800, RGB PNG. Windowed UI and create/join entry.
- assets/02-fullscreen.png — 1280×800, RGB PNG. Fullscreen participant list, controls, chat and received text.
- assets/03-languages.png — 1280×800, RGB PNG. Arabic interface illustrates a selectable RTL locale; surrounding captions are English, for global fallback use.
- assets/promo-small.png — 440×280, RGB PNG, shared brand graphic.
- assets/promo-marquee.png — 1400×560, RGB PNG, shared brand graphic.
- assets/icon128.png — 128×128, RGBA PNG; existing mark rendered at 96×96 with transparent 16px padding.

Images use the existing brand geometry and actual UI captures from the 0.12.0 browser fixture. The fixture runs real UI code; only WebExtension IPC/session data is mocked. Example names and chat content are test data, not customer evidence or production sessions. Source PNGs are preserved in source/capture-*.png. These are promotional compositions using authentic UI, not unedited live-site screenshots. No film stills, user information, ratings, performance figures, service logos or invented controls were added. The fullscreen image includes a small “Example room” label covering a non-product fixture artifact outside the HUD. Captions and padding are deterministic SVG/sharp composition, not AI-generated interface imagery.

All final images were measured and inspected at full size and at 640×400 listing size. Main captions and principal UI actions are legible; the fullscreen overview intentionally shows spatial arrangement rather than requiring reading its smallest labels. Screenshots/promos have three RGB channels (no alpha). The store icon retains alpha padding. Global English images are intended as fallback for locales without their own graphics. The initial shared set was later supplemented by the fully localized image sets documented below.

## Dashboard work status — updated 14 November 2026

- New store icon uploaded and visually verified after reloading the listing: 128×128 RGBA PNG, 96×96 artwork with transparent padding.
- Two localized screenshots uploaded for each of en, ru, es, pt-BR, de, fr, ja, ko, tr, pl, uk, it, id, vi, th, hi, ar, zh-CN, zh-TW (38 localized images). All 19 sets were reselected after a dashboard reload and each showed exactly two saved images.
- Old English and Russian screenshot sets and the outdated global image removed following the user's explicit action-time confirmation. Two current English images uploaded as the global fallback.
- New localized assets are `locales/<code>/screenshots/{01-room,02-fullscreen}.png`, each measured 1280×800, 3 RGB channels, no alpha. Interface language and caption match each destination locale, including Arabic RTL and distinct Chinese scripts.
- Native Chrome captures are retained as JPEG files under `source/captures/`; these run real extension UI code with simulated room/transport data using `source/preview.mjs`. Composition is reproducible with `source/build-localized-assets.cjs`. Local preview binds loopback only and is not deployed.
- Contact sheet of all 38 images was inspected; representative full-size Arabic/windowed and Russian/fullscreen exports were checked. Cropping was enlarged to include the complete bottom edge of taller localized panels.
- Privacy purpose, storage, alarms and host-access explanations updated to current behavior, saved and verified by reopening Privacy. Current categories and existing certifications preserved; see privacy-review.md and source/privacy-dashboard-checked.txt.
- Public privacy URL was retrieved successfully via curl after web-tool access failed; the served policy has the current 14 November 2026 effective date and describes relay-visible room/chat/playback data and no end-to-end encryption.
- Official image and privacy requirements rechecked at execution time: https://developer.chrome.com/docs/webstore/images and https://developer.chrome.com/docs/webstore/cws-dashboard-privacy.
- No Submit for review or publication action performed. Optional promo uploads and reviewer-instruction replacement remain outside this completed image/privacy update.

The earlier section above describes the first shared English asset kit. It is superseded for per-locale coverage by the 38 newly uploaded localized images described here.

## Repository cleanup — 28 November 2026

Final assets and curated copy are retained. The source captures, intermediate composition/clipboard tools and raw browser preview were removed from this branch's current tree; references above describe their historical locations. They remain recoverable from commit `70768ef127e0f411ac41381936c4e4b91a99068c`. The owner later reported publishing 0.12.2; its dashboard state has not been independently verified.
