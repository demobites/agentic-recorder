#!/usr/bin/env node
// demobite rec — records your shell session as a pty byte TAPE (what you typed and everything the terminal drew,
// with timestamps), never pixels. Nothing is re-executed, ever. On exit it asks once, "Send to DemoBites? [Y/n]";
// the tape stays on this machine until you say Y. DemoBites reads the tape into acts, you approve the cut once, and
// the demo is synthesized in the DemoBites terminal with a copy button per command.
//
//   demobite rec [--title "…"]      record a session; `demobite stop` (or exit / Ctrl-D) finishes it
//   demobite stop                   end the recording: typed inside the recorded shell (the stop line is cut from
//                                   the tape) or from any other terminal (the tape ends where it is)
//   demobite rec --send <tape>      send a tape you kept earlier
//
// Tape v1: {version:1, cmd, cols, rows, term, started, duration, user, home, hostname, platform, shell, cwd,
//           events:[[t,"i"|"o",base64] | [t,"r",cols,rows]]}  — t in seconds from the start, 4 decimals.
// Dark input: at a password prompt (the pty in line mode with echo off) keystrokes are NOT written to the tape.
// The hard stop is 30 minutes (DEMOBITE_REC_MAX_SECONDS for tests).
// Runs under the launcher (`demobite rec`), which installs node-pty once beside the skill's tools and points
// DEMOBITE_PTY_DIR at it; Windows (ConPTY) comes later.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import readline from "node:readline";
import { createRequire } from "node:module";
import { execFileSync, spawnSync } from "node:child_process";

const argv = process.argv.slice(2);
const flag = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] ?? "" : undefined; };
const ok = (m) => console.log(`  ✓ ${m}`);
const warn = (m) => console.log(`  ! ${m}`);
const HELP = `
  demobite rec [--title "…"]     record your shell session
  demobite stop                  finish it — typed where you are recording, or from any other terminal
                                 (exit / Ctrl-D in the recorded shell finishes it too)
  demobite rec --send <tape>     send a tape you kept earlier
  demobite rec --help

  What is recorded: the bytes you type and the bytes the terminal draws, with timestamps — never pixels, nothing is
  re-executed. ssh, docker, tmux, vim, Claude Code: all one tape. Keystrokes typed at a password prompt are never
  written. The tape stays on this machine until you answer Y to "Send to DemoBites?".
  Where it goes: .recorder/terminal/<stamp>.json in the folder you started from. Hard stop: 30 minutes.
  (Without the installer: npx demobite rec.)
`;
if (argv.includes("--help") || argv.includes("-h")) { console.log(HELP); process.exit(0); }

