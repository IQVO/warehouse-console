#!/usr/bin/env node
// check-dist.mjs: the BUILT console is what ships, so check that, not the sources. Run after `npm run build`
// (CI job `build`, `make check`). Budgets live in scripts/dist-budget.json.
//   1. entry points exist: dist/index.html names a script and a stylesheet that are on disk; the remote entry is there;
//   2. size budgets: per named chunk, per unnamed chunk, the CSS and the whole JS, raw and gzipped;
//   3. no duplicated runtime: react, react-dom, react-dom/client and react-router-dom are each DEFINED in exactly one
//      chunk (a second copy is what breaks hooks: two Reacts in one page);
//   4. Module Federation: react, react-dom, react-router-dom and @warehouse/ui-kit are declared singleton shared
//      modules, and the shell wins the negotiation (`shareStrategy: loaded-first`);
//   5. nothing dev-only or test-only reached the bundle: no devDependency (other than the build tools) is named in any
//      chunk, no test stub string, no source map reference.
// `--report` prints the size table and exits 0 (for choosing a budget).
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const assets = join(dist, "assets");
const budget = JSON.parse(readFileSync(join(root, "scripts", "dist-budget.json"), "utf8"));
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const problems = [];
const fail = (m) => problems.push(m);
const kb = (n) => `${(n / 1024).toFixed(1)} kB`;

if (!existsSync(join(dist, "index.html")) || !existsSync(assets)) {
  console.error("check-dist: dist/ is missing: run `npm run build` first");
  process.exit(1);
}

const files = readdirSync(assets).map((name) => {
  const bytes = readFileSync(join(assets, name));
  return { name, size: bytes.length, gzip: gzipSync(bytes).length, text: name.endsWith(".js") || name.endsWith(".css") ? bytes.toString("utf8") : "" };
});
const js = files.filter((f) => f.name.endsWith(".js"));
const css = files.filter((f) => f.name.endsWith(".css"));

if (process.argv.includes("--report")) {
  for (const f of [...js, ...css].sort((a, b) => b.size - a.size).slice(0, 12)) console.log(`${String(f.size).padStart(8)} ${String(f.gzip).padStart(7)}  ${f.name.slice(0, 90)}`);
  console.log(`${String(js.reduce((s, f) => s + f.size, 0)).padStart(8)} ${String(js.reduce((s, f) => s + f.gzip, 0)).padStart(7)}  TOTAL JS (${js.length} chunks)`);
  process.exit(0);
}

// 1. entry points
const html = readFileSync(join(dist, "index.html"), "utf8");
const script = /<script[^>]*\bsrc="\/assets\/([^"]+)"/.exec(html)?.[1];
const sheet = /<link[^>]*rel="stylesheet"[^>]*href="\/assets\/([^"]+)"/.exec(html)?.[1];
if (!script || !existsSync(join(assets, script))) fail(`dist/index.html names no entry script that exists (${script ?? "none"})`);
if (!sheet || !existsSync(join(assets, sheet))) fail(`dist/index.html names no stylesheet that exists (${sheet ?? "none"})`);
if (!readdirSync(dist).some((f) => /^remoteEntry.*\.js$/.test(f))) fail("dist/ has no remoteEntry*.js: the shell is no longer a federation host/remote");

// 2. size budgets
const claimed = new Set();
for (const rule of budget.chunks) {
  const matches = js.filter((f) => new RegExp(rule.match).test(f.name));
  if (matches.length === 0) fail(`budget "${rule.name}" matches no chunk (${rule.match}): the chunk was renamed or dropped; update scripts/dist-budget.json`);
  for (const f of matches) {
    claimed.add(f.name);
    if (f.size > rule.bytes) fail(`${rule.name} (${f.name.slice(0, 60)}) is ${kb(f.size)}, budget ${kb(rule.bytes)}`);
    if (f.gzip > rule.gzip) fail(`${rule.name} gzip is ${kb(f.gzip)}, budget ${kb(rule.gzip)}`);
  }
}
for (const f of js.filter((x) => !claimed.has(x.name))) {
  if (f.size > budget.defaultChunk.bytes) fail(`unnamed chunk ${f.name.slice(0, 70)} is ${kb(f.size)}, default budget ${kb(budget.defaultChunk.bytes)}: name it in scripts/dist-budget.json if it is meant to be that big`);
  if (f.gzip > budget.defaultChunk.gzip) fail(`unnamed chunk ${f.name.slice(0, 70)} gzip is ${kb(f.gzip)}, default budget ${kb(budget.defaultChunk.gzip)}`);
}
const totalJs = js.reduce((s, f) => s + f.size, 0);
const totalGz = js.reduce((s, f) => s + f.gzip, 0);
if (totalJs > budget.totalJs.bytes) fail(`total JS is ${kb(totalJs)}, budget ${kb(budget.totalJs.bytes)}`);
if (totalGz > budget.totalJs.gzip) fail(`total JS gzip is ${kb(totalGz)}, budget ${kb(budget.totalJs.gzip)}`);
for (const f of css) if (f.size > budget.css.bytes) fail(`${f.name} is ${kb(f.size)}, CSS budget ${kb(budget.css.bytes)}`);

