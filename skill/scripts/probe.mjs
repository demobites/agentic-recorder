#!/usr/bin/env node
// PROBE (the built-in agent, 2026-10-15): the headless dry run of a
// storyboard, the way the skill's Phase 4 asks for it. Every camera step is
// performed in order on the recorder profile without video; a step marked
// pointed is only hovered (an irreversible action is never pressed). Each
// selector is reported resolved or not, by the visible-instance rule of
// record.mjs (first visible match whose top clears minY). When one fails, the
// report lists the visible controls on that page so the planner can pick the
// real one, and the run stops there.
//
// THE EYES (founder 2026-12-01, "the heart and soul of what we're doing"): after EVERY step, not only a failure,
// the probe prints a `now on screen:` block — the open dialog first with its title and controls, then the page's
// controls (screen-read.mjs, the reader explore.mjs and vocab.mjs share) — so the planner learns what each click
// revealed instead of asking the person. A new action, `select` ({ action: "select", selector: <trigger>,
// option: "<text>" }), opens a dropdown and picks the option whose text matches (exact, startsWith, contains);
// the report names the options it saw. A `type` step whose selector does not resolve but whose `label` names a
// field is resolved from the field's <label>, and the selector it used is reported for the planner to copy.
//
// THE UNPRESSED SUBMIT (1.50.1, eval 2026-12-01: three dry runs of "Invite a teammate" had invited the address
// three times before the take began, and the fourth run found Send invite greyed out). A dry run is a rehearsal on
// the customer's live app: a click, a select or an Enter that SUBMITS is never pressed here. It is resolved,
// hovered, measured and reported as `pointed (a submit: the take presses it, the dry run never does)`. A step
// submits when the element is a button[type=submit] / input[type=submit] (or a button without a type inside a
// form, the DOM default); or it sits inside a form or a dialog and its accessible name — or the step's `label` /
// `on_screen` — starts with a committing verb (create, save, send, invite, add, delete, pay, …); or the planner
// marked it `required: "submit"`. The dry run cannot see the screen after it, so the steps that follow are tried
// with a short wait: a goto, a settle or a scroll runs as usual; a click, type, hover or select whose selector does
// not resolve is reported as `not reached (after the unpressed submit)` — NOT a failure. The camera (record.mjs)
// is untouched: the take presses submits for real, with the storyboard's cleanup. `pointed: true` keeps meaning
// "hover only" for any step.
//
// NEVER PRESSED, FULL STOP (1.50.3). 1.50.2 let the dry run PRESS a submit whose step carried `undo: [steps]` (or
// whose storyboard declared `cleanup[]`) and undo it afterwards. Three eval runs showed the undo seldom restores the
// app whole — a pending invite stayed, a checklist kept its progress, reports, alerts, views and schedules piled up
// across the three dry runs of ONE job, since the job's browser context persists between probes — and the planner
// then asked the person about the leftovers. On a customer's live product that is unacceptable. So: a submit is
// ALWAYS `pointed (a submit: the take presses it, the dry run never does)`. A step's `undo[]` and the storyboard's
// `cleanup[]` are NOT executed here; they are VALIDATED — each step's shape (a known action, its fields) and each
// selector's form (Playwright parses it; nothing is resolved, the thing does not exist yet) — and reported as
// `undo declared for step N: K steps (run by the take after the recording, never by the dry run)`; the take's
// cleanup.mjs runs the steps' undo[] (last step first) and then cleanup[] once the camera is off. A malformed undo
// step fails the probe, so the planner fixes it before the take.
//
// A PICK IS NOT A SUBMIT (1.50.4, eval 2026-12-01 on meridiantrends.com/settings: "the dry run never presses the
// time-zone pick, so Save changes stayed greyed" in one run, "my dry runs saved Time zone = Europe/London" in another).
// The submit rule never applies to a dropdown's or popover's TRIGGER — `role=combobox|listbox|menu|menuitem|option|
// switch|checkbox|radio|tab`, `aria-haspopup`, `aria-expanded`, `aria-controls`, a Radix `data-state` — nor to the
// option it opens, nor to a toggle: they change a FIELD, not the record, and are pressed in the dry run whatever the
// step carries (`undo[]` on a pick is for a form that writes on change; it no longer points the pick). The one
// exception stays: a MENU ITEM whose name is a committing verb (Delete, Send, Remove…) is pointed, as in 1.50.1. The
// DOM-default rule (a type-less `<button>` in a `<form>`) now needs the button's name to be a committing verb or the
// button to sit last in the form's footer/actions row — a type-less button that reads as the field's value (a date,
// a time zone, a plan) is a trigger, not a submit. And a committing name counts outside a <form> too: the settings
// page has no <form> at all, its fields and "Save changes" live in a section.card — a button whose name starts with
// a committing verb inside A CARD OF FIELDS (the nearest section/card/panel/fieldset that holds a field) is pointed,
// never pressed; 1.50.3 pressed it and saved the person's settings. After every `select` or `type`, the `now on
// screen` block opens with the form's submit and its state — `this form's submit: button "Save changes" (disabled —
// …)` / `(enabled, a submit: pointed in the dry run, pressed by the take)` — so a greyed Save reads as "the form
// waits for more", never as "the pick did not happen"; when the form has no Save button it says so —
// `(this form has no Save button; a change may apply at once)` — and the planner can give the pick an `undo` that
// picks the old value back. The select line also says what the trigger reads now (`now reads "Europe/London"`).
//
// THE SCROLL LAW (founder's take of 2026-10-18 jumped instead of scrolling):
// every target reports its geometry back, the element's top and bottom in the
// viewport at the moment of the probe and the viewport's height, so the
// planner (plan.mjs) knows which targets sit below the fold and puts a scroll
// step before each of them. The last line of stdout is machine-readable:
//   RESULT { passed, viewport, steps: [{ step, action, selector, top, bottom, viewport, url, submit? }], unpressed: [step…], undoDeclared: [step…], cleanup: K }
//
//   node scripts/probe.mjs <storyboard.json>
import fs from "node:fs";
import path from "node:path";
import { screenLines, openOptions, matchOption, selectorByLabel } from "./screen-read.mjs";

