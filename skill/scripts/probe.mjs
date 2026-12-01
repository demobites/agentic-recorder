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
// THE SCREEN BEHIND A SUBMIT (1.50.2, eval 2026-12-01: "After Create report, does the app open the new report by
// itself, or return to the list?", "I couldn't see what Save view opens"). A submit IS pressed in the dry run when
// the storyboard says how to undo what it makes: the step carries `undo: [steps]` (the same step shapes — goto,
// click, select, type, press, expect, absent, wait) or the storyboard declares `cleanup[]` (cleanup.mjs's shape, run
// once for every submit without an undo of its own). After the LAST step the probe performs the undo steps, each
// reported, so the app is left as it was; a submit with no undo stays pointed as in 1.50.1. `now on screen` after
// a pressed submit shows the landing — the new report page, the list with the new row — which is what the planner
// asked for. When an undo step fails the probe says so loudly (`UNDO FAILED at step N … the app may hold what step
// N made`) and still ends PASSED or FAILED on the main steps; the RESULT line carries `pressed` and `undo`.
//
// THE SCROLL LAW (founder's take of 2026-10-18 jumped instead of scrolling):
// every target reports its geometry back, the element's top and bottom in the
// viewport at the moment of the probe and the viewport's height, so the
// planner (plan.mjs) knows which targets sit below the fold and puts a scroll
// step before each of them. The last line of stdout is machine-readable:
//   RESULT { passed, viewport, steps: [{ step, action, selector, top, bottom, viewport, url, submit?, pressed? }], unpressed: [step…], pressed: [step…], undo: "ok" | "failed" | "none" }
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
const nowOnScreen = async (heading = "now on screen") => {
  try { const ls = await screenLines(page, 30); out(`  ${heading}:${ls.length ? `\n${ls.map((l) => `  ${l}`).join("\n")}` : " (no controls)"}`); } catch { /* page gone */ }
};
const opts = (xs) => (xs.length ? xs.join(" · ") : "(none)");

// ── The unpressed submit ──────────────────────────────────────────────────
const SUBMIT_NAME = /^(create|save|send|invite|add|submit|confirm|apply|publish|post|schedule|delete|remove|pay|export|upload|import|generate|start|finish|done|ok)\b/i;
const SUBMIT_SCOPE = 'form, dialog, [role=dialog], [role=alertdialog], [aria-modal="true"]';
const SUBMIT_NOTE = "pointed (a submit with no undo: the take presses it, the dry run never does — give the step undo: [steps] or the storyboard cleanup[] and the dry run presses it, looks, and undoes it)";
/** The step's own words say it commits: `label` or `on_screen` starts with a committing verb (after "click"/"press"). */
const saysSubmit = (s) => [s.label, s.on_screen].find((t) => typeof t === "string" && SUBMIT_NAME.test(t.trim().replace(/^(click|press|hit|tap|then|the)\s+/i, "")));
/** What the element is, for the submit rule: a submit control, inside a form / a dialog, its accessible name. */
const submitFacts = (el) => el.evaluate((node, scope) => {
  const clean = (t) => (t || "").replace(/\s+/g, " ").trim();
  const tag = node.tagName.toLowerCase();
  const type = (node.getAttribute("type") || "").toLowerCase();
  const control = (tag === "button" && (type === "submit" || (!type && !!node.form))) || (tag === "input" && (type === "submit" || type === "image"));
  const byId = (ids) => (ids || "").split(/\s+/).map((id) => document.getElementById(id)).filter(Boolean).map((e) => clean(e.innerText || e.textContent)).join(" ");
  const field = tag === "input" || tag === "textarea";
  const name = clean(node.getAttribute("aria-label")) || byId(node.getAttribute("aria-labelledby"))
    || (field ? clean(node.closest("label")?.innerText) || clean(node.getAttribute("placeholder")) || clean(node.getAttribute("name")) : clean(node.innerText) || clean(node.value))
    || clean(node.getAttribute("title"));
  const form = node.closest("form");
  const search = !!(form && (form.getAttribute("role") === "search" || tag === "input" && type === "search"));
  return { control, inForm: !!form, inScope: !!node.closest(scope), search, name: name.slice(0, 80) };
}, SUBMIT_SCOPE).catch(() => null);
/** Why pressing this element would submit, or "" when the dry run may press it. */
const submitReason = async (el, s) => {
  if (s.required === "submit") return 'marked required: "submit"';
  const f = await submitFacts(el);
  if (!f) return "";
  if (f.control) return `a submit button${f.name ? ` "${f.name}"` : ""}`;
  if (f.inScope && SUBMIT_NAME.test(f.name)) return `"${f.name}" inside ${f.inForm ? "a form" : "a dialog"}`;
  const said = f.inScope && saysSubmit(s);
  if (said) return `the step says "${said.trim().slice(0, 60)}" inside ${f.inForm ? "a form" : "a dialog"}`;
  return "";
};
/** Why Enter in this field would submit (the form's implicit submission), or "". A search field is not a submit. */
const enterReason = async (el, s) => {
  if (s.required === "submit") return 'marked required: "submit"';
  const f = await submitFacts(el);
  if (!f || f.search) return "";
  if (f.inForm) return `Enter submits the form${f.name ? ` ("${f.name}")` : ""}`;
  const said = f.inScope && saysSubmit(s);
  return said ? `the step says "${said.trim().slice(0, 60)}" inside a dialog` : "";
};
let unpressed = null; // { step, selector } of the last submit the dry run left alone; cleared by a goto
const unpressedSteps = [];
const leaveUnpressed = (n, selector) => { unpressed = { step: n, selector }; unpressedSteps.push(n); const g = geometry.at(-1); if (g && g.step === n) g.submit = true; };
const notReached = (n, s) => out(`step ${n} ${s.action} ${JSON.stringify(s.selector)}: not reached (after the unpressed submit at step ${unpressed.step}) — the dry run never sees the screen behind ${JSON.stringify(unpressed.selector)}; the take will`);

