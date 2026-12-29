/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

test("Vercel skips backend-only and explicit skip commits, and builds frontend changes", t => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "vercel-ignore-"));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init"); git("config", "user.name", "Test"); git("config", "user.email", "test@example.invalid");
  fs.mkdirSync(path.join(cwd, "frontend"));
  fs.writeFileSync(path.join(cwd, "frontend/page.tsx"), "initial");
  const commit = message => { git("add", "."); git("commit", "-m", message); return git("rev-parse", "HEAD"); };
  const initial = commit("initial");
  fs.mkdirSync(path.join(cwd, "backend"));
  fs.writeFileSync(path.join(cwd, "backend/server.js"), "server");
  const backend = commit("backend only");
  const script = path.resolve(__dirname, "../scripts/vercel-ignore.cjs");
  const ignore = (previous, current) => spawnSync(process.execPath, [script], {
    cwd: path.join(cwd, "frontend"), env: { PATH: process.env.PATH, VERCEL_GIT_PREVIOUS_SHA: previous, VERCEL_GIT_COMMIT_SHA: current },
  }).status;
  assert.equal(ignore(initial, backend), 0);
  fs.writeFileSync(path.join(cwd, "frontend/page.tsx"), "changed");
  const frontend = commit("frontend change");
  assert.equal(ignore(backend, frontend), 1);
  assert.equal(ignore("", frontend), 1, "first build must run");
  assert.equal(ignore("deadbeef", frontend), 1, "missing history must run");
  assert.equal(ignore(frontend, frontend), 1, "empty diff must build");
  fs.writeFileSync(path.join(cwd, "README.md"), "deployment settings");
  const rootChange = commit("root config change");
  assert.equal(ignore(frontend, rootChange), 1, "changes outside backend must build");
  fs.renameSync(path.join(cwd, "frontend/page.tsx"), path.join(cwd, "backend/page.tsx"));
  const moved = commit("move frontend file into backend");
  assert.equal(ignore(rootChange, moved), 1, "frontend deletions must build");
  fs.writeFileSync(path.join(cwd, "frontend/page.tsx"), "skip");
  const skipped = commit("docs [skip vercel]");
  assert.equal(ignore(moved, skipped), 0);
});