// 3. one definition of each shared runtime
for (const [name, want] of Object.entries(budget.singletons)) {
  const marker = budget.singletonMarkers[name];
  const holders = js.filter((f) => f.text.includes(marker)).map((f) => f.name.slice(0, 70));
  if (holders.length !== want) fail(`${name} is defined in ${holders.length} chunk(s), expected ${want}${holders.length ? `: ${holders.join(", ")}` : ""} (a second copy gives two Reacts in one page)`);
}

// 4. Module Federation: singleton shared modules, loaded-first
const sharedMap = js.find((f) => f.name.startsWith("_virtual_mf-localSharedImportMap"));
if (!sharedMap) fail("no federation shared import map in dist/assets");
else {
  // One entry per shared module: `X:{name:`X`,version:..., shareConfig:{singleton:!0,...}}`; read each entry up to the next one.
  const starts = [...sharedMap.text.matchAll(/:\{name:`([^`]+)`/g)].map((m) => ({ name: m[1], at: m.index }));
  for (const name of budget.sharedSingletons) {
    const i = starts.findIndex((e) => e.name === name);
    const entry = i < 0 ? "" : sharedMap.text.slice(starts[i].at, starts[i + 1]?.at ?? sharedMap.text.length);
    if (!entry.includes("singleton:!0")) fail(`${name} is not declared a singleton shared module in the federation shared map`);
  }
}
if (!js.some((f) => f.text.includes("shareStrategy:`loaded-first`"))) fail("the federation host no longer uses shareStrategy loaded-first (the shell must win the React singleton negotiation)");

// 5. nothing dev-only or test-only in the bundle
// A devDependency is named by its package (`msw`, `axe-core`) or, when scoped, by its scope (`@testing-library/react` ->
// `testing-library`): the bare package name would match everything for `react`. Library code names itself in its
// error text, paths and URLs, so a bundled copy shows up even when minified.
const dev = Object.keys(pkg.devDependencies ?? {}).filter((d) => !budget.buildToolDevDependencies.includes(d));
const token = (dep) => (dep.startsWith("@") ? dep.slice(1).split("/")[0] : dep);
const escapeRegExp = (text) => text.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
for (const dep of dev) {
  const named = new RegExp(`(?<![A-Za-z0-9_-])${escapeRegExp(token(dep))}(?![A-Za-z0-9_-])`, "i");
  const hit = js.find((f) => named.test(f.text));
  if (hit) fail(`devDependency ${dep} is referenced in ${hit.name.slice(0, 60)}: a test-only package reached the bundle`);
}
for (const s of budget.testOnlyStrings) {
  const hit = js.find((f) => f.text.includes(s));
  if (hit) fail(`test-only text "${s}" is in ${hit.name.slice(0, 60)}: a test stub reached the bundle`);
}
for (const f of files) if (f.name.endsWith(".map") || /sourceMappingURL=/.test(f.text)) fail(`${f.name} ships a source map`);

if (problems.length) {
  console.error(`check-dist: ${problems.length} problem(s)\n- ${problems.join("\n- ")}`);
  process.exit(1);
}
console.log(`check-dist: ok (${js.length} chunks, ${kb(totalJs)} JS / ${kb(totalGz)} gzip, runtimes single, singletons shared, no dev-only code)`);
