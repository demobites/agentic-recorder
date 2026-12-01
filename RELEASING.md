# Releasing

One package, three names, one version. `demobite`, `agentic-recorder` and `demobites` on npm are the same full package (launcher, skill, recorder, scripts), published together at the same version, every release. There are no alias packages and no dependency ranges between the names, so nothing can lag or strand.

## 1.50.4 — 2026-12-01

- A PICK IS NOT A SUBMIT (the planner's eval on 1.50.3, three runs on meridiantrends.com/settings: "the dry run never presses the time-zone pick, so Save changes stayed greyed" in one run, "my dry runs saved Time zone = Europe/London and Default date range = Last 7 days" in another). Two faults in `probe.mjs`'s submit rule, both fixed. (1) A step that carried `undo[]` was a submit by its own words (1.50.3), so a `select` the planner had given an undo (pick the old value back) was pointed, never pressed, and the Save button stayed greyed. Now the submit rule never applies to a dropdown's or popover's TRIGGER — `role=combobox|listbox|menu|menuitem|option|switch|checkbox|radio|tab`, `aria-haspopup`, `aria-expanded`, `aria-controls`, a Radix `data-state`, a native `<select>`, a checkbox/radio/date input — nor to the option it opens, nor to a toggle: they change a FIELD, not the record, and are pressed in the dry run whatever the step carries; `undo[]` on a pick is for a form that writes on change (declared as before, run by the take). The one exception stays from 1.50.1: a MENU ITEM whose name is a committing verb (Delete, Send, Remove…) is pointed. The DOM-default rule (a type-less `<button>` inside a `<form>`) now needs the button's name to be a committing verb or the button to sit last in the form's footer/actions row — a type-less button that reads as the field's value (a date, a time zone, a plan name) is a trigger, never a submit. (2) The settings page has no `<form>` at all: its fields and "Save changes" live in a `section.card`, and a type-less "Save changes" outside a form and a dialog was PRESSED by the dry run — that is what saved the person's settings. A button whose name starts with a committing verb inside A CARD OF FIELDS (the nearest section/card/panel/fieldset that holds a field) is now pointed when it sits in the card's footer/actions row — never from the card's head, where "Invite" or "New …" opens a dialog and is pressed as before — or when the verb is destructive (delete, remove, revoke, pay, send, publish: "Remove member" in a table row is pointed). Reads `pointed (a submit…) — "Save changes" inside a card of fields`.
- WHAT A PICK DOES TO THE FORM. After every `select` or `type` (and after a click on an option, a toggle or a radio — the field is the open trigger when the list is portaled), the `now on screen` block opens with the form's submit and its state: `this form's submit: button "Save changes" (enabled, a submit: pointed in the dry run, pressed by the take)` or `(disabled — the form waits for more before it enables; the pick itself went through)` (`— the current value was picked again, nothing changed` when the trigger still reads the same), so a greyed Save reads as "fill the other fields", never as "the pick did not happen". When the form has no Save button — `(this form has no Save button; a change may apply at once)` — or no form surrounds the field — `(no form around this field; a change may apply at once)` — the planner can give the pick an `undo` that picks the old value back. The select line also says what the trigger reads after the pick: `now reads "Europe/London"` / `still reads "America/New_York"`.
- Checked headless on meridiantrends.com: Settings → General, Time zone → Europe/London (with an undo) and Default date range → Last 7 days both `ok … now reads …` with their options, `this form's submit: button "Save changes" (enabled, a submit: pointed…)` after each pick, "Save changes" `pointed (a submit…) — "Save changes" inside a card of fields`, the expect behind it `not reached`, PROBE PASSED; the page reloaded reads America/New_York and Last 30 days (the page does not autosave; nothing was set back by hand). The same by clicks (the trigger, then `[role=option]` with `undo[]`, then Discard, then a labelled Save): the option is pressed, Discard is pressed, Save pointed. The 1.50.3 checks pass unchanged: Alerts → New alert → Condition → Threshold → Create alert pointed (the submit line after the pick and the typed value), no alert created; Team → Invite (pressed: an opener in the card's head) → an address → Admin → Send invite pointed (`Send invite` listed `[disabled]` before the address and as the form's enabled submit after it), no pending invite; Reports → New report → Create report with 5 undo steps pointed, no "Probe check".

## 1.50.3 — 2026-12-01

- THE DRY RUN NEVER PRESSES A SUBMIT, FULL STOP. 1.50.2's pressing is withdrawn: it let `probe.mjs` press a submit whose step carried `undo: [steps]` (or whose storyboard declared `cleanup[]`) and undo it after the last step, so the planner could see the screen behind it. Three eval runs on 1.50.2 took the suite from 18/18/17 to 16/16/12 of 20: the undo seldom restored the app whole — a pending invite stayed, a checklist's progress stayed at 2 of 6, extra reports, alerts, views and schedules piled up across the three dry runs of ONE job (the job's browser context persists between probes) — and the planner then asked the person about the leftovers ("my earlier dry run left a pending invite…"). On a customer's live product that is unacceptable whatever the suite says. A submit (by the 1.50.1 rule: a submit control, a committing name inside a form or a dialog, `required: "submit"`, Enter in a form's field, a committing menu item) now always reads `pointed (a submit: the take presses it, the dry run never does)`; a step that declares `undo[]` is a submit by its own words and is pointed too. Everything else of 1.50.2 stays: the tiles, the context names, the open dialog preferred over the page behind its backdrop, `now on screen` after every step, `not reached (after the unpressed submit at step N)` for what follows.
- THE UNDO IS DECLARED, NEVER RUN BY THE PROBE. A step's `undo[]`, the storyboard's `cleanup[]` and `checks.after` are validated for shape — a known action with its fields, and every selector parsed by Playwright (nothing resolved: the thing does not exist yet) — and reported: `undo declared for step N: K steps (run by the take after the recording, never by the dry run)`, `cleanup[] declared: K steps (…)`. A malformed one (`button:has-text(`, an unknown action, a goto without a url) is named — `MALFORMED — undo 5.1: selector … is not a Playwright selector — …` — and fails the probe, so it is fixed before the take. `cleanup.mjs` now runs the steps' `undo[]` after the recording, the last step's first, before `cleanup[]` (and knows `select`, `scroll`, `settle`); `plan.mjs` runs it and `upload.mjs` holds the stage when a step declares `undo[]`, exactly as for `cleanup[]`. The RESULT line carries `unpressed`, `undoDeclared` and `cleanup` (a count), no longer `pressed`/`undo`.
- Checked headless on meridiantrends.com: Reports → New report → "Probe check" → Trend → Create report (with 5 undo steps) ends `pointed (a submit…)`, prints `undo declared for step 5: 5 steps (…)`, the step after it `not reached`, PROBE PASSED, and a fresh look at the Reports list holds no "Probe check"; Settings → Team → Invite → an address → Admin → Send invite the same, PROBE PASSED, no pending invite on the Team tab. On a synthetic page, Enter in a form's field and a `button[type=submit]` are both pointed and the page behind the submit is never reached; a malformed undo names its step and fails the probe.

## 1.50.2 — 2026-12-01

- THE TILES (the planner's own questions after three eval runs on meridiantrends.com: "my click on the Trend type timed out: the selector matched nothing", "I couldn't match the Admin role button"). A choice drawn as a card — a radio tile (`[role=radio]`, `[role=option]`, `[role=menuitemradio]`), a pressed or selected tile (`[aria-pressed]`, `[aria-selected]`, `[data-state=checked|on|active|selected]`), a `<label>` wrapping a radio or a checkbox, a button whose words are a bold title over a sentence inside a dialog or a form, a bare `[tabindex="0"]` or `cursor: pointer` element with a short text of its own inside a dialog or a form — is listed by `screen-read.mjs` as a TILE named by its title, not its whole paragraph, with its group and state and the selector shape to copy: `tile "Trend" (button under "Type", on (by its class)) — One metric over time, day by day. → [role=dialog] button:has-text("Trend")`, `tile "Admin" (button under "Role") — Manage members, billing and every report. → [role=dialog] button:has-text("Admin")`, `[role=radio]:has-text("…")`, `label:has-text("…")`, `[data-value='…']`, `[data-testid=…]`. A title that is part of a sibling's words gets `>> text="Trend"` appended. The probe's `now on screen`, the exploration and the harvest share the reader, so all three say it.
- CONTEXT NAMES ("on Integrations I found only a Disconnect and a Connect button, with no name"). The reader folded same-named buttons into one line. Now a button or link whose name is generic (connect, disconnect, edit, delete, remove, open, view, manage, configure, add, install, enable, disable, more, settings, details, copy, download, rename, duplicate, archive, run, …) or repeats on the page is told apart by the card it sits in — the nearest ancestor that holds no second control of that name and has a title (a heading, a `strong`/`b`, a `[class*=name|title]`, else its first short text that is not a one-letter avatar): `button "Disconnect" (in "Segment") → div.integration:has-text("Segment") >> button:has-text("Disconnect")`, each shape checked to match exactly one card; a card with no distinct shape falls back to `:nth-match(button:has-text("Open"), 3)`; inside a dialog the shape starts with `[role=dialog]`. A link gets a card only when its name repeats among links (its href is its identity).
- THE SCREEN BEHIND A SUBMIT ("After Create report, does the app open the new report by itself, or return to the list?", "I couldn't see what Save view opens" — since 1.50.1 nothing behind a submit was visible). `probe.mjs` PRESSES a submit in the dry run when the storyboard says how to undo what it makes: the step carries `undo: [steps]` (the same step shapes: goto, click, select, type, press, hover, scroll, wait, expect, absent) or the storyboard declares `cleanup[]` (cleanup.mjs's shape, run once for every submit without an undo of its own, then `checks.after`). The step reads `PRESSED (a submit; its undo steps run after the last step) — now at …/reports/probe-check` and `now on screen` shows the landing (the new report page with Copy link, Schedule, Save view, its filters). After the LAST step the probe performs the undo steps, last pressed first, each reported (`undo 5.2 click "button[aria-label='Actions for Probe check']": ok`), so the app is left as it was; a submit with no undo stays pointed as in 1.50.1, now worded `pointed (a submit with no undo: … give the step undo: [steps] or the storyboard cleanup[] and the dry run presses it, looks, and undoes it)`. When an undo step fails the probe says so loudly — `UNDO FAILED at step 4 (undo 2: click "…"): the app may hold what step 4 ("Create report" inside a dialog) made by this dry run — undo it by hand or fix the undo steps` — and still ends PASSED or FAILED on the main steps; the verdict line counts (`1 submit pressed (step 5) and undone.`) and the RESULT line carries `pressed: [steps]`, `undo: "ok" | "failed" | "none"` and `pressed: true` on the step. The camera (`record.mjs`) is untouched.
- THE MODAL FIRST. While a dialog is open, the probe's visible-instance rule prefers a match inside it over one behind its backdrop: the planner's `button:has-text("Trend")` had resolved to the account button ("emily@meridian**trend**s.com", has-text is case-insensitive) under the dialog and the click timed out on the backdrop — the "matched nothing" of the eval. A match outside the dialog is still taken when nothing inside matches.
- Checked on meridiantrends.com, headless: the New report dialog lists its four type tiles and the Invite dialog its three role tiles, each with its group and the selected one's state; Integrations lists five buttons with their card names, every shape resolving to exactly one button in the right card; a storyboard that creates "Probe check" with `undo` steps pressed Create, showed the report page in `now on screen`, ran the five undo steps and left no "Probe check" row (a fresh browser on the same profile confirmed); the same through `cleanup[]` + `checks.after`; a wrong undo selector ended `UNDO FAILED … the app may hold what step 4 … made` with PROBE PASSED on the main steps.

## 1.50.1 — 2026-12-01

- THE DRY RUN NEVER SUBMITS (the planner's eval of 2026-12-01: "Invite a teammate" passed in the morning and asked in the afternoon — "my earlier test run already invited dana@northwind.com, so Send invite stayed greyed out"; the probe had performed every step for real, so three dry runs created three real objects in the product before the take began). `probe.mjs` now resolves, hovers and measures a click that SUBMITS but never presses it, and reports it as `pointed (a submit: the take presses it, the dry run never does)`. A step submits when the element is a `button[type=submit]` / `input[type=submit]` (or a button without a type inside a form, the DOM default); or it sits inside a `form` or a dialog (`[role=dialog]`, `[role=alertdialog]`, `[aria-modal]`) and its accessible name, or the step's `label` / `on_screen`, starts with a committing verb (create, save, send, invite, add, submit, confirm, apply, publish, post, schedule, delete, remove, pay, export, upload, import, generate, start, finish, done, ok); or the planner marked it `required: "submit"`. The same for Enter in a form's field (`type` with `enter: true`: typed, Enter left to the take; a search field is not a submit) and for a menu item that commits (`select` into a `[role=menu]` whose option starts with such a verb). The dry run cannot see the screen behind an unpressed submit, so the steps after it get a short wait: a goto, a settle or a scroll runs as before; a click, type, hover, expect or select whose selector does not resolve is `not reached (after the unpressed submit at step N)`, not a failure; a goto clears it. The verdict line counts them (`1 submit left unpressed (step 5): the take presses it.`) and the RESULT line carries `submit: true` on the step and `unpressed: [steps]`. `pointed: true` keeps meaning "hover only". The camera (`record.mjs`) is untouched: the take presses every submit for real, with the storyboard's cleanup. `explore.mjs` already pressed no `type=submit` and no committing button inside a dialog, and closes every opener's dialog with Escape — confirmed, unchanged.
- Checked on meridiantrends.com: Settings → Team → Invite → an address → "Send invite" ends `pointed (a submit…)`, PROBE PASSED, and the Team tab reopened afterwards does not list the address; Alerts → New alert → Threshold → "Create alert" the same, no alert created.

## 1.50.0 — 2026-12-01

- THE EYES (founder: "the heart and soul of what we're doing"). A trivial brief on a public page — press "New alert", fill the form, create — failed because the planner was blind behind every click: it asked the person for the names of the form's fields and the options in its dropdowns. One reader of the screen now serves the dry run, the exploration and the vocabulary harvest (`screen-read.mjs`, so the three agree): comboboxes, listbox options, menu items, checkboxes, radios, switches, text boxes, spin buttons, sliders, tabs, native select options and any open overlay (dialog, alert dialog, popover, open panel) with its title first and its controls under it. A field with no name of its own is named by its `<label>` — `label[for]`, `aria-labelledby`, the enclosing label, the nearest preceding label in its row — and printed as `input "Threshold" (by its label)`; a control with no name at all is still listed (`input (no label) placeholder=… type=…`), never dropped; a combobox prints its name AND its current value (`button[role=combobox] "When" = "Daily active users"`).
- THE DRY RUN SEES AFTER EVERY STEP. `probe.mjs` prints a `now on screen:` block after each step, not only on a failure (30 items at most, the open dialog's controls first), so the planner learns what each click revealed. A `type` step whose selector does not resolve but whose `label` names a field is resolved from the field's `<label>`, and the selector it used is reported for the planner to copy.
- A NEW ACTION, `select`: `{ action: "select", selector: <the dropdown's trigger>, option: "<the option's text>" }`. The probe clicks the trigger, waits up to 2 s for a listbox, a menu or a native select, picks the option whose text matches (exact, then startsWith, then contains, case-insensitive) and reports the options it saw — or the options it saw when none matched. The camera (`record.mjs`) films it the way a hand does it: the cursor flies to the trigger and presses, the list opens, the cursor flies to the option and presses, the trigger shows the chosen value (three shots: the trigger, the open list with its trigger, the chosen value); the same resolution as the probe's. The clock (`clock.mjs`) counts it as two flights, so the planner's total is the take's total; `plan.mjs` accepts it.
- THE EXPLORATION PRESSES THE BUTTONS. Besides links, tabs and menu openers, `explore.mjs` presses plain buttons whose words match what it is looking for or read like openers (new, add, create, invite, filter, settings, edit, +), one at a time on a throwaway tab: when a dialog or popover appears and the address stays, the dialog is a screen of its own (`how: "button New alert"`, its title, its controls, every combobox inside opened and its options read, then Escape). Never a button that commits inside an open dialog, never a `type=submit`. The planner is shown the dialog's controls with the selector shapes to copy.
- THE HARVEST READS DIALOGS. `vocab.mjs` lists an open dialog's fields and comboboxes, with their current values, under the dialog's title.

## 1.38.0 — 2026-10-18

- THE STILLS ARE DRAWN ON THE RECORDER (founder: "at that point you have a browser… load fabric… create the two images"). After the demo is built and before the recorder says "ready", its own Chrome opens the app's internal still page — the studio's own render code, the design's fonts from the web — for the intro and the backdrop, and hands the PNGs to the app (stills.mjs, from stage-wait). The app remembers them and the export draws nothing: thirty seconds of sandbox gone from every take. Never fatal: a miss leaves the export to draw them as before.

## 1.37.0 — 2026-10-18

- ONE QUESTION, EVER (founder: "at most one clarification… then go"). The planner may ask the person once; after their answer it works with what it has and hands in the storyboard, naming what it could not find in `unsure`. A second question three seconds after one dry run had left him stuck in a loop.
- THE PERSON HEARS PHASES, NOT FINDINGS. The exploration's lines ("Nothing beyond the start page matched", "Start: … tabs: …") and the model's own sentences stay in the log; the chat hears only the planner's phases (reading, writing, looking, walking, dry run, asking, handing in).

## 1.36.0 — 2026-10-18

- THE FILE IS ALREADY THE CANVAS. The manifest claims `normalized` (1920x1080, 30 fps) for what trim.mjs produces, so the ingest's transcode stream-copies the take in a couple of seconds instead of re-encoding it for twenty. The ingest probes the file against its contract before trusting the claim.

## 1.35.0 — 2026-10-18

- THE POOL (founder: "a pool that you're managing behind the scenes"). `demobite pool --base <url> --secret <pool secret>`: a box of OURS. It checks in with the pool secret, claims any workspace's cloud job, receives that job's cloud key and the person's session for the length of the take, seeds a Chrome profile from the session (seed-profile.mjs), runs the whole chain in a folder of its own (plan → record → trim → measure → pack → upload, with RECORDER_PROFILE and a ledger that says the site is signed in, so no window ever opens), and shreds the folder when the take is up. Comfort slots by instance type (5 per 2xlarge, 10 per 4xlarge, 20 per 8xlarge; `--slots` overrides). A drain order stops new claims; running takes finish.
- THE SESSION MOVES (founder: "with his permission, we would move his credentials there"). A `vault` job from the app (their word on the persona chip): export-session.mjs reads the cookies and local storage the recorder's own Chrome profile holds at the site — never the keychain, never a password — and hands them to the vault with this machine's key. Counts come back; nothing else is printed.

## 1.34.0 — 2026-10-18

- THE FIRST FRAME IS A LOADED PAGE (founder, bite 1236: "you started without the In-app Pulse loaded… after 3 seconds everything is loaded… use the trim at the start"). trim.mjs scans the first four seconds after the beacon cut for visible change; when the picture kept changing, the cut moves to the last change plus a breath (3.5 s at most) and record_from moves with it, so the timebase and every stamped moment stay true. Steps and shots that began before the first frame start on it. On the founder's take: 2.45 s later, onto the loaded page.
- SAVING THE TAKE, FASTER (founder: "saving the data… this should be 5 seconds"; on his take the trim took 39.6 s and the measure 48.1 s). The trim encodes with the machine's own h264 (VideoToolbox on a Mac, libx264 veryfast elsewhere, a keyframe every two seconds), the glitch guard reads a 240 px picture, and the measure decodes only the five seconds around each anchor instead of the whole take six times. On the same Mac, same take, in the installed layout: trim 13 s → 9 s, measure 16 s → 10 s. The rest of the gap on his take was the machine being busy at the time.

## 1.33.0 — 2026-10-18

- THE PERSON LEADS (founder: "if the planner gets stuck, he should put the customer into discussion… I wouldn't go more than 2 minutes"). The planner has a new tool, ask_person: one short question goes to the chat as a `question` event, the job waits (`waiting_answer`), and the person's words come back as the tool's result; then the dry-run counters start again. The cap is now three dry runs or two minutes from the first, and what it buys is the question, not a guessed storyboard; a second cap after an answer hands in the storyboard with `unsure`.

## 1.32.0 — 2026-10-18

- THE PLANNING CAP (founder, a 13-minute storyboard: "inconceivable"; that job ran 18 dry runs over 13 model turns). The planner gets four dry runs, or three minutes from the first, whichever comes first; after that no probe runs and the next move is the storyboard as it stands, with what it could not find named in `unsure` (a new field of submit_storyboard, shown in the chat and asked about). Code is read only when the page's own words do not name a control, never as a first move.
- THE REASON REACHES THE PERSON (founder, "Recording did not finish": "please analyze"). A take that dies on a step posts its own failure: "The recording stopped at step 9 of 10 (pick a release): the camera could not find "Building Your Explore Center" in the menu on the page." record.mjs exits 3 to say it already spoke; plan.mjs keeps its generic line for the other steps.
- A BLANK STILL IS NO STILL (founder: a white box with the red pill while the first page loaded). A 480 px JPEG under 3 KB is a white page and is not posted; the app keeps the last real still or says the page is loading.

## 1.31.0 — 2026-10-18

- EVERY PHASE IS STAMPED (founder: "why in God's name does it take us so long?"). The founder's take of 09:16 showed 46 s between the video on disk and the trim starting, unexplained from the code. The plan chain now logs the clock before each step and the seconds it took after (Recording, Trimming, Measuring, Packing, Delivering); record.mjs logs the moment the take is saved and, since nothing after that line is work, ends itself within 3 s if a handle keeps the process alive (an unreferenced timer: a clean exit is untouched). The next take's log names the hole.
- THE WORD IS "RECORDING" (founder: "I don't like the word filming"): the progress bar and the step's name in the log and in the failure message.

## 1.30.2 — 2026-10-18

- THE FIT WORKS WHERE IT IS INSTALLED. trim.mjs imported the camera's clock at `../skill/scripts/clock.mjs`, the repository's layout; the installed skill flattens `skill/scripts` and `scripts` into one `scripts` folder, so on a real machine the import failed and the fit to the plan was silently skipped ("speed: as filmed (Cannot find module …)" on the founder's take of 09:16). The clock is now looked up beside trim.mjs first, then in the repository layout. Second lesson of the day: a release is tested on the installed layout, not in the checkout.

## 1.30.1 — 2026-10-18

- A SUMMARY NEVER FAILS A TAKE. The founder's first take through the new chain (job 51700497061f41e07cde9290, nine steps, 62 s on film) filmed to the end and died at "Camera off": the 1.29.0 timing summary read `manifest.camera`, a key that never existed (the glides live on `manifest.shots`), and the whole take was thrown away with "Filming did not finish". The summary now reads the shots and runs in its own try after filming; whatever it hits, the take is saved and delivered. 1.29.0's glide loop was tested in isolation, never on a full take; this is the lesson.

## 1.30.0 — 2026-10-18

- THE TAKE FITS ITS PLAN (founder: "it's no shame to run it via ffmpeg and make it 1.4 times faster… planned 30, took 46 — make it 33 or 34"). When the filmed story runs more than a few percent past the storyboard's clock (+10 % of air), trim speeds the whole take up by one factor, 1.5 at most, and the timebase carries it (`a = 1/speed`, `b = -record_from/speed`, `manifest.speed`): steps, cursor and shots all map through it, nothing drifts. "Fitting the take to its plan (1.37x)…" is said in the chat. A take within its plan is untouched.

## 1.29.0 — 2026-10-18

- THE GLIDE IS PACED BY THE CLOCK (founder, bite 1234: "planned 31 seconds, went out 46… the cursor is super duper slow"). The camera's own track showed four glides of 7.2 s, 3.6 s, 3.5 s and 4.8 s against a 1.25 s cap: the loop awaited a browser round trip on each of its ~60 sub-steps, so its pace was the protocol's latency. Now the recorded cursor advances by wall time at 60 Hz and the real mouse follows with one move in flight, skipping points it cannot keep up with. Faster by design too: 0.85 ms per design pixel, 420–900 ms.
- THE CAMERA OBEYS THE CLOCK. The hover dwell is 1.6 s (was 3.2 s); a click that opens another page waits for a still picture (2.5 s cap) instead of a networkidle that long-pollers never let end (6 s of dead air); the mid-take navigation gates are capped at 2.5–3 s. `clock.mjs` now costs a click as glide + press + the beat (+1 s when it opens a page) and a hover as glide + the beat, so the planner's total is the take's total.
- THE TAKE SAYS WHAT IT COST: `manifest.timing` (filmed seconds, per-step seconds, the glides' total) and one log line, so a slow take explains itself.

## 1.28.0 — 2026-10-18

- THE CAMERA'S VIEWPORT IS NEVER TOUCHED (founder, bite 1234: "extremely bad glitches" — grey quarter-size frames at 0.6 s, 8.3 s, 11.1 s, 16.1 s). The live thumbnail of 1.26.0 captured the page with a CDP clip at scale 0.25; Chromium emulated that scale for the capture and the video screencast recorded it. The thumbnail is now a full-frame capture at scale 1, shrunk outside the page by ffmpeg (no ffmpeg → no thumbnail, never a glitch).
- THE PICTURE IS STILL (founder: "wait till the page loads before you're actually recording"; the take opened on skeleton cards). Before the first frame and after every navigation (goto, a click or Enter that changed the URL) the camera waits until no skeleton, shimmer or busy element shows and two stills 350 ms apart are identical — up to 8 s for the opening, 5–6 s for a landing.
- GLITCH GUARD in trim: a frame the camera should never have produced (the bottom-right quadrant flat mid-grey) is replaced by the last good frame (freezeframes), counted in the log and in `manifest.glitch`; on the 2026-10-18 take: 53 frames in 5 windows, length unchanged. Skipped on an ffmpeg build without signalstats/freezeframes.

## 1.17.0 — 2026-10-15

- RETAKE (founder: "a button that sits inside the demo only if it was taken by an agentic recorder… the main motivation is that something happened differently in the visual… mimicking the same thing all over again"). A job with `retake_of` carries the previous storyboard and the person's note; the launcher hands both to the planner, which keeps the steps and the lines, probes, fixes only what moved, and films without a review.

## 1.16.0 — 2026-10-15

- THE APPROVED STORY (founder, bite 1228: "the storyteller is blabbing… this 52-second video could have been 25 to 30 seconds"). The manifest now carries `narration_approved: true`: the lines the person said Film it to are the demo's lines, verbatim. DemoBites no longer writes a filler into a silence ("Let's open it up and see how it is set up") or a longer line into a longer beat.
- THE CAMERA'S CLOCK. `scripts/clock.mjs` is the camera's own cost of a step (speech at 2.6 words/s + breath, cursor flight, startup slack, closing beat; the numbers of record.mjs). The storyboard's times and total now come from it, so 0:36 means 0:36; the built-in planner refuses a storyboard the camera would run past 45 s and is told to cut words or steps, never to pad.

## 1.15.0 — 2026-10-15

- EXPLORE (founder: "a very short exploration if the brief isn't enough… the customer needs nothing but identity"). Without the app's code the planner asks the listener to look around: `scripts/explore.mjs` walks the live app headless on the camera's profile from the start address, following the nav links, tabs and menus whose words match the brief's nouns, two hops deep (ten screens or 75 s at most), and returns every screen's address, title, headings, tabs and controls with screenshots of the best matches; each screen found is a line in the chat. Links, tabs and menu openers only; never a button that submits, creates, deletes or pays. Three explorations per storyboard at most.

## 1.14.1 — 2026-10-15

- The built-in agent's take is spawned asynchronously: the heartbeat kept firing while Claude Code filmed, but 1.14.0 blocked on the planner and the rail called the machine offline mid-recording (Identity and Code went grey while it filmed).

## 1.14.0 — 2026-10-15

- THE BUILT-IN AGENT (founder: "I don't want to say to the customer, you need to have Claude Code on your machine"). `npx demobite listen` no longer needs a coding agent: a demo asked for in the app is planned by DemoBites' own planner (`scripts/plan.mjs` ↔ `PUT <base>/api/recorder/agent`, on DemoBites' bill, the model picked in the app) and filmed by the camera scripts as before. The planner's tools all run on the machine: `harvest_words` (vocab.mjs), `screenshot` (new `peek.mjs`), `probe` (new `probe.mjs`, the headless dry run), `list_files` / `read_file` (only inside a git repository, never secrets, ten files of 12 KB at most, each logged in `<takeDir>/code-shared.log`; `DEMOBITES_NO_CODE=1` turns it off), `submit_storyboard`. The storyboard box, the sign-in window and the pipeline are unchanged.
- Claude Code is an option, not a requirement: `npx demobite listen --engine=claude` (or `DEMOBITES_ENGINE=claude`) plans with Claude Code on the person's own plan, and their code never passes through DemoBites. The rail shows "DemoBites agent <version>" or "Claude Code <version>" accordingly.
- Takes of the built-in agent live in `.recorder/takes/<jobId>/`.

## 1.13.1 — 2026-10-15

- Heartbeat while filming every 5 s (was 20 s): the app now calls a machine offline after 15 s of silence, so a dead terminal shows within seconds and a filming one never flickers.

## 1.13.0 — 2026-10-15

- The end of a take talks: `finishing` events ("Camera off. Saving the take…", "Trimming…", "Packing…", "Uploading the take to your workspace…") between the last filmed step and "delivered" — the founder waited 30 s on "step 7 of 7" with nothing said.
- Heartbeat while filming: the listener checks in every 20 s with `busy: true` (the app touches last_seen and assigns nothing), so the rail never shows the machine offline mid-take.

## 1.12.0 — 2026-10-15

- `scripts/look.mjs <url>` + job kind `look`: the moment the person gives an address in the app, the listener looks — reaches it headless in the recorder profile, reads the title, finds a sign-in wall or a bot check, checks the ledger — printing a phrase per step (shown live in the chat) and a `RESULT` the app turns into "open" / "behind a sign-in" / "in with your saved sign-in" / "blocked" / "unreachable".
- Job kind `signin`: the sign-in window ahead of any brief (`signin.mjs` under the job; `ready` when the session is saved).

## 1.11.0 — 2026-10-15

- The listener looks alive: a heartbeat line with a clock while it waits ("● Listening · 0:42 · waiting for a demo from the app"), cleared while a job prints — the founder read the quiet prompt as "stuck".
- "LEAVE THIS WINDOW OPEN" boxed after the banner: this window is the machine's side of every recording.
- The model that films comes with the job (`job.model`, the person's pick on the rail); `DEMOBITES_JOB_MODEL` / `sonnet` only when the job carries none.
- The app's listen line is now `npx -y demobite@latest …`: npm's "Ok to proceed?" no longer stops the person who already said yes by pasting it.

## 1.10.1 — 2026-10-15

- Check-in carries the agent's version and the person's own model/effort settings (`agent_version`, `model`, `effort`) and the model demos film on (`job_model`); the listener passes `--model` per job (default `sonnet`, `DEMOBITES_JOB_MODEL` to change) — the filming model is DemoBites' call, shown on the rail.

## 1.10.0 — 2026-10-15

- `npx demobite listen --connect <code>`: the line the Agentic Capture chat gives carries a one-time connect code the app already approved for the signed-in person; the machine connects without an approval page or a click (`login.mjs --connect` polls straight away). Without the flag, the device-link flow is unchanged.
- The listener's check-in carries `repo` (the git remote's owner/name of the folder it was started in) — the Code signal on the rail.

## Every release (major, minor or patch)

1. Bump `version` in `package.json` and commit.
2. `npm run release` (add `-- --dry-run` to rehearse). It publishes the version under each of the three names under a holding tag (`pending`), waits until each tarball is actually downloadable from the registry, moves `latest` to it, restores `package.json`, and reads the three versions back. (Why the holding tag: `latest` moving before the tarball has propagated gives a customer `npx demobite@latest` → "No matching version found" for a minute or two — the founder's test hit it on 2026-10-14.)
3. Tag: `git tag -a v<version> -m "<title>" && git push origin v<version>`.

A bare `npm publish` is refused (`prepublishOnly`): it would ship one name and leave the other two behind. If a release stops halfway (npm refuses to republish a version that already landed), bump the patch and run the release again so all three names end on the same number.

`agenticrecorder` (no hyphen) cannot be published by anyone: npm refuses names that differ only by punctuation from an existing package. Owning `agentic-recorder` protects it.

## Changelog

### 1.9.1

- `signin.mjs` looks before it waits: a page with no password field, no sign-in path and no bot check is open — "✓ No sign-in needed", the address remembered, the window closed, nothing asked (the first listening run waited four minutes on the public site). A wall keeps today's behaviour.

### 1.9.0

- **`npx demobite listen`** (founder 2026-10-14 night, "YES!!!!"): the web flow. The machine checks in to the app with the person's recorder key (`PUT /api/recorder/listen`), pulls the jobs the Create tab's Agentic Capture created for its owner, runs the person's own Claude Code headless with the recorder skill in LISTENING MODE, and posts every moment back — started, waiting for the sign-in, signed in, the storyboard box, filming step n of N, delivered, ready with the editor link. One verb, record, for the owner only; closing the terminal ends it. `--base <url>` for dev or a preview; `--name`.
- `scripts/listen-event.mjs` (the mailbox; a no-op outside listening), `storyboard.mjs await` (the box to the app, the answer back: film / change / cancelled), hooks in signin.mjs, record.mjs, stage-wait.mjs. The recorder skill's "Listening mode" section: never ask anything in the chat.

### 1.8.3

- The run ends on ONE line: "✓ Ready — open it: <the demo's editor>" — after `upload.mjs`, `status.mjs <takeDir>` waits for the demo to complete (the receipt law stands: no editor link before it is ready), then the link, and nothing after it. Findings about the recorder, the installer or DemoBites go to `.recorder/notes.md`, never to the person (founder 2026-10-14: "all this nonsense and all this explanation is not relevant").
- Launcher: Playwright's own ffmpeg is installed always (`playwright install ffmpeg`), Chrome present or not — the first take on a machine with Chrome failed without it.

### 1.8.2

- The record door (both trees) opens the sign-in window BEFORE loading the recorder skill: the first reply within seconds — the brief echoed, the three steps, the address from `.recorder/config.json` or one question, `signin.mjs --check`, the yes/no, the window. The recorder skill's Phase 1a is skipped when already done. (Founder's test 2026-10-14: 1 min 33 to the window, spent reading the 550-line skill and the repository first.)

### 1.8.1

- The three doors (setup, login, record — both skill trees) carry the "How you talk" voice: results, not work; the closing line is the one line the skill names, nothing before or after; never a list of what was installed, verified or registered (founder 2026-10-14: "Why does the user need to know that?"). The MCP step is silent. An install that fails with "No matching version found" is retried once after 60 s, silently.
- Release: publish under the holding tag `pending`, wait for the tarballs, then move `latest` — the transient "No matching version found" a customer could hit minutes after a release is gone.

### 1.8.0

- **How you talk** (founder 2026-10-14, after reading "the dry run passed: every control on the first row resolves"): a section at the top of the recorder skill that governs every line — say what happens next first; the sign-in window within seconds; one "⏳ Waiting for you —" line whenever we stop; one question with numbered answers; results, not work; plain words (a banned list); demo, never recording.
- **Phase 1a — the address and the sign-in, in the first reply.** The agent works out the address, `signin.mjs --check <url>` reads the ledger `.recorder/signins.json`; a known address asks nothing; a new one gets one yes/no and, on yes, the window at once — the research runs while the person signs in. A successful sign-in writes the ledger.
- **`scripts/storyboard.mjs`** prints the storyboard as one box (number, time, one line per step, the total) and, on request, every step's narration word for word. Phase 3 presents the box and ONE question: 1 film it · 2 change something · 3 show every word. The storyboard is never skipped (law kept).
- **record.mjs** prints `Filming ████░░ step n of N` for the person.
- Plugin manifests and the package at 1.8.0.

### 1.7.6

- `scripts/signin.mjs` — the ONE way the recorder opens the target app's sign-in window (Phase 2): the camera's own launch (real Chrome, the recorder profile, `--disable-blink-features=AutomationControlled`, no `--enable-automation`), the wait for the sign-in, the close. Measured on app.demobites.com: an improvised window has `navigator.webdriver=true` and Cloudflare Turnstile never passes; this script has it `false` and the check passes. Correction to 1.7.5's note: the founder's test failed in a sign-in window the agent improvised for the recorder's Phase 2, not through a browser tool; the 1.7.5 rule stays (it is right on its own), this is the actual fix. `--probe` loads a login page and reports the bot-check state without a human.

### 1.7.5

- The approval page opens in the person's own browser, by `login.mjs` itself — never through a browser tool, a Playwright or browser MCP, or any automation (the sign-in page's bot check fails there). Every skill, the npm recorder skill and the session-start hook say so. Found in the founder's ground-zero test: a project with the Playwright plugin enabled saw Claude open the link in the automated browser and Cloudflare refuse the sign-in.

### 1.7.4

- The connection is announced, never asked (founder 2026-10-14, refining the 2026-08-09 law): setup, login and the record door say "Opening the approval link in your browser…" and open it after a counted three seconds (`login.mjs` prints the countdown and opens the page on macOS, Windows and Linux) — the person asked for the setup, the login, or a demo, so the page is part of what they asked for. No second "Go". The session-start line says "set it up and connect it".
- "Installed." and nothing else: the installer's ✓ / ! lines are read by the agent, never recited ("Every check passed with no ! lines" reached a customer).
- README: choose "Install for you (user scope)".

### 1.7.3

- First-run flow (founder 2026-10-14). Claude Code: a session-start hook (`plugins/claude/hooks/`) opens every session without a connected recorder with one line — set it up, or just ask for a demo — and goes quiet once the project is connected. The record door installs the recorder by itself when it is missing ("Setting up the recorder first. This happens once per machine."), asks for the one "Go" before the approval link ("Before we record, connect this project to your DemoBites account…"), and then films the brief the person gave, without asking for it again. The setup skill no longer claims a request for a demo (one owner per sentence). Same bodies on the Codex / Cursor tree; the npm recorder skill and the launcher say the same sentence.

### 1.7.1

- The click is always seen close (founder, 2026-09-29). A click whose line is about where it leads (`frame: "wide"`) is still filmed close on the click; the landing after it is the wide shot. Before, the whole step went wide and the viewer saw a tiny cursor click a tiny item (bite 1117: all three clicks at 1.0x, now 3.00x, 3.00x and 2.11x).
- Every click holds its close shot until 1.1 s after the click. The export finishes a pull-out at the shot's end, so a shot ending 0.3 s after the click started pulling out before it (bite 1110's last click played at 1.12x, now 2.97x).
- SKILL.md framing: the rule for a click that leads somewhere.

### 1.7.0 (not yet published)

- Update Radar batches film in four steps (founder ruling 2026-09-26, "the fewest edits before Export and Go live"): List → Refactor + questions → One approval → Film in the background.
- `briefs.mjs refine <slug> <briefId>` posts a brief refined on the machine (`PUT /api/recorder/briefs/<briefId>/refine`); the Radar page shows it as "Refined on your machine". `list --slug` writes one draft per brief and gathers the drafts' open questions so the agent asks them once for the whole batch.
- `batch.mjs run <slug> [--concurrency N]` films every approved storyboard in a pool (2 on 8 cores or 16 GB or less, 3 above, never more than 4), each take on its own profile directory seeded from `.recorder/profile` (`RECORDER_PROFILE` in record/cleanup/vocab), delivers each take as it lands, keeps per-take logs under `.recorder/radar/<slug>/takes/<briefId>/`, and ends with the workflow page. `batch.mjs plan <slug>` shows the pool without filming.
- One approval for the batch replaces one storyboard approval per brief on a Radar run; the single-take path is unchanged.

### 1.5.0 (not yet published)

- Every take is delivered directly. After both uploads `upload.mjs` always calls the uploaded door (`PUT <base>/api/recorder/stage/<id>/uploaded`), plain prompt takes too, not only brief takes. No Approve click, no preview page.
- The person is sent to their Demos grid (`<base>/demos`), where the take's card shows it ingesting: `Delivered. Watch it come in: <base>/demos`.
- No recording minutes left: the server keeps the take (`403 { kept: true, waiting: "minutes", resetsAt }`) and the script prints `Kept. The take is waiting for recording minutes (back on <date>). Watch it here: <base>/demos`. `status.mjs` shows such a take as "waiting for recording minutes".
- `staged.json` adds `dashboardUrl`, `waiting`, `resetsAt` and `studioUrl`; `previewUrl` stays for older readers.
- README no longer presents the standalone recorder as a way to use the product without an account.

## The plugin rides with the package

`plugin.json`, `.claude-plugin/`, `.agents/plugins/`, `.cursor-plugin/` and the two skill trees (`plugins/claude/skills/*` for Claude Code, `skills/demobites-*` for Codex and Cursor — same bodies, the agents' own invocation spelling) are the plugin. Every release bumps their `version` to the package version (the release script does not do it yet — bump by hand with the package). The plugin is published the moment `main` moves: marketplaces are read from git, no store, no review (Cursor's public marketplace is the one exception: cursor.com/marketplace/publish).