// ── The screen behind a submit (1.50.2): pressed when the storyboard says how to undo it ──────────────────
const pressed = []; // { step, name, undo: { how, steps | null } } — steps null = the storyboard's cleanup[]
/** How this submit is undone, or null: the step's own `undo: [steps]`, else the storyboard's `cleanup[]`. */
const undoOf = (s) => (Array.isArray(s.undo) && s.undo.length ? { how: "its undo steps", steps: s.undo } : Array.isArray(sb.cleanup) && sb.cleanup.length ? { how: "the storyboard's cleanup[]", steps: null } : null);
const markPressed = (n, name, undo) => { pressed.push({ step: n, name, undo }); const g = geometry.at(-1); if (g && g.step === n) { g.submit = true; g.pressed = true; } };
const pressedNote = (n, u) => `PRESSED (a submit; ${u.how} run after the last step)`;
const gone = async (selector, timeout = 8000) => { const deadline = Date.now() + timeout; while (Date.now() < deadline) { if (!(await visible(selector, 0, 300))) return true; await page.waitForTimeout(250); } return false; };
/** One undo step, performed for real (a Delete here IS pressed: that is the point). Returns true when it held. */
const runUndo = async (st, tag) => {
  const sel = JSON.stringify(st.selector ?? st.url ?? st.key ?? "");
  try {
    if (st.action === "goto") { await page.goto(st.url, { waitUntil: "load", timeout: 45000 }); await page.waitForTimeout(Math.min(ms(st.after, 1500), 4000)); out(`${tag} goto ${st.url}: ok — at ${page.url()}`); return true; }
    if (st.action === "wait" || st.action === "settle") { await page.waitForTimeout(Math.min(ms(st.ms, 1000), 4000)); out(`${tag} ${st.action}: ok`); return true; }
    if (st.action === "press") { await page.keyboard.press(st.key || "Escape"); await page.waitForTimeout(Math.min(ms(st.after, 600), 4000)); out(`${tag} press ${st.key || "Escape"}: ok`); return true; }
    if (st.action === "scroll") { await page.mouse.wheel(0, st.dy || 0); await page.waitForTimeout(600); out(`${tag} scroll ${st.dy}: ok`); return true; }
    if (st.action === "absent") { const ok = await gone(st.selector); out(`${tag} absent ${sel}: ${ok ? "ok (not visible)" : "STILL VISIBLE"}`); return ok; }
    if (!/^(click|hover|type|select|expect)$/.test(st.action)) { out(`${tag}: unknown action ${JSON.stringify(st.action)}`); return false; }
    let hit = await visible(st.selector, st.minY, 8000);
    if (!hit && st.action === "type" && typeof st.label === "string" && st.label.trim()) { const alt = await selectorByLabel(page, st.label.trim()); if (alt) hit = await visible(alt, st.minY, 2000); }
    if (!hit) { out(`${tag} ${st.action} ${sel}: NOT FOUND on ${page.url()}`); await nowOnScreen("visible controls here"); return false; }
    const el = hit.el;
    if (st.action === "expect") { out(`${tag} expect ${sel}: ok (visible)`); return true; }
    if (st.action === "hover") { await el.hover(); await page.waitForTimeout(400); out(`${tag} hover ${sel}: ok`); return true; }
    if (st.action === "click") { await el.hover().catch(() => {}); await el.click({ timeout: 8000 }); await page.waitForTimeout(Math.min(ms(st.after, 1200), 4000)); if (st.waitLoad) await page.waitForLoadState("load").catch(() => {}); out(`${tag} click ${sel}: ok — now at ${page.url()}`); return true; }
    if (st.action === "type") { if (st.clear) await el.fill(""); await el.click({ timeout: 8000 }).catch(() => {}); await el.type(String(st.text ?? ""), { delay: 10 }); if (st.enter) await page.keyboard.press("Enter"); await page.waitForTimeout(Math.min(ms(st.after, 600), 4000)); out(`${tag} type into ${sel}: ok`); return true; }
    // select
    await el.click({ timeout: 8000 });
    const list = await openOptions(page, el, 2000);
    const k = list.kind ? matchOption(list.options, st.option) : -1;
    if (k < 0) { out(`${tag} select ${sel} → ${JSON.stringify(st.option)}: ${list.kind ? "NO OPTION MATCHES" : "NO LIST OPENED"} — options: ${opts(list.options)}`); await page.keyboard.press("Escape").catch(() => {}); return false; }
    if (list.kind === "native") { await el.selectOption({ label: list.options[k] }).catch(() => el.selectOption({ index: k })); await page.keyboard.press("Escape").catch(() => {}); } else await list.items[k].click({ timeout: 8000 });
    await page.waitForTimeout(Math.min(ms(st.after, 1200), 4000));
    out(`${tag} select ${sel} → ${JSON.stringify(list.options[k])}: ok`);
    return true;
  } catch (e) { out(`${tag} ${st.action} ${sel}: FAILED — ${String(e.message).split("\n")[0].slice(0, 160)}`); return false; }
};
/** After the last step: every pressed submit's undo, last pressed first; then cleanup[] once, with checks.after. */
const undoAll = async () => {
  if (!pressed.length) return "none";
  let ok = true;
  const loud = (pr, k, st) => { ok = false; out(`UNDO FAILED at step ${pr.step} (undo ${k}: ${st.action} ${JSON.stringify(st.selector ?? st.url ?? "")}): the app may hold what step ${pr.step} (${pr.name}) made by this dry run — undo it by hand or fix the undo steps`); };
  for (const pr of [...pressed].reverse()) {
    if (!pr.undo.steps) continue;
    out(`undo of step ${pr.step} (${pr.name}):`);
    for (const [i, st] of pr.undo.steps.entries()) if (!(await runUndo(st, `  undo ${pr.step}.${i + 1}`))) { loud(pr, i + 1, st); break; }
  }
  const byCleanup = pressed.filter((pr) => !pr.undo.steps);
  if (byCleanup.length) {
    out(`cleanup[] (undoes step ${byCleanup.map((pr) => pr.step).join(", ")}):`);
    let held = true;
    for (const [i, st] of sb.cleanup.entries()) if (!(await runUndo(st, `  cleanup ${i + 1}`))) { if (st.required === false) { out(`  cleanup ${i + 1}: optional, going on`); continue; } held = false; loud(byCleanup[0], i + 1, st); break; }
    const checks = Array.isArray(sb.checks?.after) ? sb.checks.after : [];
    for (const [i, st] of checks.entries()) if (!(await runUndo(st, `  check ${i + 1}`))) { held = false; out(`UNDO CHECK FAILED (checks.after ${i + 1}): the app may hold what step ${byCleanup.map((pr) => pr.step).join(", ")} made by this dry run`); }
    if (held) out(`  cleanup[] done: the app is as it was`);
  }
  if (ok && !byCleanup.length) out(`undo done: the app is as it was`);
  await nowOnScreen("now on screen (after the undo)");
  return ok ? "ok" : "failed";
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
      const undo = submit ? undoOf(s) : null;
      if (submit && undo) {
        // THE SCREEN BEHIND A SUBMIT: the storyboard says how to undo it, so the dry run presses it and looks.
        await el.hover().catch(() => {});
        await el.click({ timeout: 8000 });
        await page.waitForTimeout(Math.min(ms(s.after, 1500), 4000));
        if (s.waitLoad) await page.waitForLoadState("load").catch(() => {});
        markPressed(n, submit, undo);
        out(`step ${n} click ${JSON.stringify(s.selector)}: ${pressedNote(n, undo)}${geo} — ${submit} — now at ${page.url()}`);
        await nowOnScreen();
      } else if (submit) {
        // THE UNPRESSED SUBMIT: hovered and measured, never pressed; the screen behind it is the take's to see.
        await el.hover().catch(() => {});
        await page.waitForTimeout(400);
        leaveUnpressed(n, s.selector);
        out(`step ${n} click ${JSON.stringify(s.selector)}: ${SUBMIT_NOTE}${geo} — ${submit}; the screen after it is not seen in a dry run`);
      } else if (s.action === "click" && s.pointed !== true) {
        await el.hover().catch(() => {});
        await el.click({ timeout: 8000 });
        await page.waitForTimeout(Math.min(ms(s.after, 1500), 4000));
        if (s.waitLoad) await page.waitForLoadState("load").catch(() => {});
        let revealed = "";
        if (typeof s.reveals === "string" && s.reveals) revealed = (await visible(s.reveals, 0)) ? `, reveals ${JSON.stringify(s.reveals)} seen` : `, reveals ${JSON.stringify(s.reveals)} NOT SEEN`;
        out(`step ${n} click ${JSON.stringify(s.selector)}: ok${geo}${revealed} — now at ${page.url()}`);
        await nowOnScreen();
      } else if (s.action === "select") {
        // The trigger, then the option: the resolution record.mjs shares (screen-read.mjs).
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
        // A menu item that commits (Delete, Send, Remove…) or an option the planner marked `required: "submit"`
        // is pointed at, never pressed: a listbox or a native select only chooses a value and is pressed as usual.
        const menuItem = list.kind === "list" && SUBMIT_NAME.test(list.options[k]) ? await list.items[k].evaluate((node) => !!node.closest("[role=menu], [role=menuitem]")).catch(() => false) : false;
        const menuUndo = s.required === "submit" || menuItem ? undoOf(s) : null;
        if ((s.required === "submit" || menuItem) && !menuUndo) {
          if (list.kind !== "native") await list.items[k].hover().catch(() => {});
          await page.waitForTimeout(400);
          await page.keyboard.press("Escape").catch(() => {});
          leaveUnpressed(n, s.selector);
          out(`step ${n} select ${JSON.stringify(s.selector)} → ${JSON.stringify(list.options[k])}: ${SUBMIT_NOTE}${geo} — options: ${opts(list.options)}; the screen after it is not seen in a dry run`);
          continue;
        }
        if (list.kind === "native") { await el.selectOption({ label: list.options[k] }).catch(() => el.selectOption({ index: k })); await page.keyboard.press("Escape").catch(() => {}); }
        else await list.items[k].click({ timeout: 8000 });
        await page.waitForTimeout(Math.min(ms(s.after, 1200), 4000));
        if (menuUndo) markPressed(n, `menu item "${list.options[k]}"`, menuUndo);
        out(`step ${n} select ${JSON.stringify(s.selector)} → ${JSON.stringify(list.options[k])}: ${menuUndo ? pressedNote(n, menuUndo) : "ok"}${geo} — options: ${opts(list.options)}`);
        await nowOnScreen();
      } else if (s.action === "type") {
        if (s.clear) await el.fill("");
        await el.click({ timeout: 8000 }).catch(() => {});
        await el.type(String(s.text), { delay: 10 });
        // Enter in a form's field is the form's submit: typed, Enter left to the take.
        const enter = s.enter ? await enterReason(el, s) : "";
        const enterUndo = enter ? undoOf(s) : null;
        if (enter && enterUndo) {
          await page.keyboard.press("Enter");
          await page.waitForTimeout(Math.min(ms(s.after, 1500), 4000));
          markPressed(n, `Enter in ${JSON.stringify(s.selector)}`, enterUndo);
          out(`step ${n} type into ${JSON.stringify(s.selector)}: typed, Enter ${pressedNote(n, enterUndo)}${geo}${resolvedBy} — ${enter} — now at ${page.url()}`);
          await nowOnScreen();
          continue;
        }
        if (enter) {
          leaveUnpressed(n, s.selector);
          out(`step ${n} type into ${JSON.stringify(s.selector)}: typed, Enter ${SUBMIT_NOTE}${geo}${resolvedBy} — ${enter}; the screen after it is not seen in a dry run`);
          continue;
        }
        if (s.enter) { await page.keyboard.press("Enter"); await page.waitForTimeout(Math.min(ms(s.after, 1500), 4000)); }
        out(`step ${n} type into ${JSON.stringify(s.selector)}: ok${geo}${resolvedBy} — now at ${page.url()}`);
        await nowOnScreen();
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
const undo = await undoAll();
const left = unpressedSteps.length ? ` ${unpressedSteps.length} submit${unpressedSteps.length === 1 ? "" : "s"} left unpressed (step ${unpressedSteps.join(", ")}): the take presses ${unpressedSteps.length === 1 ? "it" : "them"}.` : "";
const did = pressed.length ? ` ${pressed.length} submit${pressed.length === 1 ? "" : "s"} pressed (step ${pressed.map((pr) => pr.step).join(", ")}) and ${undo === "ok" ? "undone" : "NOT undone — UNDO FAILED, see above"}.` : "";
out(failed ? `PROBE FAILED: fix the steps above and probe again.${did}` : `PROBE PASSED: ${steps.length} steps resolved.${left}${did}`);
console.log("RESULT " + JSON.stringify({ passed: !failed, viewport: VIEWPORT, steps: geometry, unpressed: unpressedSteps, pressed: pressed.map((pr) => pr.step), undo }));
await ctx.close();
process.exit(failed ? 1 : 0);
