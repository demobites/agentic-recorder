#!/usr/bin/env node
// Agentic Recorder — the take.
// Storyboard-driven Playwright filming: synthetic cursor drawn into the page,
// click pulses, smooth scroll, native 1920x1080 video recording, an internal
// manifest.json with real timings for every step, and a CAMERA PATH of focus
// rectangles measured off the live page.
//
// Usage: node record.mjs <takeDir> <storyboard.json>
//
// Outputs into <takeDir>: raw.webm + manifest.json (internal schema).
// The founder-proven laws live in the comments below. Do not simplify them away.
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { ffmpeg as FFMPEG } from "./media-tools.mjs";
// LISTENING (2026-10-14): the app's mailbox, when `npx demobite listen` runs
// this take; a no-op everywhere else (the terminal flow, the cloud sandbox
// copy that may not ship listen-event.mjs).
const postEvent = await import("./listen-event.mjs").then((m) => m.postEvent).catch(() => async () => null);
// THE EYES (1.50.0): a `select` step resolves its dropdown and option exactly as the dry run did (screen-read.mjs
// sits beside this file once installed, under skill/scripts in the repository — the clock's own lookup, 1.30.2).
const { openOptions, matchOption, LIST_SELECTOR } = await import("./screen-read.mjs").catch(() => import("../skill/scripts/screen-read.mjs"));

const [, , outArg, storyArg] = process.argv;
if (!outArg || !storyArg) {
  console.error("Usage: node record.mjs <takeDir> <storyboard.json>");
  process.exit(2);
}

const STORYBOARD = JSON.parse(fs.readFileSync(storyArg, "utf8"));

// BROWSER HEADER (founder ruling 2026-09-16, final): the recording stays
// 1920x1080 and DemoBites ADDS the dark macOS header on top at ingest, as it
// does for an uploaded video; the studio places the taller container inside
// its 16:9 canvas. The header is on by default; a workspace rule negating it
// ("No browser header on the takes.", same phrase test as the cloud runner)
// turns it off, and so does storyboard.browserHeader === false. The manifest
// and the recipe carry browserHeader for the ingest to read. The cloud runner
// passes --browser-header=on|off; --viewport=WxH and storyboard.viewport can
// still change the frame when a lane needs it, never by default.
const NO_HEADER_RE = /no browser header|without (a |the )?browser header|browser header off/i;
function resolveDesign() {
  const flag = process.argv.slice(2).find((a) => a.startsWith("--viewport="));
  const m = flag && /^--viewport=(\d{3,4})x(\d{3,4})$/.exec(flag);
  if (m) return { width: Number(m[1]), height: Number(m[2]), why: "--viewport" };
  const v = STORYBOARD.viewport;
  if (v && Number.isInteger(v.width) && Number.isInteger(v.height)) return { width: v.width, height: v.height, why: "storyboard.viewport" };
  return { width: 1920, height: 1080, why: "default" };
}
function resolveHeader() {
  // --browser-header=on|off (the cloud runner passes it) → storyboard.browserHeader → the rule → on.
  const flag = process.argv.slice(2).find((a) => a.startsWith("--browser-header="));
  if (flag) { const v = flag.slice("--browser-header=".length).toLowerCase(); if (v === "on" || v === "off") return { on: v === "on", why: "--browser-header" }; console.error(`--browser-header must be on or off (got ${v}); ignoring it`); }
  if (typeof STORYBOARD.browserHeader === "boolean") return { on: STORYBOARD.browserHeader, why: "storyboard.browserHeader" };
  let rulesText = "";
  try { rulesText = JSON.parse(fs.readFileSync(path.resolve(".recorder/rules.json"), "utf8")).text ?? ""; } catch {}
  if (NO_HEADER_RE.test(rulesText)) return { on: false, why: "workspace rule: no browser header" };
  return { on: true, why: "default, DemoBites adds the browser header at ingest" };
}
const { why: DESIGN_WHY, ...DESIGN } = resolveDesign();
const { on: BROWSER_HEADER, why: HEADER_WHY } = resolveHeader();
console.log(`viewport ${DESIGN.width}x${DESIGN.height} (${DESIGN_WHY}); browser header: ${BROWSER_HEADER ? "yes" : "no"} (${HEADER_WHY})`);
const ACTIONS = new Set(["goto", "settle", "scroll", "click", "hover", "type", "expect", "select"]);
if (!Array.isArray(STORYBOARD.steps) || STORYBOARD.steps.length === 0) {
  console.error("Storyboard has no steps.");
  process.exit(2);
}
for (const [i, s] of STORYBOARD.steps.entries()) {
  const at = `step ${i + 1}`;
  if (!ACTIONS.has(s.action)) { console.error(`${at}: unknown action "${s.action}"`); process.exit(2); }
  if (s.action === "goto" && !s.url) { console.error(`${at}: goto needs url`); process.exit(2); }
  if (s.action === "scroll" && typeof s.dy !== "number") { console.error(`${at}: scroll needs numeric dy`); process.exit(2); }
  if ((s.action === "click" || s.action === "hover") && !s.selector) { console.error(`${at}: ${s.action} needs selector`); process.exit(2); }
  if (s.action === "type" && (!s.selector || typeof s.text !== "string")) { console.error(`${at}: type needs selector and text`); process.exit(2); }
  if (s.action === "expect" && !s.selector) { console.error(`${at}: expect needs selector`); process.exit(2); }
  if (s.action === "select" && (!s.selector || typeof s.option !== "string" || !s.option.trim())) { console.error(`${at}: select needs selector (the dropdown's trigger) and option (the option's text)`); process.exit(2); }
  // FRAMING (founder ruling 2026-09-27): `frame` is the director's word on the
  // step's camera — "close" (the auto subject box) or "wide" (the full frame,
  // the camera at 1.0). Absent = auto. Anything else is a typo, not a wish.
  if (s.frame !== undefined && s.frame !== "close" && s.frame !== "wide") { console.error(`${at}: frame must be "close" or "wide" (got ${JSON.stringify(s.frame)})`); process.exit(2); }
}

const DIR = path.resolve(outArg);

// RE-TAKE (founder 2026-09-02): the storyboard IS the bite's DNA. Keep a verbatim
// copy in the take dir so upload.mjs can stage it as the recording recipe —
// selectors, urls, typed text, hideCss — the wire manifest alone cannot re-film.
const ENGINE_VERSION = "1.1.0";
fs.mkdirSync(DIR, { recursive: true });
// The copy is the RECIPE, not the transport: cdpWsUrl / storageStatePath are
// per-take plumbing stamped by the cloud runner (a CDP url carries a session
// token) — never persisted, never staged.
const { cdpWsUrl: _cdpStamp, storageStatePath: _ssStamp, ...recipeStoryboard } = STORYBOARD;
fs.writeFileSync(path.join(DIR, "storyboard.json"), JSON.stringify(recipeStoryboard, null, 2));
try {
  const cfgPath = path.resolve(".recorder/config.json");
  const cfg = fs.existsSync(cfgPath) ? JSON.parse(fs.readFileSync(cfgPath, "utf8")) : {};
  // Only the public shape — NEVER the api_key or workspace.
  // WORKSPACE RULES (1.4): the storyboard names the rules version it was written under
  // (rules.mjs prints it); the recipe carries it so a re-take can refuse an older rule set.
  let rulesVersion = Number.isInteger(STORYBOARD.rulesVersion) ? STORYBOARD.rulesVersion : null;
  if (rulesVersion === null) { try { const r = JSON.parse(fs.readFileSync(path.resolve(".recorder/rules.json"), "utf8")); if (Number.isInteger(r.version)) rulesVersion = r.version; } catch {} }
  const config = { app: STORYBOARD.app ?? cfg.app ?? null, url: STORYBOARD.url ?? cfg.url ?? null, frame: DESIGN, browserHeader: BROWSER_HEADER, base: cfg.base ?? "https://app.demobites.com", ...(rulesVersion !== null ? { rulesVersion } : {}) };
  fs.writeFileSync(path.join(DIR, "recipe.json"), JSON.stringify({ version: 1, lane: (process.env.CDP_WS_URL || STORYBOARD.cdpWsUrl) ? "cloud" : "skill", engine: ENGINE_VERSION, config }, null, 2));
} catch (e) { console.error("recipe.json not written:", e.message); }
fs.mkdirSync(DIR, { recursive: true });

// LAW (supersampled capture, measured 2026-08-09): deviceScaleFactor is a
// dead end — Chromium's screencast delivers CSS-pixel viewport resolution
// regardless of DSF, and Playwright PADS a larger recordVideo request (a 4K
// ask yields 1080p content in the corner of a gray canvas). The trick that
// works: make the CSS viewport itself 3840x2160 and zoom the DOCUMENT 2x, so
// the page lays out as the 1920 design but paints real 4K pixels. Measured:
// full-bleed 4K, layout identical to the 1080p baseline (MAD 5.4), same
// effective fps (24.7), and 3.47x sharper text inside a 3x zoom.
//
// COORDINATE LAW: under CSS zoom, gBCR / mouse / scrollTo / elementFromPoint
// all live in the SAME zoomed space as the video pixels. So: drive the
// browser in zoomed coordinates untouched, and divide by SUPERSAMPLE exactly
// once — at the recording boundary (pushMouse / pushShot / target stamps) —
// so the manifest stays in the 1920x1080 design space the wire contract,
// the studio and the pipeline expect.
//
// Caveat (accepted): devicePixelRatio stays 1, so srcset raster photos paint
// 2x-upscaled. Text, CSS UI and SVG — the substance of app demos — are
// genuinely 4K.
// SUPERSAMPLE = 1 for now (2026-08-09): the CSS-zoom trick measured 3.47x
// sharper zooms on Wikipedia and then broke LinkedIn's Connect modal — vw
// units and JS innerWidth measurements bypass CSS zoom, so real apps lay out
// for the unzoomed viewport (content shoved half off-frame, dialog lost).
// Chromium offers no other door: deviceScaleFactor is ignored by the
// screencast, and even Page.startScreencast with maxWidth 3840 at DSF2
// delivers 1920x1080 — capture is architecturally clamped to CSS pixels.
// True 4K capture needs a headful browser on a virtual 4K display with
// display-level capture: a separate chapter. The coordinate plumbing below is
// kept so flipping this constant is the only change when it lands.
const SUPERSAMPLE = 1;
const VIEW = { width: DESIGN.width * SUPERSAMPLE, height: DESIGN.height * SUPERSAMPLE };
// Persistent camera-browser profile: the human's signed-in sessions live here.
// The auth checkpoint (SKILL.md) fills it; record only ever reads it.
// PARALLEL TAKES (1.7.0, founder ruling 2026-09-26): a batch films several
// takes at once, each in its OWN profile directory seeded from this one, so
// no two Chromes fight over one profile lock. batch.mjs passes the directory
// in RECORDER_PROFILE; a single take never sets it and films on the profile.
const profileDir = path.resolve(process.env.RECORDER_PROFILE || path.join(".recorder", "profile"));
fs.mkdirSync(profileDir, { recursive: true });

