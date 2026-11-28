# Build and publish SyncWatch

Source changes, a prepared package, server deployment, store submission and public availability are separate states. [Current status](releases/STATUS.md) records what has actually been completed.

## Versions and destinations

- Extension manifests and `extension/package.json`: 0.12.2, matching across Chrome and Firefox.
- Existing Chrome item: [`mincjbhfhimdgnjjonocoogphjgkfffm`](https://chromewebstore.google.com/detail/mincjbhfhimdgnjjonocoogphjgkfffm). Upload updates to this item; do not create another listing.
- Firefox add-on ID: `syncwatch@local`. Its update URL points to the official Worker's `/updates.json`.
- Official relay: `wss://syncwatch-signal.strikec71.workers.dev`. It is included in all current builds through `DEFAULT_RELAY_URL`; saved custom addresses are preserved.
- GitHub repository: https://github.com/strikec71/SyncWatch .

The current Chrome listing is public. Visibility is an explicit distribution choice, not a mandatory unlisted setting.

## Verify and build

Use Node.js 24 and install both packages with `npm ci`.

```sh
npm --prefix extension run typecheck
npm --prefix extension test
./server/node_modules/.bin/tsc --project server/tsconfig.json --noEmit
npm --prefix server test
npm --prefix extension run test:ui
npm --prefix extension run build
npm --prefix extension run test:extension
npm --prefix extension run package
```

The installed harness needs Chrome for Testing/Chromium with `--load-extension` support; set `CHROME_PATH` if necessary. A Firefox bundle is not an installed Firefox verification.

Package output:

```text
extension/dist/packages/syncwatch-chrome-0.12.2.zip
extension/dist/packages/syncwatch-firefox-0.12.2.zip
```

Confirm root-level `manifest.json`, matching versions, 19 `_locales` folders, private chat resources, and the absence of the retired standalone settings page. Settings now live inside the widget. Hash the exact files you upload. Do not commit `dist`, browser profiles, tokens or Cloudflare state.

## Chrome Web Store

1. Open the existing item in the [developer dashboard](https://chrome.google.com/webstore/devconsole).
2. Upload the Chrome ZIP with a version greater than the currently published package.
3. Review all 19 language descriptions and screenshots. Use [store-listing](../store-listing/README.md) as the current asset/copy kit; older generated copy in `docs/localization/store-listings/` is supplementary.
4. Verify single purpose, permissions, data categories and the [privacy URL](https://syncwatch-signal.strikec71.workers.dev/privacy?lang=en) against the actual package. Check reviewer instructions against current room/settings/chat flow.
5. Save and reopen the draft. Resolve outstanding items in the current release notes before submitting.
6. Submit only when publication is authorized. Record review/approval/publication separately; a saved draft is not a submitted release.

## Firefox signing and updates

Permanent Firefox distribution requires AMO signing. For self-distribution, select **On your own site** in the AMO developer workflow and upload the Firefox ZIP. Obtain the signed XPI and name it `syncwatch-firefox-<version>.xpi`.

Publish the signed asset in a GitHub release tagged `v<version>`. The Worker's update manifest constructs this exact destination:

```text
https://github.com/strikec71/SyncWatch/releases/download/v<version>/syncwatch-firefox-<version>.xpi
```

Do not advertise or advance an update until that signed asset exists and installation/update has been checked. Preserve the add-on ID and update URL.

## Worker deployment and release metadata

Validate the bundle before an explicitly authorized deployment:

```sh
cd server
WRANGLER_SEND_METRICS=false npx wrangler deploy --dry-run
npm run deploy
```

Migration v3 retires the old Presence class. Check protocol compatibility, room entry, public pages, security headers and all public locales when changing the relay.

`server/src/index.ts` contains `VERSION`, used by `/version` and `/updates.json`. This is distribution metadata, separate from the server package version and current extension source. Advance it only after the corresponding published distribution and signed Firefox asset exist. The current HUD has no update banner. Chrome updates through the Web Store independently.

## Final acceptance

Before announcing a release, verify two installed clients, rapid pause/resume, seek/speed, host/control changes, solo return, invitations and relay approval, chat shortcuts, fullscreen/iframe behavior and language persistence. Repeat relevant checks on actual target sites and Firefox. Record exact commit, artifact hashes, deployment ID and store state in the release notes.

## GitHub automation

Existing active workflows still belong to the preceding release tooling. Updated verification and draft-release templates are saved in [ci/](ci/README.md), but applying them requires workflow-edit authorization. Do not rely on the legacy release workflow for 0.12.2 until reviewed and updated. The prepared release template creates a draft with ZIPs and checksums; it does not deploy production or submit/publish store releases. The unsigned Firefox ZIP is an AMO input, not a signed XPI.
