#!/usr/bin/env node
// EXPLORE (the built-in agent, founder 2026-10-15: "the agent we're building does
// a very short exploration if the brief isn't enough… the customer needs
// nothing but identity"). Without the app's code, the planner knows only the
// words on the starting page. This walks the live app for it: from the start
// address it follows the nav links, tabs and menus whose words match what the
// planner is looking for (the brief's nouns), two hops deep, and brings back
// every screen it reached — address, title, headings, tabs, controls — with a
// screenshot of the best matches. Headless, on the camera's profile (signed
// in), no video, no window. Reversible clicks only: links, tabs, menu
// openers; never a button that submits, creates, deletes or pays.
//
// THE EYES (founder 2026-12-01): the planner was blind behind every click — a plain "New alert" button that opens
// a form was never pressed, so the planner asked the person for the names of the form's fields. Now, on a
// throwaway tab, the walk also presses plain buttons whose words match what it is looking for or read like openers
// (new, add, create, invite, filter, settings, edit, +), one at a time: when a dialog or popover appears and the
// address stays, the dialog is a screen of its own — `how: "button New alert"`, its title, its controls through the
// same reader the probe uses (screen-read.mjs), and every combobox inside it opened, its options read, closed with
// Escape — then the dialog is closed with Escape. Never a button that commits (create/save/delete/send/pay/publish/
// export/confirm/remove/apply…) inside an open dialog, never a type=submit anywhere.
//
//   node scripts/explore.mjs <url> --for "integrations,settings,github" [--depth 2] [--out <dir>]
//   prints one "· phrase" per screen (the app shows them live), then RESULT {json}
import fs from "node:fs";
import path from "node:path";
import { readPage, formatControl, formatScreen, openOptions, OPENER_RE, SUBMIT_RE } from "./screen-read.mjs";

