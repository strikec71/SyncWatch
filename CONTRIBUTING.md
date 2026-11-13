# Contributing

Read [product scope](PRODUCT.md), [architecture](docs/ARCHITECTURE.md) and [security boundaries](docs/SECURITY_HARDENING.md) before changing behavior. For interface changes, also read [DESIGN.md](DESIGN.md).

## Setup

Use Node.js 24 LTS and npm. From the repository root:

```sh
npm --prefix extension ci
npm --prefix server ci
npm --prefix extension run build
```

Load the development build as described in the [README](README.md). Run `npm --prefix server run dev` for a local relay at `ws://localhost:8787`; approve that address through extension Settings in a test profile.

## Checks

```sh
npm --prefix extension run typecheck
npm --prefix extension test
./server/node_modules/.bin/tsc --project server/tsconfig.json --noEmit
npm --prefix server test
npm --prefix extension run build
npm --prefix extension run test:ui
npm --prefix extension run test:extension
```

`test:ui` uses a real DOM with simulated extension transport. `test:extension` needs Chrome for Testing or Chromium supporting `--load-extension`, plus server dependencies for its loopback WebSocket fixture. Both use disposable profiles. Set `CHROME_PATH` if the browser is not at the script's default location. Neither test contacts the production relay.

Check the Worker bundle without deploying:

```sh
cd server
WRANGLER_SEND_METRICS=false npx wrangler deploy --dry-run
```

## Change discipline

- Preserve per-tab session ownership, connection epochs and explicit disconnect cancellation.
- Keep chat text and capabilities out of the parent page DOM and public bridges.
- Validate room codes, URLs and messages at each trust boundary. Invitations propose settings; they do not silently approve a relay.
- Add meaningful regression coverage for changed behavior and keep translations consistent across all locale catalogs.
- Record user-visible changes in [CHANGELOG.md](CHANGELOG.md). Keep release-preparation, deployment, store submission and publication states distinct.
- Do not commit credentials, local browser profiles, build output or Cloudflare state. Do not deploy or publish as an incidental part of a source change.

For a pull request, describe the trigger, resulting behavior and verification. Note remaining compatibility or security limits relevant to the change.
