# Prepared CI workflow updates

These templates adapt verification and draft-release preparation to the 0.12.0 package commands. They are saved for review and are not the active workflows.

The current GitHub OAuth authorization lacks the `workflow` scope; GitHub rejected a push that changed `.github/workflows/`. Existing active workflows were therefore preserved byte-for-byte from the published main branch. They still refer to the preceding release tooling and need a separate authorized update before being relied upon for 0.12.0. No token scope was expanded.

A maintainer with workflow-edit authorization can review these templates and apply them to `.github/workflows/`. The verification template covers both packages and the local Chrome HUD harness. The release template prepares a draft GitHub release only; it does not deploy or submit/publish a store release.

This save/push uses `[skip ci]` at the owner's request. No additional tests or workflow run is claimed.