const argv = process.argv.slice(2);
const url = argv.find((a) => /^https?:\/\//.test(a));
const forArg = argv[argv.indexOf("--for") + 1] || "";
const depth = Math.min(3, Math.max(1, Number(argv[argv.indexOf("--depth") + 1]) || 2));
const outDir = argv.includes("--out") ? argv[argv.indexOf("--out") + 1] : process.cwd();
if (!url || !forArg) { console.error('Usage: node scripts/explore.mjs <url> --for "word,word" [--depth 2] [--out <dir>]'); process.exit(2); }
const STOP = new Set(["the", "a", "an", "and", "or", "of", "to", "in", "on", "at", "for", "with", "page", "section", "tab", "go", "open", "show", "explain", "demo", "record", "then", "available", "there", "it", "its", "this", "that", "your", "our", "my", "how", "what", "all", "about", "from", "into"]);
const stem = (w) => w.toLowerCase().replace(/[^a-z0-9]/g, "").replace(/(ings|ing|ies|es|s|ed)$/, "");
const wants = [...new Set(forArg.split(/[,\s]+/).map(stem).filter((w) => w.length > 2 && !STOP.has(w)))];
const say = (t) => console.log(`· ${t}`);
// A button never pressed anywhere (it commits, pays or signs out). On the page itself "create", "add" and "invite"
// are openers of a form, so they are pressed there; inside an open dialog SUBMIT_RE rules them out too.
const DANGER = /\b(delete|remove|pay|purchase|buy|subscribe|upgrade|publish|send|submit|save|export|sign out|log out|logout|cancel|disconnect|revoke|reset|confirm|archive|deploy|run)\b/i;

const { chromium } = await import("playwright");
const profileDir = process.env.RECORDER_PROFILE || path.resolve(process.cwd(), ".recorder", "profile");
const launchOpts = { headless: true, viewport: { width: 1440, height: 900 }, args: ["--force-color-profile=srgb", "--disable-blink-features=AutomationControlled", "--disable-features=MediaRouter,DialMediaRouteProvider", "--disable-component-update", "--no-default-browser-check"], ignoreDefaultArgs: ["--enable-automation"] };
let ctx;
try { ctx = await chromium.launchPersistentContext(profileDir, { ...launchOpts, channel: "chrome" }); }
catch { ctx = await chromium.launchPersistentContext(profileDir, launchOpts); }
const page = ctx.pages()[0] ?? (await ctx.newPage());
const origin = new URL(url).origin;
const clean = (t) => (t || "").replace(/\s+/g, " ").trim();

// What is on this screen, and which of its controls could lead somewhere.
const harvest = async (pg) => {
  const links = await pg.evaluate(() => {
    const vis = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none"; };
    const clean = (t) => (t || "").replace(/\s+/g, " ").trim();
    const label = (el) => clean(el.innerText || el.getAttribute("aria-label") || el.getAttribute("title") || "");
    const uniq = (xs) => { const seen = new Set(); return xs.filter((x) => { const k = JSON.stringify(x); if (!x || seen.has(k)) return false; seen.add(k); return true; }); };
    const links = uniq([...document.querySelectorAll("a[href]")].filter(vis).map((el) => ({ kind: "link", text: label(el).slice(0, 60), href: el.href, tip: clean(el.closest("[title],[aria-label]")?.getAttribute("title") || el.closest("[aria-label]")?.getAttribute("aria-label") || "").slice(0, 60) })).filter((l) => (l.text || l.tip) && l.href.startsWith(location.origin) && !/^(mailto|tel):/.test(l.href)));
    const tabs = uniq([...document.querySelectorAll("[role='tab'], [role='tablist'] button, [data-state] button[data-value], nav button, header button, aside button, button[aria-haspopup], button[aria-expanded]")].filter(vis).map((el) => ({ kind: el.getAttribute("role") === "tab" ? "tab" : "menu", text: label(el).slice(0, 60), id: el.id || el.getAttribute("data-value") || "" })).filter((t) => t.text));
    return { links, tabs };
  }).catch(() => ({ links: [], tabs: [] }));
  const screen = await readPage(pg, { max: 160 });
  const overlay = (screen.overlays || []).find((o) => /dialog/.test(o.kind)) || (screen.overlays || [])[0] || null;
  const pageControls = screen.controls || [];
  const isButton = (c) => (c.tag === "button" || c.role === "button") && c.role !== "combobox" && c.role !== "tab";
  const buttons = pageControls.filter(isButton).map((c) => c.label).filter(Boolean).filter((t, i, a) => a.indexOf(t) === i).slice(0, 40);
  // Plain buttons that may open something: not a tab, not a menu opener already covered, not a submit.
  const tabTexts = new Set(links.tabs.map((t) => t.text));
  const openers = pageControls.filter((c) => isButton(c) && c.label && !c.submit && !c.disabled && !tabTexts.has(c.label) && !c.haspopup && !DANGER.test(c.label)).map((c) => c.label).filter((t, i, a) => a.indexOf(t) === i);
  const fieldOf = (c) => c.label || c.placeholder || "";
  const fields = pageControls.filter((c) => /^(input|textarea|select)$/.test(c.tag) || /^(textbox|combobox|spinbutton|slider|checkbox|radio|switch)$/.test(c.role)).map(fieldOf).filter(Boolean).filter((t, i, a) => a.indexOf(t) === i).slice(0, 20);
  return { title: screen.title, url: screen.url, headings: screen.headings || [], links: links.links, tabs: links.tabs, buttons, openers, fields, dialog: overlay ? overlay.title : "", overlay, screen };
};
const score = (text) => { const s = stem(text); let n = 0; for (const w of wants) if (s.includes(w) || w.includes(s) && s.length > 3) n++; return n; };

const screens = [];
const seen = new Set();
let shots = 0;
const started = Date.now();
const budgetMs = 90000;
const settle = async (pg = page) => { await pg.waitForLoadState("load").catch(() => {}); await pg.waitForTimeout(1800); };

const record = async (how, pg = page, extra = {}) => {
  const h = await harvest(pg);
  const key = h.url.replace(/[#?].*$/, "") + (h.dialog ? `#${h.dialog}` : "") + (h.url.includes("?") ? `?${new URL(h.url).search.slice(1)}` : "");
  if (seen.has(key)) return null;
  seen.add(key);
  const overlayText = h.overlay ? h.overlay.controls.map((c) => `${c.label} ${c.value || ""}`).join(" ") : "";
  const sc = score([h.title, ...h.headings, h.dialog, overlayText].join(" ")) * 2 + h.tabs.reduce((n, t) => n + score(t.text), 0) + h.buttons.reduce((n, b) => n + score(b), 0) + (h.dialog ? 2 : 0);
  // The dialog's controls when one is open (the subject), else the page's (40 lines at most).
  const controls = h.overlay ? h.overlay.controls.map(formatControl) : formatScreen({ overlays: [], controls: h.screen.controls }, 40, "");
  const entry = { how, url: h.url, title: h.title, headings: h.headings.slice(0, 12), tabs: h.tabs.map((t) => t.text).slice(0, 20), buttons: h.buttons, fields: h.fields, dialog: h.dialog || undefined, controls, nav: h.links.filter((l) => l.tip || l.text).slice(0, 40).map((l) => `${l.text || l.tip} → ${l.href.replace(origin, "")}`), score: sc, shot: null, ...extra };
  if (shots < 6) { const f = path.join(outDir, `explore-${++shots}.jpg`); await pg.screenshot({ path: f, type: "jpeg", quality: 50 }).catch(() => {}); entry.shot = f; }
  screens.push(entry);
  say(`${how}: "${(h.dialog || h.headings[0] || h.title || h.url).slice(0, 70)}"${h.tabs.length ? ` · tabs: ${h.tabs.map((t) => t.text).slice(0, 6).join(", ")}` : ""}${h.dialog ? ` · ${h.overlay.controls.length} controls` : ""}`);
  return { h, entry };
};

const candidates = (h) => {
  const out = [];
  for (const l of h.links) { const s = score(`${l.text} ${l.tip} ${l.href.replace(origin, "")}`); if (s) out.push({ s, kind: "link", text: l.text || l.tip, href: l.href }); }
  for (const t of h.tabs) { const s = score(t.text); if (s && !DANGER.test(t.text)) out.push({ s, kind: t.kind, text: t.text }); }
  return out.sort((a, b) => b.s - a.s).slice(0, 4);
};
// Plain buttons worth a press: the brief's words first, then the words of an opener.
const openers = (h) => h.openers.map((text) => ({ s: score(text) * 2 + (OPENER_RE.test(text) ? 1 : 0), text })).filter((c) => c.s > 0).sort((a, b) => b.s - a.s).slice(0, 4);

const visit = async (c, fromUrl) => {
  if (c.kind === "link") {
    await page.goto(c.href, { waitUntil: "load", timeout: 30000 }).catch(() => null);
    await settle();
    return record(`${c.text}`);
  }
  // A tab or a menu opener on the current page: click it by its text, stay on the page.
  if (page.url() !== fromUrl) { await page.goto(fromUrl, { waitUntil: "load", timeout: 30000 }).catch(() => null); await settle(); }
  const loc = page.locator(c.kind === "tab" ? `[role='tab']:has-text("${c.text.replace(/"/g, "")}")` : `button:has-text("${c.text.replace(/"/g, "")}")`).first();
  const ok = await loc.click({ timeout: 5000 }).then(() => true).catch(() => false);
  if (!ok) return null;
  await page.waitForTimeout(1500);
  const r = await record(`${c.text}`);
  // A menu that opened: its links are candidates too, then close it.
  if (c.kind === "menu" && r) { r.menu = true; }
  return r;
};

// ── Behind the buttons: a throwaway tab, one press at a time ───────────────────────────────────────────────
let scratch = null;
const OVERLAYS = ["[role=dialog]", "[role=alertdialog]", "dialog[open]", "[data-radix-popper-content-wrapper]"];
const OVERLAY_LOC = OVERLAYS.join(", ");
/** `inside("button")` → a selector for that control inside any open overlay (a comma list distributes per alternative). */
const inside = (...sels) => OVERLAYS.flatMap((o) => sels.map((s) => `${o} ${s}`)).join(", ");
const closeOverlay = async (pg) => {
  for (let i = 0; i < 2; i++) {
    if (!(await pg.locator(OVERLAY_LOC).first().isVisible().catch(() => false))) return true;
    await pg.keyboard.press("Escape").catch(() => {});
    await pg.waitForTimeout(500);
  }
  // A dialog that ignores Escape: its own Close or Cancel (never a button that commits).
  const closer = pg.locator(inside('[aria-label="Close"]', 'button:has-text("Close")', 'button:has-text("Cancel")', 'button:has-text("Dismiss")')).first();
  if (await closer.isVisible().catch(() => false)) { await closer.click({ timeout: 3000 }).catch(() => {}); await pg.waitForTimeout(500); }
  return !(await pg.locator(OVERLAY_LOC).first().isVisible().catch(() => false));
};
/** Open every combobox inside the dialog, read its options, close it. The options join the control's line. */
const readComboboxes = async (pg, overlay) => {
  const found = [];
  const combos = pg.locator(inside("[role=combobox]"));
  const n = Math.min(await combos.count().catch(() => 0), 8);
  const items = overlay.controls.filter((c) => c.role === "combobox");
  for (let i = 0; i < n; i++) {
    if (Date.now() - started > budgetMs) break;
    const trigger = combos.nth(i);
    if (!(await trigger.isVisible().catch(() => false))) continue;
    const item = items[i] || {};
    const label = item.label || clean(await trigger.getAttribute("aria-label").catch(() => "")) || clean(await trigger.innerText().catch(() => ""));
    await trigger.click({ timeout: 3000 }).catch(() => {});
    const list = await openOptions(pg, trigger, 1500);
    if (list.kind) { found.push({ label, value: item.value || "", options: list.options.slice(0, 40) }); if (items[i]) items[i].options = list.options.slice(0, 40); }
    // Escape closes the open list and nothing else; with no list up it would close the dialog, so it is pressed
    // only while a list is showing.
    for (let k = 0; k < 2 && (await pg.locator("[role=listbox], [role=menu]").first().isVisible().catch(() => false)); k++) { await pg.keyboard.press("Escape").catch(() => {}); await pg.waitForTimeout(250); }
  }
  return found;
};
const press = async (c, fromUrl) => {
  if (!scratch) scratch = await ctx.newPage();
  if (scratch.url() !== fromUrl || await scratch.locator(OVERLAY_LOC).first().isVisible().catch(() => false)) {
    await scratch.goto(fromUrl, { waitUntil: "load", timeout: 30000 }).catch(() => null);
    await settle(scratch);
  }
  const q = c.text.replace(/"/g, "");
  // The button on the page itself, never one inside an open overlay, never a type=submit.
  const loc = scratch.locator(`button:has-text("${q}"), [role=button]:has-text("${q}")`);
  const n = await loc.count().catch(() => 0);
  let target = null;
  for (let i = 0; i < Math.min(n, 8); i++) {
    const el = loc.nth(i);
    const ok = await el.evaluate((node, sel) => {
      const r = node.getBoundingClientRect();
      if (!(r.width > 0 && r.height > 0)) return false;
      if (node.closest(sel)) return false;
      if (node.getAttribute("type") === "submit" || (!node.getAttribute("type") && node.form)) return false;
      return (node.innerText || "").replace(/\s+/g, " ").trim().length <= 60;
    }, OVERLAY_LOC).catch(() => false);
    if (ok) { target = el; break; }
  }
  if (!target) return null;
  const urlBefore = scratch.url();
  const ok = await target.click({ timeout: 4000 }).then(() => true).catch(() => false);
  if (!ok) return null;
  await scratch.waitForTimeout(1200);
  if (scratch.url() !== urlBefore) {
    // The button navigated: that page is a screen like any link's.
    await settle(scratch);
    const r = await record(`button ${c.text}`, scratch);
    return r ? { ...r, navigated: true } : null;
  }
  const screen = await readPage(scratch, { max: 160 });
  const overlay = (screen.overlays || []).find((o) => /dialog/.test(o.kind)) || (screen.overlays || []).find((o) => o.kind === "popover") || null;
  if (!overlay) { await closeOverlay(scratch); return null; }
  const comboboxes = await readComboboxes(scratch, overlay);
  const r = await record(`button ${c.text}`, scratch, { comboboxes });
  if (r) r.entry.controls = overlay.controls.map(formatControl);
  await closeOverlay(scratch);
  return r;
};

try {
  say(`Looking around ${new URL(url).host} for ${wants.join(", ")}…`);
  await page.goto(url, { waitUntil: "load", timeout: 45000 });
  await settle();
  let frontier = [];
  const root = await record("Start");
  if (root) frontier.push({ ...root, d: 0 });
  let presses = 0;
  while (frontier.length && Date.now() - started < budgetMs && screens.length < 10) {
    const cur = frontier.shift();
    // Behind this screen's buttons first (the brief's words usually name what a form creates), then onward.
    for (const c of openers(cur.h)) {
      if (Date.now() - started > budgetMs || screens.length >= 10 || presses >= 6) break;
      presses++;
      const r = await press(c, cur.entry.url).catch(() => null);
      if (r?.navigated && cur.d + 1 < depth) frontier.push({ ...r, d: cur.d + 1 });
    }
    if (cur.d >= depth) continue;
    for (const c of candidates(cur.h)) {
      if (Date.now() - started > budgetMs || screens.length >= 10) break;
      const r = await visit(c, cur.entry.url);
      if (r) frontier.push({ ...r, d: cur.d + 1 });
      if (r?.menu) await page.keyboard.press("Escape").catch(() => {});
    }
  }
  say(screens.length > 1 ? `Found ${screens.length - 1} screen${screens.length > 2 ? "s" : ""} beyond the start.` : "Nothing beyond the start page matched.");
  screens.sort((a, b) => b.score - a.score);
  console.log("RESULT " + JSON.stringify({ wants, screens }));
} catch (e) {
  console.error(String(e.message).split("\n")[0].slice(0, 160));
  console.log("RESULT " + JSON.stringify({ wants, screens, error: String(e.message).slice(0, 120) }));
}
await ctx.close();
