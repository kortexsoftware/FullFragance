/* eslint-disable @typescript-eslint/no-require-imports -- Isolated component harness. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const { ApiError, session } = require("./load-source.cjs")(path.resolve(__dirname, "../src/shared/api/client.ts"));

// Runs the real guard once with /auth/me failing as given.
async function guardAfter(reason) {
  const result = { redirects: [], states: [], logouts: 0 };
  const imports = {
    react: { useState: initial => [initial, value => result.states.push(value)], useEffect: effect => { effect(); } },
    "next/link": () => null,
    "next/navigation": { usePathname: () => "/admin", useRouter: () => ({ replace: url => result.redirects.push(url) }) },
    "@/shared/api/client": { ApiError, api: { me: async () => { throw reason; } }, session: {
      ...session, hasToken: () => true,
      clearIfRejected: async error => { if (session.wasRejected(error)) result.logouts += 1; },
    } },
    "@/shared/auth/SessionContext": {}, "@/shared/components/BrandIcon": {}, "@/shared/theme/ThemeToggle": {},
    "../AdminContext": {}, "./AdminIcon": {}, "./admin.module.css": { default: {} },
  };
  const filename = path.resolve(__dirname, "../src/features/admin/components/AdminShell.tsx");
  const loaded = new Module(filename, module);
  loaded.require = name => name in imports ? imports[name] : require(name);
  loaded._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, filename);
  const guard = loaded.exports.AdminShell({ children: null });
  guard.type(guard.props);
  await new Promise(resolve => setImmediate(resolve));
  return result;
}

test("a rejected admin session (401, 403) is closed and sent to the login", async () => {
  for (const status of [401, 403]) {
    assert.deepEqual(await guardAfter(new ApiError("x", status)), { redirects: ["/admin/login"], states: [], logouts: 1 });
  }
});

test("network errors, rate limits and 5xx keep the admin session and offer a retry", async () => {
  for (const status of [0, 429, 500, 502, 503]) {
    assert.deepEqual(await guardAfter(new ApiError("x", status)), { redirects: [], states: [{ status: "unavailable" }], logouts: 0 });
  }
});
