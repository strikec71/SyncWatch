# Verified product facts — SyncWatch 0.12.0

Prepared 2026-11-14. Target package: extension/dist/packages/syncwatch-chrome-0.12.0.zip. The developer dashboard package version must be checked separately before saving release-specific claims.

| Claim | Evidence | Limit |
|---|---|---|
| Synchronizes play, pause, seek and playback speed | extension/src/background/sync.ts; tests/playback-sync.test.ts | Compatible HTML video players; site/player behavior can limit control |
| Rooms for up to 10 participants | server/src/room.ts; shared/protocol.ts | Each person installs the extension and opens the original video |
| Create and join by room code; invitations | content/overlay.ts; shared/room-code.ts | Generated code 5 chars; custom code at most 20 ASCII chars; a code is not an authenticated identity |
| Default relay included | shared/settings.ts DEFAULT_RELAY_URL; installed-extension smoke test | Public relay is an external service, not an offline feature; custom relays require approval |
| Chat log and fading incoming text | content/chat-view.ts; caption-view.ts | 200 chars/message; recent messages in temporary extension memory; at most 3 captions |
| Solo mode and playback control | background/sync.ts; content/overlay-roster.ts | Two-person symmetric control; larger-room host grants control; synchronized pause available to all |
| Fullscreen HUD | hud-layer.ts; native-fullscreen.ts; test-hud.mjs | Site-specific/native-video fullscreen may need first trusted interaction to move HUD into a container |
| 19 selectable interface locales | shared/languages.ts; locales/*.json; 19-locale browser checks | English initial UI; store language and application language are distinct |
| No SyncWatch account or payment step | settings UI; runtime; no account/payment integration | Video service may require its own account/subscription |
| No media streaming/library/access bypass | relay message schemas and server code | Every participant needs independent access to the video |
| Relay sees room messages and activity; no E2EE | private-chat boundary, WebSocket transport, privacy pages | Extension-origin chat isolation protects DOM access, not relay confidentiality |
| No analytics, advertising or data sale in app | inspected source, privacy pages | Chrome store/provider infrastructure have separate practices |

Publisher/account observed in Chrome: strikec71. Existing support/privacy address: strikec71@gmail.com. Existing extension ID: mincjbhfhimdgnjjonocoogphjgkfffm. No ratings, customer numbers, latency figures or universal-site promises are used.

No friends, quick-message wheel, theme selector or hidden Style menu should appear in 0.12.0 copy or screenshots.
