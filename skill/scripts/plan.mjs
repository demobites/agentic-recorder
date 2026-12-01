#!/usr/bin/env node
// THE BUILT-IN AGENT (founder 2026-10-15: "I don't want to say to the customer,
// you need to have Claude Code on your machine"). A demo asked for in the app
// is planned by DemoBites' own planner (PUT <base>/api/recorder/agent, on
// DemoBites' bill) and filmed by the camera scripts beside this file. No
// coding agent on the machine. This script is the loop between the two:
//
//   node scripts/plan.mjs <takeDir>            (RECORDER_JOB, RECORDER_BASE set by `npx demobite listen`;
//                                               <takeDir>/job.json = { id, brief, url, model, review_storyboard })
//
// What runs here, on the machine: the sign-in window (signin.mjs), the words
// of each screen (vocab.mjs), screenshots and the dry run (peek.mjs,
// probe.mjs), reading the project's files when this folder is the app's
// repository and sharing is on (DEMOBITES_NO_CODE=1 turns it off), the
// storyboard box (storyboard.mjs await), and the whole filming pipeline
// (cleanup --prep, record, cleanup, trim, calibrate, manifest, upload). What
// runs on the server: the model, and nothing else. Every file the planner
// reads is logged on the take (<takeDir>/code-shared.log) so the person can
// see exactly what left the machine.
import fs from "node:fs";
import { estimateTake } from "./clock.mjs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { listening, postEvent, poll } from "./listen-event.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = process.argv[2];
if (!dir) { console.error("Usage: node scripts/plan.mjs <takeDir>"); process.exit(2); }
if (!listening) { console.error("plan.mjs runs under `npx demobite listen` (RECORDER_JOB and RECORDER_BASE)."); process.exit(2); }
fs.mkdirSync(dir, { recursive: true });
const job = JSON.parse(fs.readFileSync(path.join(dir, "job.json"), "utf8"));
const base = process.env.RECORDER_BASE.replace(/\/+$/, "");
const cfg = (() => { try { return JSON.parse(fs.readFileSync(path.resolve(".recorder", "config.json"), "utf8")); } catch { return {}; } })();
if (!cfg.api_key) { console.error("Not connected: .recorder/config.json has no key."); process.exit(1); }
const say = (t) => { console.log(`· ${t}`); void postEvent("agent", { text: t }); };
const script = (name) => path.join(here, name);
const run = (name, args, opts = {}) => spawnSync("node", [script(name), ...args], { cwd: process.cwd(), encoding: "utf8", env: process.env, maxBuffer: 64 * 1024 * 1024, ...opts });

// ── The address and the sign-in ──────────────────────────────────────────
const ensureSignin = async (url) => {
  if (!url) return;
  const check = run("signin.mjs", ["--check", url]);
  if (check.status === 0) return;
  // Not in the ledger yet: look first, headless. An open page, or one the profile is already signed
  // into, needs no window (the window is for a wall, and only for a wall).
  const look = run("look.mjs", [url]);
  const last = (look.stdout || "").trim().split("\n").filter((l) => l.startsWith("RESULT ")).pop();
  let verdict = null; try { verdict = JSON.parse(last.slice(7)); } catch { /* none */ }
  if (verdict && (verdict.access === "open" || verdict.access === "signed")) return;
  console.log(`  Sign-in needed at ${new URL(url).origin}; opening the Chrome window.`);
  const r = spawnSync("node", [script("signin.mjs"), url], { cwd: process.cwd(), stdio: "inherit", env: process.env });
  if (r.status !== 0) { await postEvent("failed", { message: "Nobody signed in, so the demo did not start" }); process.exit(1); }
};
const startUrl = job.url || cfg.url || null;
if (startUrl) await ensureSignin(startUrl);

// ── What the planner works from ──────────────────────────────────────────
say("Reading your rules…");
run("rules.mjs", [dir]);
const rules = (() => { try { return JSON.parse(fs.readFileSync(path.resolve(".recorder", "rules.json"), "utf8")); } catch { return { version: 0, lines: [] }; } })();