const file = process.argv[2];
if (!file) { console.error("Usage: node scripts/probe.mjs <storyboard.json>"); process.exit(2); }
const sb = JSON.parse(fs.readFileSync(file, "utf8"));
const steps = Array.isArray(sb.steps) ? sb.steps : [];
const { chromium } = await import("playwright");
const profileDir = process.env.RECORDER_PROFILE || path.resolve(process.cwd(), ".recorder", "profile");
const launchOpts = {
  headless: true,
  viewport: { width: 1920, height: 1080 },
  args: ["--force-color-profile=srgb", "--disable-blink-features=AutomationControlled"],
  ignoreDefaultArgs: ["--enable-automation"],
};
let ctx;
try { ctx = await chromium.launchPersistentContext(profileDir, { ...launchOpts, channel: "chrome" }); }
catch { ctx = await chromium.launchPersistentContext(profileDir, launchOpts); }
const page = ctx.pages()[0] ?? (await ctx.newPage());
if (sb.hideCss) await page.addInitScript((css) => { document.addEventListener("DOMContentLoaded", () => { const s = document.createElement("style"); s.textContent = css; document.head.appendChild(s); }); }, sb.hideCss);
const ms = (v, d) => (typeof v !== "number" ? d : v < 60 ? v * 1000 : v);
const lines = [];
const out = (t) => { lines.push(t); console.log(t); };
let failed = false;
const VIEWPORT = launchOpts.viewport.height;
const FOLD_MARGIN = 120;
const geometry = [];

// THE MODAL FIRST (1.50.2): while a dialog is open, a match inside it beats one behind its backdrop — the planner's
// `button:has-text("Trend")` of 2026-12-01 resolved to a button under the dialog and the click timed out on the backdrop.
const MODAL = "[role=dialog], [role=alertdialog], dialog[open], [aria-modal=true]";
const visible = async (selector, minY, timeout = 8000) => {
  const loc = page.locator(selector);
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const n = await loc.count().catch(() => 0);
    const modalOpen = n ? await page.locator(MODAL).filter({ visible: true }).count().then((c) => c > 0).catch(() => false) : false;
    let outside = null;
    for (let i = 0; i < Math.min(n, 12); i++) {
      const el = loc.nth(i);
      const box = await el.boundingBox().catch(() => null);
      if (!(box && box.width > 0 && box.height > 0 && box.y >= (minY || 0))) continue;
      if (modalOpen && !(await el.evaluate((node, m) => !!node.closest(m), MODAL).catch(() => false))) { outside = outside || { el, box }; continue; }
      return { el, box };
    }
    if (outside) return outside; // nothing inside the dialog matched: the page's own match, as before
    await page.waitForTimeout(250);
  }
  return null;
};
/** Where the target sat when the probe reached it: top and bottom in the viewport, and the viewport's height. */
const place = (n, s, box) => {
  const top = Math.round(box.y), bottom = Math.round(box.y + box.height);
  const g = { step: n, action: s.action, selector: s.selector, top, bottom, viewport: VIEWPORT, url: page.url() };
  geometry.push(g);
  const where = bottom > VIEWPORT - FOLD_MARGIN ? " — BELOW THE FOLD: a scroll step goes before it" : top < 0 ? " — ABOVE THE VIEWPORT: a scroll step goes before it" : "";
  return ` (top ${top}, bottom ${bottom} of ${VIEWPORT})${where}`;
};
/** What is on screen now: the open overlay first, then the page (30 items at most). */
const nowOnScreen = async (heading = "now on screen", lead = "") => {
  try { const ls = await screenLines(page, 30); const first = lead ? `\n    ${lead}` : ""; out(`  ${heading}:${first}${ls.length ? `\n${ls.map((l) => `  ${l}`).join("\n")}` : lead ? "" : " (no controls)"}`); } catch { /* page gone */ }
};
const opts = (xs) => (xs.length ? xs.join(" · ") : "(none)");

