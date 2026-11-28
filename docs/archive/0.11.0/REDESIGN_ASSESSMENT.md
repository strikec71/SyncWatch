# SyncWatch redesign assessment

Explored 11 November 2026 against commit `98406df`. This is a project exploration and skill suitability assessment, with a proposed implementation scope. It is not a completed redesign or a formal accessibility certification.

## Recommendation

Use **Impeccable to lead UX and the design system**, **Emil Design Engineering to refine components**, and **Animate to implement selected motion after behavior is settled**. Use **Design Taste Frontend for public-facing presentation**, especially installation and invitation entry points, and a landing page if one becomes part of the scope.

The product direction I recommend is a quiet companion for watching together: readable controls, clear room state, a small viewing footprint, and useful social feedback. The movie should hold attention. Brand character can live in the mark, restrained color, precise typography, and occasional successful-join feedback.

These ratings describe suitability for this repository, not the general quality of each skill.

| Skill | Fit for the full project | Best application here | Boundary |
| --- | --- | --- | --- |
| `impeccable` | **10/10** | Whole-product flows, hierarchy, interface architecture, tokens, typography, responsive layout, accessibility, copy, empty/error states, and visual QA | Its Operate mode should lead the extension; Read mode should lead help and privacy pages. A new visual world still needs an explicit design brief. |
| `emil-design-eng` | **9/10** | Buttons, copy feedback, notifications, focus continuity, menus, state changes, interruption, drag behavior, and perceived speed | Component craft cannot resolve missing setup steps or inaccurate status by itself. |
| `animate` | **8/10** | Implement purposeful notification transitions, occasional pointer-opened panels, press feedback, and reversible state changes | It is a construction skill, not a whole-codebase audit. Its frequency gate should remove several existing animations. Most work can stay in CSS. |
| `design-taste-frontend` | **4/10 overall**; **9/10 for a future landing/install page**, **3/10 for the viewing overlay** | Public identity, clear product explanation, real product demonstrations, coherent page composition, copy, and browser verification | Its one-section-per-screen, hero entrance, and dealt visual moments serve company websites. They should not dictate the injected task interface or the privacy document. |

Do not run four independent visual systems. Use one shared product vocabulary and give each skill a specific responsibility. Marketing motion and viewing-control motion have different frequency and attention budgets. Keep actual product facts and contact information accurate when using a marketing-oriented template.

## What this project contains

SyncWatch is a Russian-language browser extension for synchronizing video on existing sites, with up to ten participants. It synchronizes commands and content selection; it does not stream the picture or audio and has no media library or account system.

There are two independently built packages:

| Area | Implementation | Redesign consequence |
| --- | --- | --- |
| Extension | TypeScript, imperative DOM, esbuild, `webextension-polyfill`, Chrome and Firefox MV3 manifests | Work in the existing stack. A framework migration is not required for the redesign. |
| In-page UI | Floating overlay in an open Shadow DOM; manual top-layer popovers; separate banner, bubbles, and message wheel | Styles must remain isolated, work over arbitrary pages, and coexist with fullscreen and site popovers. |
| Background | Per-tab session registry, WebSocket connection, sync, roster, content navigation, chat, and friend presence | The interface must distinguish active session data from global preferences. |
| Server | Cloudflare Worker, Room Durable Objects, Presence Durable Object, shared validators | Preserve room/control semantics. Some proposed UI states need richer runtime status, rather than CSS alone. |
| Public web | `/join`, `/r/<slug>`, `/privacy`; root returns plain relay text | There is no existing marketing website. A landing/install site would be an added surface. |
| Distribution | Two extension builds, icons at four sizes, zip packaging, Firefox update manifest, publishing and self-host instructions | Redesign includes install guidance, icon consistency, screenshots, and release copy. |
| Tests | Vitest in Node, browser API stub, tests of sync/protocol/room/navigation/friends/chat logic | Strong logic baseline; no existing rendered UI or accessibility regression suite was found. |

