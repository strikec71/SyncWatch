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
- Relay approval is explicit through the trusted settings form inside the closed-shadow widget. The standalone settings page is not packaged. Saving an invitation proposal connects immediately.
- `shared/runtime-validation.ts`, `protocol.ts`, `security.ts` and `room-code.ts` validate incoming data and URLs.

These controls do not prevent a hostile site from obscuring or moving an embedded interface. They also do not hide room contents from the relay.

## Relay

`server/src/index.ts` validates routes, serves localized invitation/privacy pages and forwards WebSocket upgrades to the room object. `room.ts` enforces JOIN deadlines, route binding, limits, cleanup and fanout. `roomLogic.ts` contains host/control decisions.

Each room is isolated by its case-sensitive code and supports up to ten joined participants. Pending sockets do not participate in the roster or election. Application message contents are not stored as a chat archive. Migration v3 removes the former friend-presence class.

## Localization and distribution

`shared/locales/*.json` contains the 19 catalogs; `shared/i18n.ts` selects strings. `scripts/localize.mjs` validates keys/placeholders and generates `_locales` metadata and supplementary copy. English is the initial UI language; Arabic uses RTL.

The latest public extension is 0.12.2; current local beta source is 0.12.3-beta.2 (numeric manifests 0.12.3). The Worker's `/version` and Firefox `/updates.json` metadata track the separately published distribution state and must not be advanced merely because a development ZIP was built. See [publishing](PUBLISHING.md).

## Reload recovery and initial room alignment (0.12.2)

Video-presence delivery does not retain failed notifications, and a new top document resets its delivery cache. Visible top frames periodically query availability to recover missed iframe notifications after reload. Related blank player frames are eligible for injection; Chrome additionally uses origin fallback for related blob/data frames.

Explicit connection grants one initial directed host-page alignment for up to sixty seconds. Only the current host's snapshot addressed to our connection ID may establish the initial destination on another public HTTPS site. The existing URL filters remain in force; the viewing origin is pinned afterward. Navigation checks connection epochs and does not apply player selections to a document that is still being replaced.

## Unreleased reliability additions

Negotiated v2 adds room-incarnation/media-generation ordering, acknowledged idempotent commands, short-lived participant recovery, bounded readiness coordination, host removal and one-level seek undo. The original v1 relay path remains compatible. See [behavior, privacy boundaries and verification limits](ROOM_RELIABILITY.md). The relay portion was deployed on 29 November 2026 at the unchanged official endpoint; extension changes remain unreleased.
