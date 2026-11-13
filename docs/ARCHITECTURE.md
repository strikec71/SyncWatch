# Architecture

SyncWatch is a WebExtension client and a Cloudflare Worker relay. The extension controls each participant's local player; the relay carries commands and chat, never media streams.

```mermaid
flowchart LR
    A[Local video player] <--> B[Content script and HUD]
    B <--> C[Background session per tab]
    C <-->|WebSocket| D[Worker route]
    D <--> E[Room Durable Object]
    E <--> F[Other participant sessions]
    B <--> G[Extension-origin chat frames]
    H[Extension Settings] --> C
```

## Session and playback

`extension/src/background/state.ts` holds sessions keyed by tab. A session owns its socket, connection epoch, room, active relay, player frame and playback state. Saved settings are defaults, not a substitute for an active session's identity.

`connection.ts` manages connect/disconnect, backoff, watchdog and idle suspension. `sync.ts` applies permissions and state snapshots; `nav.ts` coordinates approved same-site page/player choices. `content/player.ts` observes local media events and matches expected events from remote actions to avoid feedback loops without swallowing rapid local toggles.

At two participants, playback control is symmetric. At three or more, host and granted controllers manage playback; synchronized pause remains available to everyone. Solo participants retain chat but do not broadcast or apply synchronized playback.

## Interface and fullscreen

`content/overlay.ts` orchestrates the HUD. `hud-layer.ts` hosts independent surfaces in a shared manual top layer; `hud-styles.ts` and `hud-icons.ts` define presentation. Normal viewing assembles one window. Fullscreen distributes controls, participants and chat while preserving a single lifecycle.

`background/hud-routing.ts` selects the active presenter. `content/frame-presenter.ts` handles nested fullscreen frames. Native-video fullscreen uses a trusted gesture to promote the existing container when needed. Chat shortcuts must retain immediate focus, empty-Enter exit and IME guards.

## Trust boundaries

- The viewing page is untrusted. The HUD shell has a closed shadow root and accepts trusted user actions.
- Chat input, history and captions render in extension-origin frames, registered through short-lived role-scoped capabilities bound to their session/frame.
- Parent frame channels carry geometry, focus and presentation state, not chat text or admission capabilities.
- `settings.html` is extension-owned and not web-accessible. New relay approval requires its exact runtime sender.
- `shared/runtime-validation.ts`, `protocol.ts`, `security.ts` and `room-code.ts` validate incoming data and URLs.

These controls do not prevent a hostile site from obscuring or moving an embedded interface. They also do not hide room contents from the relay.

## Relay

`server/src/index.ts` validates routes, serves localized invitation/privacy pages and forwards WebSocket upgrades to the room object. `room.ts` enforces JOIN deadlines, route binding, limits, cleanup and fanout. `roomLogic.ts` contains host/control decisions.

Each room is isolated by its case-sensitive code and supports up to ten joined participants. Pending sockets do not participate in the roster or election. Application message contents are not stored as a chat archive. Migration v3 removes the former friend-presence class.

## Localization and distribution

`shared/locales/*.json` contains the 19 catalogs; `shared/i18n.ts` selects strings. `scripts/localize.mjs` validates keys/placeholders and generates `_locales` metadata and supplementary copy. English is the initial UI language; Arabic uses RTL.

The extension version is 0.12.0. The Worker's `/version` and Firefox `/updates.json` metadata track the separately published distribution state and must not be advanced merely because a development ZIP was built. See [publishing](PUBLISHING.md).