The source tree has 36 files across `extension/src` and `server/src`, approximately 6,800 lines including comments and types. There is no current popup/options UI, root README, PRODUCT.md, or DESIGN.md. The floating interface is the main extension UI, and it also appears as a compact pill on non-video pages.

## Source map

| Files | Responsibility |
| --- | --- |
| `extension/src/content/overlay-template.ts`, `overlay.ts` | Main markup/styles, first use, room controls, settings, collapsed/compact modes, polling, notifications, dragging, fullscreen stacking |
| `extension/src/content/overlay-roster.ts` | Participant rows, role badges, request/grant/revoke controls, friendly room codes, solo action |
| `extension/src/content/overlay-chat.ts`, `chatwheel.ts`, `chat-bubbles.ts` | Eight quick phrases, cooldown, history, unread state, transient on-video messages |
| `extension/src/content/overlay-friends.ts`, `friend-invite.ts` | Friend rows, requests, acceptance/decline/removal, join action, friend-link notification |
| `extension/src/content/banner.ts`, `invite.ts` | Blocking playback status and room invitation processing/notifications |
| `extension/src/content/index.ts`, `player.ts`, `adapters.ts`, `drift.ts`, `navsync.ts` | Mount/lifecycle, video detection, autoplay recovery, buffering/ad holds, drift correction, page/episode/translation selection |
| `extension/src/background/state.ts`, `connection.ts`, `index.ts` | Per-tab lifecycle, connection and recovery, idle suspension, runtime routing, browser action visibility toggle |
| `extension/src/background/roster.ts`, `sync.ts`, `nav.ts`, `presence.ts` | Status snapshots, permissions, notification content, blocking-state aggregation, content navigation and video availability |
| `extension/src/background/chat.ts`, `friends.ts` | Chat handling, presence exchange, friend invitations and room entry |
| `extension/src/shared/*` | Settings/identity storage, runtime and wire contracts, validation, quick-message catalogue, browser API wrapper |
| `server/src/index.ts` | Public pages, relay routing, version and Firefox update endpoints |
| `server/src/room.ts`, `roomLogic.ts`, `presence.ts`, `presenceLogic.ts` | Capacity, host election, permission enforcement, relay and presence/inbox storage lifetimes |
| `extension/manifest*.json`, `esbuild.config.mjs`, `scripts/package.mjs`, `icons/*`, `docs/*` | Browser support, builds, packaging, identity, store material, installation and operation guidance |

## Existing strengths to carry forward

- Shadow DOM isolates most UI styling from the host page, and top-layer support addresses fullscreen use.
- Session state is organized per tab; several rooms can operate independently.
- Shared wire validators and server-side permission enforcement support predictable UI behavior.
- Dynamic names and chat text use `textContent`; the named-room page escapes its URL-derived room name.
- Friendly room codes, invite links carrying the relay address, solo mode, control requests, and brief social messages are useful product-specific features.
- Reduced-motion rules and several focus treatments already exist. They need completion and consistency.
- The runtime dependency list is small. Most redesign value can come from structure and behavior without adding a large component or motion framework.

## Complete surface inventory