// LAW (the video is the metronome, founder 2026-08-08): shots are as long as
// the ACTION needs, never as long as a sentence. Narration is INTENT — the
// ingestion rescripts it and fits it to these anchors, exactly as it does for
// a customer's own uploaded voice. Holding a shot to cover an estimated line
// is what produced a 60-second take with the cursor parked for 12 seconds.
const DEFAULT_SETTLE_MS = 2200;
// 1.6 s (was 3.2 s; the planner's clock budgets 2 s for the beat — founder 2026-10-18: planned 31 s, filmed 46 s).
const DEFAULT_HOVER_DWELL = 1600;
const DEFAULT_CLICK_DWELL = 700;
const DEFAULT_CLICK_AFTER = 2000;
const CLOSING_BEAT_MS = 2200;
// LAW (hold your line, founder 2026-09-02): a beat is never shorter than its
// own narration. Same estimate manifest.mjs uses (words / 2.6 s + 0.4 s).
// Storyboard durations (`dwell`, `after`, settle `ms`, scroll `ms`) are
// MILLISECONDS; an author who writes 3.4 means seconds. Anything under 60 is
// read as seconds (a 59 ms dwell is never intended).
// The video track starts up to ~2.5 s AFTER the wall clock (startup lead,
// measured per take by calibrate.mjs). trim.mjs cuts by record_from, so the
// opening beat loses that lead in the published file. The FIRST narrated beat
// after the stamp carries this slack so its line always has its full beat.
const STARTUP_LEAD_SLACK_S = 2.5;
let openingBeatPending = false;
const ms = (v, fallback) => (v == null ? fallback : v < 60 ? Math.round(v * 1000) : v);
const estimateSpeech = (text) => String(text).trim().split(/\s+/).filter(Boolean).length / 2.6 + 0.4;

const narrationOf = (s) => {
  if (s.narration == null) return null;
  const text = typeof s.narration === "string" ? s.narration : s.narration.text;
  return text ? { text } : null;
};

// LAW (cursor, founder 2026-08-09): the DemoBites ending does NOT burn a
// cursor into the pixels. It ships mouseEvents with real cursor TYPES and the
// studio renders the same macOS cursor the native recorder gets — crisp at any
// zoom (a burned-in 26px arrow becomes a 78px blur at 3x), restylable via the
// cursor_size / cursor_color preferences, and switching to a pointing hand
// over anything clickable.
//
// The STANDALONE ending has no studio to render it, so those storyboards must
// set "burnCursor": true.
const BURN_CURSOR = STORYBOARD.burnCursor === true;
/** How often the cursor position is sampled into mouseEvents, milliseconds. */
const CURSOR_SAMPLE_MS = 100;

/** Map a CSS cursor value onto the native recorder's cursor vocabulary
 *  (cursorSvgs.ts: arrow | pointingHand | iBeam | openHand | closedHand).
 *  This is the recorder's structural advantage: a native recorder SAMPLES
 *  whatever the OS cursor happened to be, while we ask the element itself. */
const cssCursorToNative = (css) => {
  const v = String(css || "").trim().toLowerCase();
  if (v === "pointer") return "pointingHand";
  if (v === "text" || v === "vertical-text") return "iBeam";
  if (v === "grab") return "openHand";
  if (v === "grabbing") return "closedHand";
  return "arrow";
};

// LAW (real browser, founder 2026-08-09): film with the REAL Google Chrome
// binary by default (channel 'chrome'), not bundled Chromium — real codecs,
// real update channel, and bot walls score the genuine product more kindly.
// This is NOT disguise: automation still declares itself and the profile is
// still the recorder's own. Storyboard "channel": "chromium" opts out;
// missing Chrome falls back to Chromium automatically.
const launchOpts = {
  headless: STORYBOARD.headless !== false,
  viewport: VIEW,
  recordVideo: { dir: DIR, size: VIEW },
  deviceScaleFactor: 1,
  args: ["--force-color-profile=srgb", "--disable-blink-features=AutomationControlled", "--disable-features=MediaRouter,DialMediaRouteProvider", "--disable-component-update", "--no-default-browser-check"],
};

// THREE ways to get a browser. ONE script serves both lanes — the cloud
// sandbox runs THIS file. (2026-09-02: a sync that carried only mode C into
// the sandbox copy crashed every cloud film leg ~85 s after bootstrap.)
//  A. CDP mode (CDP_WS_URL env or storyboard.cdpWsUrl): connect to a browser
//     someone else PROVISIONED (Surfsky / Browserbase / sandbox endpoint) and
//     film in a fresh recording context on it. Never creates or tears down
//     the remote browser — the provisioner owns it. A connected browser has
//     no persistent-context video, so newContext({recordVideo}) is the way.
//  B. Storage-state mode (STORAGE_STATE env or storyboard.storageStatePath,
//     no CDP): a signed-in take. The caller decrypts a vaulted Playwright
//     storageState ({cookies, origins:[{origin, localStorage}]}) to a file
//     and hands us the path; we launch our OWN browser and load that session
//     into a fresh recording context. The file is opaque here — loaded,
//     never logged or copied. storageState is per context, so it also rides
//     into mode A's context when both are set.
//  C. Launch mode (default): the local persistent Chrome for public urls.
let ctx;
let connectedBrowser = null;
let ownedBrowser = null;
const cdpWsUrl = process.env.CDP_WS_URL || STORYBOARD.cdpWsUrl || null;
const storageStatePath = process.env.STORAGE_STATE || STORYBOARD.storageStatePath || null;
const contextOpts = {
  viewport: VIEW,
  recordVideo: { dir: DIR, size: VIEW },
  deviceScaleFactor: 1,
  ...(storageStatePath ? { storageState: storageStatePath } : {}),
};
const wantChannel = STORYBOARD.channel ?? "chrome";
const launchWithFallback = async (launch) => {
  try {
    return await launch(wantChannel === "chromium" ? {} : { channel: wantChannel });
  } catch (launchErr) {
    if (wantChannel === "chromium") throw launchErr;
    console.error(`Real Chrome (channel '${wantChannel}') failed to launch (${launchErr.message.split("\n")[0]}); falling back to bundled Chromium.`);
    return await launch({});
  }
};
if (cdpWsUrl) {
  connectedBrowser = await chromium.connectOverCDP(cdpWsUrl);
  ctx = await connectedBrowser.newContext(contextOpts);
  console.error(`CDP mode: filming in a provided context (${connectedBrowser.contexts().length - 1} pre-existing)${storageStatePath ? ", signed-in session loaded" : ""}.`);
} else if (storageStatePath) {
  ownedBrowser = await launchWithFallback((ch) => chromium.launch({ headless: launchOpts.headless, args: launchOpts.args, ...ch }));
  ctx = await ownedBrowser.newContext(contextOpts);
  console.error("Storage-state mode: own browser, signed-in session loaded into a fresh recording context.");
} else {
  ctx = await launchWithFallback((ch) => chromium.launchPersistentContext(profileDir, { ...launchOpts, ...ch }));
}
const page = ctx.pages()[0] || (await ctx.newPage());

// ── Presenter layer: synthetic cursor + click pulse, injected per document ──
const CURSOR_SVG = encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 24 24"><path d="M5 2 L5 19 L9.5 15.5 L12.5 21.5 L15 20.2 L12.2 14.5 L18 14 Z" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/></svg>');
// LAW (Trusted Types, LinkedIn lesson): no innerHTML anywhere — strict CSP
// sites with Trusted Types reject string HTML. The arrow is a CSS background
// data-URI on a bare div, the pulse is a bare styled div.
const CURSOR_JS = `
(() => {
  if (window.__recCursor && document.documentElement.contains(window.__recCursor)) return;
  const c = document.createElement("div");
  c.id = "__rec_cursor";
  // LAW (top layer): native dropdowns/menus/dialogs live in the browser's
  // top layer and beat ANY z-index. The cursor rides the top layer too via
  // the Popover API, and re-shows itself on EVERY move so it stays above
  // later top-layer arrivals.
  c.setAttribute("popover", "manual");
  c.style.cssText = "position:fixed;left:0;top:0;margin:0;padding:0;border:0;width:26px;height:26px;pointer-events:none;overflow:visible;background:url(\\"data:image/svg+xml,${CURSOR_SVG}\\") no-repeat center/contain;inset:auto";
  document.documentElement.appendChild(c);
  try { c.showPopover(); } catch {}
  window.__recCursor = c;
  window.__recSetCursor = (x, y) => {
    c.style.left = x + "px"; c.style.top = y + "px";
    try { c.hidePopover(); c.showPopover(); } catch {}
  };
  window.__recPulse = (x, y) => {
    const p = document.createElement("div");
    p.style.cssText = "position:fixed;z-index:2147483646;pointer-events:none;width:14px;height:14px;border-radius:999px;border:2.5px solid rgba(17,17,17,.85);background:rgba(255,255,255,.35);transform:translate(-50%,-50%) scale(.5);opacity:1;transition:transform .55s ease-out,opacity .55s ease-out;left:"+x+"px;top:"+y+"px";
    document.documentElement.appendChild(p);
    requestAnimationFrame(() => { p.style.transform = "translate(-50%,-50%) scale(3.4)"; p.style.opacity = "0"; });
    setTimeout(() => p.remove(), 700);
  };
  return true;
})();`;
// The zoom style dies with each document — inject it as early as possible on
// every navigation (init script polls for documentElement), and re-assert it
// after load in case a framework rewrites the root style attribute.
const ZOOM_JS = `(() => {
  const apply = () => {
    if (document.documentElement) document.documentElement.style.zoom = "${SUPERSAMPLE}";
    else requestAnimationFrame(apply);
  };
  apply();
})();`;
await ctx.addInitScript(ZOOM_JS);
const ensureZoom = async () => {
  await page.evaluate(ZOOM_JS).catch(() => {});
};

if (BURN_CURSOR) await ctx.addInitScript(CURSOR_JS);
const ensureCursor = async () => {
  if (!BURN_CURSOR) return;
  const ok = await page
    .evaluate(CURSOR_JS)
    .then(() => page.evaluate(() => !!document.getElementById("__rec_cursor")))
    .catch((e) => { console.error("cursor inject FAILED:", e.message); return false; });
  if (!ok) console.error("WARNING: cursor not present after injection");
};
const applyHideCss = async () => {
  await ensureZoom();
  if (STORYBOARD.hideCss) await page.addStyleTag({ content: STORYBOARD.hideCss }).catch(() => {});
};

let cx = VIEW.width / 2, cy = VIEW.height / 3;
const T0 = Date.now();
const manifest = {
  app: STORYBOARD.app ?? "App",
  title: STORYBOARD.title ?? null,
  url: STORYBOARD.url ?? null,
  frame: DESIGN,
  browserHeader: BROWSER_HEADER,
  supersample: SUPERSAMPLE,
  started_at: new Date(T0).toISOString(),
  steps: [],
  // LAW (the camera follows the subject): every shot is a rectangle MEASURED
  // off the live page, never a click coordinate. The backend derives the zoom
  // factor from the rectangle's size, so a degree badge reads near 3x and a
  // dialog near 1.6x, and it chains the shots so the camera travels instead of
  // pulling out between them.
  shots: [],
  // Native-recorder-shaped interaction data. The DemoBites hook writes this to
  // interactions.json beside the bite video and flips cursor_enabled, which is
  // exactly what makes an uploaded bite behave like a native recording.
  interactions: { viewport: { width: VIEW.width, height: VIEW.height }, mouseEvents: [] },
};
const t = () => (Date.now() - T0) / 1000;

