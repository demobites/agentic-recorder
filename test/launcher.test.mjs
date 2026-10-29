// node --test test/launcher.test.mjs — the map (founder 2026-10-29): `demobite help` and bare `demobite` on an
// installed machine print the commands and nothing else happens. Isolated: DEMOBITE_HOME is a temp dir, so no
// real lock, state or skill is read, and the service name is the temp home's own.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const launcher = path.join(root, "launcher", "index.mjs");
const run = (home, ...args) => spawnSync(process.execPath, [launcher, ...args], { encoding: "utf8", cwd: home, env: { ...process.env, DEMOBITE_HOME: home } });
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
const isMap = (out) => {
  assert.match(out, /^demobite v\d+\.\d+\.\d+ — the DemoBites agentic recorder\n/);
  for (const header of ["\nRecord terminal\n", "\nConnect\n", "\nSetup\n"]) assert.ok(out.includes(header), `section ${header.trim()}`);
  assert.ok(!/demobite record|demobite retake/.test(out), "the old doors are off the map");
  for (const line of out.split("\n").filter((l) => /^  demobite /.test(l))) assert.ok(!line.includes(" · "), `one command per row: ${line}`);
  assert.match(out, /^  demobite rec\s+Record this terminal as a demo$/m);
  assert.match(out, /^  demobite stop\s+Finish the recording/m);
  assert.match(out, /^  demobite setup\s+Check and install everything/m);
  assert.match(out, /^  ○ Not connected\. Run the install line from the app's Terminal tab, or: demobite login$/m);
  assert.ok(!out.includes("✓"), "no installer checks");
  assert.ok(!out.includes("npx"), "demobite, never npx");
  assert.ok(!out.includes("Or ask your coding agent"), "no agent line: demos are filmed from the app");
  assert.match(out, /^Product demos are filmed from the app: open DemoBites → Demo Agent\. This machine does the filming\.$/m);
  assert.ok(!/\bpid\b/.test(out) && !out.includes("listen.log"), "never the pid or the log path");
};

test("demobite help prints the map and exits 0", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "demobite-map-"));
  for (const a of ["help", "--help", "-h"]) {
    const r = run(home, a);
    assert.equal(r.status, 0, `${a}: ${r.stderr}`);
    isMap(r.stdout);
  }
  assert.deepEqual(walk(home), [], "help writes nothing");
});

test("bare demobite on an installed machine prints the map, writes nothing", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "demobite-map-"));
  const skill = path.join(home, "skills", "agentic-recorder", "scripts", "plan.mjs");
  fs.mkdirSync(path.dirname(skill), { recursive: true });
  fs.writeFileSync(skill, "# agentic-recorder\n");
  const r = run(home);
  assert.equal(r.status, 0, r.stderr);
  isMap(r.stdout);
  assert.deepEqual(walk(home), [skill], "only the skill file we planted is there");
});

test("demobite status prints one fact per row, the user and the fresh product name", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "demobite-status-"));
  fs.writeFileSync(path.join(home, "listen.lock"), JSON.stringify({ pid: process.pid, since: "2026-10-29T00:00:00.000Z", cwd: home, service: true }));
  fs.writeFileSync(path.join(home, "state.json"), JSON.stringify({ at: new Date().toISOString(), name: "MacBook-Air-6", base: "https://dev.demobites.com", workspace: "Vision Defense", user: { email: "shai.wolkomir@gmail.com", name: "Shai Wolkomir" }, busy: false }));
  const r = run(home, "status");
  assert.equal(r.status, 0, r.stderr);
  const out = r.stdout;
  assert.match(out, /^  ● Connected as shai\.wolkomir@gmail\.com \(Shai Wolkomir\)$/m);
  assert.match(out, /^    - product\s+"Vision Defense"$/m);
  assert.match(out, /^    - server\s+dev\.demobites\.com$/m);
  assert.match(out, /^    - machine\s+"MacBook-Air-6" · since .* · v\d+\.\d+\.\d+$/m);
  assert.match(out, /^    - last check-in\s+\d+ s ago · idle$/m);
  assert.match(out, /^    - listener\s+login service · /m);
  assert.match(out, /^    - log\s+/m);
  for (const line of out.split("\n").slice(1).filter(Boolean)) assert.match(line, /^    - /, `every fact on its own dashed row: ${line}`);
  // the map's own line reads the same facts
  const m = run(home, "help").stdout;
  assert.match(m, /^  ● Connected as shai\.wolkomir@gmail\.com \(Shai Wolkomir\)\n    - name      "MacBook-Air-6"\n    - product   "Vision Defense"\n    - server    dev\.demobites\.com\n    - listener  login service$/m);
});

test("demobite stop with nothing running says so and exits 1", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "demobite-stop-"));
  const r = run(home, "stop");
  assert.equal(r.status, 1);
  assert.match(r.stdout, /No recording is running\. Start one with: demobite rec/);
});

test("record and retake say demos are filmed from the app", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "demobite-old-"));
  for (const a of ["record", "retake"]) {
    const r = run(home, a, "x");
    assert.equal(r.status, 2, a);
    assert.match(r.stdout, /Demos are filmed from the app now/);
    assert.ok(!r.stdout.includes("Record terminal"), "no map for a known old word");
  }
});
