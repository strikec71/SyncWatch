# SyncWatch

Watch online videos together with synchronized playback and room chat for up to **10 people**. Each participant opens the original video with their own access or subscription. SyncWatch relays playback commands and chat; it does not stream video or audio.

[Chrome Web Store](https://chromewebstore.google.com/detail/mincjbhfhimdgnjjonocoogphjgkfffm) · [Documentation](docs/README.md) · [Report an issue](https://github.com/strikec71/SyncWatch/issues) · [Privacy policy](https://syncwatch-signal.strikec71.workers.dev/privacy?lang=en)

![SyncWatch 0.12.0 with room controls, participants and chat](store-listing/locales/en/screenshots/01-room.png)

*Earlier 0.12.0 interface with illustrative room data. The source and development packages are version 0.12.2; the local release archives are prepared for upload. Store submission/publication is a separate step. Firefox requires signing for permanent distribution.*

## Start watching

1. Install the extension in each participant's browser and reload the video page.
2. Open SyncWatch from the toolbar and choose **Create room**. Creation generates a five-character code and connects automatically.
3. Choose **Invite** and share the link. The recipient reviews the proposed connection in the widget's settings form and chooses **Join room**. Approval immediately connects them; no second Join is needed.
4. Open the same video, then play, pause or seek. If a site blocks autoplay, click its Play button.

When joining an existing room, SyncWatch follows the host's initial public HTTPS video page, even if you opened another viewing link. This initial alignment is allowed once, within sixty seconds of explicit connection; subsequent shared navigation stays on that site. Solo mode does not follow it.

The official relay is included: `wss://syncwatch-signal.strikec71.workers.dev`. No SyncWatch account or server setup is required. Existing custom relay settings are preserved. [Use your own relay](docs/SELF_HOST.md) when you want to operate the server yourself.

## Playback and chat

- **Shared controls:** two participants have equal playback control. In larger rooms, the host can grant control; every synchronized participant can pause.
- **Solo mode:** watch independently while remaining in the room and chat, then return to synchronization.
- **Per-tab sessions:** each viewing tab owns its room, active relay and player state.
- **Room codes:** generated codes have five characters. Custom codes accept 1–20 case-sensitive ASCII letters, digits, `-` or `_`.
- **Text chat:** messages up to 200 characters, temporary session history and incoming text captions above the subtitle region. Up to three captions appear at once.
- **Keyboard input:** click the composer, or press Enter in fullscreen. Enter sends; empty Enter and Escape leave input. Player shortcuts are isolated while typing, with IME composition support.

Normal viewing keeps controls, participants and chat in one visible window. Fullscreen distributes them around the video; each panel sleeps and wakes independently. Notifications use timed toasts with a shrinking lifetime indicator. Reduced-motion preferences are respected.

![SyncWatch fullscreen layout](store-listing/locales/en/screenshots/02-fullscreen.png)

## Languages

English is the initial interface language. The visible language selector saves your choice across sessions.

English · Русский · Español · Português (Brasil) · Deutsch · Français · 日本語 · 한국어 · Türkçe · Polski · Українська · Italiano · Bahasa Indonesia · Tiếng Việt · ไทย · हिन्दी · العربية · 简体中文 · 繁體中文

All 19 locales cover the HUD, private chat, settings, invitations, privacy pages and native extension metadata. Arabic uses right-to-left layout. Participant names and messages are not translated. [Localization guide](docs/LOCALIZATION.md).

## Compatibility and privacy

SyncWatch works with compatible HTML video players and includes adapters for YouTube, PlayerJS, Kodik, Alloha and jut.su. Site behavior, ads, iframe permissions and autoplay policies can affect operation; support for every site is not guaranteed. Browser-internal pages and the Web Store restrict extension content scripts.

The selected relay and room participants receive the room code, chosen display name, filtered viewing-page URL, supported player selections, playback state and chat. **The relay can read this information; end-to-end encryption is not provided.** A room code is the access secret, so share invitations only with intended participants.

Chat input, history and captions run in extension-origin frames, separate from the viewing page. New relay addresses require approval in extension Settings. No account system, advertising or analytics scripts are included. [Security controls and remaining limits](docs/SECURITY_HARDENING.md).

## Development

Use Node.js 24 LTS and npm. Install dependencies in both packages:

```sh
npm --prefix extension ci
npm --prefix server ci
npm --prefix extension run build
```

For Chrome, open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked** and select `extension/dist/chrome`. For a temporary Firefox installation, open `about:debugging#/runtime/this-firefox` and select `extension/dist/firefox/manifest.json`. Reload the extension and viewing tabs after rebuilding.

```sh
npm --prefix extension run typecheck
npm --prefix extension test
./server/node_modules/.bin/tsc --project server/tsconfig.json --noEmit
npm --prefix server test
npm --prefix extension run test:ui
```

The UI harness runs actual UI code with simulated WebExtension transport. The separate `test:extension` harness loads the unmodified Chrome package in a disposable Chrome for Testing/Chromium profile and uses a loopback relay. Set `CHROME_PATH` to a suitable browser when necessary. These checks do not replace live-site or Firefox acceptance testing.

Create distributable ZIPs with `npm --prefix extension run package`; output is in `extension/dist/packages/`. Build output and local credentials are excluded from Git.

[Contributing](CONTRIBUTING.md) · [Architecture](docs/ARCHITECTURE.md) · [Changelog](CHANGELOG.md) · [Release preparation](docs/releases/0.12.2.md) · [Publishing](docs/PUBLISHING.md)
