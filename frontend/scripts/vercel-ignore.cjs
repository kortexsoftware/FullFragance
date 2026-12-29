/* eslint-disable @typescript-eslint/no-require-imports */
// Vercel Ignored Build Step: 0 omite el build; 1 lo ejecuta. Ante dudas, construir.
const { execFileSync, spawnSync } = require("node:child_process");
try {
  const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
  const message = execFileSync("git", ["log", "-1", "--format=%B"], { cwd: root, encoding: "utf8" });
  if (/\[skip vercel\]/i.test(message)) process.exit(0);
  const previous = process.env.VERCEL_GIT_PREVIOUS_SHA;
  const current = process.env.VERCEL_GIT_COMMIT_SHA;
  if (!previous || !current || !/^[a-f0-9]{7,40}$/i.test(previous) || !/^[a-f0-9]{7,40}$/i.test(current)) process.exit(1);
  const diff = spawnSync("git", ["diff", "--name-only", "--no-renames", "-z", previous, current], { cwd: root, encoding: "utf8" });
  if (diff.status !== 0) process.exit(1);
  const files = diff.stdout.split("\0").filter(Boolean);
  process.exit(files.length > 0 && files.every(file => file.startsWith("backend/")) ? 0 : 1);
} catch { process.exit(1); }