// THE CODE FOLDER (1.22.0, founder 2026-10-16): the folder bound to this site with `demobite repo <site>`
// (the listener passes it as DEMOBITES_CODE_DIR), else the folder the listener runs in.
const CODE_DIR = process.env.DEMOBITES_CODE_DIR ? path.resolve(process.env.DEMOBITES_CODE_DIR) : process.cwd();
// THE CODE ON GITHUB (1.25.0, founder 2026-10-17: "the game's going to be only GitHub"): when the job carries the
// repository the workspace chose for its site, the files come from GitHub through the server (read-only, per
// call, never stored here); the folder on this machine is not used for that site.
const ghRepo = typeof job.code_repo === "string" && job.code_repo ? job.code_repo : null;
const localOn = !process.env.DEMOBITES_NO_CODE && spawnSync("git", ["rev-parse", "--is-inside-work-tree"], { encoding: "utf8", cwd: CODE_DIR }).status === 0;
const codeOn = Boolean(ghRepo) || localOn;
const codeApi = async (body) => {
  try {
    const res = await fetch(`${base}/api/recorder/agent/code`, { method: "PUT", headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.api_key}` }, body: JSON.stringify({ job_id: process.env.RECORDER_JOB, ...body }) });
    const d = await res.json().catch(() => ({}));
    return typeof d.text === "string" ? d.text : `(GitHub could not be read${d.error ? `: ${d.error}` : ""})`;
  } catch (e) { return `(GitHub could not be read: ${e.message})`; }
};
const SECRET_RE = /(^|\/)(\.env(\..*)?|.*\.(pem|key|p12|pfx|crt)|.*secret.*|.*credential.*|\.recorder\/.*|node_modules\/.*|\.git\/.*|.*\.lock|package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$/i;
const UI_RE = /(^|\/)(app|pages|routes|src|components|views|screens|navigation|nav|layouts?|lib\/(nav|routes|menu))(\/|$)|(^|\/)(route|router|routes|nav|navigation|sidebar|menu|layout|page)\.[jt]sx?$|\/page\.[jt]sx?$|\/layout\.[jt]sx?$|\/route\.[jt]s$/i;
const listFiles = async () => {
  if (ghRepo) return codeApi({ action: "list" });
  if (!codeOn) return "(no repository here, or code sharing is off)";
  const r = spawnSync("git", ["ls-files"], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024, cwd: CODE_DIR });
  if (r.status !== 0) return "(no repository here)";
  const all = r.stdout.split("\n").filter(Boolean).filter((f) => !SECRET_RE.test(f) && /\.(tsx?|jsx?|vue|svelte|html|mdx?)$/i.test(f));
  const ui = all.filter((f) => UI_RE.test(f));
  const picked = (ui.length ? ui : all).slice(0, 400);
  return `${picked.join("\n")}${all.length > picked.length ? `\n… ${all.length - picked.length} more files not listed` : ""}`;
};
let reads = 0;
const shared = [];
const readFile = async (rel) => {
  if (ghRepo) return codeApi({ action: "read", path: rel });
  if (!codeOn) return "Code sharing is off on this machine.";
  if (typeof rel !== "string" || !rel.trim()) return "path required";
  const abs = path.resolve(CODE_DIR, rel);
  if (!abs.startsWith(CODE_DIR + path.sep)) return "Outside the project.";
  const r = path.relative(CODE_DIR, abs);
  if (SECRET_RE.test(r)) return "Not that file.";
  if (reads >= 10) return "No more reads for this storyboard.";
  let text;
  try { text = fs.readFileSync(abs, "utf8"); } catch { return "No such file."; }
  reads++;
  shared.push(r);
  fs.appendFileSync(path.join(dir, "code-shared.log"), `${new Date().toISOString()} ${r} (${Math.min(text.length, 12000)} chars)\n`);
  return text.length > 12000 ? text.slice(0, 12000) + "\n… (cut at 12 KB)" : text;
};
const harvest = (urls) => {
  const ok = (Array.isArray(urls) ? urls : []).filter((u) => /^https?:\/\//.test(String(u))).slice(0, 4);
  if (!ok.length) return "urls required";
  const r = run("vocab.mjs", [dir, ...ok]);
  const out = `${r.stdout || ""}${r.stderr ? `\n${r.stderr}` : ""}`.trim();
  return out.length > 12000 ? out.slice(0, 12000) + "\n… (cut)" : out || "(nothing harvested)";
};
let peeks = 0;
const screenshot = (url) => {
  if (!/^https?:\/\//.test(String(url))) return [{ type: "text", text: "url required" }];
  const file = path.join(dir, `peek-${++peeks}.jpg`);
  const r = run("peek.mjs", [url, file]);
  const last = (r.stdout || "").trim().split("\n").filter((l) => l.startsWith("RESULT ")).pop();
  let meta = null; try { meta = JSON.parse(last.slice(7)); } catch { /* none */ }
  if (!meta || !fs.existsSync(file)) return [{ type: "text", text: `Could not open ${url}: ${(r.stderr || r.stdout || "").trim().split("\n").pop() || "no answer"}` }];
  return [
    { type: "text", text: `${meta.url} — "${meta.title}"` },
    { type: "image", source: { type: "base64", media_type: "image/jpeg", data: fs.readFileSync(file).toString("base64") } },
  ];
};
let explored = 0;
const explore = (from, lookingFor, depth) => {
  if (!/^https?:\/\//.test(String(from))) return [{ type: "text", text: "from (a url) required" }];
  const words = Array.isArray(lookingFor) ? lookingFor.join(",") : String(lookingFor || "");
  if (!words.trim()) return [{ type: "text", text: "looking_for required" }];
  if (++explored > 3) return [{ type: "text", text: "No more exploring for this storyboard; write it from what you saw." }];
  const exDir = path.join(dir, `explore-${explored}`);
  fs.mkdirSync(exDir, { recursive: true });
  const child = spawnSync("node", [script("explore.mjs"), from, "--for", words, "--depth", String(Math.min(3, Math.max(1, Number(depth) || 2))), "--out", exDir], { cwd: process.cwd(), encoding: "utf8", env: process.env, maxBuffer: 64 * 1024 * 1024 });
  const lines = (child.stdout || "").split("\n");
  // THE PERSON HEARS PHASES, NOT FINDINGS (founder 2026-10-18: "Nothing beyond the start page matched… you need to
  // control what you're showing to the user"): the exploration's lines stay in the log.
  for (const l of lines) if (l.startsWith("· ")) console.log(l);
  const last = lines.filter((l) => l.startsWith("RESULT ")).pop();
  let res = null; try { res = JSON.parse(last.slice(7)); } catch { /* none */ }
  if (!res) return [{ type: "text", text: `Exploring failed: ${(child.stderr || "").trim().split("\n").pop() || "no result"}` }];
  const content = [];
  const text = res.screens.map((sc, i) => `## Screen ${i + 1}: ${sc.title || sc.url}\n${sc.url}\nreached by: ${sc.how}${sc.dialog ? `\ndialog: ${sc.dialog}` : ""}\nheadings: ${sc.headings.join(" · ") || "(none)"}\ntabs: ${sc.tabs.join(" · ") || "(none)"}\nbuttons: ${sc.buttons.join(" · ") || "(none)"}${sc.fields.length ? `\nfields: ${sc.fields.join(" · ")}` : ""}${sc.controls?.length ? `\n${sc.dialog ? "the dialog's controls" : "controls"} (selectors: a button by button:has-text('…'), a combobox by [role=combobox][aria-label='…'], a field by its label with label:has-text('…') input; a dropdown is set with { action: "select", selector: <the combobox>, option: "<one of its options>" }):\n  ${sc.controls.join("\n  ")}` : ""}\nnav: ${sc.nav.slice(0, 25).join(" · ") || "(none)"}`).join("\n\n");
  content.push({ type: "text", text: `${text || "(no screens)"}${res.error ? `\n\n(stopped early: ${res.error})` : ""}\n\nScreenshots follow for the best matches, in that order.` });
  for (const sc of res.screens.slice(0, 3)) if (sc.shot && fs.existsSync(sc.shot)) content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: fs.readFileSync(sc.shot).toString("base64") } });
  return content;
};
// THE SCROLL LAW (founder's take of 2026-10-18 jumped instead of scrolling): the dry run reports where every
// click/hover/type target sat in the viewport (probe.mjs, the RESULT line). The geometry is kept with the camera
// steps it was measured on; when the planner hands in that same storyboard, a scroll step is placed before every
// target that sat below the fold (bottom > viewport − 120) or above it (top < 0), dy = top − 40% of the viewport,
// 900 ms, so the camera glides there instead of the correction jumping it into frame.
const FOLD_MARGIN = 120;
const FOLD_AT = 0.4;
let lastProbe = null; // { key, geometry: { steps: [...] } }
const cameraKey = (sb) => (sb?.steps || []).map((s) => [s.action, s.url || "", s.selector || "", s.option || "", typeof s.dy === "number" ? s.dy : ""].join("|")).join("\n");
const probe = (sb) => {
  if (!sb || !Array.isArray(sb.steps)) return "storyboard with steps[] required";
  const file = path.join(dir, "probe.json");
  fs.writeFileSync(file, JSON.stringify(sb, null, 2) + "\n");
  const r = run("probe.mjs", [file]);
  const all = (r.stdout || "").split("\n");
  const last = all.filter((l) => l.startsWith("RESULT ")).pop();
  let geometry = null; try { geometry = JSON.parse(last.slice(7)); } catch { /* an older probe, or it died */ }
  lastProbe = geometry ? { key: cameraKey(sb), geometry } : null;
  const text = all.filter((l) => !l.startsWith("RESULT ")).join("\n");
  let out = `${text}${r.stderr ? `\n${r.stderr}` : ""}`.trim();
  const below = foldScrolls(sb, geometry, true);
  if (below.length) out += `\n\nBelow the fold: ${below.map((b) => `step ${b.step} (${b.selector}, top ${b.top} of ${b.viewport})`).join("; ")}. When you hand in this storyboard unchanged, a scroll step (dy ${below.map((b) => b.dy).join(", ")}, 900 ms) is placed before each of them for you; or add your own and probe again.`;
  return out.length > 12000 ? out.slice(0, 12000) + "\n… (cut)" : out || "(no report)";
};
/** The scroll steps the geometry asks for. dryRun = true only lists them; otherwise they are spliced into sb.steps. */
const foldScrolls = (sb, geometry, dryRun = false) => {
  const found = [];
  if (!geometry || !Array.isArray(geometry.steps) || !Array.isArray(sb?.steps)) return found;
  const byStep = new Map(geometry.steps.map((g) => [g.step, g]));
  const steps = sb.steps;
  let offset = 0; // what the inserted scrolls have already moved the page by, on the same screen
  let lastUrl = null;
  const outSteps = [];
  for (const [i, s] of steps.entries()) {
    const g = byStep.get(i + 1);
    if (s.action === "goto") { offset = 0; lastUrl = null; }
    if (g) {
      if (lastUrl !== null && g.url !== lastUrl) offset = 0; // the probe navigated between the two targets
      lastUrl = g.url;
      const top = g.top - offset, bottom = g.bottom - offset;
      if (bottom > g.viewport - FOLD_MARGIN || top < 0) {
        const dy = Math.round(top - g.viewport * FOLD_AT);
        found.push({ step: i + 1, selector: g.selector, top: g.top, viewport: g.viewport, dy });
        if (!dryRun) outSteps.push({ action: "scroll", dy, ms: 900, frame: "wide", label: `bring ${String(g.selector).slice(0, 50)} into view`, inserted: "fold" });
        offset += dy;
      }
    }
    outSteps.push(s);
  }
  if (!dryRun && found.length) sb.steps = outSteps;
  return found;
};
const ACTIONS = new Set(["goto", "settle", "scroll", "click", "hover", "type", "expect", "select"]);
const validate = (sb) => {
  if (!sb || typeof sb !== "object") return "storyboard required";
  if (!Array.isArray(sb.steps) || !sb.steps.length) return "steps[] is empty";
  if (sb.steps[0].action !== "goto" || !sb.steps[0].url) return "the first step must be a goto with a url";
  for (const [i, s] of sb.steps.entries()) {
    const at = `step ${i + 1}`;
    if (!ACTIONS.has(s.action)) return `${at}: unknown action ${JSON.stringify(s.action)}`;
    if ((s.action === "click" || s.action === "hover" || s.action === "expect") && !s.selector) return `${at}: ${s.action} needs selector`;
    if (s.action === "type" && (!s.selector || typeof s.text !== "string")) return `${at}: type needs selector and text`;
    if (s.action === "select" && (!s.selector || typeof s.option !== "string" || !s.option.trim())) return `${at}: select needs selector (the dropdown's trigger) and option (the option's text)`;
    if (s.action === "scroll" && typeof s.dy !== "number") return `${at}: scroll needs numeric dy`;
    if (s.frame !== undefined && s.frame !== "close" && s.frame !== "wide") return `${at}: frame must be close or wide`;
  }
  if (sb.steps.length > 14) return "more than 14 steps; 5 to 8 is the law";
  // THE CAMERA'S CLOCK (founder 2026-10-15): the take may not run past 45 s. The estimate is the
  // camera's own (clock.mjs); the model gets the number and the cure.
  const est = estimateTake(sb.steps);
  if (est > 45) return `the camera would run this take about ${Math.round(est)} s; the law is 30 to 45. Cut words or steps: one line per idea, 3 to 6 narrated lines, no floor on a line, silence on the clicks; never pad, never add.`;
  return null;
};