// ── The unpressed submit ──────────────────────────────────────────────────
const SUBMIT_NAME = /^(create|save|send|invite|add|submit|confirm|apply|publish|post|schedule|delete|remove|pay|export|upload|import|generate|start|finish|done|ok)\b/i;
const SUBMIT_NOTE = "pointed (a submit: the take presses it, the dry run never does)";
/** A step that declares its undo says it commits: pointed, whatever the element looks like (1.50.3) — unless the
 *  element is a trigger, an option or a toggle (1.50.4): a pick's undo is for a form that writes on change. */
const hasUndo = (s) => Array.isArray(s.undo) && s.undo.length > 0;
/** The step's own words say it commits: `label` or `on_screen` starts with a committing verb (after "click"/"press"). */
const saysSubmit = (s) => [s.label, s.on_screen].find((t) => typeof t === "string" && SUBMIT_NAME.test(t.trim().replace(/^(click|press|hit|tap|then|the)\s+/i, "")));
/** The dialogs the submit rule knows. */
const DIALOG_SCOPE = 'dialog, [role=dialog], [role=alertdialog], [aria-modal="true"]';
/** A card of fields (1.50.4): the nearest ancestor that reads as a form without being one, holding at least one field. */
const CARD_SCOPE = "form, fieldset, section, article, [class*=card], [class*=panel], [class*=form], [class*=settings], [class*=drawer], [class*=sheet], [class*=modal]";
const FIELDS = "input:not([type=hidden]):not([type=button]):not([type=submit]):not([type=reset]), textarea, select, [role=combobox], [role=textbox], [role=switch], [role=checkbox], [role=radio], [contenteditable=true]";
const ROW_SCOPE = "footer, [class*=action], [class*=footer], [class*=button]";
/** In a card of fields (no form, no dialog) only these verbs commit from anywhere; the others only from the footer/actions row. */
const DESTRUCTIVE = /^(delete|remove|revoke|pay|send|publish)\b/i;
/** What the element is, for the submit rule: a trigger/option/toggle (never a submit, 1.50.4), a submit control, its
 *  scope (a form, a dialog, a card of fields), a committing menu item, its accessible name, its role. */
