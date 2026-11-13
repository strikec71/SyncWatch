# Dashboard destinations

## Store listing

Name (packaged metadata): SyncWatch
Short description: resolved from each packaged _locales/*/messages.json; unchanged in this task.
Long description: locales/<BCP47>/description.txt (field limits measured in listing.md).
Category: retain an appropriate observed entertainment/social category; no fabricated category value.
Public privacy URL: https://syncwatch-signal.strikec71.workers.dev/privacy?lang=en
Support: use the existing verified destination from the dashboard; do not invent a support portal or verified publisher domain.

## Reviewer instructions — 486 characters or fewer, measure before entry

See reviewer-instructions.txt. No account credentials are required for SyncWatch.

## Privacy practices — factual copy for existing fields

Single purpose:
Synchronize video playback and room chat for people watching the same online video, with each participant using their own access to the original site.

storage:
Save the relay address and approvals, display name, room code, interface language and playback preferences locally on the user's device.

alarms:
Maintain the room connection, detect stale connections and schedule reconnect attempts while a room session is active.

Host permissions (<all_urls>):
Find and control compatible HTML video players on pages chosen by the user, including embedded player frames; display room controls and synchronize supported playback and page selections. SyncWatch sends room activity and a filtered video-page URL to the selected relay, not page contents or the video/audio stream.

Remote code:
The extension bundles its executable code. WebSocket messages are validated room data, not remotely downloaded executable code.

Data flows to disclose accurately:
Display name, room code, temporary connection ID, video-page URL, playback/selected-player state and chat text are sent to the relay and other room participants. The relay can read them. There is no end-to-end encryption. Local settings persist on the device; recent chat stays in temporary extension memory. App source contains no analytics, ads or account system. These facts must be mapped to the current dashboard's actual checkbox definitions; do not mark “no data collected” merely because there is no database.

Keep current developer certifications unchanged unless reviewing them with the user becomes necessary. This kit is not a publisher legal attestation. Do not submit or publish as part of draft editing.