| Surface | States and elements the redesign must cover | Lead skills |
| --- | --- | --- |
| First use | Empty relay, empty room, local device name, explanation of joining versus hosting, setup guidance | Impeccable |
| Compact pill | No video, disconnected, friend count, unread/request awareness, keyboard expansion | Impeccable + Emil |
| Collapsed overlay | Explicit user collapse, room awareness, new messages, expand action | Impeccable + Emil |
| Expanded session shell | Header, room identity, state, primary action, navigation, bounded content | Impeccable |
| Connection | Unconfigured, disconnected, connecting, connected alone, connected together, reconnecting, failure, full room, idle suspension | Impeccable + Emil |
| Room management | Enter code, generate code, connect, change room, disconnect, invite, clipboard success/failure | Impeccable + Emil |
| Participants | One, two, three, ten; long names; self, host, controller, solo; join/leave and host replacement | Impeccable + Emil |
| Control rights | Request, pending, received request, grant, revoke, denied local action and resynchronization | Impeccable + Emil |
| Solo viewing | Entry, persistent solo indicator, return-to-sync action and confirmed return | Impeccable + Animate |
| Quick messages | Disconnected availability, selection, eight phrases, pause-causing phrases, cooldown, acknowledgement | Impeccable + Emil + Animate |
| Chat history | Empty, populated, long content, unread, already reading older content, reconnection, manual disconnect | Impeccable + Emil |
| Friend list | Empty, online, watching, offline, stale/unknown, no relay, presence disabled | Impeccable |
| Friend requests | Link creation/copy, incoming request, accept/decline, remove, room join, failure | Impeccable + Emil |
| Settings | Name, relay URL, drift threshold, reconnect preference, presence-sharing preference, validation and save feedback | Impeccable |
| Playback interruptions | Partner pause, buffering, advertisement and elapsed time, return to playing, multiple peers | Impeccable + Emil + Animate |
| Content synchronization | Page/episode/season/translation changes, loading video, missing local selection, autoplay rejection | Impeccable + Emil |
| Notifications | Success, information, warning, error, copy fallback, bursts, focus and announcement policy, retained recovery actions | Emil + Animate |
| Position and fullscreen | Drag, cancel, edge constraints, resize, zoom, safe reset, fullscreen enter/exit, competing page overlays | Impeccable + Emil |
| Invitation pages | Room versus friend invitation, extension present/absent, actual progress, installation, retry, invalid/missing information | Impeccable; Design Taste for public presentation |
| Privacy and help | Accurate data-flow explanation, readable type, navigation, self-host instructions, installation and troubleshooting | Impeccable Read mode |
| Brand and distribution | Toolbar icon at 16–128px, panel mark, browser action title/badge, store screenshot, version/update wording | Impeccable + Design Taste |
| Optional public landing/install page | What it does, supported workflow, actual UI demonstration, honest install actions | Design Taste + Impeccable |

## Findings and proposed changes

“Before” records current source or captured rendering. “After” is the recommended target, not work already implemented.