// ── Cursor track ───────────────────────────────────────────────────────────
// currentCursor is set from the ELEMENT we are about to touch, so the arrow
// becomes a pointing hand the moment it lands on a button and reverts while
// travelling over empty page.
let currentCursor = "arrow";
const mouseEvents = manifest.interactions.mouseEvents;
const pushMouse = (type, x, y, button = null, extra = null) => {
  // x/y arrive in ZOOMED capture space; the manifest speaks 1920x1080 design.
  mouseEvents.push({
    type,
    x: Math.round((x / SUPERSAMPLE) * 10) / 10,
    y: Math.round((y / SUPERSAMPLE) * 10) / 10,
    time: Math.round(t() * 1000) / 1000,
    button,
    cursor: currentCursor,
    ...(extra ?? {}),
  });
};
// A real recorder samples continuously; holds must keep emitting or the cursor
// has nothing to sit on between moves.
const sampler = setInterval(() => pushMouse("move", cx, cy), CURSOR_SAMPLE_MS);

// THE LIVE FRAME (founder 2026-10-16, "a thumbnail of what we're recording"): a small still of what the
// camera sees, posted at every step and every few seconds, so the Recordings row in the app shows the
// take as it happens. Never on the take's path: a frame that fails is dropped, never waited on. One CDP
// capture at ~480 px wide, JPEG, well under 40 KB; the server keeps only the latest and drops it when
// the take ends.
const FRAME_EVERY_MS = 5000;
let frameCdp = null;
let framing = false;
let frameStep = { n: 0, N: 0 };
let frameWarned = false;
const postFrame = async () => {
  if (framing || !frameStep.N) return;
  framing = true;
  // A capture can stall while the page navigates (the first take of 2026-10-16 posted nothing: one hung
  // capture held the flag for the whole take). Four seconds, then the frame is dropped and the next one tries.
  const within = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`timeout ${ms} ms`)), ms))]);
  try {
    frameCdp ??= await within(ctx.newCDPSession(page), 4000);
    // THE CAMERA'S VIEWPORT IS NEVER TOUCHED (founder's take of 2026-10-18, bite 1234: grey quarter-size frames at
    // 0.6 s, 8.3 s, 11.1 s, 16.1 s). A captureScreenshot with a clip at scale 0.25 made Chromium emulate that scale
    // for the capture, and the video screencast recorded those frames. So: capture at scale 1, no clip, and shrink
    // the JPEG OUTSIDE the page with ffmpeg. No ffmpeg → no thumbnail, never a glitch.
    const { data } = await within(frameCdp.send("Page.captureScreenshot", { format: "jpeg", quality: 60 }), 4000);
    const small = await within(shrinkJpeg(Buffer.from(data, "base64"), 480), 4000);
    // A BLANK STILL IS NO STILL (founder 2026-10-18: a white box with the red pill while the first page loaded). A
    // 480 px JPEG of a white page is under 3 KB; a page with anything on it is well over. The app keeps the last real
    // still, or says the page is loading.
    if (small && small.length > 3000) await within(postEvent("frame", { ...frameStep, jpeg: small.toString("base64") }), 8000);
  } catch (e) {
    if (!frameWarned) { frameWarned = true; console.error(`frame: dropped (${String(e?.message ?? e).split("\n")[0]})`); }
  } finally { framing = false; }
};
const framer = setInterval(() => void postFrame(), FRAME_EVERY_MS);
/** A JPEG scaled to `width` by ffmpeg, in memory; null when ffmpeg is not there. */
let ffmpegPath;
function shrinkJpeg(buf, width) {
  if (ffmpegPath === undefined) { try { ffmpegPath = FFMPEG() || null; } catch { ffmpegPath = null; } }
  if (!ffmpegPath) return Promise.resolve(null);
  return new Promise((resolve) => {
    const ff = spawn(ffmpegPath, ["-hide_banner", "-loglevel", "error", "-f", "image2pipe", "-i", "pipe:0", "-vf", `scale=${width}:-2`, "-q:v", "7", "-f", "image2pipe", "-vcodec", "mjpeg", "pipe:1"], { stdio: ["pipe", "pipe", "ignore"] });
    const out = [];
    ff.stdout.on("data", (d) => out.push(d));
    ff.on("error", () => resolve(null));
    ff.on("close", (code) => resolve(code === 0 && out.length ? Buffer.concat(out) : null));
    ff.stdin.on("error", () => {});
    ff.stdin.end(buf);
  });
}

/**
 * THE PICTURE IS STILL (founder 2026-10-18: "wait till the page loads before you're actually recording"; bite 1234
 * opened on skeleton cards). Paint is not load: text and boxes exist while thumbnails and skeletons still shimmer.
 * This waits until no skeleton / busy / shimmer element shows AND two stills 350 ms apart are identical, up to
 * `maxMs`. Stills are full-frame captures at scale 1: they never touch the camera's viewport.
 */
async function settledPicture(maxMs, label) {
  const deadline = Date.now() + maxMs;
  let prev = null;
  while (Date.now() < deadline) {
    const busy = await page.evaluate(() => {
      let n = 0;
      for (const el of document.querySelectorAll('.animate-pulse, [class*="skeleton" i], [class*="shimmer" i], [aria-busy="true"], [data-loading="true"]')) {
        const r = el.getBoundingClientRect();
        if (r.width > 8 && r.height > 8) n++;
      }
      return n;
    }).catch(() => 0);
    let shot = null;
    try {
      frameCdp ??= await ctx.newCDPSession(page);
      shot = (await frameCdp.send("Page.captureScreenshot", { format: "jpeg", quality: 25 })).data;
    } catch { frameCdp = null; }
    if (!busy && shot && prev && shot === prev) return true;
    prev = shot;
    await page.waitForTimeout(350);
  }
  console.log(`STILL GATE (${label}): the picture kept changing for ${Math.round(maxMs / 1000)} s — going on anyway.`);
  return false;
}

/** Ask the element what cursor it shows. Takes the locator visibleBox already
 *  resolved — re-scanning cost ~1s of dead video per step, which inflated a
 *  29s take to 36s purely from instrumentation. Playwright locators pierce
 *  shadow DOM; getComputedStyle via document queries does not. */
async function cursorForElement(el) {
  if (!el) return "arrow";
  const css = await el.evaluate((node) => getComputedStyle(node).cursor).catch(() => null);
  return cssCursorToNative(css);
}

/** What cursor does the page show at the CURRENT point? A click swaps the
 *  content under a stationary cursor (a dialog closes, another opens, a page
 *  navigates) and the recorded type went stale — the founder caught a
 *  pointing hand floating over plain dialog text (2026-08-09). Ask the page
 *  again after anything that can change what is under the cursor.
 *  elementFromPoint does not descend into shadow roots on its own. */
async function cursorUnderPoint() {
  try {
    const css = await page.evaluate(([px, py]) => {
      let el = document.elementFromPoint(px, py);
      let guard = 0;
      while (el && el.shadowRoot && guard++ < 5) {
        const inner = el.shadowRoot.elementFromPoint(px, py);
        if (!inner || inner === el) break;
        el = inner;
      }
      return el ? getComputedStyle(el).cursor : null;
    }, [Math.round(cx), Math.round(cy)]);
    return cssCursorToNative(css);
  } catch { return "arrow"; }
}

const pushShot = (box, tStart, tEnd, label, extra) => {
  if (!box || !(box.width > 0) || !(box.height > 0)) return;
  if (!(tEnd > tStart)) return;
  manifest.shots.push({
    t_start: Math.round(tStart * 100) / 100,
    t_end: Math.round(tEnd * 100) / 100,
    x: Math.round(box.x / SUPERSAMPLE),
    y: Math.round(box.y / SUPERSAMPLE),
    w: Math.round(box.width / SUPERSAMPLE),
    h: Math.round(box.height / SUPERSAMPLE),
    label: label ?? null,
    // `extra` carries n (step linkage) and glide {t_start,t_end} (wall) so the
    // server camera planner works from MEASURED departure/arrival, never
    // inference — the camera-regime ladder (merge/pan/trombone) needs to know
    // exactly when the cursor is in flight.
    ...(extra ?? {}),
  });
};

// LAW (the camera obeys the script, founder 2026-09-27, bite 1117): a WIDE
// shot is the full frame — the camera at 1.0 — and the server honours it as a
// boundary: the previous close shot ENDS at its start, nothing tight is merged
// into it or held over it. What Enter revealed, a settle after a navigation,
// and any step the director framed `wide` are wide shots. Framing is OUR job,
// decided from the narration we wrote; the customer never thinks about zooms.
const FULL_FRAME = { x: 0, y: 0, width: VIEW.width, height: VIEW.height };
const pushWide = (tStart, tEnd, label, extra) =>
  pushShot(FULL_FRAME, tStart, tEnd, label ?? "wide", { ...(extra ?? {}), wide: true });
