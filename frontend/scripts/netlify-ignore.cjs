/* eslint-disable @typescript-eslint/no-require-imports */
// Netlify: exit 0 omite el build; exit 1 lo ejecuta. Ante dudas, construir.
const { execFileSync, spawnSync } = require("node:child_process");
try {
  const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
  const message = execFileSync("git", ["log", "-1", "--format=%B"], { cwd: root, encoding: "utf8" });
  if (/\[skip netlify\]/i.test(message)) process.exit(0);
  const previous = process.env.CACHED_COMMIT_REF;
  const current = process.env.COMMIT_REF;
  if (!previous || !current || !/^[a-f0-9]{7,40}$/i.test(previous) || !/^[a-f0-9]{7,40}$/i.test(current)) process.exit(1);
  const diff = spawnSync("git", ["diff", "--quiet", previous, current, "--", "frontend/", "netlify.toml"], { cwd: root });
  process.exit(diff.status === 0 ? 0 : 1);
} catch { process.exit(1); }