const pkgRoot = process.env.DEMOBITE_PKG_ROOT || path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const APP = "https://app.demobites.com";
// THE MACHINE'S CONNECTION (founder 2026-10-29, a tape from ~ went to a production login): the folder's own
// key first, else the listener's (<home>/home/.recorder/config.json — the machine paired from the app's Terminal
// tab). Only a machine with neither starts a login.
const readJsonFile = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
const listenerHome = path.join(process.env.DEMOBITE_HOME || path.join(os.homedir(), ".demobite"), "home");
const readCfg = () => readJsonFile(path.join(process.cwd(), ".recorder", "config.json")) ?? readJsonFile(path.join(listenerHome, ".recorder", "config.json"));
const fmt = (s) => s >= 60 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}` : `${s.toFixed(0)} s`;

// ── sending ───────────────────────────────────────────────────────────────────
// PUT <base>/api/terminal/recordings  { tape: base64(gzip(json)), tape_encoding: "gzip-base64", title? }
// → 201 { recording_id, status }. The body cap is 4.5 MB; the app refuses tapes over 25 MB decoded or over 30 minutes.
async function send(tapePath, title) {
  let cfg = readCfg();
  if (!cfg?.api_key) {
    console.log("\n  Not connected yet — linking this machine to DemoBites first…\n");
    const r = spawnSync(process.execPath, [path.join(pkgRoot, "skill", "scripts", "login.mjs")], { stdio: "inherit", cwd: process.cwd() });
    if (r.status !== 0) return false;
    cfg = readCfg();
  }
  if (!cfg?.api_key) { warn("Login did not complete — run: demobite login"); return false; }
  const base = (cfg.base || APP).replace(/\/$/, "");
  const packed = zlib.gzipSync(fs.readFileSync(tapePath), { level: 9 }).toString("base64");
  if (packed.length > 4.2 * 1024 * 1024) { warn(`This tape is too large to send (${(packed.length / 1048576).toFixed(1)} MB packed; the limit is 4.5 MB). Record a shorter session.`); return false; }
  let res, body;
  try {
    res = await fetch(`${base}/api/terminal/recordings`, { method: "PUT", headers: { "content-type": "application/json", authorization: `Bearer ${cfg.api_key}` }, body: JSON.stringify({ tape: packed, tape_encoding: "gzip-base64", ...(title ? { title } : {}) }) });
    body = await res.json().catch(() => ({}));
  } catch (e) { warn(`Could not reach ${base} (${e.message}). The tape is kept: ${path.relative(process.cwd(), tapePath)}`); return false; }
  if (res.status === 401) { warn("This machine's key was refused — run: demobite login, then: demobite rec --send " + path.relative(process.cwd(), tapePath)); return false; }
  if (!res.ok) { warn(`DemoBites refused the tape (${res.status}${body?.error ? ": " + body.error : ""}). It is kept: ${path.relative(process.cwd(), tapePath)}`); return false; }
  ok(`Sent. DemoBites is reading it — approve the cut here:\n\n    ${base}/demos/terminal/${body.recording_id}\n\n  Your library: ${base}/demos\n`);
  return true;
}
const ask = (q) => new Promise((r) => { const rl = readline.createInterface({ input: process.stdin, output: process.stdout }); rl.question(q, (a) => { rl.close(); r(a.trim()); }); });
async function offer(tapePath, title) {
  const a = await ask("  Send to DemoBites? [Y/n] ");
  if (a === "" || /^y/i.test(a)) return send(tapePath, title);
  console.log(`  Kept on this machine: ${path.relative(process.cwd(), tapePath)}\n  Send it later with: demobite rec --send ${path.relative(process.cwd(), tapePath)}\n`);
  return false;
}

if (flag("--send") !== undefined) {
  const f = path.resolve(flag("--send"));
  if (!fs.existsSync(f)) { warn(`No tape at ${f}`); process.exit(2); }
  try { const t = JSON.parse(fs.readFileSync(f, "utf8")); if (t.version !== 1 || !Array.isArray(t.events)) throw 0; } catch { warn(`${f} is not a DemoBites tape`); process.exit(2); }
  process.exit((await send(f, flag("--title"))) ? 0 : 1);
}

// ── recording ─────────────────────────────────────────────────────────────────
if (process.platform === "win32") { warn("Terminal recording on Windows is coming; today it needs macOS or Linux."); process.exit(2); }
if (!process.stdin.isTTY || !process.stdout.isTTY) { warn("demobite rec needs a terminal (run it in your shell, not through a pipe)."); process.exit(2); }
if (process.env.DEMOBITE_REC) { warn("You are already recording — type demobite stop, or leave this shell, to finish."); process.exit(2); }
const ptyDir = process.env.DEMOBITE_PTY_DIR || path.join(os.homedir(), ".claude", "skills", "agentic-recorder");
let pty;
try { pty = createRequire(path.join(ptyDir, "package.json"))("node-pty"); }
catch (e) { warn(`node-pty is not installed beside the recorder (${e.message}). Run: demobite rec`); process.exit(1); }
// node-pty 1.1.0's prebuilt spawn-helper comes out of the npm tarball without its exec bit; without it every spawn
// fails with "posix_spawnp failed". Self-heal on every run (one stat).
try { const h = path.join(ptyDir, "node_modules", "node-pty", "prebuilds", `${process.platform}-${process.arch}`, "spawn-helper"); if (fs.existsSync(h) && !(fs.statSync(h).mode & 0o111)) fs.chmodSync(h, 0o755); } catch {}

const title = flag("--title");
const shell = process.env.SHELL || "/bin/sh";
const cmd = [shell, "-l"];
const term = process.env.TERM || "xterm-256color";
const cols0 = process.stdout.columns || 80, rows0 = process.stdout.rows || 24;
let cols = cols0, rows = rows0;
const limit = Number(process.env.DEMOBITE_REC_MAX_SECONDS || 1800);
const started = new Date();
// local-time stamp, and a suffix if two sessions start within the same second
const two = (n) => String(n).padStart(2, "0");
const stamp = `${started.getFullYear()}${two(started.getMonth() + 1)}${two(started.getDate())}-${two(started.getHours())}${two(started.getMinutes())}${two(started.getSeconds())}`;
const outDir = path.join(process.cwd(), ".recorder", "terminal");
let tapePath = path.join(outDir, `${stamp}.json`);
for (let n = 2; fs.existsSync(tapePath); n++) tapePath = path.join(outDir, `${stamp}-${n}.json`);
const t0 = process.hrtime.bigint();
const now = () => Math.round(Number(process.hrtime.bigint() - t0) / 1e5) / 1e4;
const events = [];
let keys = 0, dark = 0, stoppedByLimit = false, stoppedByDoor = null, finished = false;
// THE STOP DOORS (founder 2026-10-29: "why wouldn't we have a stop rec"): `demobite stop` typed inside the recorded
// shell finds this process by DEMOBITE_REC_PID and sends SIGUSR1 (the stop line itself is cut from the tape);
// from any other terminal it finds it by <home>/rec.json and sends SIGUSR2 (the tape ends where it is).
const HOME = process.env.DEMOBITE_HOME || path.join(os.homedir(), ".demobite");
const REC = path.join(HOME, "rec.json");
console.log("  ● Recording. Type demobite stop, or exit, to finish.\n");

const p = pty.spawn(cmd[0], cmd.slice(1), { name: term, cols, rows, cwd: process.cwd(), env: { ...process.env, DEMOBITE_REC: "1", DEMOBITE_REC_PID: String(process.pid) }, encoding: null });
try { fs.mkdirSync(HOME, { recursive: true }); fs.writeFileSync(REC, JSON.stringify({ pid: process.pid, started: started.toISOString(), cwd: process.cwd(), tape: tapePath }, null, 2) + "\n"); } catch {}

// A password prompt is the pty in LINE mode with echo off (getpass, sudo, ssh, `read -s`: -echo and icanon). A line
// editor or a TUI (zsh, bash readline, vim, Claude Code) is in RAW mode (-icanon) and echoes by itself, so its keys
// belong on the tape. The termios is read with stty on the slave; it only changes when the program does something,
// which prints, so it is re-read after output and cached in between (one spawn per prompt, not per keystroke).
const stty = process.platform === "darwin" ? ["-f", p.ptsName, "-a"] : ["-F", p.ptsName, "-a"];
let darkNow = false, outputSince = true;
const isDark = () => {
  if (!outputSince) return darkNow;
  outputSince = false;
  try { const s = execFileSync("stty", stty, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); darkNow = /(^|\s)-echo(\s|$)/.test(s) && !/(^|\s)-icanon(\s|$)/.test(s); if (process.env.DEMOBITE_REC_DEBUG) fs.appendFileSync(process.env.DEMOBITE_REC_DEBUG, `${now()} dark=${darkNow} ${s.replace(/\s+/g, " ")}\n`); }
  catch (e) { if (process.env.DEMOBITE_REC_DEBUG) fs.appendFileSync(process.env.DEMOBITE_REC_DEBUG, `${now()} stty failed: ${e.message}\n`); }
  return darkNow;
};

process.stdin.setRawMode(true); process.stdin.resume();
// the termios is read BEFORE the bytes go in: the program reacts to a keystroke within a millisecond (readline
// cooks the line on Enter, `read -s` restores echo), so a check after the write would see the state after the key
const onKey = (buf) => { const d = isDark(); p.write(buf); if (!d) { events.push([now(), "i", buf.toString("base64")]); keys++; } else dark++; };
process.stdin.on("data", onKey);
p.onData((buf) => { process.stdout.write(buf); events.push([now(), "o", Buffer.from(buf).toString("base64")]); outputSince = true; });
const onResize = () => { cols = process.stdout.columns || cols; rows = process.stdout.rows || rows; p.resize(cols, rows); events.push([now(), "r", cols, rows]); };
process.stdout.on("resize", onResize);
const timer = setTimeout(() => { stoppedByLimit = true; p.kill("SIGHUP"); }, limit * 1000);
for (const sig of ["SIGTERM", "SIGHUP"]) process.on(sig, () => { try { p.kill("SIGHUP"); } catch {} });
process.on("SIGUSR1", () => { stoppedByDoor = "inside"; setTimeout(() => { try { p.kill("SIGHUP"); } catch {} }, 200); });
process.on("SIGUSR2", () => { stoppedByDoor = "outside"; try { p.kill("SIGHUP"); } catch {} });
// The stop line, cut: the input events after the previous Enter up to the last one (the keystrokes of
// `demobite stop`), and everything drawn from the first of them on — the tape ends at the prompt before it.
const cutStopLine = () => {
  let last = -1; for (let i = events.length - 1; i >= 0; i--) if (events[i][1] === "i") { last = i; break; }
  if (last < 0) return;
  let first = last;
  for (let i = last - 1; i >= 0; i--) { const e = events[i]; if (e[1] !== "i") continue; if (Buffer.from(e[2], "base64").toString().includes("\r")) break; first = i; }
  const typed = events.slice(first, last + 1).filter((e) => e[1] === "i").map((e) => Buffer.from(e[2], "base64").toString()).join("");
  if (!/stop/.test(typed)) return;
  events.splice(first);
};

async function finish() {
  if (finished) return; finished = true;
  clearTimeout(timer);
  process.stdin.off("data", onKey); process.stdout.off("resize", onResize);
  try { process.stdin.setRawMode(false); } catch {}
  try { const r = JSON.parse(fs.readFileSync(REC, "utf8")); if (r.pid === process.pid) fs.rmSync(REC, { force: true }); } catch {}
  if (stoppedByDoor === "inside") cutStopLine();
  const duration = stoppedByDoor === "inside" && events.length ? events[events.length - 1][0] : now();
  // cols/rows are the size the session started with; resizes are on the tape as "r" events
  const tape = { version: 1, cmd, cols: cols0, rows: rows0, term, started: started.toISOString(), duration,
    user: os.userInfo().username, home: os.homedir(), hostname: os.hostname().replace(/\.local$/, ""), platform: process.platform, shell, cwd: process.cwd(), events };
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(tapePath, JSON.stringify(tape));
  const why = stoppedByLimit ? ` · stopped at the ${limit >= 60 ? `${Math.round(limit / 60)}-minute` : `${limit}-second`} limit` : stoppedByDoor ? " · stopped with demobite stop" : "";
  console.log(`\n\n  ✓ Recorded ${fmt(duration)} · ${keys} keystrokes${dark ? ` (${dark} dark, not written)` : ""} · ${events.filter((e) => e[1] === "o").length} screen updates${why}`);
  console.log(`    ${path.relative(process.cwd(), tapePath)}\n`);
  if (!events.some((e) => e[1] === "i")) { console.log("  Nothing was typed, so there is nothing to send. The tape is kept.\n"); process.exit(0); }
  const sent = await offer(tapePath, title);
  process.exit(sent ? 0 : 0);
}
p.onExit(() => finish());