// A wide shot pushed at the END of the step (after the narration hold), so it
// spans the whole landing — the line "you land on the report" plays over it.
let wideAfter = null; // { tStart, label, extra }
const wantsWide = (step) => step.frame === "wide";
// Every click keeps its close shot this long past the click (founder
// 2026-09-29). The export FINISHES a pull-out at the shot's end, so a close
// shot ending 0.3 s after the click started pulling out ~0.7 s BEFORE it: the
// last click of bite 1110 (the pause switch) played at 1.12x. 1.1 s puts the
// whole pull-out after the click lands. A click framed wide (option 2) hands
// over to its wide landing at the same moment.
// 2026-10-18 (the Embed dialog of bite 1242): 0.9 s. The founder sat on the
// clicked control while the dialog opened elsewhere — the hold on the control
// is short, and what the click opened is framed by the result shot below (or
// the camera is wide). The ingest caps a click shot at the same 0.9 s.
const LANDING_PULL_OUT = 0.9;
const wantsClose = (step) => step.frame === "close";
// The page as a signature, so a submit that swaps the page IN PLACE (a search
// that re-renders a list, a client-side route change) counts as a landing
// even when the URL held still: url, title, first heading, text mass.
async function pageSignature() {
  try {
    return await page.evaluate(() => {
      const h = [...document.querySelectorAll("h1, h2")].find((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
      return {
        url: location.href,
        title: document.title,
        heading: h ? (h.textContent || "").trim().slice(0, 120) : "",
        mass: (document.body?.innerText ?? "").trim().length,
      };
    });
  } catch { return null; }
}
/** Did the page change substantially between two signatures? A new URL, a
 *  new title or heading, or the text mass moving by more than a quarter. */
const pageChanged = (a, b) => {
  if (!a || !b) return false;
  if (a.url !== b.url) return true;
  if (a.title !== b.title || a.heading !== b.heading) return true;
  const base = Math.max(200, a.mass);
  return Math.abs(b.mass - a.mass) / base > 0.25;
};

// User-approved zoom (storyboard flow 2026-08-20, cloud planner + storyboard
// page): a step may carry zoom {x,y,w,h} in PERCENT of the frame, adjusted by
// the customer before filming. It overrides the auto shot box. zoom:null means
// the customer removed the zoom — NO shot for that step. Absent = classic auto.
const userShotBox = (step, fallback) => {
  if (step.zoom === null) return null;
  if (!step.zoom) return fallback ?? null;
  return {
    x: (step.zoom.x / 100) * VIEW.width,
    y: (step.zoom.y / 100) * VIEW.height,
    width: (step.zoom.w / 100) * VIEW.width,
    height: (step.zoom.h / 100) * VIEW.height,
  };
};

/** LAW (visible-instance pick, dry-run lesson): sticky-header twins and
 *  offscreen duplicates shadow the real control — take the first VISIBLE match
 *  whose top clears minY, retrying while the page settles. */
async function visibleTarget(selector, minY = 0, timeout = 15000) {
  visibleTarget.lastWaitMs = 0;
  const waitT0 = Date.now();
  const all = page.locator(selector);
  await all.first().waitFor({ state: "attached", timeout }).catch(() => {});
  let scrollCorrections = 0;
  for (let tries = 0; tries < 20; tries++) {
    const n = await all.count().catch(() => 0);
    let offVerticalEl = null; // a visible instance that's only off-frame vertically
    for (let i = 0; i < n; i++) {
      const el = all.nth(i);
      if (!(await el.isVisible().catch(() => false))) continue;
      const b = await el.boundingBox().catch(() => null);
      if (!b) continue;
      // LAW (in-frame targets, Reddit lesson 2026-08-09): "visible" per
      // Playwright includes elements parked outside the viewport in a
      // horizontally scrollable strip — a topic chip at x=2281 sent the
      // cursor 360px off the 1920 frame and the click landed off-camera.
      // A target's CENTER must be inside the recorded frame, with margin.
      const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
      const offHoriz = cx < 8 || cx > VIEW.width - 8;
      const offVert = cy < 8 || cy > VIEW.height - 8;
      if (offHoriz) continue; // a horizontal strip — vertical scroll won't fix it
      if (offVert) { if (!offVerticalEl) offVerticalEl = el; continue; }
      // Return the ELEMENT alongside its box so callers never re-scan.
      if (b.y >= minY * SUPERSAMPLE) { visibleTarget.lastWaitMs = Date.now() - waitT0; return { box: b, el }; }
    }
    // ROBUSTNESS (authored-tour scroll drift): a hover/click target the author
    // named but the authored scroll amounts did not land in the frame is a
    // below/above-fold instance. Travel to it — scroll it toward the upper
    // third and re-scan — instead of failing the whole take. Bounded so a
    // genuinely-unreachable target still ends the loop. This is the camera
    // following the subject, not a camera-path change.
    // THE SCROLL LAW (founder's take of 2026-10-18 jumped instead of scrolling): the correction GLIDES, never
    // jumps — the same eased scroll a `scroll` step gets, ~800 ms, toward the target at 40% of the viewport.
    // scrollIntoViewIfNeeded + an instant scrollBy was a cut in the middle of a take.
    if (offVerticalEl && scrollCorrections < 3) {
      scrollCorrections++;
      await glideIntoView(offVerticalEl, 800);
      await page.waitForTimeout(300);
      continue;
    }
    await page.waitForTimeout(500);
  }
  return { box: null, el: null };
}
const visibleBox = async (selector, minY = 0, timeout = 15000) =>
  (await visibleTarget(selector, minY, timeout)).box;
/** Is the clicked surface still there, under the point? Races 250 ms: a healthy evaluate returns in <50 ms, a
 *  destroyed context hangs, and the hang IS the vanished verdict (press physics, founder 2026-08-09). */
async function pressVerdict(el, x, y) {
  try {
    const r = await Promise.race([
      new Promise((res) => setTimeout(() => res("__timeout__"), 250)),
      el.evaluate((node, pt) => {
        if (!node.isConnected) return false;
        const r = node.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return false;
        const st = getComputedStyle(node);
        if (st.visibility === "hidden" || st.display === "none") return false;
        // Still under the click point? (something may cover it now)
        let hit = document.elementFromPoint(pt[0], pt[1]);
        let guard = 0;
        while (hit && hit.shadowRoot && guard++ < 5) {
          const inner = hit.shadowRoot.elementFromPoint(pt[0], pt[1]);
          if (!inner || inner === hit) break;
          hit = inner;
        }
        return !!hit && (hit === node || node.contains(hit) || hit.contains(node));
      }, [Math.round(x), Math.round(y)]),
    ]);
    return r === true;
  } catch {
    return false; // detached handle throws — the surface is gone
  }
}
const unionBox = (a, b) => {
  if (!a) return b; if (!b) return a;
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
};

/** What appeared after a click. A click that opens something moves the subject
 *  somewhere else on screen — the menu below the button, the dialog in the
 *  middle. Keeping the camera on the button is how a take ends up showing a
 *  dimmed backdrop while the thing you just opened sits off frame.
 *
 *  An explicit `reveals` selector wins. Otherwise look for a top-layer arrival:
 *  native menus, dialogs and popovers are exactly what a click tends to open.
 *
 *  2026-10-18 (the Embed dialog of bite 1242 — the camera sat on the Embed
 *  button for seconds while a centred dialog with a backdrop opened): this
 *  detector had been DEAD since SUPERSAMPLE became a Node-side constant — the
 *  evaluate body referenced it inside the browser, threw ReferenceError on
 *  every click, and the `.catch(() => null)` read as "nothing opened". The
 *  constant now rides in as an argument. Two more fixes while here: (1) what
 *  counts is what is NEW since just before the click — `markBeforeClick()`
 *  remembers every element on the page, so a sticky header or an open side
 *  panel is never mistaken for the result — and a plain `position: fixed`
 *  box with no role (the Embed modal is exactly that) counts when it is new;
 *  (2) the explicit roles now include aria-modal, data-open and
 *  data-state=open. The caller frames the box: a box over ~55% of the
 *  viewport in either axis is a WIDE result shot ("zoom out, like a second
 *  layer"), never a tight shot on a dialog. */
const REVEAL_WIDE_FRACTION = 0.55;
const revealIsWide = (b) => b.width > VIEW.width * REVEAL_WIDE_FRACTION || b.height > VIEW.height * REVEAL_WIDE_FRACTION;
const DOM_WALK_JS = `const els = []; const walk = (root, depth) => { if (depth > 8) return; let kids; try { kids = root.querySelectorAll("*"); } catch { return; } for (const el of kids) { els.push(el); if (el.shadowRoot) walk(el.shadowRoot, depth + 1); } }; walk(document, 0);`;
/** Remember what is on the page the instant before a click, so the result detector can tell new from old. */
async function markBeforeClick() {
  await page.evaluate(`(() => { ${DOM_WALK_JS} window.__recBeforeClick = new WeakSet(els); })()`).catch(() => {});
}
async function revealedBox(step) {
  if (step.reveals) {
    return await visibleBox(step.reveals, 0, 4000);
  }
  const box = await page
    .evaluate((ss) => {
      // LAW (shadow DOM, LinkedIn lesson 2026-08-08): modern apps render
      // overlays inside shadow roots. `document.querySelectorAll` does not
      // cross a shadow boundary, so a plain query reports NOTHING while the
      // dialog is plainly on screen — and the camera silently stays on the
      // button. Playwright's own locators pierce shadow DOM, which is why an
      // explicit `reveals` selector kept working while this fallback did not.
      const els = [];
      const walk = (root, depth) => {
        if (depth > 8) return;
        let kids;
        try { kids = root.querySelectorAll("*"); } catch { return; }
        for (const el of kids) {
          els.push(el);
          if (el.shadowRoot) walk(el.shadowRoot, depth + 1);
        }
      };
      walk(document, 0);

      // No snapshot (a new document after a navigation): only explicit overlay roles can count.
      const before = window.__recBeforeClick instanceof WeakSet ? window.__recBeforeClick : null;
      const vw = window.innerWidth, vh = window.innerHeight;
      const cands = [];
      for (const el of els) {
        if (el.id === "__rec_cursor") continue;
        const r = el.getBoundingClientRect();
        if (r.width < 140 * ss || r.height < 70 * ss) continue;
        // The backdrop (inset 0) is never the subject; the dialog sitting on it is.
        if (r.width > vw * 0.97 && r.height > vh * 0.97) continue;
        // Offscreen carousels and preloaded media are not what just opened.
        if (r.right < 0 || r.bottom < 0 || r.left > vw || r.top > vh) continue;
        let cs;
        try { cs = getComputedStyle(el); } catch { continue; }
        if (cs.visibility === "hidden" || cs.display === "none" || cs.opacity === "0") continue;
        const role = el.getAttribute && el.getAttribute("role");
        const explicit =
          role === "dialog" || role === "menu" || role === "alertdialog" ||
          role === "listbox" || el.tagName === "DIALOG" || el.hasAttribute("popover") ||
          el.getAttribute("aria-modal") === "true" || el.hasAttribute("data-open") || el.getAttribute("data-state") === "open";
        const floating = cs.position === "fixed" || cs.position === "absolute";
        if (!explicit && !floating) continue;
        // Something that was already there before the click is not what the click opened. Without a
        // snapshot (a fresh document) only an explicit overlay role can count.
        const isNew = before ? !before.has(el) : explicit;
        if (!isNew) continue;
        cands.push({
          explicit,
          x: r.x, y: r.y, width: r.width, height: r.height,
          area: r.width * r.height,
        });
      }
      // An explicit overlay role wins. Among equals take the SMALLEST, which
      // is the panel itself rather than its backdrop or layout wrapper.
      cands.sort((a, b) => (b.explicit ? 1 : 0) - (a.explicit ? 1 : 0) || a.area - b.area);
      return cands[0] ?? null;
    }, SUPERSAMPLE)
    .catch(() => null);
  return box;
}

// LAW (human pace, founder 2026-08-09): the old curve was
// min(1300, max(420, dist * 1.1)), so a 234px move down a menu hit the 420ms
// floor and crossed four items in under half a second. A hand does not do
// that — it takes closer to a second and each item has time to light up. These
// numbers are deliberately unhurried; the demo reads calmer for it.
// Pace matched to the reference: a 350px move lands in ~0.75s INCLUDING its
// deceleration tail. The ballistic shape covers most distance early, so the
// same wall duration reads far snappier than min-jerk did.
// THE GLIDE IS PACED BY THE CLOCK (founder's take of 2026-10-18, bite 1234: four glides took 7.2 s, 3.6 s, 3.5 s and
// 4.8 s against this cap — the loop awaited a browser round trip on each of its ~60 sub-steps, so its pace was the
// protocol's latency, not the design). Now the recorded cursor advances by wall time at 60 Hz, and the real mouse
// follows with at most one move in flight, skipping points it cannot keep up with.
const GLIDE_MIN_MS = 420;
const GLIDE_MAX_MS = 900;
const GLIDE_PER_PX = 0.85;

// LAW (ballistic motion, measured off the founder's reference hero-demo,
// 2026-08-09): the life is in the VELOCITY PROFILE, not the path. Frame-by-
// frame tracking of the reference showed peak speed at 16-28% of each move
// with a long deceleration tail (pk/mean 2-6), along NEARLY STRAIGHT paths
// (path/chord 1.02). Two earlier models both failed the eye: symmetric
// min-jerk (peak at 50%, reads floaty) and a big 14% spatial arc (the
// reference does not swoop). This bezier timing hits peak@21%, pk/mean 3.1,
// 84% of the distance covered by half-time, with a soft landing.
// Endpoints, durations and click moments stay EXACT — sync is untouched.
const ballistic = (() => {
  const [p1x, p1y, p2x, p2y] = [0.3, 0.0, 0.1, 1.0];
  const cxb = 3 * p1x, bxb = 3 * (p2x - p1x) - cxb, axb = 1 - cxb - bxb;
  const cyb = 3 * p1y, byb = 3 * (p2y - p1y) - cyb, ayb = 1 - cyb - byb;
  const sampleX = (t) => ((axb * t + bxb) * t + cxb) * t;
  const sampleY = (t) => ((ayb * t + byb) * t + cyb) * t;
  const derivX = (t) => (3 * axb * t + 2 * bxb) * t + cxb;
  return (x) => {
    let t = x;
    for (let i = 0; i < 8; i++) {
      const d = derivX(t);
      if (Math.abs(d) < 1e-6) break;
      t -= (sampleX(t) - x) / d;
    }
    return sampleY(Math.max(0, Math.min(1, t)));
  };
})();

async function glide(x, y) {
  const x0 = cx, y0 = cy;
  const dist = Math.hypot(x - x0, y - y0);
  if (dist < 1) return;
  // Pace and arc are perceptual quantities — compute them in DESIGN pixels,
  // not the 2x capture space, or every move doubles in duration and bow.
  const designDist = dist / SUPERSAMPLE;
  const dur = Math.min(GLIDE_MAX_MS, Math.max(GLIDE_MIN_MS, designDist * GLIDE_PER_PX));
  // Near-straight trace: the reference hero-demo's moves are straight to
  // within 2% (path/chord 1.02) — a big swoop reads as fake, a trace of
  // curvature reads as a hand. 4.5% capped 20px, DETERMINISTIC.
  const arcMag = Math.min(20 * SUPERSAMPLE, dist * 0.045);
  const perpX = -(y - y0) / dist, perpY = (x - x0) / dist;
  const sign = x - x0 >= 0 ? 1 : -1;
  const c1x = x0 + (x - x0) * 0.3 + perpX * arcMag * sign;
  const c1y = y0 + (y - y0) * 0.3 + perpY * arcMag * sign;
  const c2x = x0 + (x - x0) * 0.75 + perpX * arcMag * 0.35 * sign;
  const c2y = y0 + (y - y0) * 0.75 + perpY * arcMag * 0.35 * sign;
  const started = Date.now();
  let inflight = null;
  for (;;) {
    const f = Math.min(1, (Date.now() - started) / dur);
    const e = ballistic(f);
    const u = 1 - e;
    const nx = u * u * u * x0 + 3 * u * u * e * c1x + 3 * u * e * e * c2x + e * e * e * x;
    const ny = u * u * u * y0 + 3 * u * u * e * c1y + 3 * u * e * e * c2y + e * e * e * y;
    // LAW (record what you animate, founder 2026-08-09): advance the live position EVERY frame and record it, so
    // the event track is the motion the viewer actually sees.
    cx = nx; cy = ny;
    pushMouse("move", nx, ny);
    // The burned-in cursor only exists in the STANDALONE ending.
    if (BURN_CURSOR) await page.evaluate(([a, b]) => window.__recSetCursor?.(a, b), [nx, ny]);
    // LAW (mouse-coordinate clicks): the real mouse tracks the drawn cursor, so hover states fire naturally and the
    // click lands where the pulse is. One move in flight at a time: a slow round trip skips points, never the clock.
    if (!inflight) inflight = page.mouse.move(nx, ny).catch(() => {}).finally(() => { inflight = null; });
    if (f >= 1) break;
    await page.waitForTimeout(16);
  }
  if (inflight) await inflight;
  cx = x; cy = y;
  pushMouse("move", x, y);
  await page.mouse.move(x, y).catch(() => {});
}

/** Ease the page (or the target's own scrolling panel) so the element lands at 40% of the viewport. The same
 *  easing as smoothScroll, so a camera correction looks exactly like an authored scroll step. */
async function glideIntoView(el, ms = 800) {
  await el.evaluate((node, m) => new Promise((res) => {
    const scrolls = (n) => {
      if (!n || n === document.body || n === document.documentElement) return false;
      const cs = getComputedStyle(n);
      return /(auto|scroll|overlay)/.test(cs.overflowY) && n.scrollHeight > n.clientHeight + 40;
    };
    let panel = null;
    for (let p = node.parentElement; p; p = p.parentElement) { if (scrolls(p)) { panel = p; break; } }
    const r = node.getBoundingClientRect();
    const h = panel ? panel.clientHeight : window.innerHeight;
    const topInView = panel ? r.top - panel.getBoundingClientRect().top : r.top;
    const d = Math.round(topInView - h * 0.4);
    if (Math.abs(d) < 2) return res();
    const y0 = panel ? panel.scrollTop : window.scrollY;
    const t0 = performance.now();
    const done = setTimeout(res, m + 500); // never hang the take on a tab that stops painting
    const step = (now) => {
      const e = Math.min(1, (now - t0) / m);
      const ease = e < 0.5 ? 2 * e * e : 1 - Math.pow(-2 * e + 2, 2) / 2;
      if (panel) panel.scrollTo(0, y0 + d * ease);
      else window.scrollTo(0, y0 + d * ease);
      if (e < 1) requestAnimationFrame(step); else { clearTimeout(done); res(); }
    };
    requestAnimationFrame(step);
  }), ms).catch(() => {});
}

async function smoothScroll(dy, ms = 1400, within = null) {
  // `within` (2026-08-28, UC-studio lesson): full-viewport apps scroll INNER
  // panels, not the window — window.scrollTo is a no-op there. When set, it
  // is a CSS selector; the first matching element that actually scrolls
  // (scrollHeight meaningfully over clientHeight) is eased instead of the
  // window. Same easing, same on-camera motion.
  await page.evaluate(([d, m, sel]) => new Promise((res) => {
    let target = null;
    if (sel) {
      target = [...document.querySelectorAll(sel)].find(
        (el) => el.scrollHeight > el.clientHeight + 40,
      ) ?? null;
    }
    const y0 = target ? target.scrollTop : window.scrollY;
    const t0 = performance.now();
    const step = (now) => {
      const e = Math.min(1, (now - t0) / m);
      const ease = e < 0.5 ? 2 * e * e : 1 - Math.pow(-2 * e + 2, 2) / 2;
      if (target) target.scrollTo(0, y0 + d * ease);
      else window.scrollTo(0, y0 + d * ease);
      e < 1 ? requestAnimationFrame(step) : res();
    };
    requestAnimationFrame(step);
  }), [dy, ms, within]);
}

const BEACON_GAPS_MS = [300, 450, 600, 750, 900, 1050];
// ── Head beacon ────────────────────────────────────────────────────────────
// The identity law (video = wall - record_from) assumes raw.webm's t=0 lines
// up with T0. That anchoring is otherwise UNMEASURED: on a cold remote-CDP
// browser it drifts by seconds (the 2026-08-21 Product Hunt class) and even
// locally the startup lead swings 0–2.5 s between takes (2026-09-02). So
// MEASURE it: flash the still-blank page full-frame at stamped wall times
// before any content loads. trim.mjs finds the flashes in raw.webm by scene
// detection and corrects the cut point; both flashes sit before record_from,
// so the published cut never contains them. Hover-anchor calibration then
// measures only the residual.
try {
  const flip = async (color) => {
    const before = t();
    await page.evaluate((c) => { document.documentElement.style.background = c; }, color);
    const after = t();
    // The paint happened between call and return; the midpoint bounds the
    // stamp error at half a CDP round trip — inside one frame co-located.
    return { color, wall: (before + after) / 2 };
  };
  // GAP-CODED PATTERN (2026-09-02, after the prod bite-96 miscut): nothing
  // inside this process can see whether the screencast is rolling yet (the
  // video file does not grow while recording), and under load the first
  // frame can land seconds after the page exists. So the beacon no longer
  // relies on being seen from its first flash: seven flashes with strictly
  // increasing gaps form a signature trim.mjs recognises from ANY three
  // consecutive flashes it finds. A screencast that started late still
  // yields the anchor; one that missed every flash stops the take in trim.
  await page.evaluate(() => { document.documentElement.style.background = "#ffffff"; });
  await page.waitForTimeout(1500); // let the page exist and the white state settle
  const flips = [];
  let color = "#ff00ff";
  for (const gapMs of BEACON_GAPS_MS) {
    flips.push(await flip(color));
    color = color === "#ff00ff" ? "#ffffff" : "#ff00ff";
    await page.waitForTimeout(gapMs);
  }
  flips.push(await flip(color)); // final onset closes the last gap
  if (color === "#ff00ff") { await page.waitForTimeout(250); flips.push(await flip("#ffffff")); }
  await page.waitForTimeout(300);
  manifest.beacon = { flips };
  process.stdout.write(`beacon: flips at ${flips.map((f) => f.wall.toFixed(3)).join("s, ")}s (wall)\n`);
} catch (e) {
  // A failed beacon must never kill a take — trim just falls back to the
  // stamped anchor, exactly the pre-beacon behavior.
  console.error("beacon: skipped (" + e.message.split("\n")[0] + ")");
}

let failure = null;
// A navigation just happened (goto, a click that changed the URL, Enter that
// changed the page) and no shot has framed the new page yet: the next bare
// settle is the landing and is framed wide (founder 2026-09-27).
let landingPending = false;
try {
  for (const step of STORYBOARD.steps) {
    wideAfter = null;
    const rec = {
      n: manifest.steps.length + 1,
      action: step.action,
      label: step.label ?? null,
      // What the viewer is looking at, handed to the ingestion's rescripting
      // stage. A microphone can never know this; the recorder always does.
      on_screen: step.on_screen ?? null,
      narration: narrationOf(step),
      t_start: t(),
    };
    process.stdout.write(`step ${rec.n} ${step.action} ${step.label ?? ""}\n`);
    // The customer's line (founder 2026-10-14): one bar, step n of N. The
    // agent relays this, never the step/action lines above.
    { const N = STORYBOARD.steps.length, filled = Math.round((rec.n / N) * 20); process.stdout.write(`Recording  ${"█".repeat(filled)}${"░".repeat(20 - filled)}  step ${rec.n} of ${N}\n`); void postEvent("filming", { n: rec.n, N }); frameStep = { n: rec.n, N }; void postFrame(); }
    if (step.action === "goto") {
      const navIssuedAt = t();
      // domcontentloaded, not load: a heavy site behind a proxy (the cloud
      // browser) can stall `load` 45 s+ on third-party subresources.
      // record_from / nav.to are still stamped after the paint gates below.
      await page.goto(step.url, { waitUntil: "domcontentloaded", timeout: 60000 });
      await ensureCursor();
      await applyHideCss();
      if (manifest.record_from !== undefined) {
        // LAW (page transitions, founder 2026-09-02): a mid-take navigation
        // must not show its loading blank. Wait for the new page to PAINT,
        // then stamp the window so manifest.mjs cuts it out with a fade —
        // the viewer sees page one, a fade, page two. No zoom or narration
        // may live inside that window (manifest.mjs keeps them out).
        await page.waitForLoadState("networkidle", { timeout: 2500 }).catch(() => {});
        const paintDeadline = Date.now() + 10000;
        while (Date.now() < paintDeadline) {
          const painted = await page.evaluate(() => {
            const textMass = (document.body?.innerText ?? "").trim().length;
            let visible = 0;
            for (const el of document.querySelectorAll("div, section, main, button")) {
              const r = el.getBoundingClientRect();
              if (r.width > 40 && r.height > 20) { visible++; if (visible > 8) break; }
            }
            return textMass > 80 && visible > 8;
          }).catch(() => false);
          if (painted) break;
          await page.waitForTimeout(200);
        }
        await settledPicture(3000, "navigation");
        await page.waitForTimeout(350);
        rec.nav = { from: navIssuedAt, to: t() };
      }
      if (manifest.record_from === undefined) {
        // LAW (first-frame, founder 2026-08-08, HARDENED 2026-08-13 after a
        // take opened on a white page): the published cut opens on a FULLY
        // loaded page. Network quiet is NOT paint — client-rendered apps go
        // networkidle while the screen is still blank. Three gates in order:
        //   1. network quiet (best effort — long-pollers never go idle)
        //   2. PAINT GATE: poll until the page shows real content (visible
        //      text mass or media elements), up to 15s
        //   3. if the NEXT storyboard step is an `expect`, resolve it HERE,
        //      before the stamp — the cut then provably opens on the state
        //      the story assumes (the expect step later re-checks instantly)
        // Only then stamp record_from: where the final video begins.
        await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
        const paintDeadline = Date.now() + 15000;
        let painted = false;
        while (Date.now() < paintDeadline) {
          painted = await page.evaluate(() => {
            const textMass = (document.body?.innerText ?? "").trim().length;
            const media = document.querySelectorAll("img, video, canvas, svg").length;
            let visible = 0;
            for (const el of document.querySelectorAll("div, section, main, button")) {
              const r = el.getBoundingClientRect();
              if (r.width > 40 && r.height > 20) { visible++; if (visible > 8) break; }
            }
            return (textMass > 80 || media >= 3) && visible > 8;
          }).catch(() => false);
          if (painted) break;
          await page.waitForTimeout(250);
        }
        if (!painted) {
          console.log("PAINT GATE: page never showed real content within 15s — the take would open on a blank frame. Judge the footage carefully.");
        }
        await settledPicture(8000, "first frame");
        const nextStep = STORYBOARD.steps[STORYBOARD.steps.indexOf(step) + 1];
        if (nextStep?.action === "expect" && nextStep.selector) {
          const sel = nextStep.text
            ? `${nextStep.selector}:has-text(${JSON.stringify(nextStep.text)})`
            : nextStep.selector;
          await page.locator(sel).first().waitFor({ state: "visible", timeout: nextStep.timeout ?? 15000 }).catch(() => {
            console.log(`PAINT GATE: pre-stamp expect "${sel}" not visible — stamping anyway; the expect step will abort the take.`);
          });
        }
        await page.waitForTimeout(600);
        manifest.record_from = t();
        openingBeatPending = true;
      }
      await page.evaluate(([a, b]) => window.__recSetCursor?.(a, b), [cx, cy]);
      // The new page is a landing: the next bare settle frames it wide. A
      // goto framed `wide` frames it from the paint itself.
      landingPending = true;
      if (wantsWide(step)) wideAfter = { tStart: rec.nav ? rec.nav.to : manifest.record_from, label: step.label ?? "open the page", extra: { n: rec.n } };
    } else if (step.action === "settle") {
      // A settle can still carry the camera: `focus` names what to look at.
      // A settle framed `wide`, or a bare settle right after a navigation
      // (the landing), is a full-frame shot for its whole span, narration
      // hold included — "and you land on the report itself" plays wide.
      const settleMs = ms(step.ms, DEFAULT_SETTLE_MS);
      const shotStart = t();
      const bare = !step.focus && !step.zoom;
      if (wantsWide(step) || (bare && landingPending && !wantsClose(step))) {
        wideAfter = { tStart: shotStart, label: step.label ?? "settle, wide", extra: { n: rec.n } };
        await page.waitForTimeout(settleMs);
      } else {
        await page.waitForTimeout(settleMs);
        if (step.focus) {
          const box = await visibleBox(step.focus, step.minY ?? 0, 4000);
          pushShot(userShotBox(step, box), shotStart, t(), step.label, { n: rec.n });
        } else if (step.zoom) {
          pushShot(userShotBox(step, null), shotStart, t(), step.label, { n: rec.n });
        }
      }
      landingPending = false;
    } else if (step.action === "scroll") {
      // scrollTo distances are ALSO zoomed-space under CSS zoom (measured:
      // scrollTo(0,600) moves 300 design px) — storyboards speak design px.
      const shotStart = t();
      await smoothScroll(step.dy * SUPERSAMPLE, ms(step.ms, 1400), step.within ?? null);
      if (wantsWide(step)) wideAfter = { tStart: shotStart, label: step.label ?? "scroll, wide", extra: { n: rec.n } };
      else if (step.zoom) pushShot(userShotBox(step, null), shotStart, t(), step.label, { n: rec.n });
      landingPending = false;
    } else if (step.action === "click" || step.action === "hover") {
      const { box, el } = await visibleTarget(step.selector, step.minY ?? 0, step.action === "hover" ? 8000 : 15000);
      if (!box) {
        if (step.action === "hover") {
          // Storyboard resilience (2026-08-20): a showcase hover whose target
          // vanished between plan time and film time must not kill the take —
          // the customer approved a tour, not a selector. Skip the beat and
          // keep filming; the shot simply never happens.
          console.log(`MISSING TARGET (hover, skipped): step ${rec.n} ${step.selector}`);
          rec.skipped = "missing_target";
          rec.t_end = t();
          manifest.steps.push(rec);
          continue;
        }
        throw new Error("no visible target for " + step.selector);
      }
      // SLOW-CONTENT STAMP (Reddit lesson 2026-08-09): a long target wait
      // means the app was loading ON CAMERA — the viewer watched skeletons.
      // The take still completes; the stamp makes the dead air visible at
      // judgment time instead of at the founder's desk.
      if (visibleTarget.lastWaitMs > 1500) {
        rec.slow_content_ms = visibleTarget.lastWaitMs;
        console.log(`SLOW CONTENT: step ${rec.n} waited ${(visibleTarget.lastWaitMs / 1000).toFixed(1)}s for its target — content was loading on camera. Judge the take; prefer a retake.`);
      }
      // Optional fractional click point within the target box (step.at =
      // [fx, fy], each 0..1, default center). Lets a click SET a value on
      // track-style controls (sliders) without needing drag support.
      const atFx = Array.isArray(step.at) ? Math.min(1, Math.max(0, step.at[0] ?? 0.5)) : 0.5;
      const atFy = Array.isArray(step.at) ? Math.min(1, Math.max(0, step.at[1] ?? 0.5)) : 0.5;
      const x = box.x + box.width * atFx, y = box.y + box.height * atFy;
      // Resolved BEFORE the glide so the answer costs no video time.
      const targetCursor = await cursorForElement(el);
      const shotStart = t();
      // Travel as an arrow, then adopt whatever cursor the target actually
      // shows on arrival.
      currentCursor = "arrow";
      await glide(x, y);
      const arrivalT = t();
      rec.arrival = arrivalT; // narration anchors here (manifest.mjs) — so does the beat hold
      currentCursor = targetCursor;
      rec.cursor = currentCursor;
      pushMouse("move", x, y);
      // bbox rides along for calibrate.mjs's hover-anchor pass: the CSS
      // hover style flips in the SAME video frame the real cursor crosses
      // the element's edge, so track-crossing-into-bbox vs pixel-change-in-
      // bbox is a frame-exact clock anchor (measured 2026-08-09: 4 anchors,
      // 23ms spread). Center arrival is NOT the anchor — entry edge is.
      rec.target = {
        selector: step.selector,
        x: Math.round(x / SUPERSAMPLE),
        y: Math.round(y / SUPERSAMPLE),
        bbox: {
          x: Math.round(box.x / SUPERSAMPLE),
          y: Math.round(box.y / SUPERSAMPLE),
          w: Math.round(box.width / SUPERSAMPLE),
          h: Math.round(box.height / SUPERSAMPLE),
        },
      };

      // The director's `frame: "wide"`: the whole step is one full-frame shot
      // from arrival to the end of the beat; no subject box, no reveal shot.
      const stepWide = wantsWide(step);
      landingPending = false;
      if (step.action === "hover") {
        await page.waitForTimeout(ms(step.dwell, DEFAULT_HOVER_DWELL));
        // LAW (camera choreography, measured off the reference 2026-08-09):
        // the camera must NOT travel in lockstep with the cursor. When it
        // does, the cursor sits pinned near frame center while the page
        // slides underneath — the forensics tracked our export doing exactly
        // that, and the same ballistic motion read stiffer for it. The shot
        // begins just before ARRIVAL, so the previous frame holds still
        // while the cursor sweeps across it, then the camera reframes.
        if (stepWide) wideAfter = { tStart: Math.max(shotStart, arrivalT - 0.3), label: step.label, extra: { n: rec.n } };
        else pushShot(userShotBox(step, step.focus ? await visibleBox(step.focus, 0, 3000) : box), Math.max(shotStart, arrivalT - 0.3), t(), step.label, { n: rec.n, glide: { t_start: Math.round(shotStart * 100) / 100, t_end: Math.round(arrivalT * 100) / 100 } });
      } else {
        await page.waitForTimeout(ms(step.dwell, DEFAULT_CLICK_DWELL));
        // The page as it is before the click, so the result detector knows what is new (2026-10-18).
        if (step.reveals !== false && !stepWide) await markBeforeClick();
        await page.evaluate(([a, b]) => window.__recPulse?.(a, b), [x, y]);
        await page.waitForTimeout(220);
        rec.click_at = t();
        const clickEventIndex = mouseEvents.length;
        const urlBeforeClick = page.url();
        pushMouse("click", x, y, "left");
        await page.mouse.click(x, y);
        if (step.waitLoad) {
          await page.waitForLoadState("load");
          await ensureCursor();
          await applyHideCss();
          await page.evaluate(([a, b]) => window.__recSetCursor?.(a, b), [cx, cy]);
        }
        // Shot one: the control — beginning near ARRIVAL (see the camera
        // choreography law above), never spanning the approach glide. A click
        // framed `wide` (its line is about where it leads) is STILL filmed
        // close on the click; the landing after it is the wide shot. Before
        // 2026-09-29 the whole step went wide from arrival, so the viewer saw
        // a tiny cursor click a tiny item (bite 1117: all three clicks).
        const closeEnd = Math.max(t() + 0.3, rec.click_at + LANDING_PULL_OUT);
        pushShot(userShotBox(step, box), Math.max(shotStart, arrivalT - 0.3), closeEnd, step.label, { n: rec.n, glide: { t_start: Math.round(shotStart * 100) / 100, t_end: Math.round(arrivalT * 100) / 100 } });
        if (stepWide) wideAfter = { tStart: closeEnd, label: `${step.label ?? "click"}, landing`, extra: { n: rec.n, revealed: true } };
        // LAW (press physics, founder 2026-08-09): a press has a down and an
        // up — but the up only exists if the clicked surface is still there.
        // A menu item or modal button that DESTROYS itself on click gets a
        // press-down with no spring-back; the glyph simply becomes an arrow.
        // A link/button that survives gets the full down-and-up and stays a
        // pointer. The recorder does not guess: it ASKS the page whether the
        // element it just clicked is still connected, visible, and under the
        // point. The verdict rides the click event as press:'full'|'down'.
        const afterMs = ms(step.after, DEFAULT_CLICK_AFTER);
        const early = Math.min(450, afterMs);
        await page.waitForTimeout(Math.min(200, early));
        // TIMING LAW (parity forensics 2026-08-09): this check must not eat
        // wall time — an inline 1.2s race pushed the arrow flip to +1.7s in
        // the track. The check starts at +200ms (late enough for a closing
        // menu to be gone), races 250ms (healthy evaluates return in <50ms; a
        // destroyed context HANGS, and the hang IS the vanished verdict), and
        // the verdict lands before the +450ms probe.
        const surfaceSurvived = await pressVerdict(el, x, y);
        mouseEvents[clickEventIndex].press = surfaceSurvived ? "full" : "down";
        rec.press = mouseEvents[clickEventIndex].press;
        await page.waitForTimeout(Math.max(0, early - 200 - 250));
        // ONE probe only. A second post-settle probe used to re-find a
        // clickable under the parked point and push hand AFTER the arrow —
        // a hand→arrow→hand flash with no mouse movement (founder). The next
        // glide re-reads the true cursor from its target anyway.
        currentCursor = await cursorUnderPoint();
        pushMouse("move", cx, cy);
        await page.waitForTimeout(Math.max(0, afterMs - early));
        // Shot two: whatever the click opened. This is the shot that was
        // missing on 2026-08-08, when the camera stayed on the button while
        // the dialog opened in the middle of the screen. A step framed wide
        // already frames its result; a click that changed the URL leaves the
        // landing to the settle that follows (framed wide there).
        if (page.url() !== urlBeforeClick) { landingPending = true; await settledPicture(2500, "landing"); }
        if (step.reveals !== false && !stepWide) {
          const opened = await revealedBox(step);
          if (opened) {
            const wide = revealIsWide(opened);
            rec.revealed = {
              x: Math.round(opened.x / SUPERSAMPLE), y: Math.round(opened.y / SUPERSAMPLE),
              w: Math.round(opened.width / SUPERSAMPLE), h: Math.round(opened.height / SUPERSAMPLE),
              ...(wide ? { wide: true } : {}),
            };
            // THE RESULT IS A LAYER (2026-10-18, the Embed dialog of bite 1242): a dialog most of the viewport
            // wide or tall is a WIDE result shot from the moment the control shot hands over — the camera zooms
            // out, like a second layer. A small menu or popover stays a tight result shot, as before.
            if (wide) wideAfter = { tStart: closeEnd, label: `${step.label ?? "click"}, result`, extra: { n: rec.n, revealed: true } };
            else pushShot(opened, rec.click_at + 0.35, t(), `${step.label ?? "click"}, result`, { n: rec.n, revealed: true });
            landingPending = false;
          }
        }
      }
    } else if (step.action === "select") {
      // A SELECT (1.50.0, founder 2026-12-01, "the heart and soul of what we're doing"): a dropdown set the way a
      // hand sets it — the cursor flies to the trigger and presses, the list opens, the cursor flies to the option
      // and presses, the trigger shows the chosen value. The resolution is the dry run's own (screen-read.mjs:
      // openOptions, matchOption — exact, startsWith, contains), so what the probe resolved is what the camera
      // clicks. Two flights: the clock (clock.mjs) counts it so.
      const { box, el } = await visibleTarget(step.selector, step.minY ?? 0);
      if (!box) throw new Error("no visible target for " + step.selector);
      if (visibleTarget.lastWaitMs > 1500) {
        rec.slow_content_ms = visibleTarget.lastWaitMs;
        console.log(`SLOW CONTENT: step ${rec.n} waited ${(visibleTarget.lastWaitMs / 1000).toFixed(1)}s for its target — content was loading on camera. Judge the take; prefer a retake.`);
      }
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      const targetCursor = await cursorForElement(el);
      const shotStart = t();
      currentCursor = "arrow";
      await glide(x, y);
      const arrivalT = t();
      rec.arrival = arrivalT; // narration anchors here (manifest.mjs) — so does the beat hold
      currentCursor = targetCursor;
      rec.cursor = currentCursor;
      pushMouse("move", x, y);
      rec.target = {
        selector: step.selector,
        x: Math.round(x / SUPERSAMPLE), y: Math.round(y / SUPERSAMPLE),
        bbox: {
          x: Math.round(box.x / SUPERSAMPLE), y: Math.round(box.y / SUPERSAMPLE),
          w: Math.round(box.width / SUPERSAMPLE), h: Math.round(box.height / SUPERSAMPLE),
        },
      };
      const stepWide = wantsWide(step);
      landingPending = false;
      await page.waitForTimeout(ms(step.dwell, DEFAULT_CLICK_DWELL));
      await page.evaluate(([a, b]) => window.__recPulse?.(a, b), [x, y]);
      await page.waitForTimeout(220);
      rec.click_at = t();
      const openIndex = mouseEvents.length;
      pushMouse("click", x, y, "left");
      await page.mouse.click(x, y);
      const list = await openOptions(page, el, 2000);
      // The trigger stays on screen while its list is open: a full press.
      mouseEvents[openIndex].press = "full";
      rec.press = "full";
      if (!list.kind) throw new Error(`${describeTarget(step.selector)} opened no list to choose from`);
      rec.options_seen = list.options.slice(0, 40);
      const k = matchOption(list.options, step.option);
      if (k < 0) {
        await page.keyboard.press("Escape").catch(() => {});
        throw new Error(`no option "${step.option}" in ${describeTarget(step.selector)} (it offers: ${list.options.join(" · ") || "nothing"})`);
      }
      // Shot one: the trigger, from arrival to the hand-over (the camera choreography law of the click branch).
      const closeEnd = Math.max(t() + 0.3, rec.click_at + LANDING_PULL_OUT);
      const glideWin = { t_start: Math.round(shotStart * 100) / 100, t_end: Math.round(arrivalT * 100) / 100 };
      if (!stepWide) pushShot(userShotBox(step, box), Math.max(shotStart, arrivalT - 0.3), closeEnd, step.label ?? "select", { n: rec.n, glide: glideWin });
      if (list.kind === "native") {
        // A native <select>: the browser's own popup is not on the page's video; the value is set and the popup closed.
        await el.selectOption({ label: list.options[k] }).catch(() => el.selectOption({ index: k }));
        await page.keyboard.press("Escape").catch(() => {});
        rec.pick_at = t();
        rec.option = { text: list.options[k], native: true };
      } else {
        const opt = list.items[k];
        await opt.scrollIntoViewIfNeeded().catch(() => {});
        const ob = await opt.boundingBox().catch(() => null);
        if (!ob) throw new Error(`the option "${list.options[k]}" of ${describeTarget(step.selector)} has no place on screen`);
        const listBox = await page.locator(LIST_SELECTOR).last().boundingBox().catch(() => null);
        const ox = ob.x + ob.width / 2, oy = ob.y + ob.height / 2;
        const optCursor = await cursorForElement(opt);
        const flight2 = t();
        currentCursor = "arrow";
        await glide(ox, oy);
        const arrival2 = t();
        currentCursor = optCursor;
        pushMouse("move", ox, oy);
        rec.option = {
          text: list.options[k],
          x: Math.round(ox / SUPERSAMPLE), y: Math.round(oy / SUPERSAMPLE),
          bbox: { x: Math.round(ob.x / SUPERSAMPLE), y: Math.round(ob.y / SUPERSAMPLE), w: Math.round(ob.width / SUPERSAMPLE), h: Math.round(ob.height / SUPERSAMPLE) },
        };
        await page.waitForTimeout(350);
        await page.evaluate(([a, b]) => window.__recPulse?.(a, b), [ox, oy]);
        await page.waitForTimeout(220);
        rec.pick_at = t();
        const pickIndex = mouseEvents.length;
        pushMouse("click", ox, oy, "left");
        await page.mouse.click(ox, oy);
        await page.waitForTimeout(200);
        // An option destroys itself on the pick: press-down, no spring-back (press physics, founder 2026-08-09).
        mouseEvents[pickIndex].press = (await pressVerdict(opt, ox, oy)) ? "full" : "down";
        // Shot two: the open list with its trigger, from the hand-over to the pick.
        if (!stepWide) pushShot(userShotBox(step, unionBox(box, listBox)), closeEnd, rec.pick_at + 0.4, `${step.label ?? "select"}, the list`, { n: rec.n, revealed: true, glide: { t_start: Math.round(flight2 * 100) / 100, t_end: Math.round(arrival2 * 100) / 100 } });
      }
      currentCursor = await cursorUnderPoint();
      pushMouse("move", cx, cy);
      await page.waitForTimeout(ms(step.after, DEFAULT_CLICK_AFTER));
      // Shot three: the trigger with the chosen value, through the beat. A step framed wide is one wide shot.
      if (stepWide) wideAfter = { tStart: Math.max(shotStart, arrivalT - 0.3), label: step.label ?? "select", extra: { n: rec.n } };
      else pushShot(userShotBox(step, box), rec.pick_at + 0.4, t() + 0.3, `${step.label ?? "select"}, chosen`, { n: rec.n });
    } else if (step.action === "expect") {
      // PRECONDITION GATE (brand-kit incident, 2026-08-11): assert the page
      // is what the story assumes BEFORE any mutating click. Costs no camera
      // time — no cursor movement, no shot. The take FAILS LOUDLY here if
      // the state is wrong (wrong workspace, wrong account, wrong screen),
      // instead of filming a confident mistake.
      const sel = step.text
        ? `${step.selector}:has-text(${JSON.stringify(step.text)})`
        : step.selector;
      try {
        await page.locator(sel).first().waitFor({ state: "visible", timeout: step.timeout ?? 8000 });
      } catch {
        throw new Error(
          `EXPECT FAILED at step ${rec.n}: "${sel}" not visible — the page is not what the storyboard assumes. Take aborted before any further action.`
        );
      }
    } else if (step.action === "type") {
      // Click the field, then type with a human cadence. Optional step.clear
      // selects-all + deletes first; optional step.enter presses Enter after.
      const { box, el } = await visibleTarget(step.selector, step.minY ?? 0);
      if (!box) throw new Error("no visible target for " + step.selector);
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      const targetCursor = await cursorForElement(el);
      const shotStart = t();
      currentCursor = "arrow";
      await glide(x, y);
      const arrivalT = t();
      rec.arrival = arrivalT; // narration anchors here (manifest.mjs) — so does the beat hold
      currentCursor = targetCursor;
      rec.cursor = currentCursor;
      pushMouse("move", x, y);
      rec.target = {
        selector: step.selector,
        x: Math.round(x / SUPERSAMPLE), y: Math.round(y / SUPERSAMPLE),
        bbox: {
          x: Math.round(box.x / SUPERSAMPLE), y: Math.round(box.y / SUPERSAMPLE),
          w: Math.round(box.width / SUPERSAMPLE), h: Math.round(box.height / SUPERSAMPLE),
        },
      };
      await page.waitForTimeout(ms(step.dwell, DEFAULT_CLICK_DWELL));
      await page.evaluate(([a, b]) => window.__recPulse?.(a, b), [x, y]);
      await page.waitForTimeout(220);
      rec.click_at = t();
      pushMouse("click", x, y, "left");
      await page.mouse.click(x, y);
      await page.waitForTimeout(380);
      // The page as it was when the field was taken: a search that filters
      // as you type has changed the page BEFORE Enter, and the reveal is
      // still what this beat's typing and Enter produced.
      const sigBefore = await pageSignature();
      if (step.clear) {
        await page.keyboard.press(process.platform === "darwin" ? "Meta+a" : "Control+a");
        await page.waitForTimeout(180);
        await page.keyboard.press("Backspace");
        await page.waitForTimeout(280);
      }
      const text = String(step.text);
      rec.typed = text;
      for (const ch of text) {
        await page.keyboard.type(ch);
        await page.waitForTimeout(34 + Math.random() * 70);
      }
      const typeWide = wantsWide(step);
      const glideWin = { t_start: Math.round(shotStart * 100) / 100, t_end: Math.round(arrivalT * 100) / 100 };
      landingPending = false;
      if (step.enter || step.submit) {
        // `enter` is the skill's spelling, `submit` the cloud planner's.
        await page.waitForTimeout(300);
        // LAW (Enter ends the close shot, founder 2026-09-27, bite 1117): the
        // field shot ends the moment BEFORE Enter — typing end plus the
        // breath above — never after the navigation waits. What Enter
        // reveals is framed on its own, below.
        const enterAt = t();
        rec.enter_at = enterAt;
        if (!typeWide) pushShot(userShotBox(step, box), Math.max(shotStart, arrivalT - 0.3), enterAt, step.label ?? "type", { n: rec.n, glide: glideWin });
        const urlBefore = page.url();
        if (!typeWide && step.reveals !== false) await markBeforeClick(); // what Enter opens is judged against this (2026-10-18)
        await page.keyboard.press("Enter");
        // A submit usually navigates: re-arm the presenter layer on the new
        // document, exactly like a goto — otherwise the cursor vanishes for
        // the rest of the take.
        await page.waitForLoadState("domcontentloaded", { timeout: 30000 }).catch(() => {});
        if (page.url() !== urlBefore) {
          // The still gate replaces a networkidle that long-pollers never let end (6 s of dead air, 2026-10-18).
          await page.waitForLoadState("domcontentloaded", { timeout: 6000 }).catch(() => {});
          await settledPicture(2500, "landing");
          await ensureCursor();
          await applyHideCss();
          await page.evaluate(([a, b]) => window.__recSetCursor?.(a, b), [x, y]);
        }
        // LAW (what Enter revealed is a WIDE shot): a new URL or a page that
        // changed substantially is a landing — full frame from Enter + 0.35 s
        // to the end of the beat. A step framed wide is already wide. An
        // overlay that opened without the page changing (Enter opened a
        // dialog) is a revealed close shot, as after a click. `reveals:
        // false` keeps the camera where it is.
        if (!typeWide && step.reveals !== false) {
          await page.waitForTimeout(250);
          const sigAfter = await pageSignature();
          const navigated = page.url() !== urlBefore;
          if (navigated || pageChanged(sigBefore, sigAfter)) {
            rec.landed = { url: page.url(), navigated, heading: sigAfter?.heading ?? null };
            wideAfter = { tStart: enterAt + 0.35, label: `${step.label ?? "type"}, result`, extra: { n: rec.n, revealed: true } };
            process.stdout.write(`landing: step ${rec.n} Enter ${navigated ? "changed the URL" : "changed the page"} — framed wide\n`);
          } else {
            const opened = await revealedBox(step);
            if (opened) {
              const wide = revealIsWide(opened);
              rec.revealed = {
                x: Math.round(opened.x / SUPERSAMPLE), y: Math.round(opened.y / SUPERSAMPLE),
                w: Math.round(opened.width / SUPERSAMPLE), h: Math.round(opened.height / SUPERSAMPLE),
                ...(wide ? { wide: true } : {}),
              };
              // A dialog most of the viewport wide or tall is a WIDE result, as after a click (2026-10-18).
              if (wide) wideAfter = { tStart: enterAt + 0.35, label: `${step.label ?? "type"}, result`, extra: { n: rec.n, revealed: true } };
              else pushShot(opened, enterAt + 0.35, t() + 0.3, `${step.label ?? "type"}, result`, { n: rec.n, revealed: true });
            }
          }
        }
        if (typeWide) wideAfter = { tStart: Math.max(shotStart, arrivalT - 0.3), label: step.label ?? "type", extra: { n: rec.n } };
      } else if (typeWide) {
        wideAfter = { tStart: Math.max(shotStart, arrivalT - 0.3), label: step.label ?? "type", extra: { n: rec.n } };
      } else {
        // One shot: the field, from arrival through the typing.
        pushShot(userShotBox(step, box), Math.max(shotStart, arrivalT - 0.3), t() + 0.3, step.label ?? "type", { n: rec.n, glide: glideWin });
      }
      currentCursor = await cursorUnderPoint();
      pushMouse("move", cx, cy);
      await page.waitForTimeout(ms(step.after, DEFAULT_CLICK_AFTER));
    }
    if (rec.narration && step.action !== "goto" && step.action !== "expect") {
      // Hold the shot until the line would have finished, plus a breath — the
      // ingestion refits words to video but cannot fit 5 s of speech in a 2 s
      // beat (founder 2026-09-02: the last track ran past the end).
      // Measured from ARRIVAL (where manifest.mjs anchors the line), not from
      // the cursor's departure — the glide is not speaking time.
      const narrText = typeof rec.narration === "string" ? rec.narration : rec.narration?.text ?? "";
      let need = estimateSpeech(narrText) + 0.5;
      if (openingBeatPending) { need += STARTUP_LEAD_SLACK_S; openingBeatPending = false; }
      const elapsed = t() - (rec.arrival ?? rec.t_start);
      if (elapsed < need) await page.waitForTimeout(Math.round((need - elapsed) * 1000));
    }
    rec.t_end = t();
    // The wide shot spans the whole beat, narration hold included.
    if (wideAfter) {
      pushWide(wideAfter.tStart, rec.t_end, wideAfter.label, wideAfter.extra);
      rec.wide = true;
      wideAfter = null;
    }
    manifest.steps.push(rec);
  }
  // Closing beat so the last action breathes before the cut ends.
  await page.waitForTimeout(CLOSING_BEAT_MS);
} catch (e) {
  failure = e;
}
// THE TAKE SAYS WHAT IT COST (2026-10-18): per step, so a slow take explains itself. A SUMMARY NEVER FAILS A TAKE
// (1.30.1: the founder's first take through the new chain filmed all nine steps and died here, on a key that never
// existed — `manifest.camera`; the glides live on the shots). Outside the filming try, in its own.
try {
  if (!failure) {
    const glides = (manifest.shots ?? []).filter((c) => c.glide).map((c) => c.glide.t_end - c.glide.t_start);
    manifest.timing = { filmed_s: Math.round(t() * 100) / 100, steps: manifest.steps.map((st) => ({ n: st.n, action: st.action, s: Math.round(((st.t_end ?? 0) - (st.t_start ?? 0)) * 100) / 100 })), glide_s: Math.round(glides.reduce((a, b) => a + b, 0) * 100) / 100, glides: glides.length };
    console.log(`timing: filmed ${manifest.timing.filmed_s}s; steps ${manifest.timing.steps.map((st) => `${st.n}:${st.s}s`).join(" ")}; glides ${glides.length} totalling ${manifest.timing.glide_s}s`);
  }
} catch (e) {
  console.log(`timing summary skipped: ${e.message}`);
}

clearInterval(sampler);
clearInterval(framer);
manifest.duration = t();
void postEvent("finishing", { text: "Camera off. Saving the take…" });
const video = page.video();
await ctx.close();
if (video) {
  const vpath = await video.path();
  fs.renameSync(vpath, path.join(DIR, "raw.webm"));
}
// CDP mode: disconnect from the provided browser WITHOUT killing it — the
// provisioner owns the remote browser's lifecycle, not us. Mode B's browser
// is ours to close.
if (connectedBrowser) { try { await connectedBrowser.close(); } catch {} }
if (ownedBrowser) { try { await ownedBrowser.close(); } catch {} }
fs.writeFileSync(path.join(DIR, "manifest.json"), JSON.stringify(manifest, null, 2));
if (failure) {
  const n = manifest.steps.length + 1;
  const N = STORYBOARD.steps.length;
  const st = STORYBOARD.steps[n - 1] || {};
  console.error(`TAKE FAILED at step ${n}: ${failure.message}`);
  console.error("Partial raw.webm + manifest.json saved in", DIR);
  // THE REASON REACHES THE PERSON (founder 2026-10-18, "Recording did not finish" with nothing else: "please
  // analyze"): the step, its words, and what the camera could not do, in plain words. Exit 3 tells plan.mjs the
  // failure is already posted.
  const m = /no visible target for (.+)$/.exec(failure.message);
  const what = m ? `the camera could not find ${describeTarget(m[1])} on the page` : failure.message.replace(/\s+/g, " ").slice(0, 160);
  const label = st.name || st.label || (st.selector ? describeTarget(st.selector) : st.action) || "";
  await postEvent("failed", { message: `The recording stopped at step ${n} of ${N}${label ? ` (${label})` : ""}: ${what}.`, step: n, N, reason: failure.message.slice(0, 300) });
  process.exit(3);
}
const cursorKinds = [...new Set(mouseEvents.map((e) => e.cursor))].join(", ");
/** A selector in the person's words: has-text('X') → "X"; aria-label → its words; else the selector itself. */
function describeTarget(sel) {
  const t = /has-text\(['"](.+?)['"]\)/.exec(sel)?.[1] || /aria-label=['"](.+?)['"]/.exec(sel)?.[1];
  if (!t) return `"${sel}"`;
  const kind = /menuitem/.test(sel) ? "in the menu" : /role=tab/.test(sel) ? "among the tabs" : /button/.test(sel) ? "as a button" : "";
  return `"${t}"${kind ? ` ${kind}` : ""}`;
}
console.log(
  `DONE raw.webm + manifest.json in ${DIR} — ${manifest.duration.toFixed(1)}s, ` +
  `${manifest.steps.length} steps, ${manifest.shots.length} camera shots, ` +
  `${mouseEvents.length} mouse events (${cursorKinds})` +
  `${BURN_CURSOR ? ", cursor BURNED IN" : ", cursor rendered by the studio"}`,
);
// THE EXIT IS BOUNDED (2026-10-18): the take is on disk and the manifest written; nothing after this line is work.
// The clock says when we got here, and a timer that holds no reference ends the process within 3 s should anything
// (a browser handle, a socket) keep the event loop alive — the founder's take sat here for 46 s.
console.log(`${new Date().toISOString()} take saved; exiting`);
setTimeout(() => process.exit(0), 3000).unref();