| Before | After | Why |
| --- | --- | --- |
| **Priority 1 — setup:** `DEFAULT_SETTINGS.serverUrl` is empty, but the field is inside Settings. The first view offers Connect and Invite before the dependency is resolved. | A dedicated setup state that explains obtaining a friend’s invitation or configuring a relay, with the required field visible when needed. | The next action should lead to a working connection. Self-hosting remains a real product constraint. |
| **Priority 1 — creation:** Create room only generates and stores a code, then announces that the room was created. | Either describe it as generating a code or make room creation a flow that connects and confirms success. | The UI currently overstates what the action has accomplished. |
| **Priority 1 — connection truth:** `StatusSnapshot` exposes `connected` without connecting/reconnecting/full/error reasons. A socket opening precedes roster confirmation. | Add a coherent local connection-state model and expose the needed runtime status/reason fields. Keep failure recovery persistent. | A visual redesign needs enough data to describe what is happening. |
| **Priority 1 — room capacity:** the server closes an eleventh socket with `1013, 'room full'`; the client close handler treats it like a generic dropped connection. | Explain capacity and offer a deliberate retry or different room. Treat recoverable network failures separately. | Repeated generic reconnection is poor feedback for a full room. |
| **Priority 1 — density:** the fixed 280px panel contains every feature. Ten participant rows and host controls push lower sections beyond the viewport; the panel has no viewport height limit or internal scroll boundary. | A small session summary plus focused views for participants, messages, friends, and settings. Bound the panel to the available viewport with predictable scrolling. | Critical controls must remain reachable in short windows and under zoom. |
| **Priority 1 — focus continuity:** every status refresh clears and rebuilds the roster; polling occurs every two seconds. Friends updates also rebuild all rows. | Update keyed rows and preserve focused elements, request state, and scroll position. | Replacing a focused button can interrupt keyboard use and destabilize interaction. This follows directly from the render implementation; interactive regression testing remains to be added. |
| **Priority 1 — keyboard access:** compact expansion is handled on a non-focusable header’s `pointerdown`. The message wheel does not move/restore focus or establish a focus scope. | A real expansion control and a deliberate keyboard/focus contract for each overlay. | All main tasks should be available without dragging or pointer-only entry. |
| **Priority 1 — forms and status:** room, name, relay, and threshold use visual `<span>` labels. Collapse has no expanded-state attribute; notifications have no live-region semantics. | Associated labels, accessible names and state attributes, deliberate status announcements, and inline field errors. | Visual proximity alone does not label a form control. Avoid announcing the advertisement timer every second. |
| **Priority 1 — invitation truth:** `/join` and `/r/<slug>` always say “connecting” and offer developer installation instructions. The same `/join` page also carries friend links. | Different room/friend entry states, real installation destinations, retry, and success only after a real signal. | Static HTML cannot know that the extension successfully joined. The future page-to-extension confirmation mechanism needs an explicit contract. |
| **Priority 1 — named route:** `/r/<slug>` displays the slug, while the current invitation parser reads room data only from URL fragments. | Define and test whether this route is a working entry link, or clearly present it as an informational fallback. | A room name in the page is not itself a connect instruction in the current code. |
| **Priority 2 — viewing hierarchy:** connected users still see code generation, auto-connect, and setup controls beside their viewing actions. | Promote room state, Invite, participants, messaging, and solo state; reveal setup controls when editing or troubleshooting. | Frequent viewing tasks deserve the smallest decision surface. |
| **Priority 2 — control rights:** rights change when a third participant joins; the UI mainly reveals this through row buttons and after-the-fact toasts. | A plain-language control summary and visible request/pending/approved states. Explain that synchronized pause remains available to everyone. | Participants should understand why a play/seek action is restored to the room state. |
| **Priority 2 — typography:** most UI text is 9–12px, badges go to 8.5px, and wheel phrases are 7.5px. Uppercase, tracked monospace is used widely. | A readable compact sans scale; reserve monospace for room codes and technical values. Size controls for their actual input context. | Compactness should come from hierarchy and progressive disclosure. |
| **Priority 2 — wheel:** eight 74px circular buttons are positioned 110px from the center, requiring a roughly 294px footprint. Long phrases become very small. | An anchored quick-message panel with readable text and keyboard selection; make pause-causing messages explicit. | The phrases contain meaning that should be readable at a glance. A radial gesture system is not necessary to send them. |
| **Priority 2 — press behavior:** wheel placement is an inline `transform`; its stylesheet’s `:active` transform cannot override that inline placement. | Separate placement from the press transform, or remove this issue when replacing the wheel. | Reliable press feedback requires independently controlled transforms. |
| **Priority 2 — chat:** the interface shows a disabled “text chat — soon” composer. The log always scrolls to the newest message. | Present the available quick-message feature directly; preserve reading position and offer a new-message affordance when needed. | The current composer consumes space without supporting a task. Free-text chat is a separate feature decision. |
| **Priority 2 — notifications:** main toasts, room-invite notices, friend-invite notices, status banners, and chat bubbles have separate styles and lifetimes. | One notification vocabulary, with severity, duration, deduplication, interruption, and persistent recovery rules. | An unavailable relay should not receive the same accent treatment as successful copying. |
| **Priority 2 — distraction:** connected gradient line, breathing banner, animated line, blinking advertisement dot, animated button border, and sheen coexist. | Static ongoing status; short transitions for meaningful changes; no decorative motion beside the video. | Watching is the primary activity. Continuous decoration competes with it. |
| **Priority 2 — responsive overlays:** the status pill uses `white-space: nowrap` without a viewport width limit. In the 320px fixture, a long-name banner clips and overlaps the panel. | Width-bounded banners with sensible wrapping/truncation and a shared safe placement model. | Long names and small windows are normal cases. |
| **Priority 2 — dragging:** the header writes `left`/`top` on every move, permits off-screen placement, and has no `pointercancel`, lost-capture, or resize recovery. | Transform-based movement while dragging, pointer identity/cancel handling, viewport constraints, keyboard reset and safe resize behavior. | The panel should remain recoverable after every interaction. Pointer capture is already present and should be retained. |
| **Priority 2 — visual system:** holographic colors are repeated across separate templates; blue/red invitation notices use another visual language. | Shared semantic tokens for surfaces, text, actions, states, focus, type, spacing, geometry, elevation, and motion. Distribute them into each Shadow DOM. | Separate roots do not inherit tokens from sibling widgets. One token source must explicitly reach every surface. |
| **Priority 2 — motion coverage:** reduced-motion rules disable many animations, but switch and other transform transitions remain; hover rules are not pointer-gated. | Purposeful reduced-motion variants and fine-pointer hover gating. Repeated keyboard operations update immediately. | Accessibility and input behavior must be part of the component contract. |
| **Priority 2 — friend status:** failed/stale presence and absent data can appear as offline or retain cached data, without a freshness explanation. | Model unknown/stale separately from confirmed offline where the available data allows it; explain presence sharing and relay dependency. | Avoid presenting an unavailable observation as a certain social state. |
| **Priority 2 — per-tab truth:** sessions are per tab, but saved room and relay settings are global and storage changes update overlay fields across tabs. | Treat session room identity as session data and saved defaults as preferences; make any room/server change explicit. | A label or copied invite must describe the active session, not merely the latest global input value. |
| **Priority 2 — privacy copy:** the document’s “only video”/no page-content-transmission wording does not describe the implemented page URL and selection synchronization or chat fully. | Review the copy against actual NAV, CHAT, identity, presence, and inbox behavior. | Product explanations must match the implementation. This is a technical consistency finding, not a legal compliance opinion. |
| **Priority 3 — identity:** the installed icon is a gradient play triangle while the overlay uses a linked-dot mark; the store image represents an older composition. | A deliberate mark family, legible small-size icons, consistent action badge/title, and fresh product captures. | Distribution should depict the interface users actually receive. |