const submitFacts = (el) => el.evaluate((node, { dialogs, cards, fields, rows, verbs, destroy }) => {
  const VERB = new RegExp(verbs, "i"), DESTROY = new RegExp(destroy, "i");
  const clean = (t) => (t || "").replace(/\s+/g, " ").trim();
  const tag = node.tagName.toLowerCase();
  const type = (node.getAttribute("type") || "").toLowerCase();
  const role = (node.getAttribute("role") || "").toLowerCase();
  const byId = (ids) => (ids || "").split(/\s+/).map((id) => document.getElementById(id)).filter(Boolean).map((e) => clean(e.innerText || e.textContent)).join(" ");
  const field = tag === "input" || tag === "textarea";
  const nameOf = (n) => clean(n.getAttribute("aria-label")) || byId(n.getAttribute("aria-labelledby"))
    || (n === node && field ? clean(n.closest("label")?.innerText) || clean(n.getAttribute("placeholder")) || clean(n.getAttribute("name")) : clean(n.innerText) || clean(n.value))
    || clean(n.getAttribute("title"));
  const name = nameOf(node);
  // 1.50.4: a dropdown's or popover's trigger, the option it opens, a toggle, a tab — it changes a field, never the record
  const trigger = /^(combobox|listbox|menu|menuitem|menuitemradio|menuitemcheckbox|option|switch|checkbox|radio|tab)$/.test(role)
    || !!node.closest("[role=listbox], [role=menu], [role=tablist], [role=radiogroup]")
    || node.hasAttribute("aria-haspopup") || node.hasAttribute("aria-expanded") || node.hasAttribute("aria-controls") || node.hasAttribute("data-state")
    || tag === "select" || (tag === "input" && /^(checkbox|radio|range|date|time|datetime-local|month|week|color|file)$/.test(type));
  const committingItem = /^menuitem/.test(role) && VERB.test(name);
  const form = node.closest("form");
  const dialog = node.closest(dialogs);
  // the DOM default needs a committing name, or the last seat in the form's footer/actions row (1.50.4)
  const vis = (b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const row = node.closest(rows);
  const lastInRow = !!row && [...row.querySelectorAll("button, input[type=submit], input[type=button]")].filter(vis).at(-1) === node;
  const domDefault = tag === "button" && !type && !!form && (VERB.test(name) || lastInRow);
  const control = (tag === "button" && type === "submit") || (tag === "input" && (type === "submit" || type === "image")) || domDefault;
  let card = null;
  if (!form && !dialog) for (let p = node.parentElement; p && p !== document.body; p = p.parentElement) { if (p.matches(cards) && p.querySelector(fields)) { card = p; break; } }
  const scopeKind = form ? "a form" : dialog ? "a dialog" : card ? "a card of fields" : "";
  // In a card (the settings page has no <form>), a committing name counts from the footer/actions row — never from
  // the card's head, where "Invite" or "New …" opens a dialog — or when the verb is destructive (Remove member in a row).
  const inHead = !!node.closest("header, thead, [class*=head], [class*=title]");
  const cardCommits = !!card && (DESTROY.test(name) || (!!row && !inHead));
  const search = !!(form && (form.getAttribute("role") === "search" || tag === "input" && type === "search"));
  return { trigger, committingItem, control, inForm: !!form, inScope: !!scopeKind, scopeKind, cardCommits, search, role, name: name.slice(0, 80) };
}, { dialogs: DIALOG_SCOPE, cards: CARD_SCOPE, fields: FIELDS, rows: ROW_SCOPE, verbs: SUBMIT_NAME.source, destroy: DESTRUCTIVE.source }).catch(() => null);
/** Why pressing this element would submit, or "" when the dry run may press it. */
const submitReason = async (el, s) => {
  if (s.required === "submit") return 'marked required: "submit"';
  const f = await submitFacts(el);
  // 1.50.4: a trigger, an option or a toggle changes a field, not the record — pressed, undo[] or not; a committing menu item stays pointed
  if (f?.trigger) return f.committingItem ? `a committing menu item "${f.name}"` : "";
  if (f?.control) return `a submit button${f.name ? ` "${f.name}"` : ""}`;
  const commits = f?.inScope && (f.scopeKind !== "a card of fields" || f.cardCommits); // a card's head opener (Invite, New …) is pressed
  if (commits && SUBMIT_NAME.test(f.name)) return `"${f.name}" inside ${f.scopeKind}`;
  const said = commits && saysSubmit(s);
  if (said) return `the step says "${said.trim().slice(0, 60)}" inside ${f.scopeKind}`;
  return hasUndo(s) ? "the step declares undo[]" : "";
};
/** Why Enter in this field would submit (the form's implicit submission), or "". A search field is not a submit. */
const enterReason = async (el, s) => {
  if (s.required === "submit") return 'marked required: "submit"';
  const f = await submitFacts(el);
  if (f && !f.search && f.inForm) return `Enter submits the form${f.name ? ` ("${f.name}")` : ""}`;
  const said = f && !f.search && f.inScope && saysSubmit(s);
  if (said) return `the step says "${said.trim().slice(0, 60)}" inside ${f.scopeKind}`;
  return hasUndo(s) ? "the step declares undo[]" : "";
};

// ── What a pick does to the form (1.50.4) ─────────────────────────────────────────────────────────────────
/** The form around a field and its submit button: type=submit first, else a committing-verb button (last in the
 *  footer/actions row first), else a type-less button last in a <form>'s row. { scope, name, disabled } or { scope: "" }. */
const formSubmitOf = (el) => el.evaluate((node, { dialogs, cards, fields, rows, verbs }) => {
  const VERB = new RegExp(verbs, "i");
  const clean = (t) => (t || "").replace(/\s+/g, " ").trim();
  const byId = (ids) => (ids || "").split(/\s+/).map((id) => document.getElementById(id)).filter(Boolean).map((e) => clean(e.innerText || e.textContent)).join(" ");
  const nameOf = (b) => clean(b.getAttribute("aria-label")) || byId(b.getAttribute("aria-labelledby")) || clean(b.innerText) || clean(b.value) || clean(b.getAttribute("title"));
  const vis = (b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const inRow = (b) => !!b.closest(rows);
  const isTrigger = (b) => b === node || b.getAttribute("role") === "combobox" || b.hasAttribute("aria-haspopup") || b.hasAttribute("aria-expanded");
  /** The submit candidate inside `scope`, or null. */
  const findPick = (scope, kind) => {
    const btns = [...scope.querySelectorAll("button, input[type=submit], input[type=image]")].filter((b) => vis(b) && !isTrigger(b));
    const typed = btns.filter((b) => (b.getAttribute("type") || "").toLowerCase() === "submit" || (b.tagName === "INPUT" && b.type === "image"));
    const verbs_ = btns.filter((b) => VERB.test(nameOf(b)) && !/^(add|remove)\b/i.test(nameOf(b)));
    const rowless = kind === "a form" ? btns.filter((b) => b.tagName === "BUTTON" && !b.getAttribute("type") && inRow(b)) : [];
    return typed.at(-1) || verbs_.filter(inRow).at(-1) || (kind === "a card of fields" ? null : verbs_.at(-1)) || rowless.at(-1) || null;
  };
  let scope = node.closest("form") || node.closest(dialogs), kind = "", pick = null;
  if (scope) { kind = scope.tagName.toLowerCase() === "form" ? "a form" : "a dialog"; pick = findPick(scope, kind); }
  else {
    // a card of fields: the walk goes on past a field's own wrapper (div.settings-field) until a card holds a submit
    kind = "a card of fields";
    for (let p = node.parentElement; p && p !== document.body; p = p.parentElement) {
      if (!(p.matches(cards) && p.querySelector(fields))) continue;
      scope = p; pick = findPick(p, kind); if (pick) break;
    }
  }
  if (!scope) return { scope: "" };
  if (!pick) return { scope: kind, name: "" };
  const disabled = pick.disabled || pick.getAttribute("aria-disabled") === "true";
  return { scope: kind, name: nameOf(pick).slice(0, 60), disabled };
}, { dialogs: DIALOG_SCOPE, cards: CARD_SCOPE, fields: FIELDS, rows: ROW_SCOPE, verbs: SUBMIT_NAME.source }).catch(() => null);
/** The lead line of `now on screen` after a pick or a typed value. `changed === false`: the pick kept the current value. */
const formSubmitLine = async (el, changed = true) => {
  const f = await formSubmitOf(el);
  if (!f) return "";
  if (!f.scope) return "(no form around this field; a change may apply at once)";
  if (!f.name) return `(this form has no Save button; a change may apply at once)`;
  if (f.disabled) return `this form's submit: button "${f.name}" (disabled${changed === false ? " — the current value was picked again, nothing changed" : " — the form waits for more before it enables; the pick itself went through"})`;
  return `this form's submit: button "${f.name}" (enabled, a submit: pointed in the dry run, pressed by the take)`;
};
/** What a trigger or a field reads now. */
const valueOf = (el) => el.evaluate((n) => ((n.tagName === "SELECT" ? n.options[n.selectedIndex]?.textContent : n.tagName === "INPUT" || n.tagName === "TEXTAREA" ? n.value : n.getAttribute("aria-valuetext") || n.innerText) || "").replace(/\s+/g, " ").trim().slice(0, 60)).catch(() => "");
/** The field an option belongs to (its list is often portaled to <body>): the control whose aria-controls names the
 *  option's list, else the combobox or opener that is expanded now; null when there is none. */
const triggerOf = async (optionEl) => {
  const h = await optionEl.evaluateHandle((node) => {
    const list = node.closest("[role=listbox], [role=menu]");
    const vis = (b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const byId = list?.id ? document.querySelector(`[aria-controls="${list.id.replace(/"/g, '\\"')}"]`) : null;
    return byId || [...document.querySelectorAll('[aria-expanded="true"]')].filter(vis).at(-1) || null;
  }).catch(() => null);
  if (!h) return null;
  const el = h.asElement();
  if (!el) { await h.dispose().catch(() => {}); return null; }
  return el;
};
let unpressed = null; // { step, selector } of the last submit the dry run left alone; cleared by a goto
const unpressedSteps = [];
const leaveUnpressed = (n, selector) => { unpressed = { step: n, selector }; unpressedSteps.push(n); const g = geometry.at(-1); if (g && g.step === n) g.submit = true; };
const notReached = (n, s) => out(`step ${n} ${s.action} ${JSON.stringify(s.selector)}: not reached (after the unpressed submit at step ${unpressed.step}) — the dry run never sees the screen behind ${JSON.stringify(unpressed.selector)}; the take will`);

// ── The undo is declared, never run (1.50.3) ─────────────────────────────────────────────────────────────
// A submit's `undo[]` and the storyboard's `cleanup[]` are validated for shape and reported; cleanup.mjs runs them
// after the take. Nothing here touches the app.
const UNDO_ACTIONS = /^(goto|click|hover|type|select|press|expect|absent|wait|settle|scroll)$/;
const NEEDS_SELECTOR = /^(click|hover|type|select|expect|absent)$/;
const undoDeclared = []; // steps whose undo[] was declared
/** Playwright parses the selector (an unknown engine or an unbalanced token throws); nothing is resolved or waited for. */
const wellFormed = async (sel) => { try { await page.locator(sel).count(); return ""; } catch (e) { return String(e.message).split("\n")[0].slice(0, 120); } };
/** Why this undo/cleanup step is malformed, or "". */
const stepProblem = async (st) => {
  if (!st || typeof st !== "object") return "not an object";
  if (!UNDO_ACTIONS.test(st.action || "")) return `unknown action ${JSON.stringify(st.action)}`;
  if (st.action === "goto" && !/^[a-z][a-z0-9+.-]*:\/\//i.test(st.url || "")) return "goto needs an absolute url";
  if (NEEDS_SELECTOR.test(st.action)) {
    if (typeof st.selector !== "string" || !st.selector.trim()) return `${st.action} needs a selector`;
    const bad = await wellFormed(st.selector);
    if (bad) return `selector ${JSON.stringify(st.selector)} is not a Playwright selector — ${bad}`;
  }
  if (st.action === "select" && (typeof st.option !== "string" || !st.option.trim())) return "select needs an option";
  if (st.action === "type" && typeof st.text !== "string") return "type needs a text";
  return "";
};
/** Validates a list of undo/cleanup steps; prints the declared line; a malformed step fails the probe. */
const declare = async (list, what, who) => {
  const problems = [];
  for (const [i, st] of list.entries()) { const why = await stepProblem(st); if (why) problems.push(`${who}${i + 1}: ${why}`); }
  out(`${what}: ${list.length} step${list.length === 1 ? "" : "s"} (run by the take after the recording, never by the dry run)${problems.length ? `\n  MALFORMED — ${problems.join("; ")} — fix ${problems.length === 1 ? "it" : "them"} and probe again` : ""}`);
  if (problems.length) failed = true;
};
const declareUndo = async (n, s) => { if (Array.isArray(s.undo) && s.undo.length) { undoDeclared.push(n); await declare(s.undo, `undo declared for step ${n}`, `undo ${n}.`); } };
const declareCleanup = async () => {
  const cleanup = Array.isArray(sb.cleanup) ? sb.cleanup : [];
  if (cleanup.length) await declare(cleanup, "cleanup[] declared", "cleanup ");
  const checks = Array.isArray(sb.checks?.after) ? sb.checks.after : [];
  if (checks.length) await declare(checks, "checks.after declared", "check ");
  return cleanup.length;
};

const started = Date.now();
for (const [i, s] of steps.entries()) {
  if (Date.now() - started > 150000) { out(`step ${i + 1}: not reached (the probe ran out of time)`); failed = true; break; }
  const n = i + 1;
  try {
    if (s.action === "goto") {
      await page.goto(s.url, { waitUntil: "networkidle", timeout: 45000 }).catch(() => page.goto(s.url, { waitUntil: "load", timeout: 45000 }));
      await page.waitForTimeout(1500);
      unpressed = null; // a fresh page: the dry run sees again
      out(`step ${n} goto ${s.url}: ok — "${(await page.title().catch(() => "")).slice(0, 80)}" at ${page.url()}`);
      await nowOnScreen();
    } else if (s.action === "settle") {
      await page.waitForTimeout(Math.min(ms(s.ms, 1200), 4000));
      out(`step ${n} settle: ok`);
    } else if (s.action === "scroll") {
      await page.mouse.wheel(0, s.dy || 0);
      await page.waitForTimeout(600);
      out(`step ${n} scroll ${s.dy}: ok`);
      await nowOnScreen();
    } else if (s.action === "click" || s.action === "hover" || s.action === "expect" || s.action === "type" || s.action === "select") {
      // Behind an unpressed submit the screen is the one before it: a short wait, and a miss is no failure.
      let hit = await visible(s.selector, s.minY, unpressed ? 2500 : 8000);
      let used = s.selector;
      // A field named only by its <label>: resolve the type step from the label's words (the Threshold input of
      // 2026-12-01 had no id, name, placeholder or aria-label).
      if (!hit && s.action === "type" && typeof s.label === "string" && s.label.trim()) {
        const alt = await selectorByLabel(page, s.label.trim());
        if (alt) { const h2 = await visible(alt, s.minY, 2000); if (h2) { hit = h2; used = alt; } }
      }
      const el = hit?.el ?? null;
      const geo = hit ? place(n, { ...s, selector: used }, hit.box) : "";
      if (!el) {
        if (unpressed) { notReached(n, s); continue; }
        out(`step ${n} ${s.action} ${JSON.stringify(s.selector)}: NOT FOUND on ${page.url()}`);
        await nowOnScreen("visible controls here");
        failed = true;
        if (s.required === false) continue;
        break;
      }
      const resolvedBy = used !== s.selector ? ` — resolved by its label as ${JSON.stringify(used)}: copy that selector into the step` : "";
      const submit = s.action === "click" && s.pointed !== true ? await submitReason(el, s) : "";
      if (submit) {
        // THE UNPRESSED SUBMIT: hovered and measured, never pressed; the screen behind it is the take's to see.
        await el.hover().catch(() => {});
        await page.waitForTimeout(400);
        leaveUnpressed(n, s.selector);
        out(`step ${n} click ${JSON.stringify(s.selector)}: ${SUBMIT_NOTE}${geo} — ${submit}; the screen after it is not seen in a dry run`);
        await declareUndo(n, s);
      } else if (s.action === "click" && s.pointed !== true) {
        // A pick by click (an option in an open list, a toggle, a radio): the field it belongs to is the open trigger
        // (a portaled list sits outside the form) or the element itself; the form's submit is reported after it (1.50.4).
        const f = await submitFacts(el);
        const picks = !!f && (/^(option|menuitemradio|menuitemcheckbox|switch|checkbox|radio)$/.test(f.role) || !!(await el.evaluate((n) => n.closest("[role=listbox], [role=menu]") || (n.tagName === "INPUT" && /^(checkbox|radio)$/.test(n.type))).catch(() => false)));
        const anchor = picks ? (await triggerOf(el)) || el : null;
        await el.hover().catch(() => {});
        await el.click({ timeout: 8000 });
        await page.waitForTimeout(Math.min(ms(s.after, 1500), 4000));
        if (s.waitLoad) await page.waitForLoadState("load").catch(() => {});
        let revealed = "";
        if (typeof s.reveals === "string" && s.reveals) revealed = (await visible(s.reveals, 0)) ? `, reveals ${JSON.stringify(s.reveals)} seen` : `, reveals ${JSON.stringify(s.reveals)} NOT SEEN`;
        out(`step ${n} click ${JSON.stringify(s.selector)}: ok${geo}${revealed} — now at ${page.url()}`);
        await declareUndo(n, s); // a pick's undo (a form that writes on change): declared for the take, never run here
        await nowOnScreen("now on screen", anchor ? await formSubmitLine(anchor) : "");
      } else if (s.action === "select") {
        // The trigger, then the option: the resolution record.mjs shares (screen-read.mjs).
        const before = await valueOf(el);
        await el.hover().catch(() => {});
        await el.click({ timeout: 8000 });
        const list = await openOptions(page, el, 2000);
        if (!list.kind) {
          out(`step ${n} select ${JSON.stringify(s.selector)} → ${JSON.stringify(s.option)}: NO LIST OPENED${geo} — the click opened no [role=listbox], [role=menu] or <select>`);
          await nowOnScreen();
          failed = true;
          break;
        }
        const k = matchOption(list.options, s.option);
        if (k < 0) {
          out(`step ${n} select ${JSON.stringify(s.selector)} → ${JSON.stringify(s.option)}: NO OPTION MATCHES${geo} — options: ${opts(list.options)}`);
          await page.keyboard.press("Escape").catch(() => {});
          failed = true;
          break;
        }
        // A menu item that commits (Delete, Send, Remove…) or an option the planner marked `required: "submit"` is
        // pointed at, never pressed: a listbox or a native select only chooses a value and is pressed as usual — with or
        // without undo[] (1.50.4: a pick's undo is for a form that writes on change; it does not make the pick a submit).
        const menuItem = list.kind === "list" && SUBMIT_NAME.test(list.options[k]) ? await list.items[k].evaluate((node) => !!node.closest("[role=menu], [role=menuitem]")).catch(() => false) : false;
        if (s.required === "submit" || menuItem) {
          if (list.kind !== "native") await list.items[k].hover().catch(() => {});
          await page.waitForTimeout(400);
          await page.keyboard.press("Escape").catch(() => {});
          leaveUnpressed(n, s.selector);
          out(`step ${n} select ${JSON.stringify(s.selector)} → ${JSON.stringify(list.options[k])}: ${SUBMIT_NOTE}${geo} — options: ${opts(list.options)}; the screen after it is not seen in a dry run`);
          await declareUndo(n, s);
          continue;
        }
        if (list.kind === "native") { await el.selectOption({ label: list.options[k] }).catch(() => el.selectOption({ index: k })); await page.keyboard.press("Escape").catch(() => {}); }
        else await list.items[k].click({ timeout: 8000 });
        await page.waitForTimeout(Math.min(ms(s.after, 1200), 4000));
        const after = await valueOf(el);
        const changed = !!after && after !== before;
        const reads = after ? (changed ? ` — now reads ${JSON.stringify(after)}` : ` — still reads ${JSON.stringify(after)}`) : "";
        out(`step ${n} select ${JSON.stringify(s.selector)} → ${JSON.stringify(list.options[k])}: ok${geo}${reads} — options: ${opts(list.options)}`);
        await declareUndo(n, s);
        await nowOnScreen("now on screen", await formSubmitLine(el, after ? changed : true));
      } else if (s.action === "type") {
        if (s.clear) await el.fill("");
        await el.click({ timeout: 8000 }).catch(() => {});
        await el.type(String(s.text), { delay: 10 });
        // Enter in a form's field is the form's submit: typed, Enter left to the take.
        const enter = s.enter ? await enterReason(el, s) : "";
        if (enter) {
          leaveUnpressed(n, s.selector);
          out(`step ${n} type into ${JSON.stringify(s.selector)}: typed, Enter ${SUBMIT_NOTE}${geo}${resolvedBy} — ${enter}; the screen after it is not seen in a dry run`);
          await declareUndo(n, s);
          continue;
        }
        if (s.enter) { await page.keyboard.press("Enter"); await page.waitForTimeout(Math.min(ms(s.after, 1500), 4000)); }
        out(`step ${n} type into ${JSON.stringify(s.selector)}: ok${geo}${resolvedBy} — now at ${page.url()}`);
        await nowOnScreen("now on screen", s.enter ? "" : await formSubmitLine(el));
      } else {
        await el.hover().catch(() => {});
        await page.waitForTimeout(400);
        out(`step ${n} ${s.action === "click" ? "pointed at" : s.action} ${JSON.stringify(s.selector)}: ok${geo}`);
        if (s.action === "hover") await nowOnScreen();
      }
    } else {
      out(`step ${n}: unknown action ${JSON.stringify(s.action)}`);
      failed = true;
      break;
    }
  } catch (e) {
    out(`step ${n} ${s.action} ${JSON.stringify(s.selector ?? s.url ?? "")}: FAILED — ${String(e.message).split("\n")[0].slice(0, 160)}`);
    await nowOnScreen("visible controls here");
    failed = true;
    break;
  }
}
const cleanupCount = await declareCleanup();
const left = unpressedSteps.length ? ` ${unpressedSteps.length} submit${unpressedSteps.length === 1 ? "" : "s"} left unpressed (step ${unpressedSteps.join(", ")}): the take presses ${unpressedSteps.length === 1 ? "it" : "them"}.` : "";
out(failed ? `PROBE FAILED: fix the steps above and probe again.` : `PROBE PASSED: ${steps.length} steps resolved.${left}`);
console.log("RESULT " + JSON.stringify({ passed: !failed, viewport: VIEWPORT, steps: geometry, unpressed: unpressedSteps, undoDeclared, cleanup: cleanupCount }));
await ctx.close();
process.exit(failed ? 1 : 0);
