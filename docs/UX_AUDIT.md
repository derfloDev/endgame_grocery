# UX audit — December 2026

Heuristic review of every screen of the app (v1.12.0) on a 390 × 844 phone viewport and on
desktop, in English and German. Method: Nielsen's 10 heuristics (H1–H10), Laws of UX and
WCAG 2.2 AA checks (contrast measured from the design tokens). Severity: 0 none, 1 cosmetic,
2 minor, 3 major, 4 blocks the task.

Screens reviewed: login (empty and with error), register, forgot password, reset password (with
and without token), verify email, invite link (signed out), overview (empty and with lists), Info
& Settings sheet, New list sheet, list detail (with items, empty, offline), Add item and Edit item
sheets, image viewer, List options, Share list and Rename sheets, `/share` page.

## Fixed in this change

| # | Screen | Finding | Principle | Sev | Change |
| --- | --- | --- | --- | --- | --- |
| 1 | Add/Edit item | The icon browser toggle read "Mehr anzeigen" in the English UI, and the label said nothing about icons. | H4 consistency, H2 match | 3 | English and German strings fixed and renamed to "Change icon" / "Hide icons" ("Icon ändern" / "Icons ausblenden"); the toggle reports `aria-expanded` and has a 44 px touch target. |
| 2 | Overview | Cards showed only the name and an "Owner" chip on every own list: nothing about what is inside. | H8 minimalism, Recognition over recall | 3 | `GET /api/lists` returns `open_count` and `member_count`; cards show "6 open items" / "Nothing left to buy" and only meaningful sharing chips ("Shared with 2 people", "Shared · Alex"). |
| 3 | Empty states, done text, Queued chip | Muted text used `--text-disabled` (#3D4470): 2.1:1 on the background. | WCAG 1.4.3 | 3 | New `--text-tertiary` token (#7A86B8, ≥ 4.9:1 on every background), guarded by `styles/contrast.test.ts`. |
| 4 | Reset password | Without a token the page showed an error *and* a password form that could never succeed; "token" is jargon. | H9 error recovery, H2 | 3 | No form without a token; plain-language message and a "Request a new link" button to `/forgot-password`. |
| 5 | All forms | Error and success banners were not announced to screen readers. | WCAG 4.1.3 status messages | 2 | Error banners `role="alert"`, success notices `role="status"`. |
| 6 | Overview | The sort select took a full row even with zero or one list. | H8, Hick's law | 2 | Shown only from two lists on. |
| 7 | List detail | Search field shown on an empty list; focus state barely visible; 36 px high. | H8, WCAG 2.4.7, Fitts's law | 2 | Hidden while nothing is open (and no term entered); cyan focus ring; 44 px. |
| 8 | Recently used | The dismiss "×" was a 20 px target in the tile corner. | WCAG 2.5.8, Fitts's law | 2 | 24 px button with a 32 px invisible hit area. |
| 9 | List detail | "Owner" chip repeated on every own list; member initials had no accessible name. | H8, WCAG 1.1.1 | 1 | Ownership chip only for lists shared with the user; initials expose the member's name. |
| 10 | Info & Settings | The Buy Me a Coffee badge is a remote image: a broken image offline and a third-party request. | H8, offline consistency | 1 | Local text button with the same link. |
| 11 | List detail | The notification opt-in was a large button on top of the list, and owners could delete a list only from the overview card menu. | H8, H4 consistency | 2 | Notifications and "Delete list" (owners, last row) moved into List options; the toggle stays in the sheet and shows its errors there. |

## Open recommendations (not changed)

| # | Screen | Finding | Principle | Sev | Recommendation |
| --- | --- | --- | --- | --- | --- |
| R1 | All signed-in pages | With an empty offline queue, losing the connection shows no banner: the user cannot tell that the lists may be stale. This follows the documented reachability design (no probe without queued work). | H1 visibility of system status | 3 | On the browser `offline` event (and on a failed read), run one reachability probe even with an empty queue and show the existing "cached" banner. |
| R3 | Delete list, leave list, regenerate API key | Native `window.confirm` dialogs: unstyled, not localized by the app, and a modal stop for a recoverable action. | H3 user control, H4 | 2 | Use a styled confirmation sheet, or undo via a toast where the server allows restoring. |
| R4 | Chips | `--neon-violet` text on `--bg-raised` is 4.4:1, just below AA for small bold text. | WCAG 1.4.3 | 2 | Lighten the violet text token for text (for example #B57BFA) and keep the current one for borders and glows. |
| R5 | Sheets | Cancel and the primary action have different widths and the primary is not at the right edge where the thumb rests. | Fitts's law, Jakob's law | 1 | Give both buttons equal width (`flex: 1`), primary on the right. |
| R6 | Login | "Forgot password?" sits in the same row as the Log in button. | Fitts's law, Jakob's law | 1 | Move it under the password field, the common place for it. |
| R7 | Overview header | Wordmark and logo icon both show the brand; the header icon buttons are 36 px. | H8, Fitts's law | 1 | Keep one brand mark; raise icon buttons to 40–44 px. |
| R8 | Copy | Playful labels such as "Manage squad access" and "Sign in to access your mission" are less clear than plain wording. | H2, UX writing (clarity over personality) | 1 | Keep the brand voice in titles, use plain words in action labels ("Manage who has access"). |

Note: icon suggestions need the embedding model from Hugging Face; in the review environment that
host was blocked, so every tile showed the fallback cart icon. This is not a finding about the app.