## Proposed interface architecture

1. **Unconfigured:** explain the two routes to a first session—open a friend’s invitation or configure a relay. Show the required dependency directly. A new room code alone is not enough.
2. **Ready to join:** a room field and clear Join/Create flow, inline validation, and connection progress. Keep technical tuning secondary.
3. **Watching:** a compact room summary with participant count, a truthful state, and the few frequent actions. A collapsed form should retain enough context to explain whose room this is.
4. **Focused views:** Participants, Messages, Friends, and Settings share one navigation and component vocabulary. Preserve a back path and meaningful focus position. Large participant lists scroll within a bounded area.
5. **Playback feedback:** brief social notices and a restrained blocking-state banner. Essential errors persist with an action. The visibility setting’s effect on banners and bubbles must be clearly defined; currently they remain visible when the panel is hidden.
6. **Public entry:** invitations explain their type, dependency, and next step. Help and privacy use readable document layouts. A separate public landing page is optional scope, not an existing page awaiting a restyle.

This is a structural recommendation. Palette, typography choices, final navigation layout, and whether the gradient play identity is retained remain to be settled in the redesign brief. Keep current Russian product meaning and real behavior throughout that process.

## Motion plan

Use the cheapest mechanism that works. There is no motion library installed, and the current needs do not justify adding one by default. Extend shared tokens rather than pasting independent skill defaults into each template.

