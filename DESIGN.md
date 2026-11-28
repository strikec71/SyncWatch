# SyncWatch HUD

User direction recorded 13 November 2026. This replaces the previous holographic widget identity.

## Visual world

A clear, dark sci-fi viewing HUD: cosmic black neutral surfaces, white line icons and white typography. The user's helmet/cockpit references govern composition and transparency. Use functional linework and quiet outlines; do not add fictional measurements, scanning rings, mottos or decorative status noise.

The new mark is a split directional chevron, authored in `extension/icons/mark.svg` and shared geometrically with the HUD icon system. Existing PNG filenames remain the browser manifest assets.

## Composition

Standard viewing uses one right-aligned window containing the room controls, participant list and chat. Drag any noninteractive area to move the window. A header button after Settings minimizes it to the brand bar; the same button restores it. Long content scrolls inside the window; a short viewport never puts controls beyond an unreachable fixed edge.

Fullscreen uses the same DOM surfaces, independently draggable and initially inset from the title and timeline controls:

- Participants: top left, dark translucent background. Count, readable names, green sync/yellow solo states and the host crown.
- Room controls: top right, dark translucent background and quiet outline. Name, language, settings, primary room status, code field, grouped connection actions, then invitation and solo mode.
- Chat: bottom left, dark translucent background and quiet outline. Scrollable history and text composer.
- Incoming captions: lower center, above the usual subtitle region, text only. At most three messages, each capped to two visible lines while the full text remains in history; reading time follows message length.
- Playback interruption: above center, large white text and a simple state icon, no panel background.
- Toasts: separate top-center region, with a readable transient surface and countdown line. Position is centralized in `hud-styles.ts` for the user's later placement review.

On narrow normal windows, transient text uses the space below the bounded window. Narrow desktop-window checks are robustness tests, not a new mobile-browser support promise.

## Tokens and components

`hud-styles.ts` owns shared surface/text/outline/state colors, layout, typography and motion tokens. `hud-icons.ts` owns one white 1.5px stroke icon vocabulary. Native platform sans is intentional for this operational interface; monospace is reserved for room codes and technical values. No external font request is needed.

Room input has a visible label and placeholder, a twenty-character bound and inline validation. Every form field is associated with a label. Settings and language controls are available directly in the header. Invitation is enabled only for a connected session and uses that session's relay, including after remount.

## Display and input

`HudLayer` is the common manual top-layer popover host for all surfaces in the presenting document. Fullscreen changes restack the host inside the fullscreen container and update the composition. A fullscreen iframe presents the same HUD code inside its own document; the top window stays mounted and hidden so its draft and state survive. Extension runtime routing selects the presenter and mirrors state to the top window. For native video fullscreen, a trusted first HUD gesture exits the replaced video element and opens its existing container fullscreen, then performs the intended action; video sizing is restored on exit. Enter uses the same gesture path. In normal mode, surfaces stay visible. In fullscreen, individual surfaces idle after six seconds outside hover/focus; transparent wake hit areas remain reachable over iframe video. Incoming messages wake the chat only. Focus wakes immediately.

Chat can be entered by clicking its input, or by a bare Enter during fullscreen in a connected, enabled HUD. Child player frames request the active composer through the background bridge. C/M/space and other player shortcuts are stopped while typing. Enter sends once; empty/whitespace Enter and Escape leave input, and IME composition is respected. Page forms keep their Enter behavior.

## Motion

- Fullscreen assembly/disassembly: spatial consistency, FLIP transforms of the existing surfaces, 300ms strong ease-out.
- Pointer press: feedback, subtle scale, 120ms.
- Keyboard composition and focus: immediate; no delayed input.
- Pause-state changes: short opacity entrance, 200ms; no perpetual pulse or blinking.
- Captions: length-based 4–14s reading time, 250ms opacity exit.
- Toasts: 4.2–10s reading time (longer for manual-copy fallback), linear shrinking progress line, 200ms fade exit. Hover/focus and hidden tabs pause the timer and indicator together.
- Reduced motion removes positional choreography and retains gentle state fades; hover styling is gated to a fine pointer.

Use Emil/Animate for component feedback and interruption, Impeccable for operational hierarchy and accessibility, and Design Taste for clarity and consistency on the public utility pages. The user's HUD brief takes precedence over marketing-page scaffolds.

## Security boundaries

Chat history, input and captions render in private extension-origin iframes. Their parent MessageChannel carries geometry/focus/mode only. The HUD shell uses a closed shadow root and rejects synthetic user actions. Settings and relay approval live inside the closed-shadow widget and require trusted user actions; invitations only propose values. No standalone settings page is packaged. Preserve these boundaries during future visual edits. See docs/SECURITY_HARDENING.md for coverage and limitations.
