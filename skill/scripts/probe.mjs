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
// THE SCROLL LAW (founder's take of 2026-10-18 jumped instead of scrolling):
// every target reports its geometry back, the element's top and bottom in the
// viewport at the moment of the probe and the viewport's height, so the
// planner (plan.mjs) knows which targets sit below the fold and puts a scroll
// step before each of them. The last line of stdout is machine-readable:
//   RESULT { passed, viewport, steps: [{ step, action, selector, top, bottom, viewport, url }] }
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

const visible = async (selector, minY, timeout = 8000) => {
  const loc = page.locator(selector);
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const n = await loc.count().catch(() => 0);
    for (let i = 0; i < Math.min(n, 12); i++) {
      const el = loc.nth(i);
      const box = await el.boundingBox().catch(() => null);
      if (box && box.width > 0 && box.height > 0 && box.y >= (minY || 0)) return { el, box };
    }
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

const started = Date.now();
for (const [i, s] of steps.entries()) {
  if (Date.now() - started > 150000) { out(`step ${i + 1}: not reached (the probe ran out of time)`); failed = true; break; }
  const n = i + 1;
  try {
    if (s.action === "goto") {
      await page.goto(s.url, { waitUntil: "networkidle", timeout: 45000 }).catch(() => page.goto(s.url, { waitUntil: "load", timeout: 45000 }));
      await page.waitForTimeout(1500);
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
      let hit = await visible(s.selector, s.minY);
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
        out(`step ${n} ${s.action} ${JSON.stringify(s.selector)}: NOT FOUND on ${page.url()}`);
        await nowOnScreen("visible controls here");
        failed = true;
        if (s.required === false) continue;
        break;
      }
      const resolvedBy = used !== s.selector ? ` — resolved by its label as ${JSON.stringify(used)}: copy that selector into the step` : "";
      if (s.action === "click" && s.pointed !== true) {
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
        if (list.kind === "native") { await el.selectOption({ label: list.options[k] }).catch(() => el.selectOption({ index: k })); await page.keyboard.press("Escape").catch(() => {}); }
        else await list.items[k].click({ timeout: 8000 });
        await page.waitForTimeout(Math.min(ms(s.after, 1200), 4000));
        out(`step ${n} select ${JSON.stringify(s.selector)} → ${JSON.stringify(list.options[k])}: ok${geo} — options: ${opts(list.options)}`);
        await nowOnScreen();
      } else if (s.action === "type") {
        if (s.clear) await el.fill("");
        await el.click({ timeout: 8000 }).catch(() => {});
        await el.type(String(s.text), { delay: 10 });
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
out(failed ? "PROBE FAILED: fix the steps above and probe again." : `PROBE PASSED: ${steps.length} steps resolved.`);
console.log("RESULT " + JSON.stringify({ passed: !failed, viewport: VIEWPORT, steps: geometry }));
await ctx.close();
process.exit(failed ? 1 : 0);
