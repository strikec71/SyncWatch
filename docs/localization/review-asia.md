# Asian locale review — build 12

Date: 2026-11-14. Source: `extension/src/shared/locales/en.json`, 136 keys.
Scope: Japanese (`ja`), Korean (`ko`), Indonesian (`id`), Vietnamese (`vi`), Thai (`th`), Hindi (`hi`).

Each locale was drafted, then separately reread against the English source. The second pass included a meaning/back-translation check of all strings, with particular attention to permissions, privacy, numeric constraints, placeholders and participant actions. This was an AI self-review, not an independent translator or native-speaker review. No external translation service was used.

## Review by language

| Locale | Reread and meaning check | Corrections / decisions |
| --- | --- | --- |
| ja | Completed separate pass. Room and host terminology, control-request state, individual viewing, ads, buffering, invitation instructions and all privacy clauses checked. | Kept concise Japanese UI forms and consistent 操作権 for playback control. 半角英数字 explicitly limits codes to half-width alphanumeric characters. Consent means approving a trusted relay, not authorizing a private/encrypted transport. |
| ko | Completed separate pass. Checked ongoing/reconnecting states, participant actions, control permission, room capacity, episode/audio preservation and all privacy clauses. | Rephrased seek and rate notifications to avoid exposing the conditional Korean particle `(으)로` after variable values. The speed value follows a colon so arbitrary formatted rates fit grammatically. |
| id | Completed separate pass. Checked setelan/ruang/relai terminology, invite handling, control request, video navigation and all privacy clauses. | Replaced potentially broad “Latin letters” in code constraints with explicit A–Z/a–z/0–9. Rephrased following-room notification to “Beralih ke video ruang” to avoid a literal construction. |
| vi | Completed separate pass. Checked room/relay/control terminology, player selections, temporary identifiers, navigation scope and all privacy clauses. | Changed code constraints to explicit A–Z/a–z/0–9 so Vietnamese letters, including the unaccented-looking đ, are not implied to be accepted. |
| th | Completed separate pass. Checked room owner/host, permission grant/revoke, buffering and ads, navigation, invitation flow and all privacy clauses. | Made code constraints explicitly A–Z/a–z/0–9 and marked the effective date as ค.ศ. 2026 to avoid Gregorian/Buddhist year ambiguity. |
| hi | Completed separate pass. Checked request/grant/revoke distinctions, temporary room memory, local settings, explicit non-encryption and all privacy clauses. | Used consistent डिस्प्ले नाम as the display-name UI term. Rephrased buffering and seek/speed notices to refer to video/playback rather than a person literally jumping. Disambiguated playback position from status. Made code constraints explicitly A–Z/a–z/0–9. |

## Security and behavior back-translation checkpoints

All six locales retain the following meanings:

- Approve the relay before use; only approve a server you trust. The relay receives room activity and messages and can read messages.
- Default relay uses Cloudflare Workers; users may choose another trusted relay in Settings or approve one from an invitation. Room messages are **not end-to-end encrypted**.
- The extension synchronizes playback and chat; it does not stream the watched video/audio. Automatic navigation stays within the current website.
- The room receives its code, display name, playback commands/position/rate/buffering/advertising state, supported URL/episode/audio selections, messages up to 200 characters, and a temporary per-connection identifier.
- `storage.local` stores the listed settings on the device. Recent chat stays in temporary extension memory and is cleared on manually leaving the room.
- The relay holds active membership in memory; it does not persist chat, page URLs or playback history to application storage, or log message contents.
- `storage` and `alarms` API names stay unchanged. Site permission detects/controls video, reads the URL and synchronizes supported selections; it does not send page contents or media streams.
- No accounts, advertising, analytics, tracking scripts or data sales are introduced by the translation. Sharing is with everyone in the room, not a promise of encrypted or one-to-one chat.
- `Enter` starts chat and `Esc` returns. These literal key names remain unchanged for CJK and other IME users; the wording does not claim that confirming an IME composition sends a message. Runtime handling is outside this locale-only task.
- Code length remains 1–20 with ASCII alphanumeric characters, `-` and `_`; synchronization tolerance remains 0.1–10; supported relay schemes remain `wss://` and local-test `ws://`.

## Automated checks

The six JSON files parse; each contains the same 136 keys as English and no additional keys. Placeholder names and counts match per string. Scheme/API tokens, numeric constraints and keyboard names were checked. Manifest descriptions have 26/31/67/49/44/69 Unicode code points for ja/ko/id/vi/th/hi, all below 132. Action titles are concise (22/21/39/35/24/30 code points).

## Limitations

No human or native-speaker sign-off is claimed. Regional terminology preferences and line wrapping in the actual browser UI remain unverified; this task did not run browser tests. This review checks translation against the English policy, and does not independently certify implementation behavior, privacy-law compliance or the operation of the production relay. Build/runtime integration is handled separately.
