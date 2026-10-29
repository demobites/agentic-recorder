// node test/rec.test.mjs — drives `demobite rec` inside a pty against a mock of the DemoBites upload door.
// Isolated: HOME is a temp dir (node-pty is linked in, so nothing is installed), the cwd is a temp project with a
// test key in .recorder/config.json, the "app" is a local server. Needs: DEMOBITE_PTY_DIR → a dir whose node_modules
// has node-pty (the test links it into the temp home so the launcher skips its one-time install).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import zlib from "node:zlib";
import { createRequire } from "node:module";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const ptyDir = process.env.DEMOBITE_PTY_DIR; if (!ptyDir) { console.log("set DEMOBITE_PTY_DIR to a dir with node_modules/node-pty"); process.exit(2); }
const pty = createRequire(path.join(ptyDir, "package.json"))("node-pty");
{ const h = path.join(ptyDir, "node_modules", "node-pty", "prebuilds", `${process.platform}-${process.arch}`, "spawn-helper"); if (fs.existsSync(h) && !(fs.statSync(h).mode & 0o111)) fs.chmodSync(h, 0o755); }   // the same self-heal rec.mjs does
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "demobite-rec-"));
const home = path.join(tmp, "home"), proj = path.join(tmp, "proj");
fs.mkdirSync(path.join(home, ".claude", "skills", "agentic-recorder"), { recursive: true });
fs.symlinkSync(path.join(ptyDir, "node_modules"), path.join(home, ".claude", "skills", "agentic-recorder", "node_modules"));
fs.mkdirSync(path.join(proj, ".recorder"), { recursive: true });
let fails = 0; const check = (name, ok, extra = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${extra ? " · " + extra : ""}`); if (!ok) fails++; };

// the mock upload door
const KEY = "dbrec_test_" + Math.random().toString(36).slice(2);
const received = [];
const app = http.createServer((req, res) => {
  const chunks = []; req.on("data", (c) => chunks.push(c)); req.on("end", () => {
    const auth = req.headers.authorization === `Bearer ${KEY}`;
    if (req.method !== "PUT" || req.url !== "/api/terminal/recordings") { res.writeHead(404); return res.end(); }
    if (!auth) { res.writeHead(401, { "content-type": "application/json" }); return res.end(JSON.stringify({ error: "bad key" })); }
    const body = JSON.parse(Buffer.concat(chunks).toString());
    received.push({ auth, body, tape: JSON.parse(zlib.gunzipSync(Buffer.from(body.tape, "base64")).toString()) });
    res.writeHead(201, { "content-type": "application/json" }); res.end(JSON.stringify({ recording_id: 42, status: "uploaded" }));
  });
});
await new Promise((r) => app.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${app.address().port}`;
fs.writeFileSync(path.join(proj, ".recorder", "config.json"), JSON.stringify({ base, api_key: KEY, workspace: 1 }));

// one scripted session: steps = [[text to wait for on screen (or null: just wait `delay` ms), text to type], ...]
function session(args, steps, env = {}) {
  return new Promise((resolve) => {
    const p = pty.spawn(process.execPath, [path.join(root, "launcher", "index.mjs"), "rec", ...args], {
      name: "xterm-256color", cols: 100, rows: 30, cwd: proj,
      env: { PATH: process.env.PATH, HOME: home, TERM: "xterm-256color", SHELL: "/bin/bash", DEMOBITE_PTY_DIR: ptyDir, ...env },
    });
    let out = "", k = 0, cursor = 0, timed = false;
    const tick = () => {
      while (k < steps.length) {
        const [wait, type, delay] = steps[k];
        if (wait == null) { if (timed) return; timed = true; setTimeout(() => { timed = false; k++; if (type != null) p.write(type); tick(); }, delay ?? 500); return; }
        const at = out.indexOf(wait, cursor); if (at < 0) return;
        cursor = at + wait.length; k++;
        if (type != null) setTimeout(() => p.write(type), 120);
      }
    };
    p.onData((d) => { out += d; tick(); });
    p.onExit(({ exitCode }) => resolve({ out, exitCode }));
    setTimeout(() => p.kill(), 60000);
  });
}
const tapes = () => fs.readdirSync(path.join(proj, ".recorder", "terminal")).filter((f) => f.endsWith(".json")).map((f) => path.join(proj, ".recorder", "terminal", f)).sort();
const decode = (tape, kind) => tape.events.filter((e) => e[1] === kind).map((e) => Buffer.from(e[2], "base64").toString()).join("");

// 1. help
const h = await session(["--help"], []);
check("help prints the usage", h.out.includes("demobite rec [--title") && !/npx demobite rec \[/.test(h.out) && h.exitCode === 0);

// 2. record, say Y: the tape goes up gzip-base64 with the key, the questionnaire URL is printed
const s1 = await session(["--title", "Hello tape"], [
  ["$ ", "echo hello from the tape\r"],
  ["hello from the tape", null], ["$ ", "exit\r"],
  ["Send to DemoBites? [Y/n]", "\r"],
]);
check("session ends with the question", s1.out.includes("Recorded") && s1.out.includes("Send to DemoBites? [Y/n]"));
check("Y sends and prints the questionnaire URL", s1.out.includes(`${base}/demos/terminal/42`) && s1.exitCode === 0, s1.out.split("\n").filter((l) => l.includes("demos/terminal")).join(" ").trim());
check("one upload with the key", received.length === 1 && received[0].auth);
const up = received[0];
check("body: gzip-base64 + title", up.body.tape_encoding === "gzip-base64" && up.body.title === "Hello tape" && typeof up.body.tape === "string");
const t = up.tape;
check("tape v1 with the metadata", t.version === 1 && t.cols === 100 && t.rows === 30 && t.term === "xterm-256color" && typeof t.started === "string" && t.duration > 0 &&
  t.user === os.userInfo().username && t.home === home && t.hostname === os.hostname().replace(/\.local$/, "") && t.platform === process.platform && t.shell === "/bin/bash" && t.cwd === fs.realpathSync(proj) && JSON.stringify(t.cmd) === JSON.stringify(["/bin/bash", "-l"]),
  JSON.stringify({ cols: t.cols, rows: t.rows, shell: t.shell, cmd: t.cmd, duration: t.duration }));
check("keystrokes on the tape", decode(t, "i").includes("echo hello from the tape\r") && decode(t, "i").includes("exit\r"));
check("screen bytes on the tape", decode(t, "o").includes("hello from the tape"));
check("timestamps monotone, 4 decimals", t.events.every((e, i) => !i || e[0] >= t.events[i - 1][0]) && t.events.every((e) => Math.abs(e[0] * 1e4 - Math.round(e[0] * 1e4)) < 1e-6));
check("tape also kept locally", tapes().length === 1 && JSON.parse(fs.readFileSync(tapes()[0], "utf8")).events.length === t.events.length);
const tape1 = tapes()[0];

// 3. a dark password, then n: the secret is on no event, the tape stays local, nothing is sent
const secret = "s3cr3t-" + Math.random().toString(36).slice(2, 8);
const s2 = await session([], [
  ["$ ", "read -s pw; echo typed ${#pw} chars\r"],
  [null, `${secret}\r`, 700],
  ["typed " + secret.length + " chars", null], ["$ ", "exit\r"],
  ["Send to DemoBites? [Y/n]", "n\r"],
]);
const kept = tapes().filter((f) => f !== tape1);   // run 2's tape (the events are base64, so never grep the file for text)
check("dark run: the shell got the secret", s2.out.includes(`typed ${secret.length} chars`));
check("dark run: the secret is on no event", kept.length === 1 && !JSON.parse(fs.readFileSync(kept[0], "utf8")).events.some((e) => e[1] !== "r" && Buffer.from(e[2], "base64").toString().includes(secret)));
check("dark run: counted as dark", /\(\d+ dark, not written\)/.test(s2.out), (s2.out.match(/\(\d+ dark[^)]*\)/) || [])[0]);
check("n keeps the tape and says where", s2.out.includes("Kept on this machine: .recorder/terminal/") && received.length === 1 && s2.exitCode === 0);

// 4. --send of the kept tape
const rel = path.relative(proj, kept[0]);
const s3 = await session(["--send", rel], []);
check("--send uploads a kept tape", received.length === 2 && s3.out.includes("demos/terminal/42") && s3.exitCode === 0);

// 5. the hard stop (2 s for the test) and the nested guard
const s4 = await session([], [
  ["$ ", `node ${path.join(root, "launcher", "index.mjs")} rec\r`],
  ["already recording", null],
  ["Send to DemoBites? [Y/n]", "n\r"],
], { DEMOBITE_REC_MAX_SECONDS: "3" });
check("nested rec refuses", s4.out.includes("You are already recording"));
check("the hard stop ends the session", s4.out.includes("stopped at the 3-second limit") && s4.out.includes("Kept on this machine"), (s4.out.match(/Recorded[^\n]*/) || [])[0]);

app.close();
console.log(fails ? `\n${fails} FAILED · ${tmp}` : `\nall good · ${tmp}`);
process.exit(fails ? 1 : 0);