| Interaction | Gate and purpose | Proposed implementation |
| --- | --- | --- |
| Play/pause/seek, keyboard-triggered actions, status refreshes | Frequent; immediate task feedback | Update immediately; no choreography or delayed application of a playback command. |
| Pointer press on controls | Frequent; feedback | Subtle press feedback within 100–160ms, with exact transitioned properties. Keep keyboard state immediate. |
| Occasional pointer-opened menu/panel | Occasional; spatial consistency | Transform/opacity, about 150–250ms, strong ease-out, origin tied to the trigger where applicable. |
| Notifications and social messages | Occasional or bursts; feedback/state indication | Interruptible transitions, a controlled queue, useful reading duration, and a coherent exit path. Keep urgent failures accessible until resolved. |
| Stable connection, paused partner, advertisement | Long-lived status | Static indicator and text. The elapsed timer can change without pulse, breathing, blinking, or moving gradients. |
| Dragging | Direct manipulation; spatial consistency | Track the pointer directly. Add a spring only if a designed snap/release behavior needs it; no lag during direct control. |
| Public product demonstration | Infrequent; explanation | Design Taste’s page motion rules can apply on a dedicated presentation page with actual SyncWatch UI and reduced-motion behavior. |

Use Animate’s established curves, for example `cubic-bezier(0.23, 1, 0.32, 1)` for UI entry/exit. Check interruption, quick reversal, reduced motion, touch versus mouse, and focus restoration. Do not animate participant rows merely because the two-second poll re-renders them.

## Implementation order

| Stage | Concrete deliverable | Completion evidence |
| --- | --- | --- |
| 1. Product and state brief | PRODUCT.md and surface briefs capturing the actual relay requirement, audience, room rights, state matrix, and full redesign scope | Every current capability has a named destination and every failure has a recovery action. |
| 2. Visual direction and foundation | Replacement DESIGN.md, shared semantic tokens, type scale, icons, controls, notification contracts | Components shown in all interactive states and over both light and dark host pages. Read the craft-floor reference immediately before UI editing. |
| 3. Setup and invitation flow | First use, relay validation, create/join, progress, failure, install/retry entry | A clean install can reach a confirmed session from a valid invite; a missing relay is explained before a dead-end action. |
| 4. Session shell and participants | Compact/collapsed/expanded modes, focused navigation, bounded lists, rights and solo states | One, two, three, and ten-person fixtures; focus survives updates; active room identity stays correct across tabs. |
| 5. Social and playback feedback | Quick messages, history/unread, friend requests and presence, consistent toasts/banners/bubbles | Readable phrases, visible pause effects, truthful pending/failure state, no unnecessary interruption of viewing. |
| 6. Accessibility, positioning, and motion | Form semantics, keyboard paths, announcements, drag/resize/fullscreen behavior, restrained transitions | Browser interaction tests and rendered checks; reduced-motion, zoom, long text, short windows, rapid toggles. |
| 7. Public material and release | Invitation/privacy/help presentation, icons, accurate store screenshots, current installation and publishing docs; optional landing page | Links verified, actual product screenshots, Chrome and Firefox packages built, documentation matches current source. |

For a first implementation slice, complete **relay setup → create/join → connected room summary** with the shared token foundation. It touches the highest-friction path and establishes the components the remaining views can reuse. Continue through the other stages as part of the full redesign.

## Acceptance matrix for the full redesign

- Connection: clean settings, missing/malformed relay, invalid room input, connecting, alone, together, full room, network loss/recovery, deliberate disconnect, idle suspension/resume, service-worker restart.
- Roles: two-person symmetric control; transition to three; host/controller/viewer; safety pause; requested/granted/revoked control; host leaves or goes solo; return from solo.
- Content: late video creation, autoplay denied, cross-origin iframe player, page reload, SPA navigation, episode/translation changes, missing local option, buffering, ads, overlapping peer interruptions.
- Social: zero/many friends, long names, incoming request, accept/decline/remove, online/watching/offline/unknown, presence disabled, relay failure, join friend, message cooldown, unread state, bursts, old-history reading.
- Layout: 1440, 1024, 768, 390 and 320px widths as robustness checks; short windows; 200% zoom; all sections populated; no unreachable actions or off-screen panel after resize. Narrow-width checks do not imply a new mobile-browser support promise.
- Input: Tab/Shift-Tab, Enter/Space, Escape, visible focus, focus return, direct pointer drag, canceled/lost capture, touch behavior where supported, browser toolbar show/hide.
- Environment: Chrome and Firefox; light/dark and visually busy host pages; video fullscreen including cross-origin frames; coexistence with site dialogs/popovers; page navigation and overlay remount.
- Access: associated form labels, named controls, state semantics, deliberate live announcements, readable contrast measured over supported backdrops, motion reduction without hidden content.
- Delivery: existing logic tests and typechecks remain green; rendered fixtures and a small number of meaningful browser flow tests cover new behavior. Packaging and actual install destinations match the release.

