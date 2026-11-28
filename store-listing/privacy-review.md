# Chrome Web Store privacy review — 14 November 2026

Target: uploaded Chrome 0.12.0 draft, extension ID mincjbhfhimdgnjjonocoogphjgkfffm.

## Changes saved and read back

Updated single purpose and explanations for storage, alarms and host access. Removed obsolete claims about friends, presence, appearance settings and a MAIN-world fullscreen implementation. Exact observed field text is in [source/privacy-dashboard-checked.txt](https://github.com/strikec71/SyncWatch/blob/70768ef127e0f411ac41381936c4e4b91a99068c/store-listing/source/privacy-dashboard-checked.txt).

Evidence: extension/manifest.json; extension/src/background/index.ts (alarm handlers); connection.ts (WebSocket and reconnect); state.ts (messages); shared/settings.ts; server/src/index.ts; current English public privacy page.

The manifest requests storage, alarms and <all_urls>. No extra permission was added. No remote-code declaration field was exposed in the current dashboard view; executable code is bundled and room messages are data.

## Existing categories reviewed and retained

| Checked category | Actual scope |
| --- | --- |
| Personally identifiable information | User-selected display name; a person may choose their real name. |
| Authentication information | Room code is a shared access secret; no account password is collected. |
| Personal communications | Room chat text. |
| Web history | Filtered URL of the connected viewing page, not general browsing history. |
| User activity | Playback actions/state needed for synchronization, not analytics or page-wide key logging. |
| Website content | Supported player selections and video-page references; no page dump or video/audio stream upload. |

Health, financial/payment and location categories remained unchecked. Application source does not read geolocation or process client IPs as an application field. Cloudflare necessarily handles network connections; account-level infrastructure logging and retention were not audited here. This review does not certify a third-party custom relay's practices.

The three pre-existing limited-use certifications remained checked and were not newly attested. Code contains no advertising/analytics/account system or data sale implementation.

Policy URL retained: https://syncwatch-signal.strikec71.workers.dev/privacy?lang=en . Retrieved successfully; effective 14 November 2026. It describes room code/name, playback, video URL/player choices, chat and temporary connection ID; local settings and temporary chat; Cloudflare/default or approved custom relay; relay-readable contents without end-to-end encryption.

No publication or submission performed.
