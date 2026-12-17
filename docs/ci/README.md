# GitHub workflows

The workflows in [`.github/workflows/`](../../.github/workflows/) are the source of truth. The YAML files in this directory mirror them for reference.

`Verify SyncWatch` runs on pull requests and pushes to `main`. It checks TypeScript and runs the unit suites for the extension and server, builds the Chrome and Firefox ZIPs, and saves them as the `extension-packages` artifact.

`Prepare SyncWatch release` runs on version tag pushes. To run it manually, select the matching `v<version>` tag. The tag must match `extension/package.json`, and the checkout must include `docs/releases/<version>.md`. The workflow uses the ZIPs from verification, computes their SHA-256 hashes, and attaches them and `SHA256SUMS` to a draft GitHub release. Drafts created for beta versions are marked as prereleases. The Firefox ZIP is unsigned.

Worker deployment, Firefox signing, store submission, and GitHub release publication are manual steps. See the [publishing instructions](../PUBLISHING.md).