// ── The loop with the planner ────────────────────────────────────────────
const relay = async (messages) => {
  for (let attempt = 0; attempt < 3; attempt++) {
    let res;
    try {
      res = await fetch(`${base}/api/recorder/agent`, { method: "PUT", headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.api_key}` }, body: JSON.stringify({ job_id: job.id, messages }) });
    } catch (e) { if (attempt === 2) throw e; await new Promise((r) => setTimeout(r, 3000)); continue; }
    if (res.ok) return res.json();
    const body = await res.json().catch(() => ({}));
    if (res.status === 429 || res.status === 409 || res.status === 404 || res.status === 401) throw new Error(body.error || `planner ${res.status}`);
    if (attempt === 2) throw new Error(body.error || `planner ${res.status}`);
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new Error("planner unreachable");
};
// Only the newest screenshots stay in the conversation; older ones become a note (the request body has a ceiling).
const prune = (messages) => {
  let seen = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const c = messages[i].content;
    if (!Array.isArray(c)) continue;
    for (const b of c) {
      if (b.type !== "tool_result" || !Array.isArray(b.content)) continue;
      for (let k = 0; k < b.content.length; k++) {
        if (b.content[k].type !== "image") continue;
        if (++seen > 4) b.content[k] = { type: "text", text: "(a screenshot shown earlier)" };
      }
    }
  }
};

const firstMessage = async () => {
  const vocab = startUrl ? harvest([startUrl]) : "(no starting address was given: find it from the brief, the code or by looking)";
  const parts = [
    `## The brief\n${job.brief}`,
    `## Starting address\n${startUrl || "(none given)"}`,
    `## The app's words on the starting screen\n${vocab}`,
    `## Workspace rules (version ${rules.version || 0})\n${rules.lines?.length ? rules.lines.map((l, i) => `${i + 1}. ${l}`).join("\n") : "(none)"}`,
    `## The project's files${ghRepo ? ` (the app's repository on GitHub, ${ghRepo}; read_file reads them there)` : codeOn ? " (this machine sits in the app's repository; read_file is on)" : " (no code here)"}\n${await listFiles()}`,
    // A RETAKE (founder 2026-10-15): the same demo again, because the app changed under it. The previous
    // storyboard is the base; the note says what to keep an eye on; the probe finds what moved.
    job.retake_of && job.storyboard
      ? `## This is a retake\nThe person wants the same demo filmed again, the same length and the same shots, because the app changed since. Their note: "${(job.retake_note || "no note").replace(/"/g, "'")}". ${job.storyboard.storyboard ? "Start from the previous storyboard below: keep its steps and its lines; probe it; fix only what no longer resolves or what the note names; then submit_storyboard. Never explore when the probe passes." : "Only the previous storyboard's lines survive (below): rebuild the same steps with the same lines, find the controls again, probe, then submit_storyboard."}\n\n## The previous storyboard\n${JSON.stringify(job.storyboard.storyboard ?? job.storyboard.steps ?? job.storyboard)}`
      : codeOn ? `Write the storyboard from the page's own words, probe it, fix it, probe again, then submit_storyboard. Read a file only when the page's words do not name a control you need; never as a first move. You have three dry runs and two minutes from the first one; when a control of the brief is not where you looked, ask_person at once: the person is there and knows the app.` : `There is no code: explore first (explore from the starting address, looking_for = the brief's nouns), then write the storyboard, probe it, fix it, probe again, then submit_storyboard. You have three dry runs and two minutes from the first one; when a control of the brief is not where you looked, ask_person at once: the person is there and knows the app.`,
  ];
  return parts.join("\n\n");
};

let storyboard = null;
let creates = "";
const messages = [{ role: "user", content: [{ type: "text", text: await firstMessage() }] }];
// THE PLANNING CAP (founder 2026-10-18, a 13-minute storyboard: "inconceivable"): the planner gets FOUR dry runs, or
// three minutes from the first one, whichever comes first. After that no probe runs; the next move is the storyboard
// as it stands, with the steps it could not find named in `unsure`, so the person answers the question instead of
// waiting while it rewrites and retries (that job: 18 dry runs, 13 model turns).
// THE PERSON LEADS (founder 2026-10-18: "if the planner gets stuck, he should put the customer into discussion…
// I wouldn't go more than 2 minutes"): three dry runs, or two minutes from the first, and the planner ASKS — one
// short question through the chat (ask_person); the answer comes back as the tool's result and the counters start
// again. The person is there and knows their app; a storyboard guessed in minute six is worth less than a question
// in minute two.
const CAP_PROBES = 3;
const CAP_MS = 2 * 60 * 1000;
let probes = 0;
let firstProbeAt = 0;
let asked = 0;
const capped = () => probes >= CAP_PROBES || (firstProbeAt && Date.now() - firstProbeAt > CAP_MS);
const CAP_TEXT = () => asked < 1
  ? `STOP (${probes} dry run${probes === 1 ? "" : "s"}, ${Math.round((Date.now() - (firstProbeAt || Date.now())) / 1000)} s since the first). No more dry runs, no more reading. Call ask_person NOW with ONE short question in plain words: what you were looking for, where you looked, and how they want to play it (where it is, or what to show instead). The person is there and knows the app. Their answer comes back as the result; then fix the storyboard from their words, probe once, and hand it in.`
  : `STOP. Hand in the storyboard NOW with submit_storyboard: keep every step that passed; a step that failed becomes a hover or a settle on the nearest element the page does have, or goes; name in \`unsure\` what you could not find.`;
/** The question goes to the chat; the planner waits here for the person's word (up to 30 minutes). */
const askPerson = async (text) => {
  const q = String(text || "").trim().slice(0, 600);
  if (!q) return "ask_person needs a question.";
  // ONE QUESTION, EVER (founder 2026-10-18: "at most one clarification… then go"; a second question three seconds
  // after one dry run left him stuck): once answered, the planner works with what it has and hands in the
  // storyboard, naming what it could not find in `unsure`. The person fixes it from the storyboard, not from a loop.
  if (asked >= 1) return "You asked once and they answered. No more questions: hand in the storyboard NOW with submit_storyboard — keep every step that passed, turn a step you could not place into a hover or a settle on the nearest element the page has, and name what you could not find in `unsure`.";
  say("Waiting for your answer.");
  if (!listening) return "(no chat here: decide yourself and hand in the storyboard)";
  await postEvent("question", { text: q });
  const started = Date.now();
  while (Date.now() - started < 30 * 60 * 1000) {
    const st = await poll();
    if (st?.status === "cancelled" || st?.status === "failed") { console.log("  The person cancelled."); process.exit(0); }
    if (st && st.status !== "waiting_answer") {
      const a = st.answer && typeof st.answer === "object" ? st.answer : null;
      asked += 1; probes = 0; firstProbeAt = 0;
      return a?.note ? `The person says: "${String(a.note).slice(0, 2000)}"` : "The person said to go on as you see fit.";
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
  return "No answer came in 30 minutes: hand in the storyboard as it stands, with what you could not find in unsure.";
};
const plan = async () => {
  say("Writing the storyboard…");
  storyboard = null;
  let nudged = false;
  for (let turn = 0; turn < 40; turn++) {
    prune(messages);
    const res = await relay(messages);
    const content = Array.isArray(res.content) ? res.content : [];
    messages.push({ role: "assistant", content });
    for (const b of content) if (b.type === "text" && b.text?.trim()) console.log(`· ${b.text.trim().split("\n")[0].replace(/^[#*\-\s]+/, "").slice(0, 140)}`);
    const uses = content.filter((b) => b.type === "tool_use");
    if (!uses.length) {
      if (storyboard) return;
      if (nudged) throw new Error("The planner stopped without a storyboard");
      nudged = true;
      messages.push({ role: "user", content: [{ type: "text", text: "Hand in the storyboard with submit_storyboard (after a probe that passed)." }] });
      continue;
    }
    const results = [];
    for (const u of uses) {
      const input = u.input || {};
      let out;
      try {
        const where = (u) => { try { const x = new URL(u); return (x.pathname === "/" ? x.host : x.pathname).slice(0, 60); } catch { return String(u || "").slice(0, 60); } };
        if (u.name === "list_files") { say(ghRepo ? `Looking through the code of ${ghRepo}…` : "Looking through the project's code…"); out = await listFiles(); }
        else if (u.name === "read_file") { say(`Reading ${String(input.path || "").slice(0, 80)}${ghRepo ? " on GitHub" : ""}…`); out = await readFile(input.path); }
        else if (u.name === "harvest_words") { say(`Learning the app's own names on ${(input.urls || []).length} page${(input.urls || []).length === 1 ? "" : "s"}, so the voice uses them…`); out = harvest(input.urls); }
        else if (u.name === "explore") { say(`Finding ${String(input.looking_for || "the brief's words").slice(0, 60)} in the app, from ${where(input.from)}…`); out = explore(input.from, input.looking_for, input.depth); }
        else if (u.name === "screenshot") { say(`Looking at ${where(input.url)}…`); out = screenshot(input.url); }
        else if (u.name === "ask_person") { out = await askPerson(input.question); }
        else if (u.name === "probe") {
          if (capped()) out = CAP_TEXT();
          else {
            probes += 1; if (!firstProbeAt) firstProbeAt = Date.now();
            say(`Trying the storyboard on the app, ${(input.storyboard?.steps || []).length} steps…`);
            out = probe(input.storyboard);
            if (capped()) out += `\n\n${CAP_TEXT()}`;
          }
        }
        else if (u.name === "submit_storyboard") {
          say("Handing you the storyboard…");
          // The fold scrolls go in before the clock is read, so the estimate is the take the camera will run.
          if (lastProbe && input.storyboard && lastProbe.key === cameraKey(input.storyboard)) {
            const added = foldScrolls(input.storyboard, lastProbe.geometry);
            if (added.length) console.log(`  Scroll steps placed before ${added.map((a) => `step ${a.step}`).join(", ")} (below the fold in the dry run).`);
          }
          const bad = validate(input.storyboard);
          if (bad) out = `Not accepted: ${bad}`;
          else { storyboard = input.storyboard; creates = typeof input.creates === "string" ? input.creates : ""; if (typeof input.unsure === "string" && input.unsure.trim()) storyboard.unsure = input.unsure.trim().slice(0, 240); out = "Accepted."; }
        } else out = `Unknown tool ${u.name}`;
      } catch (e) { out = `Tool failed: ${e.message}`; }
      results.push({ type: "tool_result", tool_use_id: u.id, content: typeof out === "string" ? [{ type: "text", text: out }] : out });
    }
    messages.push({ role: "user", content: results });
    if (storyboard) return;
  }
  throw new Error("The planner ran out of turns");
};

try {
  for (let revision = 0; revision < 4; revision++) {
    await plan();
    if (!storyboard.title) storyboard.title = job.brief.slice(0, 60);
    if (!storyboard.app) storyboard.app = cfg.app || (startUrl ? new URL(startUrl).hostname : "Demo");
    if (rules.version) storyboard.rulesVersion = rules.version;
    const sbFile = path.join(dir, "storyboard.json");
    fs.writeFileSync(sbFile, JSON.stringify(storyboard, null, 2) + "\n");
    if (shared.length) console.log(`  Files the planner read: ${shared.join(", ")}`);
    // The sign-in for the storyboard's own address, when it differs from the start.
    const sbUrl = storyboard.steps?.[0]?.url || storyboard.url;
    if (sbUrl && (!startUrl || new URL(sbUrl).origin !== new URL(startUrl).origin)) await ensureSignin(sbUrl);
    // The box goes to the app; the person's word comes back.
    const w = run("storyboard.mjs", ["await", sbFile]);
    const answer = (w.stdout || "").trim().split("\n").pop() || "";
    if (answer === "cancelled" || w.status === 2) { console.log("  The person cancelled."); process.exit(0); }
    if (answer.startsWith("change:")) {
      const note = answer.slice(7).trim();
      say("Changing the storyboard with your note…");
      messages.push({ role: "user", content: [{ type: "text", text: `The person asked for a change: "${note}". Revise the storyboard, probe it, and submit_storyboard again.` }] });
      continue;
    }
    break;
  }
} catch (e) {
  console.error(`  ! ${e.message}`);
  await postEvent("failed", { message: `The storyboard could not be written: ${String(e.message).slice(0, 160)}` });
  process.exit(1);
}

// ── The take ─────────────────────────────────────────────────────────────
const sbFile = path.join(dir, "storyboard.json");
// EVERY PHASE IS STAMPED (founder's take of 2026-10-18: 46 s between the video on disk and the trim, unexplained;
// "why in God's name does it take us so long?"): the clock before each step and the seconds it took after, so the
// next take's log names where the minutes go.
const step = async (name, args, what) => {
  const t0 = Date.now();
  console.log(`  ${new Date(t0).toISOString()} ${what}…`);
  const r = spawnSync("node", [script(name), ...args], { cwd: process.cwd(), stdio: "inherit", env: process.env });
  console.log(`  ${new Date().toISOString()} ${what}: ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  if (r.status !== 0) { console.error(`  ! ${name} failed (exit ${r.status})`); if (r.status !== 3) await postEvent("failed", { message: `${what} did not finish` }); process.exit(1); }
};
const sb = JSON.parse(fs.readFileSync(sbFile, "utf8"));
if (Array.isArray(sb.prep) && sb.prep.length) await step("cleanup.mjs", [dir, "--prep"], "Preparing the data");
await step("record.mjs", [dir, sbFile], "Recording");
const declaresUndo = (Array.isArray(sb.cleanup) && sb.cleanup.length) || (Array.isArray(sb.steps) && sb.steps.some((s) => Array.isArray(s.undo) && s.undo.length)); // a step's undo[] (1.50.3) is cleanup too
if (declaresUndo) await step("cleanup.mjs", [dir], "Putting the data back");
await step("trim.mjs", [dir], "Trimming the take");
await step("calibrate.mjs", [dir], "Measuring the take");
await step("manifest.mjs", [dir], "Packing the take");
await step("upload.mjs", [dir, "--no-open"], "Delivering the take");
if (creates) console.log(`  ${creates}`);
process.exit(0);
