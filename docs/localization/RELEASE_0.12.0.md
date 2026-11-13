# SyncWatch 0.12.0 release preparation

The extension now offers 19 locales: en, ru, es, pt-BR, de, fr, ja, ko, tr, pl, uk, it, id, vi, th, hi, ar, zh-CN, zh-TW. English remains the initial application language. Native store metadata follows browser locale independently.

## Scope

- 137 shared translation keys per locale cover HUD, chat controls, errors, legacy notices, private relay approval settings, toolbar titles, invitations and privacy pages.
- Arabic direction is set on the HUD, private extension frames, settings and public pages. Room codes and relay addresses remain LTR; user text uses automatic direction and dynamic names are isolated.
- Language changes propagate through native storage to open HUDs and private chat frames; IME composition guards remain in place.
- Official WSS relay is built in for fresh installs and migration from empty addresses. Saved custom servers remain unchanged. Other invitation relays still require approval. Chat is readable by the relay and is not end-to-end encrypted.
- Native `_locales` metadata and localized store copy are generated from the same dictionaries. Store descriptions in `store-listings/` are prepared for manual submission, not published.

## Translation review

Three translation agents used medium effort, authored disjoint locale groups, and reread/back-translated each group. A different agent reviewed each non-English group; reports are `review-west.md`, `review-asia.md`, `review-east.md`, `independent-review.md`, and `independent-west-review.md`. This was AI review, not independent human native-speaker or legal sign-off.

Integration applied the reported Ukrainian imperative, Hindi ad-completion wording, explicit Arabic ASCII digits, Polish grammatical correction, and clearer French/Italian/German following notices. A final shared `participant` key prevents Russian fallback names leaking into other locales. Earlier review counts of 136 refer to their reviewed source snapshot; final dictionaries have 137 keys.

## Validation

- Extension TypeScript check and 424 unit tests (23 files).
- Worker TypeScript check and 108 unit tests (6 files), including all public locales, request independence, fragment preservation and strict CSP.
- Real DOM browser fixture: all 19 locales propagate to HUD/private frames, RTL and horizontal bounds; chat focus, fullscreen, synthetic-event rejection and private-frame boundaries remain functional.
- Actual uninstrumented packaged Chrome extension in a disposable profile: native installation, default server, trusted keyboard selection/persistence of every locale, settings approval, native runtime/private chat and unauthorized-embed denial. The test expands the native select into a listbox for deterministic headless keyboard automation, then restores it; extension source is not instrumented.
- Chrome and Firefox package versions match 0.12.0; ZIP metadata and all 19 locale folders are checked before delivery.

Firefox is built, but has not been installed or signed in this pass. No store submission, Firefox signing or published-release VERSION bump is part of this preparation. The Worker release metadata must remain at the last published signed release until store publication is complete.

The existing Worker was updated with all public-page locales. Deployment ID: `3b95cfed-0ddd-47a6-9dff-cebb49a9b79d`.

## Package checksums (SHA-256)

- `syncwatch-chrome-0.12.0.zip`: `4bea520536765f5a455a6c4cc3c4fd8f8b609f367a176c1a6fe2da94d9c438ff`
- `syncwatch-firefox-0.12.0.zip`: `006c5fc1f49b3b60099fcf4d4710bdba8e348aae2dc8e7cd0cec0e56e311b968`
