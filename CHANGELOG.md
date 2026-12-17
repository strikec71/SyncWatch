# Changelog

## 0.12.3 — prepared 8 December 2026

- Confirm room entry before sending queued commands and keep playback aligned through buffering, media changes, and reconnects.
- Restore accepted sessions where the relay supports recovery, preserve chat within a room, and acknowledge v2 chat sends.
- Improve compact fullscreen layout, keyboard controls, and playback diagnostics.
- Run both unit suites in release verification. See [release notes](docs/releases/0.12.3.md).

## 0.12.3-beta.2 — local beta, 5 December 2026

- Keep keyboard focus indicators inside controls to prevent clipped chat-input/send outlines and the separated language-selector ring in both window and fullscreen layouts.
- Rebuilt Chrome/Firefox beta archives; no Worker deployment or store publication. See [beta notes](docs/releases/0.12.3-beta.2.md).

## 0.12.3-beta.1 — local beta, 29 November 2026

- Added sanitized, user-triggered diagnostics and player health/capability status in all 19 interface languages.
- Added negotiated protocol v2: room sequence, media generation, command receipts and bounded duplicate suppression/retries, with v1 fallback.
- Added initial-start/prolonged-buffer readiness coordination, bounded waits and separate playback intent so technical holds cannot override user pause.
- Added token-based participant/host recovery, host removal with explicit confirmation and temporary undo for substantial seeks.
- Relay deployed on 29 November 2026 to the unchanged official endpoint; local beta is 0.12.3-beta.1; public store distribution remains 0.12.2. See [implementation details and verification limits](docs/ROOM_RELIABILITY.md).


## Repository maintenance — 28 November 2026

- Remove obsolete raw store captures, temporary generators/clipboard preview, old screenshot sets and legacy audit harness artifacts from the current tree; preserve recovery in Git history.
- Move outdated root audit reports into the documentation archive and update links. Retain current source, tests, security evidence, localized copy and final store assets.
- Record owner-reported publication of 0.12.2 separately from independently verified dashboard state.

## 0.12.2 — patch preparation, 28 November 2026

- Recover video availability after repeated reloads and failed early notifications; add top-frame availability recovery and injection into related player frames.
- Accept an invitation with one Join room action in its settings form: approve/save the relay and connect without a second manual Join. Keep invitation controls available before video detection.
- Align a newly joined participant with the host's page, including an initial cross-site transition. Limit this to one directed host snapshot within sixty seconds of explicit connection; then pin navigation to that site. Preserve public-HTTPS filtering, solo mode and stale-connection guards.
- TypeScript and Chrome/Firefox build checked. Automated tests were not run at the owner's earlier request; reproduction on the reported live site remains unverified.

## 0.12.1 — release preparation, 16 November 2026

- Move settings into the widget and remove the standalone settings page from packaged extensions. Keep the room code in connection controls only.
- Fix mouse input in private chat and preserve page interaction outside the windowed widget. Bare Enter opens chat only in fullscreen.
- Add window minimization and dragging from noninteractive areas; allow independent dragging of all three fullscreen panels.
- Add dark translucent fullscreen surfaces, safer default insets and narrow-window layouts that keep the composer visible.
- Mount the full interface only after detecting a visible video player. Ignore hidden/preloaded media and catalog previews; exclude Google Search and YouTube catalogs while retaining supported watch/Shorts/live/embed pages.
- Reconcile eligibility during SPA navigation and detach unavailable players. Show a localized explanatory toast when no player is detected.
- Add regression coverage for actual DOM detection, catalog/search policy, SPA transitions, settings, clicking, dragging and minimization.

Prepared local Chrome and Firefox ZIPs; this entry does not announce store submission, publication or Firefox signing.

## 0.12.0 — release preparation, 14 November 2026

This entry describes the current source and prepared packages. It does not announce store approval or Firefox signing. The HUD redesign began in 0.11.0 and is included here with its subsequent fixes and security work.

### Interface and room flow

- Replace the previous Glass Lounge interface with a dark HUD and a shared fullscreen display layer.
- Keep controls, participants and chat together in normal viewing; distribute them into independent fullscreen panels.
- Keep windowed panels visible after inactivity. Fullscreen panels sleep independently; incoming messages wake chat only.
- Add timed toasts with a shrinking lifetime indicator, text-only incoming captions and a visible animated pause status.
- Generate five-character room codes and connect immediately when creating a room. Validate custom codes consistently at every boundary, with a twenty-character limit.
- Group room actions and enable invitations after connection; retain per-tab relay identity.
- Remove quick messages, friends/presence, appearance themes and the old minimized launcher.
- Update the extension mark, toolbar icons and store icon.

### Chat and playback

- Move chat to an independent surface with temporary history and a 200-character message limit.
- Support fullscreen Enter-to-compose, Enter-to-send, empty/whitespace Enter-to-close and Escape-to-close.
- Isolate typing from player shortcuts and respect IME composition.
- Show at most three incoming captions with reading time based on message length.
- Replace blanket media-event suppression with expected remote-event matching, including rapid pause/resume regression coverage.
- Cover connection cancellation, stale callbacks, reconnects, fullscreen iframe ownership and native-video fullscreen transitions.

### Languages and initial setup

- Include 19 interface languages across HUD, chat, settings, native metadata and public utility pages.
- Start in English; expose a persistent language selector. Support Arabic RTL and distinct Simplified/Traditional Chinese.
- Include the official WSS relay for fresh installations and migration from empty settings; preserve existing custom addresses.

### Security

- Isolate chat input, history and captions in capability-gated extension-origin frames.
- Reject synthetic HUD actions; keep the HUD shadow root closed.
- Require extension-owned Settings approval for new relays; restrict remote relays to public WSS endpoints and allow loopback WS for development.
- Validate runtime and wire messages, bind JOIN to the routed room, filter shared URLs and restrict automatic navigation to the approved viewing origin.
- Enforce frame-size, message-rate, JOIN-deadline and stale-socket limits; fail closed on cleanup-scheduling failures.
- Add security headers and hashed CSP for invitation and privacy pages; update development dependencies.
- Retire the former Presence Durable Object with migration v3.

Room codes remain the sole admission secret. Relay-visible plaintext, broad host permissions and infrastructure-level controls remain documented limitations.

### Documentation and store assets

- Rewrite setup, self-hosting, publishing, product scope and development guidance around current behavior.
- Preserve previous release history and active workflows; save updated CI templates separately because the current push authorization lacks workflow-edit scope.
- Add architecture, security evidence, localization review and explicit release status.
- Prepare descriptions for 19 locales and upload two localized screenshots per language, two global fallback screenshots and the new icon to the existing Chrome draft.
- Update and verify store privacy purpose and permission justifications. Keep optional promotional upload and reviewer-instruction replacement explicitly pending.

### Validation

424 extension tests and 108 Worker tests pass, with TypeScript checks in both packages. Additional real-DOM and installed-Chrome smoke harnesses cover fullscreen, input isolation, relay approval and all 19 locales. Firefox is built but has not been installed or signed in this pass.

Earlier 0.8.0–0.10.0 releases are retained in repository history and the historical release documents.
