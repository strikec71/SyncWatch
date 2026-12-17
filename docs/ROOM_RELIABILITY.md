# Room reliability and diagnostics

Status: relay deployed on 29 November 2026; extension changes remain unreleased. Latest public extension remains 0.12.2; local beta is 0.12.3-beta.2 (numeric manifests 0.12.3). Public store packages have not been updated.

Deployment: `663afdec-a638-4e94-b911-ad7622b72d32`, existing service `syncwatch-signal`, unchanged endpoint `wss://syncwatch-signal.strikec71.workers.dev`. Production v1/v2 room entry, normal client-initiated WebSocket close (1000), and public HTTP routes were checked after deployment.

## Owner decisions

Implemented from the analogue review: 2 (player status), 3 (diagnostic export), 4 (room sequence), 5 (media generation), 6 (command acknowledgements), 7 (deduplication), 11 (playback intent), 12 (bounded waiting), 13 (resume identity), 17 (kick), 18 (capabilities), 19 (undo seek).

Item 10 was clarified by the owner: synchronize initial start and recovery after prolonged buffering/player inactivity. New participants alone do not pause an already playing room. Ordinary intentional pause never automatically resumes.

Rejected: 1 (manual player selection), 14 (different-source offset). Deferred: 8 (clock/latency model), 9 (new drift policy), 15 (additional admission secret), 16 (room locking). These mechanisms were not added. Existing drift thresholds and correction policy remain in place.

## Protocol v2

A new client advertises `JOIN.version=2`. A v2 server responds with `SESSION`, a room-incarnation `epoch`, media `generation`, room `seq`, and a private resume token. Client commands wait briefly for negotiation; a legacy relay falls back to protocol v1 after 500 ms. A new relay continues accepting legacy clients.

Commands carry random IDs. The server validates the room epoch, media generation and permissions, returns an ACK, and caches the last 128 receipts per participant. Repeating an ID returns its receipt without applying the operation again. Client retries reuse the original envelope every 2.5 seconds, at most three attempts. Missing acknowledgement is reported, not interpreted as successful player execution. The cache is bounded; it is not a permanent transaction archive.

Every accepted non-directed page/player NAV advances the media generation. Earlier-generation playback and readiness commands are rejected. Generation also invalidates undo state and old asynchronous snapshot/navigation work. Player-origin runtime messages carry their context; obsolete messages are ignored. Directed join snapshots do not advance the generation. Server metadata is stamped by the relay, never trusted from the client.

Mixed v1/v2 rooms retain compatibility, but a v1 sender does not supply generation or command IDs and therefore cannot receive the full v2 stale-command/idempotency guarantees. A client connected to a v1 relay retains ordinary synchronization; server-dependent v2 controls are hidden.

## Playback intent and bounded recovery

Player intent is independent of technical pause. Releasing a buffer, ad or room hold resumes only when the latest intention is play. Pause intent is retained for seek/rate messages and host snapshots while technically held.

On the first play of a media generation, the server waits only if a synchronized v2 participant has reported not ready. Later prolonged not-ready state schedules a hold after five seconds. Buffering, missing metadata/video and autoplay restrictions feed readiness. Lack of position progress while playback is intended is detected separately; its observation threshold is five seconds, followed by the server's not-ready threshold. Detection is periodic, so these are thresholds rather than exact wall-clock deadlines.

The common hold lasts at most 30 seconds. After timeout, healthy participants continue; a still-unready participant is excluded from repeated holds until it recovers. Intentional pause cancels the active hold without resuming playback. A new entrant is aligned through the existing snapshot flow and does not itself stop a running room. Solo participants do not participate in the readiness barrier.

A local fallback bounds technical holds to about 30 seconds if a release message is lost. Deferred commands expire after 30 seconds and are cleared on a context change. Live players with non-finite duration are explicitly reported as limited; this change does not add live/DRM support.

## Resume identity

An unintentional transport loss retains the participant's ID, role, mode and receipt cache for 30 seconds after disconnect detection. The host role is reserved during that interval. A matching random 256-bit token restores the identity, replaces an overlapping old connection, and rotates the token. A nickname or old connection ID is insufficient.

The token is kept in extension background memory and extension session storage where available. It is never placed in the page DOM, invitation URL, chat or diagnostic report. Explicit Leave revokes recovery immediately. Expired reservations are removed by alarms; normal host election follows expiration. Incarnation/token state is in memory on the Worker, so a Worker restart does not promise role restoration. Half-open connections are still subject to the existing watchdog/stale detection before a disconnect is recognized.

## Removal and undo

Only the host can kick a different participant, with confirmation in the participant row. The server enforces authorization and invalidates that participant's recovery reservation. Close code 4003 disables automatic rejoin in the client. This is removal, not a permanent ban: the owner deferred stronger admission controls, so someone knowing the room code may deliberately join again.

A substantial seek (at least five seconds) retains the previous room position for 15 seconds within the same media generation. A temporary toast offers Undo to synchronized participants with playback control. The server checks availability, generation and permission. Undo is one level, not viewing history, and relies on the latest host/room sample; there is no new clock estimation.

## Diagnostics and capabilities

The HUD displays search/loading/ready/buffering/autoplay/limited-player state. Adapter capabilities expose seek, rate, live status, ad detection and episode selection. These describe the available implementation and media APIs; they are not a certification that every provider works. Unsupported live rate correction is not attempted.

Settings contain a user-triggered Copy diagnostics action. The temporary no-player notice also offers copying, so a missing widget does not make diagnostics inaccessible. The report is constructed from an allowlist: extension version, connection/protocol status, sequence/generation counters, counts, sanitized player health and a bounded ring of technical event types/results. It excludes URLs, room codes, names, chat text, source identifiers and resume/invitation tokens. It is copied locally and never uploaded automatically.

New UI strings are included in all 19 catalogs. Native-speaker review was not performed for the new translations.

## Verification and practical limits

- Extension and Worker TypeScript checks pass.
- Chrome and Firefox development bundles build; localization generation validates 19 catalogs with 161 keys.
- Local workerd manual scenario ([observations](implementation/room-reliability/protocol-observation.json)): three clients, first-start wait, ready release, ACK and duplicate suppression, undo, old-generation rejection, host reservation/recovery with the same ID, denied guest kick, successful host kick (4003).
- Timer scenario: prolonged not-ready state caused a hold; the hold expired after its 30-second bound; subsequent intentional pause remained paused after readiness returned. [Observed output](implementation/room-reliability/wait-observation.log).
- HUD rendering was inspected in isolated headless Chromium using mocked extension APIs. It was not an installed-extension or real-video/site check.

Automated test suites were not run, as requested by the owner. No claim is made that real-site, multi-browser media playback has been fully verified. Local service processes are stopped after verification. No release ZIP, store upload or git push was performed. The relay was subsequently deployed at the owner’s explicit request; see deployment record above.

Deployment should update the relay before distributing the extension to enable the v2 features, while preserving old-client compatibility. Keep `/version` and signed Firefox update metadata tied to their actual published distribution state.