## Documentation and release drift

Current implementation takes precedence over historical prose:

- CLAUDE.md describes a preconfigured relay, but `DEFAULT_SETTINGS.serverUrl` is deliberately empty.
- SELF_HOST.md describes 1.5-hour idle disconnection and manual return; source uses six hours and activity-based resume.
- CLAUDE.md and PUBLISHING.md describe `background/notifier.ts`; that file and an update-notification UI are absent from the current source. Version/update endpoints still exist.
- Extension manifests/package declare `0.7.0`, the server package declares `0.3.0`, and the served update version constant is `0.2.0`. These have different roles, so alignment must follow an explicit release contract rather than a blind global replacement.
- Historical notes mention two invitation-copy actions and an activity history; the current panel has one video-invite action and chat history. Do not recreate absent features accidentally by following old prose.

These findings belong in the redesign/release backlog. They were not changed during this exploration.

## Verification performed and limits

Verified successfully:

- Extension: **288 tests in 10 test files**, `npm run typecheck`, and `npm run build` for Chrome and Firefox.
- Server: **50 tests in 3 test files**, plus `tsc --noEmit`.
- Reviewed the current source, manifests, build/packaging configuration, test organization, icons, store screenshot, and publishing/self-host documents.
- Rendered current-source UI using the actual Overlay, ChatWheel, and StatusBanner classes with mocked browser APIs and synthetic session data. Public join HTML was evaluated from its current source function. No relay connection or installation was involved.

Captured baselines:

- [First-use panel on a light page, 390 × 844](https://github.com/strikec71/SyncWatch/blob/70768ef127e0f411ac41381936c4e4b91a99068c/docs/redesign/current/first-390.png)
- [Two-person session and long-name banner, 1440 × 900](https://github.com/strikec71/SyncWatch/blob/70768ef127e0f411ac41381936c4e4b91a99068c/docs/redesign/current/watch-1440.png)
- [Ten-person host panel with sections opened, 390 × 844](https://github.com/strikec71/SyncWatch/blob/70768ef127e0f411ac41381936c4e4b91a99068c/docs/redesign/current/dense-390.png)
- [Quick-message wheel, 320 × 568](https://github.com/strikec71/SyncWatch/blob/70768ef127e0f411ac41381936c4e4b91a99068c/docs/redesign/current/wheel-320.png)
- [Long-name banner and panel collision, 320 × 568](https://github.com/strikec71/SyncWatch/blob/70768ef127e0f411ac41381936c4e4b91a99068c/docs/redesign/current/watch-320.png)
- [Named invitation page, 390 × 844](https://github.com/strikec71/SyncWatch/blob/70768ef127e0f411ac41381936c4e4b91a99068c/docs/redesign/current/join-390.png)

The screenshot fixtures are layout evidence, not proof of live synchronization. The older committed store screenshot was inspected separately and is not current visual authority.

Not exercised in this assessment: a real installed Chrome/Firefox session, multiple live clients, real playback, physical touch, fullscreen transitions, assistive technology, actual distribution links, or live network/recovery timing. The privacy page was source-reviewed. No runtime performance profile or complete contrast audit was performed.

Impeccable’s context launcher returned `permission denied`; its documented fallback was used to inspect existing project context directly. No formal `critique`/`audit` command, detector result, or marketing finish-gate pass is claimed. Design Taste’s own screenshot tool was used sequentially with an isolated temporary Chrome profile. Temporary previews were kept outside product source; screenshot evidence is retained above. Production application source was unchanged.
