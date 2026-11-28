# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

People watching existing web video together in a browser, in a group of up to ten. The extension accompanies the video instead of supplying a media catalogue or streaming audio/video.

## Product Purpose

Keep playback and supported page/episode selections synchronized, explain interruptions, and let participants talk without leaving the video.

## Operating Context

Chrome/Firefox extension with TypeScript, imperative DOM, isolated Shadow DOM, and a Cloudflare Worker/Durable Object relay. Each video tab owns its room session. The official WSS relay is included for fresh installations and migration from empty settings. Custom relays require explicit approval through the settings form inside the widget; invitations propose connection values and saved custom addresses are preserved.

## Capabilities and Constraints

- Create generates a five-character random code and immediately attempts to connect. Custom codes are case-sensitive ASCII letters, digits, hyphen or underscore, with a maximum of twenty characters. The same rules apply at the UI, runtime, wire and server boundaries.
- Up to two participants have symmetric playback control. At three or more, the host can grant control; synchronized pause remains available to everyone. A participant can enter solo mode and later return.
- Plain-text room chat replaces quick messages. Messages are limited to 200 characters, rate-limited, and retained in temporary session history. Enter opens the composer only during fullscreen; typing must be isolated from player shortcuts.
- Friends, friend presence, quick-message menus and theme selection are removed.
- English is the initial interface language. A visible selector offers 19 locales, persists locally and updates open surfaces. Arabic uses RTL.
- The full interface mounts only after a video player is detected in the page or its frames. Hidden/preloaded media and catalog hover previews do not qualify. Google Search and YouTube catalogs never mount the full widget; YouTube watch, Shorts, live and embed pages can qualify. SPA navigation rechecks page eligibility. Pages without a player show a brief explanatory toast.
- Standard mode assembles controls, participants and chat into one draggable, minimizable window. Settings stay inside that window; the room code belongs to connection controls only. Fullscreen panels can be dragged independently. Fullscreen mode distributes the same independent surfaces around the video. Pause status, captions and timed notifications share the controls' fullscreen layer.
- The extension does not provide accounts, a separate room-admission secret, end-to-end encryption or a media library. The default public relay and verified Chrome Web Store link are available.

## Brand Commitments

Keep the name SyncWatch. The user selected a dark, cosmic, clear-glass HUD with white typography/icons and dark translucent fullscreen panels, referencing sci-fi helmet/cockpit interfaces. Remove slogans, descriptive filler and decorative telemetry. Host crown and green/yellow sync/solo indicators remain meaningful exceptions to the monochrome palette.

## Product Principles

- The video leads; the interface occupies only the space needed for a task.
- State reflects confirmed behavior. Generating a code alone never reports a successful connection.
- Windowed surfaces remain visible; fullscreen surfaces have independent idle/wake behavior. Incoming chat wakes chat alone.
- A single display layer handles fullscreen consistently.
- Preserve direct keyboard behavior, safe rendering of incoming text and per-tab session identity.

## Room-entry alignment (28 November 2026)

Accepting an invitation in the widget's settings form saves the proposal and connects immediately. Its action is labelled Join room. Explicit room entry permits one initial directed host-page snapshot for up to sixty seconds, including another public HTTPS viewing site. The destination then becomes the pinned viewing origin; later cross-site navigation is blocked. Solo participants do not follow this initial alignment.
