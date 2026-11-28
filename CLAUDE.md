# SyncWatch development guide

Current implementation: HUD redesign with 0.12.2 client fixes, November 2026. Read PRODUCT.md and DESIGN.md before UI work; docs/REDESIGN_ASSESSMENT.md is a historical assessment of the preceding interface.

## Packages and commands

- `extension/`: TypeScript, esbuild, WebExtension polyfill. `npm run typecheck`, `npm test`, `npm run test:ui`, `npm run build`. Builds to `dist/chrome` and `dist/firefox`.
- `server/`: Cloudflare Worker + Room Durable Object. `npm test`, `./node_modules/.bin/tsc --noEmit`, `npm run dev`. Deployment is a separate action; use `wrangler deploy --dry-run` for bundle validation.

Load unpacked Chrome from `extension/dist/chrome`; load a Firefox temporary add-on from `extension/dist/firefox/manifest.json`. Reload the extension and video tabs after a build. Permanent Firefox distribution needs AMO signing. See README.md and docs/PUBLISHING.md.

## Current scope

- Synchronize playback and supported page/episode/audio selection for up to ten participants. No media catalogue or A/V streaming.
- Five random characters for generated room codes; custom codes are case-sensitive ASCII letters/digits, `-` or `_`, maximum twenty. Shared validation lives in `shared/room-code.ts` and is enforced before server room allocation.
- Create immediately connects. Invitations are available after connection and carry that tab's active relay, not another tab's saved default.
- Plain-text chat, 200-character limit, bounded session history and client/server rate limits. Quick messages, friends/presence and theme selection have been removed.
- Default English, selectable 19 locales including Arabic RTL. Shared interface strings live in `shared/locales/*.json`, selected through `shared/i18n.ts`; `npm run localize` generates store metadata.
- Default relay: `wss://syncwatch-signal.strikec71.workers.dev` (since 0.12.0). Custom relays and invitations require explicit approval in the settings form inside the widget; invitation approval then connects immediately. Local relay: `ws://localhost:8787`.

## Architecture

`content player → background per-tab session → Room relay → background peer → content player`.

- `background/state.ts`: session registry keyed by tab; the active video frame, relay, room and socket belong to the session. Global settings are defaults, not current session identity.
- `background/connection.ts`: connection epochs, stale-socket guards, reconnect/backoff/watchdog, explicit cancellation, six-hour idle suspension/resume. A full room is a stable error until manual retry.
- `background/sync.ts`: rights, state snapshots, drift, buffering/ad propagation. `background/nav.ts`: page/player selection synchronization. `background/presence.ts` is VIDEO availability aggregation and must stay; it is not the removed social presence feature.
- `content/player.ts`: adapters, video events, remote application, media-event echo expectations, autoplay recovery and drift. `adapters.ts` supports explicit player integrations with a generic video fallback.
- `content/overlay.ts`: UI orchestrator. `hud-layer.ts`: one Shadow DOM/top-layer host and independent surface sleep/wake. `hud-styles.ts` and `hud-icons.ts`: shared visual system. `overlay-template.ts`: structure. `overlay-chat.ts`, `chat-bubbles.ts`, `banner.ts`, `hud-toasts.ts`: surface behavior.
- `background/hud-routing.ts`: fullscreen presenter ownership, mirrored UI state and focused chat delivery.
- `content/frame-presenter.ts`: delegates presentation down the fullscreen iframe chain.
- `content/index.ts`: all-frame entry, presenting-frame HUD lifecycle, iframe fullscreen chat shortcut bridge. Bare Enter opens chat only while eligible; input stops player shortcuts and respects IME.
- `shared/messages.ts`: runtime contracts. `shared/protocol.ts`: validated wire contracts used by client and server. `shared/chat.ts`: common chat limits.
- `server/src/index.ts`: WebSocket routes, 19-language invitation/privacy utility pages and release metadata. `roomLogic.ts`: pure permission/host decisions; `room.ts`: transport enforcement.

## Invariants

1. Every socket callback verifies it still belongs to the session. Async connect completion must not undo Disconnect.
2. Match remote playback-generated events precisely. Do not reinstate a blanket 400ms play/pause suppression window: it loses legitimate rapid local toggles. Do not swallow local playback through a stale action/position echo match.
3. Up to two participants have symmetric controls. At three or more, host/granted controllers may play/seek/change speed or content; synchronized pause remains available to anyone. Solo does not broadcast or apply playback, but keeps room chat.
4. Never compensate playback position using another computer's wall-clock timestamp. Clocks are not synchronized. Drift follows the host; only non-host participants correct.
5. Initial page/selection reports establish a baseline, never broadcast it. During a content transition, defer state intended for another document until the new player is ready. Direct snapshots send page, selection, then playback state.
6. Incoming names, text and URL-derived room codes are untrusted. Use `textContent`, validate messages, escape server HTML, and stamp sender identity at the relay.
7. All HUD surfaces share the manual top-layer host and fullscreen restacking. Do not add unrelated fixed widgets that disappear behind iframe fullscreen.
8. Keyboard opening/focus is immediate. Do not add animation to player commands or chat keyboard actions. Transform/opacity motion must respect reduced motion.

## Tests and release

Vitest covers logic and queued media-event regressions, including a two-peer sync pipeline. `test:ui` exercises real DOM and fullscreen in headless Chrome with mocked WebExtension transport, including a cross-origin fullscreen iframe. This does not replace installed-browser testing on real player sites.

New server migration v3 retires the old Presence class/storage. Public utility pages and relay constraints require the updated Worker. Keep manifest versions and published Firefox update metadata aligned at actual release time; do not claim an update-banner component exists (it does not).

## Security work (14 November 2026)

Read docs/SECURITY_HARDENING.md before changing UI or transport. Never move chat text into the parent page DOM/window bridge. chat.html is extension-origin and capability-gated; the standalone settings page is not packaged. New relay approval requires an explicit trusted widget save. Page NAV is pinned to its approved origin and a video-query allowlist, with one initial host-directed public-HTTPS alignment within sixty seconds of explicit room entry. Server limits apply across message types, before dispatch; preserve JOIN deadlines, route binding, and alarm cleanup. Short room codes still lack independent admission secrets; relay still sees plaintext. Run both browser harnesses after boundary changes.
