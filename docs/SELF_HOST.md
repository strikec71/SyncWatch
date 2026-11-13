# Run your own SyncWatch relay

The official relay is included in version 0.12.0, so self-hosting is optional. A custom relay gives you control of its operation; it does not add end-to-end encryption. The operator can read room commands, viewing URLs and chat.

The relay uses Cloudflare Workers and a Room Durable Object. It carries synchronization data and text, not video/audio streams. Consult Cloudflare's current plan limits and billing before deployment; this guide does not promise free or unlimited hosting.

## Deploy

Use Node.js 24 LTS, npm and a Cloudflare account. From the repository root:

```sh
cd server
npm ci
npx wrangler login
./node_modules/.bin/tsc --noEmit
npm test
WRANGLER_SEND_METRICS=false npx wrangler deploy --dry-run
npm run deploy
```

Wrangler prints a URL such as `https://syncwatch-signal.<your-subdomain>.workers.dev`. Use its `wss://` equivalent in SyncWatch, with no additional path, query, credentials or fragment:

```text
wss://syncwatch-signal.<your-subdomain>.workers.dev
```

The client adds `/room/<code>`. Keep the Durable Object migration history; migration v3 removes the old Presence class. Do not put authentication tokens or deployment credentials in Git.

## Connect and invite

1. Open SyncWatch on a video page and choose the settings icon.
2. Enter the relay address on the extension-owned Settings page and approve/save it.
3. Choose **Create room** to generate a code and connect immediately, or enter an existing code and choose **Join room**.
4. Once connected, choose **Invite**. Recipients review the proposed relay and room in their own extension Settings before connecting.

Invitations do not silently overwrite trusted server settings. Every participant needs the extension and their own access to the original video. Keep room codes and links within the intended group; there is no host admission approval, separate room password, lock or kick feature.

## Local development

```sh
cd server
npm run dev
```

Approve `ws://localhost:8787` in the test extension. Plain WS is permitted only for exact loopback addresses; remote relays require WSS. Private-network targets, credentials and base paths are rejected by the client.

## Verification and operation

The HTTPS root responds with `SyncWatch signaling server`. Check `/privacy?lang=en` and invitation pages, then test room entry and synchronization with two clients. HTTP reachability alone does not prove the WebSocket path works.

Rooms support up to ten joined participants. Application limits include a JOIN deadline, frame-size bounds, a per-socket message budget and stale-socket cleanup. The extension suspends a session after six hours of viewing inactivity and can resume when activity returns.

These controls do not replace account security, edge limits, monitoring or spending limits. Review [security hardening](SECURITY_HARDENING.md) before operating a public relay. Keep your Cloudflare credentials private and restrict deployment access.

For updates, verify and deploy the new Worker to the same address. Review migration and protocol changes first. Release-distribution metadata is handled separately in [publishing](PUBLISHING.md).
