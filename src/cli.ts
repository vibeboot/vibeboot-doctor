// vibeboot-doctor: the VibeBoot Doctor (vibeboot.dev/tools/doctor) as a local CLI.
// Same data as the web tool: every check and fix comes from the site's src/lib files, bundled at build time.
// No network calls, no telemetry, never prints a secret value (env values are masked).
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { matchErrors, checkPackageJson, checkEnv, looksLikeMiddleware, checkMiddleware, ENTRY_COUNT, parseVer, nodeRangeMax, nodeVersionFileMax, belowNextNode, NEXT_NODE_ERROR, type Hit, type PkgFinding } from "@/lib/doctor";

const VERSION = "0.1.30";
const SITE = "https://vibeboot.dev";
const ref = (p: string) => /^https?:\/\//i.test(p) ? p : `${SITE}${p}${p.includes("?") ? "&" : "?"}ref=cli`;
const fixUrl = (h: { tool: string; id: string }) => ref(`/fix/${h.tool}/${h.id}`);

const tty = process.stdout.isTTY && !process.env.NO_COLOR;
const c = (code: string) => (s: string) => (tty ? `\x1b[${code}m${s}\x1b[0m` : s);
const green = c("38;2;57;255;20"), red = c("31"), yellow = c("33"), dim = c("2"), bold = c("1");
const out: string[] = [];
const say = (s = "") => out.push(s);
const wrap = (s: string, ind = "    ", w = Math.min(process.stdout.columns || 88, 100)) => {
  const words = s.split(/\s+/); const lines: string[] = []; let cur = "";
  for (const wd of words) { if ((ind + cur + " " + wd).length > w && cur) { lines.push(ind + cur); cur = wd; } else cur = cur ? cur + " " + wd : wd; }
  if (cur) lines.push(ind + cur); return lines.join("\n");
};
const tag = { warn: yellow("WARN"), info: dim("INFO"), ok: green(" OK "), leak: red("LEAK") } as const;

function help() {
  console.log(`${bold("vibeboot-doctor")} ${VERSION}: checks a Next.js project for the mistakes AI coding agents make most.

Usage
  npx github:vibeboot/vibeboot-doctor            scan the project in this folder
  npx github:vibeboot/vibeboot-doctor <dir>      scan another folder
  npx github:vibeboot/vibeboot-doctor "<error>"  match a pasted error against ${ENTRY_COUNT} known fixes
  some-command 2>&1 | npx github:vibeboot/vibeboot-doctor -   match errors from stdin

Options
  --json      machine-readable output
  --no-color  plain text (or set NO_COLOR)
  -h, --help  this help

Runs offline. Never uploads anything and never prints secret values.
Web version: ${SITE}/tools/doctor`);
}

function printHit(h: Hit, i: number) {
  say(`${green(`${i + 1}.`)} ${bold(h.name)} ${dim(`(${h.fixer}, ${h.where})`)}`);
  say(wrap(h.means));
  h.fix.forEach((f) => say(wrap(`- ${f}`, "    ")));
  if (h.code) { say(dim(`    ${h.code.file}:`)); h.code.body.split("\n").forEach((l) => say(dim(`      ${l}`))); }
  say(`    ${dim("Prompt for your agent:")}`);
  say(wrap(h.prompt, "      "));
  say(`    ${dim("Verified on")} ${h.versions}, ${h.verified}. ${dim("Full fix:")} ${fixUrl(h)}`);
  // Dec 14, 2026: every TS 7 removed option error (target=ES5, downlevelIteration, outFile...) lands on the baseUrl page
  if (h.tool === "nextjs" && h.id === "typescript-7-baseurl-removed") say(`    ${dim("More than baseUrl? Check the whole tsconfig.json:")} ${ref("/tools/typescript-7-tsconfig-checker")}`);
  say();
}

function errorMode(text: string, json: boolean) {
  const hits = matchErrors(text, 3);
  if (json) { console.log(JSON.stringify({ mode: "error", matches: hits.map((h) => ({ ...h, url: fixUrl(h) })) }, null, 2)); return hits.length ? 0 : 1; }
  if (!hits.length) {
    say(`No match among ${ENTRY_COUNT} known Next.js, Auth.js, Prisma and Stripe webhook errors.`);
    // Dec 14, 2026: TS2582 / TS2593 / TS2304 for Vitest globals, reproduced on the SaaS starter (next 16.4.5, vitest 4.1.12)
    if (/Cannot find name '(describe|it|test|expect|vi|suite|beforeEach|afterEach|beforeAll|afterAll)'/.test(text) && (/TS2582|TS2593|test runner/.test(text) || /Cannot find name '(vi|describe|beforeEach|afterEach|beforeAll|afterAll)'/.test(text))) {
      say("This looks like a Vitest test file that uses describe, it, expect or vi without importing them.");
      say(wrap(`- Import them in that file: import { describe, it, expect, vi } from "vitest" (only the ones it uses). Or, to keep globals, set test: { globals: true } in vitest.config and add "vitest/globals" to compilerOptions.types in tsconfig.json.`, "  "));
      say(wrap(`- If vitest is installed, this is not a missing package. A missing runner gives TS2307 Cannot find module 'vitest' instead.`, "  "));
      say(wrap(`- Then npx tsc --noEmit, npm test and npm run build. Scan the project to find every such file: npx github:vibeboot/vibeboot-doctor`, "  "));
    }
    say(dim(`Paste the first error line plus a few lines after it. Browse every fix: ${ref("/fix")}`));
  } else {
    say(bold(`Best match${hits.length > 1 ? "es" : ""} for your error:`)); say();
    hits.forEach(printHit);
  }
  return hits.length ? 0 : 1;
}

type Finding = { severity: "leak" | "warn" | "info" | "ok"; title: string; detail: string; fix?: string[]; url?: string; file?: string };

function readIf(p: string) { try { return fs.readFileSync(p, "utf8"); } catch { return null; } }

function gitTracked(dir: string, files: string[]): string[] {
  // No .env files on disk: nothing to check. (An empty pathspec would make
  // `git ls-files --` list every tracked file and report them all as leaks.)
  if (!files.length) return [];
  try {
    const r = execFileSync("git", ["-C", dir, "ls-files", "--", ...files], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return r.split("\n").filter(Boolean);
  } catch { return []; }
}

/** Is `dir` inside a git work tree? */
function inGitRepo(dir: string) {
  try {
    return execFileSync("git", ["-C", dir, "rev-parse", "--is-inside-work-tree"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() === "true";
  } catch { return false; }
}

/** Env files git would NOT ignore (asks git itself, so nested .gitignore files, negations and globs all count). */
function gitNotIgnored(dir: string, files: string[]): string[] | null {
  if (!files.length) return [];
  try {
    // check-ignore prints the paths that ARE ignored; exit 1 just means "none of them".
    const r = spawnSync("git", ["-C", dir, "check-ignore", "--", ...files], { encoding: "utf8" });
    if (r.status !== 0 && r.status !== 1) return null;
    const ignored = new Set(r.stdout.split("\n").filter(Boolean));
    return files.filter((f) => !ignored.has(f));
  } catch { return null; }
}

/**
 * No git repo yet: read .gitignore ourselves (last matching line wins, "!" re-includes). Simple globs only.
 * A pattern without a slash matches a file or folder name at any depth; one with a slash matches the path from
 * the root; a trailing slash only matches folders. `file` is relative to the project root, e.g. ".claude/x.json".
 */
function gitignoreCovers(gitignore: string, file: string) {
  const parts = file.split("/");
  let ignored = false;
  for (const raw of gitignore.split(/\r?\n/)) {
    let line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const negate = line.startsWith("!");
    if (negate) line = line.slice(1);
    const dirOnly = line.endsWith("/");
    line = line.replace(/^\//, "").replace(/\/$/, "").replace(/^\*\*\//, "");
    const anchored = line.includes("/");
    const re = new RegExp("^" + line.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*/g, "\u0000").replace(/\*/g, "[^/]*").replace(/\u0000/g, ".*").replace(/\?/g, "[^/]") + "$");
    // Every folder on the way to the file, then the file itself: ignoring a folder ignores what's inside it.
    const hit = parts.some((_, i) => {
      if (dirOnly && i === parts.length - 1) return false;
      return re.test(anchored ? parts.slice(0, i + 1).join("/") : parts[i]);
    });
    if (hit) ignored = !negate;
  }
  return ignored;
}

/* NEXT_PUBLIC_ values read by destructuring process.env. Next.js only replaces process.env.NEXT_PUBLIC_NAME at build
 * time; on Next.js 16.4.5 (Turbopack and webpack, Nov 19, 2026) `const { NEXT_PUBLIC_X } = process.env` stayed a runtime
 * lookup, so it is undefined in the browser. Server code still sees the value, so only "use client" files are warnings. */
const SRC_SKIP = new Set(["node_modules", ".next", ".git", "out", "build", "dist", "coverage", ".vercel", ".turbo", ".netlify", "public"]);
const SRC_EXT = /\.(tsx?|jsx?|mjs|cjs)$/;
/** Blanks out comments but keeps line numbers (and offsets) intact. */
export const stripComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).replace(/(^|[^:"'`\\])\/\/[^\n]*/g, (m, a) => a + " ".repeat(m.length - a.length));
/** Blanks out comments AND the inside of string literals (quotes kept, newlines kept), so code quoted in a string,
 *  like a fix page that shows the wrong pattern, isn't read as code. ' and " strings stop at a newline, so a stray
 *  quote (say in a regex literal) can only hide the rest of its own line. */
export function blankNonCode(text: string): string {
  const o = text.split("");
  let i = 0;
  const blank = (from: number, to: number) => { for (let k = from; k < to; k++) if (o[k] !== "\n") o[k] = " "; };
  while (i < text.length) {
    const ch = text[i], nx = text[i + 1];
    if (ch === "/" && nx === "/") { const e = text.indexOf("\n", i); const end = e < 0 ? text.length : e; blank(i, end); i = end; }
    else if (ch === "/" && nx === "*") { const e = text.indexOf("*/", i + 2); const end = e < 0 ? text.length : e + 2; blank(i, end); i = end; }
    else if (ch === '"' || ch === "'" || ch === "`") {
      let j = i + 1;
      while (j < text.length && text[j] !== ch && !(ch !== "`" && text[j] === "\n")) j += text[j] === "\\" ? 2 : 1;
      blank(i + 1, Math.min(j, text.length)); i = j + 1;
    } else i++;
  }
  return o.join("");
}
export function findEnvDestructures(text: string): { line: number; names: string[] }[] {
  const hits: { line: number; names: string[] }[] = [];
  const code = blankNonCode(text);
  const re = /\b(?:const|let|var)\s*\{([^{}]*)\}\s*=\s*process\.env\b(?!\s*\.)/g;
  for (let m; (m = re.exec(code)); ) {
    const names = [...new Set((m[1].match(/\bNEXT_PUBLIC_[A-Za-z0-9_]+/g) ?? []))];
    if (names.length) hits.push({ line: code.slice(0, m.index).split("\n").length, names });
  }
  return hits;
}
/* Server only env vars read in a "use client" file (fix page /fix/nextjs/next-public-env-undefined, cause "The name has no
 * NEXT_PUBLIC_ prefix"). Reproduced Dec 2, 2026 on next 16.4.5 (next build, Turbopack): in a "use client" component
 * process.env.STRIPE_PUBLISHABLE_KEY was undefined in Chromium and WebKit while NEXT_PUBLIC_SITE, NODE_ENV and a key from
 * next.config env all had their values. Next.js only copies those into the browser bundle. Comments and strings are ignored. */
export const CLIENT_ENV_OK = (name: string) => /^(?:NEXT_PUBLIC_|__NEXT)/.test(name) || ["NODE_ENV", "NEXT_RUNTIME", "NEXT_DEPLOYMENT_ID", "TURBOPACK"].includes(name);
export function findServerEnvReads(text: string, allowed: Set<string> = new Set()): { line: number; names: string[] }[] {
  const code = blankNonCode(text);
  const byLine = new Map<number, string[]>();
  const add = (index: number, name: string) => {
    if (!name || CLIENT_ENV_OK(name) || allowed.has(name)) return;
    const line = code.slice(0, index).split("\n").length;
    const l = byLine.get(line) ?? []; if (!l.includes(name)) l.push(name); byLine.set(line, l);
  };
  const dot = /\bprocess\.env\s*\??\.\s*([A-Za-z_$][\w$]*)/g;
  for (let m; (m = dot.exec(code)); ) add(m.index, m[1]);
  const des = /\b(?:const|let|var)\s*\{([^{}]*)\}\s*=\s*process\.env\b(?!\s*\??\.)/g;
  for (let m; (m = des.exec(code)); ) for (const part of m[1].split(",")) {
    const key = part.split(/[:=]/)[0].trim();
    if (/^[A-Za-z_$][\w$]*$/.test(key)) add(m.index, key);
  }
  return [...byLine].sort((a, b) => a[0] - b[0]).map(([line, names]) => ({ line, names }));
}
/** Keys from next.config env: { ... } are copied into the browser bundle too. unknown = env is set in a way we can't read
 * (a variable, a spread, a function), so the check stays quiet rather than guess. */
export function nextConfigEnvKeys(text: string): { keys: Set<string>; unknown: boolean } {
  const keys = new Set<string>();
  const m = /(?:^|[{,\s])env\s*(:|,|\})/m.exec(text.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, ""));
  if (!m) return { keys, unknown: false };
  const t = text.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, "");
  if (m[1] !== ":") return { keys, unknown: true };
  let i = m.index + m[0].length; while (/\s/.test(t[i] ?? "")) i++;
  if (t[i] !== "{") return { keys, unknown: true };
  let depth = 0, j = i;
  for (; j < t.length; j++) { if (t[j] === "{") depth++; else if (t[j] === "}" && --depth === 0) break; }
  const body = t.slice(i + 1, j);
  if (/\.\.\./.test(body)) return { keys, unknown: true };
  let d = 0, top = "";
  for (const ch of body) { if ("{[(".includes(ch)) d++; else if ("}])".includes(ch)) d--; else if (d === 0) top += ch; }
  for (const k of top.matchAll(/(?:^|,)\s*["'`]?([A-Za-z_$][\w$]*)["'`]?\s*(?=[:,]|$)/g)) keys.add(k[1]);
  return { keys, unknown: false };
}
/* AI streaming routes on Vercel (fix page /fix/nextjs/ai-sdk-stream-timeout, checked Nov 19, 2026 against the Vercel and AI SDK docs):
 * the function's max duration includes the time spent streaming, so `export const maxDuration = 30` (the AI SDK examples) ends long
 * answers halfway; Fluid compute defaults to 300s on every plan. Edge must start the response within 25s. Only route, page and layout
 * files under app/ can set these, and only files that stream from the AI SDK are checked. Notes, never warnings: 30s can be on purpose. */
const AI_CALL = /\b(?:streamText|streamObject|streamUI|generateText|generateObject)\s*\(|\.(?:toUIMessageStreamResponse|toDataStreamResponse|toTextStreamResponse)\s*\(|from\s*["'](?:ai|@ai-sdk\/[\w-]+)["']/;
export const isSegmentFile = (rel: string) => /(?:^|\/)app\/(?:.*\/)?(?:route|page|layout)\.(?:tsx?|jsx?|mjs)$/.test(rel);
export function findAiRouteLimits(text: string, minSeconds = 60): { maxDuration?: { line: number; seconds: number }; edge?: { line: number } } {
  const code = stripComments(text);
  if (!AI_CALL.test(code)) return {};
  const lineOf = (i: number) => code.slice(0, i).split("\n").length;
  const r: ReturnType<typeof findAiRouteLimits> = {};
  const md = /\bexport\s+const\s+maxDuration\s*(?::\s*number\s*)?=\s*(\d+(?:_\d+)*)\b/.exec(code);
  if (md) { const seconds = Number(md[1].replace(/_/g, "")); if (seconds < minSeconds) r.maxDuration = { line: lineOf(md.index), seconds }; }
  const edge = /\bexport\s+const\s+runtime\s*(?::\s*string\s*)?=\s*["'](?:experimental-)?edge["']/.exec(code);
  if (edge) r.edge = { line: lineOf(edge.index) };
  return r;
}
/* streamText's textStream skips error parts ("Error parts are not surfaced in this stream", ai 7.0.142 d.ts; reproduced Nov 21, 2026 against
 * a local OpenAI compatible server: 401 and 429 insufficient_quota both ended the loop with no text and nothing thrown). Code that loops
 * over it with a try/catch never sees a bad key, no credits or an outage. Found in our own AI Chatbot Starter (fixed in v1.2.10).
 * Note only: a file with an onError anywhere is skipped, since that can already capture the error. */
export function findTextStreamLoops(text: string): number[] {
  const code = blankNonCode(text);
  if (!/\bstreamText\s*\(/.test(code) || /\bonError\b/.test(code)) return [];
  const lines: number[] = [];
  const re = /\bfor\s+await\s*\(\s*(?:const|let|var)?\s*[\w$]+\s+of\s+[\w$.?]*\btextStream\b/g;
  for (let m; (m = re.exec(code)); ) lines.push(code.slice(0, m.index).split("\n").length);
  return lines;
}
/* Stripe price ids written into code (fix page /fix/stripe/no-such-price, checked Nov 21, 2026 against the Stripe docs and stripe-node 23.0.0):
 * objects made in test mode don't exist in live mode, so a test price_ id hardcoded in code fails in production with
 * "No such price ... a similar object exists in test mode" (resource_missing). Only whole string literals that are a price id count,
 * so error text that quotes one inside a longer string isn't flagged. Test files are skipped. A note, never a warning. */
export function findStripePriceIds(text: string): { line: number; id: string }[] {
  const hits: { line: number; id: string }[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i], nx = text[i + 1];
    if (ch === "/" && nx === "/") { const e = text.indexOf("\n", i); i = e < 0 ? text.length : e; }
    else if (ch === "/" && nx === "*") { const e = text.indexOf("*/", i + 2); i = e < 0 ? text.length : e + 2; }
    else if (ch === '"' || ch === "'" || ch === "`") {
      let j = i + 1;
      while (j < text.length && text[j] !== ch && !(ch !== "`" && text[j] === "\n")) j += text[j] === "\\" ? 2 : 1;
      const body = text.slice(i + 1, j);
      if (/^price_[A-Za-z0-9]{14,}$/.test(body)) hits.push({ line: text.slice(0, i).split("\n").length, id: body });
      i = j + 1;
    } else i++;
  }
  return hits;
}
/* Stripe webhook verified against a parsed body (fix page /fix/stripe/missing-raw-body). Reproduced Nov 29, 2026 with stripe-node 23.0.0
 * and a signed test payload: constructEvent(JSON.stringify(await req.json())) throws "No signatures found matching the expected signature
 * for payload" (Stripe signs the exact bytes it sent, and re-stringified JSON never matches them), constructEvent(await req.json()) throws
 * "Webhook payload must be provided as a string or a Buffer", and req.json() followed by req.text() throws "Body is unusable: Body has
 * already been read". await req.text() and Buffer.from(await req.arrayBuffer()) verify. So every event fails and nothing syncs.
 * Only the first argument of constructEvent / constructEventAsync is looked at; comments and strings are ignored. */
export function findParsedWebhookBodies(text: string, rel = ""): { line: number; why: string }[] {
  const code = blankNonCode(text);
  const hits: { line: number; why: string }[] = [];
  const re = /\.constructEvent(?:Async)?\s*\(/g;
  const lineOf = (i: number) => code.slice(0, i).split("\n").length;
  const nextRoute = /(?:^|\/)(?:app|pages)\//.test(rel);
  for (let m; (m = re.exec(code)); ) {
    // first argument: up to the first comma at depth 0
    let i = m.index + m[0].length, depth = 0; const start = i;
    for (; i < code.length; i++) { const ch = code[i]; if ("([{".includes(ch)) depth++; else if (")]}".includes(ch)) { if (!depth) break; depth--; } else if (ch === "," && !depth) break; }
    const arg = code.slice(start, i).trim();
    let why = "";
    if (/^JSON\.stringify\s*\(/.test(arg)) why = "re-stringified JSON (JSON.stringify), which never matches the bytes Stripe signed";
    else if (/^(?:await\s+)?[\w$.]+\.json\s*\(\s*\)$/.test(arg)) why = "a parsed object from .json()";
    else if (/^[A-Za-z_$][\w$]*$/.test(arg)) {
      const decl = new RegExp(`\\b(?:const|let|var)\\s+${arg.replace(/\$/g, "\\$")}\\s*(?::[^=]+)?=\\s*(await\\s+[\\w$.]+\\.json\\s*\\(\\s*\\)|JSON\\.(?:parse|stringify)\\s*\\()`).exec(code);
      if (decl) why = decl[1].startsWith("JSON.stringify") ? "re-stringified JSON (JSON.stringify), which never matches the bytes Stripe signed" : decl[1].startsWith("JSON.parse") ? "a parsed object (JSON.parse)" : `${arg}, a parsed object from .json()`;
    } else if (nextRoute && /^[\w$]+\.body$/.test(arg) && !/\b(?:express|bodyParser)\.raw\s*\(/.test(code)) why = `${arg}, which in Next.js is a parsed object (Pages Router) or a stream (App Router), not the raw text`;
    if (!why) {
      // body read as JSON first, then again as text for verification
      const t = /^(?:await\s+)?([\w$]+)\.text\s*\(\s*\)$/.exec(arg) ?? (/^[A-Za-z_$][\w$]*$/.test(arg) ? new RegExp(`\\b(?:const|let|var)\\s+${arg.replace(/\$/g, "\\$")}\\s*(?::[^=]+)?=\\s*await\\s+([\\w$]+)\\.text\\s*\\(`).exec(code) : null);
      if (t) {
        const jsonAt = code.search(new RegExp(`\\b${t[1].replace(/\$/g, "\\$")}\\.json\\s*\\(\\s*\\)`));
        const textAt = code.search(new RegExp(`\\b${t[1].replace(/\$/g, "\\$")}\\.text\\s*\\(`));
        if (jsonAt >= 0 && jsonAt < textAt) why = `${t[1]}.json() runs before ${t[1]}.text(), and a request body can only be read once`;
      }
    }
    if (why) hits.push({ line: lineOf(m.index), why });
  }
  return hits;
}
/* PrismaClient made more than once (fix page /fix/prisma/p2024-pool-timeout). Each PrismaClient has its own connection pool (Prisma
 * docs, Database connections), so a client per request, or one per file, runs the database out of connections: P2024 "Timed out fetching
 * a new connection from the connection pool" or "too many clients already". Checked Nov 30, 2026 on next 16.4.5 + @prisma/client 6.19.3:
 * in next dev, 3 saves of a lib/db.ts with a plain new PrismaClient() made 4 clients (editing the route that imports it made none), and
 * with the globalThis cache 3 saves made 0 more. Comments and strings are ignored. Returns every new PrismaClient( with
 * local = declared with const/let/var inside a block (a function body), and cached = the file reads global or globalThis, keeps clients
 * in a Map or WeakMap, or uses the D1 adapter. */
export function findPrismaClients(text: string): { line: number; local: boolean; cached: boolean }[] {
  const code = blankNonCode(text);
  const hits: { line: number; local: boolean; cached: boolean }[] = [];
  // globalThis / global singletons, clients kept in a Map or WeakMap (say one per Cloudflare binding), and D1 (no connection pool)
  const cached = /\bglobal(?:This)?\b|\bnew\s+(?:Weak)?Map\b|\bPrismaD1\b/.test(code);
  const re = /\bnew\s+PrismaClient\s*\(/g;
  for (let m; (m = re.exec(code)); ) {
    const before = code.slice(0, m.index);
    let depth = 0;
    for (const ch of before) { if (ch === "{") depth++; else if (ch === "}") depth = Math.max(0, depth - 1); }
    const local = depth > 0 && /\b(?:const|let|var)\s+[A-Za-z_$][\w$]*\s*(?::[^=;]+)?=\s*$/.test(before);
    hits.push({ line: before.split("\n").length, local, cached });
  }
  return hits;
}
/* window, document, localStorage, sessionStorage or navigator read while the server renders (fix page /fix/nextjs/window-not-defined).
 * Next.js renders "use client" components on the server too. Reproduced on next 16.4.5 + react 19.3.0: useState(localStorage.getItem())
 * (Dec 7, 2026), the lazy useState(() => localStorage.getItem()) (Dec 8) and a helper file with window at its top level imported by a
 * Client Component (Dec 7 and Dec 8) each fail next build at the prerender step. Reads inside useEffect, event handlers and other
 * functions are fine and ignored, so is anything that checks typeof first. Comments and strings are ignored.
 * kind "state" = in the initial value of useState, kind "top" = at the top level of the file (runs on import). */
const BROWSER_GLOBAL = /(?<![\w$.])(window|document|localStorage|sessionStorage|navigator)\s*(?:\?\.|\.|\[)/g;
export function findBrowserGlobals(text: string): { line: number; name: string; kind: "state" | "top" }[] {
  const code = blankNonCode(text);
  const hits: { line: number; name: string; kind: "state" | "top" }[] = [];
  const lineAt = (i: number) => code.slice(0, i).split("\n").length;
  const inState: Array<[number, number]> = [];
  const st = /\buseState\b\s*(?:<[^()]*?>)?\s*\(/g;
  for (let m; (m = st.exec(code)); ) {
    const start = m.index + m[0].length; let depth = 1, j = start;
    for (; j < code.length && depth > 0; j++) { if (code[j] === "(") depth++; else if (code[j] === ")") depth--; }
    const arg = code.slice(start, j - 1);
    inState.push([start, j]);
    if (/\btypeof\b/.test(arg)) continue;
    const g = new RegExp(BROWSER_GLOBAL.source, "g"); const b = g.exec(arg);
    if (b) hits.push({ line: lineAt(start + b.index), name: b[1], kind: "state" });
  }
  const g = new RegExp(BROWSER_GLOBAL.source, "g");
  for (let m; (m = g.exec(code)); ) {
    if (inState.some(([a, b]) => m!.index >= a && m!.index < b)) continue;
    const before = code.slice(0, m.index);
    let depth = 0;
    for (const ch of before) { if (ch === "{") depth++; else if (ch === "}") depth = Math.max(0, depth - 1); }
    if (depth > 0) continue;
    // the statement so far: since the last ; or } at the top level
    const stmt = before.slice(Math.max(before.lastIndexOf(";"), before.lastIndexOf("}")) + 1);
    if (/=>|\bfunction\b|\btypeof\b|\bclass\b/.test(stmt)) continue;
    hits.push({ line: lineAt(m.index), name: m[1], kind: "top" });
  }
  return hits;
}
/** Seeds and one off scripts run in their own process, so their own client is fine. */
/** Dependencies in package-lock.json with install scripts that package.json's allowScripts doesn't cover.
 * npm 12 skips those scripts (npm 11.16 and newer only warn). Same rules as npm 12.2.3 (arborist script-allowed.js):
 * a name only key (or pkg@*) covers every version, exact versions (pkg@1.2.3, pkg@1.2.3 || 1.2.4) cover only those,
 * ranges like pkg@^1 and tags cover nothing, true and false both count as reviewed, bundled dependencies and optional
 * packages for another os or cpu are skipped. The name comes from the registry URL in "resolved" when there is one,
 * as npm does, so an npm: alias is checked under its real name. */
export function findUncoveredInstallScripts(pkgText: string, lockText: string, platform: string = process.platform, arch: string = process.arch): { name: string; version: string }[] {
  let pkg: { allowScripts?: unknown }, lock: { packages?: Record<string, { version?: string; resolved?: string; hasInstallScript?: boolean; os?: string[]; cpu?: string[]; link?: boolean; inBundle?: boolean }> };
  try { pkg = JSON.parse(pkgText); lock = JSON.parse(lockText); } catch { return []; }
  if (!lock || typeof lock.packages !== "object" || !lock.packages) return [];
  const allow = pkg && typeof pkg.allowScripts === "object" && pkg.allowScripts && !Array.isArray(pkg.allowScripts) ? Object.keys(pkg.allowScripts as object) : [];
  const fits = (list: string[] | undefined, v: string) => {
    if (!Array.isArray(list) || !list.length) return true;
    const neg = list.filter((x) => x.startsWith("!")).map((x) => x.slice(1)), pos = list.filter((x) => !x.startsWith("!"));
    return !neg.includes(v) && (!pos.length || pos.includes(v));
  };
  const EXACT = /^v?\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/;
  const covered = (name: string, version: string) => allow.some((k) => {
    if (k === name) return true;
    if (!k.startsWith(name + "@")) return false;
    const spec = k.slice(name.length + 1).trim();
    if (spec === "" || spec === "*") return true;
    const alts = spec.split("||").map((x) => x.trim());
    if (alts.length === 1) return spec === version; // npm compares a single pin as an exact string
    return alts.every((x) => EXACT.test(x)) && alts.some((x) => x.replace(/^v/, "") === version);
  });
  const seen = new Map<string, string>();
  for (const [key, e] of Object.entries(lock.packages)) {
    if (!key || !e || !e.hasInstallScript || e.link || e.inBundle) continue;
    const i = key.lastIndexOf("node_modules/"); if (i < 0) continue;
    const reg = typeof e.resolved === "string" ? /^https?:\/\/[^/]+\/(.+)\/-\/[^/]+-(\d[^/]*)\.tgz(?:[?#].*)?$/.exec(e.resolved) : null;
    const name = reg ? decodeURIComponent(reg[1]) : key.slice(i + "node_modules/".length);
    const version = String(e.version ?? (reg ? reg[2] : ""));
    if (!fits(e.os, platform) || !fits(e.cpu, arch)) continue;
    if (!covered(name, version) && !seen.has(`${name}@${version}`)) seen.set(`${name}@${version}`, name);
  }
  return [...seen.entries()].map(([nv, name]) => ({ name, version: nv.slice(name.length + 1) })).sort((a, b) => a.name.localeCompare(b.name));
}

export const isScriptFile = (rel: string) => /(?:^|\/)(?:prisma|scripts?)\/|(?:^|\/)seed\.[cm]?[jt]s$/.test(rel);
export const isTestFile = (rel: string) => /(?:^|\/)(?:__tests__|tests?|e2e|fixtures?|__mocks__)\/|\.(?:test|spec)\.[cm]?[jt]sx?$/.test(rel);
export const isClientFile = (text: string) => /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*["']use client["']/.test(text);
/* Test files that import a test runner the project doesn't have (Dec 10, 2026). next build type checks every .ts file
 * tsconfig.json includes, tests too, so copying in a vitest suite without installing vitest makes next build stop with
 * "Cannot find module 'vitest' or its corresponding type declarations" and "Failed to type check" (checked on next 16.4.5,
 * fresh app plus 4 vitest test files). JS test files aren't type checked, so only .ts/.tsx/.mts/.cts count. */
export const TEST_RUNNERS = ["vitest", "@jest/globals", "@playwright/test"] as const;
export const isRunnerFile = (rel: string) => /\.[cm]?tsx?$/.test(rel) && !/\.d\.[cm]?ts$/.test(rel) && (isTestFile(rel) || /(?:^|\/)(?:vitest|vite|jest|playwright)\.(?:config|setup|workspace)[\w.-]*\.[cm]?tsx?$/.test(rel));
export function findRunnerImports(text: string): { line: number; pkg: string }[] {
  const t = stripComments(text); const out: { line: number; pkg: string }[] = [];
  const re = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["'](vitest|@jest\/globals|@playwright\/test)(?:\/[^"'\s]*)?["']/g;
  for (let m; (m = re.exec(t)); ) if (!out.some((o) => o.pkg === m![1])) out.push({ line: t.slice(0, m.index).split("\n").length, pkg: m[1] });
  return out;
}
/** JSON with comments and trailing commas (tsconfig.json). Strings are kept intact, so "**\/*.ts" survives. */
export function parseJsonc(text: string): unknown {
  let out = "", i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '"') { let j = i + 1; while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1; out += text.slice(i, j + 1); i = j + 1; }
    else if (c === "/" && text[i + 1] === "/") { while (i < text.length && text[i] !== "\n") i++; }
    else if (c === "/" && text[i + 1] === "*") { const e = text.indexOf("*/", i + 2); i = e < 0 ? text.length : e + 2; }
    else { out += c; i++; }
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
}
const tsGlob = (pat: string) => {
  const p = pat.replace(/^\.\//, "").replace(/\/+$/, "");
  const segs = p.split("/");
  if (!/[*?]/.test(p) && !/\.[a-z0-9]+$/i.test(segs[segs.length - 1])) return (rel: string) => rel === p || rel.startsWith(p + "/");
  const re = new RegExp("^" + segs.map((seg, i) => {
    const last = i === segs.length - 1;
    if (seg === "**") return last ? ".*" : "(?:[^/]+/)*";
    return seg.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]") + (last ? "" : "/");
  }).join("") + "$");
  return (rel: string) => re.test(rel);
};
/** Does tsconfig.json type check this file? null when it can't tell (no tsconfig, unparsable, or include inherited via extends). */
export function tsconfigCovers(tsText: string | null, rel: string): boolean | null {
  if (tsText == null) return null;
  let j: { include?: unknown; exclude?: unknown; files?: unknown; extends?: unknown };
  try { j = parseJsonc(tsText) as typeof j; } catch { return null; }
  if (!j || typeof j !== "object") return null;
  if (j.include === undefined && j.extends !== undefined) return null;
  const inc = Array.isArray(j.include) ? j.include.filter((x): x is string => typeof x === "string") : j.files ? [] : ["**/*"];
  const exc = Array.isArray(j.exclude) ? j.exclude.filter((x): x is string => typeof x === "string") : [];
  const files = Array.isArray(j.files) ? j.files.filter((x): x is string => typeof x === "string").map((f) => f.replace(/^\.\//, "")) : [];
  if (files.includes(rel)) return true;
  return inc.some((p) => tsGlob(p)(rel)) && !exc.some((p) => tsGlob(p)(rel));
}
/* Test files that use Vitest globals (describe, it, expect, vi...) without importing them (Dec 14, 2026). Reproduced on the
 * SaaS starter (next 16.4.5, vitest 4.1.12): delete the `import { describe, expect, it, vi } from "vitest"` line and tsc and
 * next build stop with TS2582 "Cannot find name 'describe'. Do you need to install type definitions for a test runner?" (and
 * TS2304 Cannot find name 'vi'), then Failed to type check, while vitest itself fails with "ReferenceError: describe is not
 * defined" unless vitest.config has test.globals true. Adding "vitest/globals" to compilerOptions.types, or a .d.ts with
 * /// <reference types="vitest/globals" />, made tsc pass. */
export const TEST_GLOBALS = ["suite", "test", "describe", "it", "expect", "expectTypeOf", "assertType", "assert", "vitest", "vi", "beforeAll", "afterAll", "beforeEach", "afterEach", "aroundEach", "aroundAll", "onTestFailed", "onTestFinished"];
/** Comments and string / template literal contents blanked (newlines kept), regex literals blanked too, so only code is searched. */
export function stripCode(text: string): string {
  let out = "", i = 0; const n = text.length;
  let prev = ""; // last significant code char, to tell a regex literal from division
  while (i < n) {
    const c = text[i];
    if (c === "/" && text[i + 1] === "/") { while (i < n && text[i] !== "\n") { out += " "; i++; } continue; }
    if (c === "/" && text[i + 1] === "*") { const e = text.indexOf("*/", i + 2); const end = e < 0 ? n : e + 2; out += text.slice(i, end).replace(/[^\n]/g, " "); i = end; continue; }
    if (c === '"' || c === "'" || c === "`") {
      out += c; i++;
      while (i < n && text[i] !== c) { if (text[i] === "\\") { out += "  "; i += 2; continue; } if (text[i] === "\n" && c !== "`") break; out += text[i] === "\n" ? "\n" : " "; i++; }
      if (i < n) { out += text[i]; i++; }
      prev = c; continue;
    }
    if (c === "/" && (prev === "" || "(,=:[!&|?{};+-*%<>~^".includes(prev))) {
      // regex literal
      let j = i + 1, cls = false, ok = false;
      while (j < n && text[j] !== "\n") { if (text[j] === "\\") { j += 2; continue; } if (text[j] === "[") cls = true; else if (text[j] === "]") cls = false; else if (text[j] === "/" && !cls) { ok = true; break; } j++; }
      if (ok) { out += "/" + " ".repeat(j - i - 1) + "/"; i = j + 1; prev = "/"; continue; }
    }
    out += c; if (!/\s/.test(c)) prev = c; i++;
  }
  return out;
}
/** First use of a test global that the file never imports or declares: { name, line } or null. */
export function findUndeclaredTestGlobals(text: string): { name: string; line: number } | null {
  const code = stripCode(text);
  const names = TEST_GLOBALS.join("|");
  const declared = new Set<string>();
  // import { describe, it as x } from "...", import vi from "vitest", export { ... } from
  for (const m of code.matchAll(/\b(?:import|export)\s+(?:type\s+)?([^;]*?)\s+from\b/g)) {
    const clause = m[1];
    const braces = clause.match(/\{([\s\S]*)\}/);
    if (braces) for (const part of braces[1].split(",")) { const bits = part.trim().replace(/^type\s+/, "").split(/\s+as\s+/); const local = (bits[1] ?? bits[0]).trim(); if (local) declared.add(local); }
    const def = clause.replace(/\{[\s\S]*\}/, "").replace(/,/g, " ").trim().split(/\s+/)[0];
    if (def && def !== "*" && /^[\w$]+$/.test(def)) declared.add(def);
    const star = clause.match(/\*\s+as\s+([\w$]+)/); if (star) declared.add(star[1]);
  }
  for (const m of code.matchAll(/\b(?:const|let|var|function|class)\s+([\w$]+)/g)) declared.add(m[1]);
  for (const m of code.matchAll(/\b(?:const|let|var)\s*\{([^}]*)\}/g)) for (const part of m[1].split(",")) { const bits = part.split(":"); const local = (bits[1] ?? bits[0]).split("=")[0].trim(); if (local) declared.add(local); }
  for (const m of code.matchAll(/\bdeclare\s+(?:const|let|var|function)\s+([\w$]+)/g)) declared.add(m[1]);
  const re = new RegExp(`(^|[^\\w$.'"\`])(${names})\\b(?=\\s*(?:\\.\\w+)*\\s*\\()`, "g");
  for (let m; (m = re.exec(code)); ) {
    const name = m[2];
    if (declared.has(name)) continue;
    // skip object keys and labels is handled by the lookbehind-ish prefix; skip `x.describe(` via the dot in the prefix class
    return { name, line: code.slice(0, m.index + m[1].length).split("\n").length };
  }
  return null;
}
/** Are Vitest globals typed in this project? true, false, or null when it can't tell (types inherited via extends, unparsable). */
export function vitestGlobalsTyped(abs: string, tsText: string | null): boolean | null {
  if (tsText == null) return false;
  let j: { compilerOptions?: { types?: unknown }; extends?: unknown };
  try { j = parseJsonc(tsText) as typeof j; } catch { return null; }
  const types = j?.compilerOptions?.types;
  if (Array.isArray(types) && types.some((t) => typeof t === "string" && /^(vitest\/globals|@jest\/globals|jest|mocha)$/.test(t))) return true;
  if (types === undefined && j?.extends !== undefined) return null;
  // .d.ts files anywhere in the project (outside node_modules) with a vitest/globals or jest reference, or next-env.d.ts
  const stack = [""]; let seen = 0;
  while (stack.length && seen < 4000) {
    const rel = stack.pop()!; let ents: fs.Dirent[];
    try { ents = fs.readdirSync(path.join(abs, rel), { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      const r = rel ? `${rel}/${e.name}` : e.name; seen++;
      if (e.isDirectory()) { if (!SRC_SKIP.has(e.name) && !e.name.startsWith(".")) stack.push(r); }
      else if (e.isFile() && /\.d\.[cm]?ts$/.test(e.name)) {
        const t = readIf(path.join(abs, r)) ?? "";
        if (/\/\/\/\s*<reference\s+(?:types|path)\s*=\s*["'][^"']*(?:vitest\/globals|@jest\/globals|jest|mocha)/.test(t)) return true;
        if (/\bdeclare\s+(?:const|let|var|function)\s+(?:describe|it|test|expect|vi)\b/.test(t)) return true;
        if (/\b(?:vitest\/globals|@jest\/globals)\b/.test(t) && /\bimport\b/.test(t)) return true;
      }
    }
  }
  return false;
}

/** tsconfig.json baseUrl vs the TypeScript that will run (Dec 13, 2026). Reproduced on next 16.4.5: with "baseUrl" in tsconfig.json,
 * typescript 7.0.2 stops tsc and next build with TS5102 (ignoreDeprecations doesn't help), 6.0.3 stops them with TS5101 unless
 * "ignoreDeprecations": "6.0" is set, 5.9.3 passes. `installed` is node_modules/typescript's version, `spec` the package.json range. */
export function tsBaseUrlProblem(tsText: string | null, spec: string | undefined, installed: string | null): { line: number; ts: 6 | 7; why: string } | null {
  if (tsText == null) return null;
  let j: { compilerOptions?: { baseUrl?: unknown; ignoreDeprecations?: unknown } };
  try { j = parseJsonc(tsText) as typeof j; } catch { return null; }
  const co = j && typeof j === "object" ? j.compilerOptions : undefined;
  if (!co || typeof co !== "object" || co.baseUrl === undefined) return null;
  const line = (stripCommentsKeepStrings(tsText).match(/^[\s\S]*?"baseUrl"\s*:/)?.[0].split("\n").length) ?? 1;
  const inst = installed ? parseVer(installed)?.major ?? null : null;
  const float = !!spec && /^(latest|next|\*|x)$/i.test(spec.trim());
  const sv = spec ? parseVer(spec)?.major ?? null : null;
  // The installed version is what runs; without node_modules, the package.json range is what the next install gets.
  if (inst != null ? inst >= 7 : (sv != null && sv >= 7) || float)
    return { line, ts: 7, why: inst != null ? `typescript ${installed} is installed` : float ? `package.json asks for typescript "${spec}", which installs TypeScript 7 (npm's latest typescript since July 8, 2026)` : `package.json asks for typescript ${spec}` };
  if ((inst != null ? inst === 6 : sv === 6) && co.ignoreDeprecations !== "6.0")
    return { line, ts: 6, why: inst != null ? `typescript ${installed} is installed` : `package.json asks for typescript ${spec}` };
  return null;
}
/** Same text with comments blanked out (strings kept), so line numbers stay right. */
function stripCommentsKeepStrings(text: string): string {
  let out = "", i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '"') { let j = i + 1; while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1; out += text.slice(i, j + 1); i = j + 1; }
    else if (c === "/" && text[i + 1] === "/") { while (i < text.length && text[i] !== "\n") { out += " "; i++; } }
    else if (c === "/" && text[i + 1] === "*") { const e = text.indexOf("*/", i + 2); const end = e < 0 ? text.length : e + 2; out += text.slice(i, end).replace(/[^\n]/g, " "); i = end; }
    else { out += c; i++; }
  }
  return out;
}
function installedVersion(from: string, pkgName: string): string | null {
  for (let d = from; ; d = path.dirname(d)) {
    const t = readIf(path.join(d, "node_modules", pkgName, "package.json"));
    if (t) try { const v = JSON.parse(t)?.version; return typeof v === "string" ? v : null; } catch { return null; }
    if (path.dirname(d) === d) return null;
  }
}
/** Installed (node_modules, any folder up from `from`, so monorepo hoisting counts) or declared by a package.json between `from` and the project root (a nested test project with its own package.json). */
function runnerAvailable(abs: string, from: string, pkgName: string) {
  for (let d = from; ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, "node_modules", pkgName, "package.json"))) return true;
    if (d.length > abs.length && d.startsWith(abs)) {
      const t = readIf(path.join(d, "package.json"));
      if (t) try { const j = JSON.parse(t); if (["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"].some((k) => j?.[k]?.[pkgName])) return true; } catch { /* not json */ }
    }
    if (path.dirname(d) === d) return false;
  }
}
function sourceFiles(root: string, max = 4000): string[] {
  const outFiles: string[] = []; const stack = [""];
  while (stack.length && outFiles.length < max) {
    const rel = stack.pop()!; let ents: fs.Dirent[];
    try { ents = fs.readdirSync(path.join(root, rel), { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (!SRC_SKIP.has(e.name) && !e.name.startsWith(".")) stack.push(r); }
      else if (e.isFile() && SRC_EXT.test(e.name) && !/\.d\.ts$/.test(e.name)) outFiles.push(r);
    }
  }
  return outFiles.sort();
}

function projectMode(dir: string, json: boolean) {
  const abs = path.resolve(dir);
  const pkgText = readIf(path.join(abs, "package.json"));
  if (pkgText == null) { console.error(`No package.json in ${abs}. Run this in your project folder, or pass an error message in quotes.`); return 2; }
  const findings: Finding[] = [];
  const pkg = checkPackageJson(pkgText);
  let stack: string[] = [];
  if ("error" in pkg) findings.push({ severity: "warn", title: "package.json didn't parse", detail: pkg.error, file: "package.json" });
  else {
    stack = pkg.stack;
    pkg.findings.forEach((f: PkgFinding) => findings.push({ severity: f.severity, title: f.title, detail: f.detail, fix: f.fix, file: "package.json", url: f.entry && f.link ? ref(f.link.href.startsWith("/tools/") && f.link.href.includes("#") ? `/fix/${toolOf(f.link.href)}/${f.entry}` : f.link.href) : f.link ? ref(f.link.href) : undefined }));
  }

  // .env files: masked findings only
  const envNames = fs.readdirSync(abs).filter((n) => /^\.env(\..+)?$/.test(n) && !/\.(example|sample|template)$/.test(n));
  let leaks = 0;
  for (const n of envNames) {
    const t = readIf(path.join(abs, n)); if (t == null) continue;
    const r = checkEnv(t); leaks += r.leaks;
    r.findings.forEach((f) => findings.push({ severity: f.severity === "leak" ? "leak" : "warn", title: `${n}:${f.line} ${f.key} (${f.masked})`, detail: `${f.title}. ${f.detail}`, fix: f.fix ? [f.fix] : undefined, file: n, url: ref("/tools/env-leak-checker") }));
  }
  const tracked = gitTracked(abs, envNames);
  if (tracked.length)
    findings.push({ severity: "leak", title: `Committed to git: ${tracked.join(", ")}`, detail: "Anyone with the repo can read these values. Remove the file from git, add .env* to .gitignore, and rotate every key that was in it (it stays in git history).", fix: [`git rm --cached ${tracked.join(" ")}`, "echo '.env*' >> .gitignore  (keep .env.example if you have one: add !.env.example)", "Rotate the keys in each provider's dashboard"], url: ref("/tools/env-leak-checker") });
  else if (envNames.length) {
    // Ask git when we can: a rule like ".env*.local" (the old create-next-app default) mentions .env but
    // doesn't cover .env itself, so the next git add . would still commit it.
    const exposed = (inGitRepo(abs) ? gitNotIgnored(abs, envNames) : null)
      ?? envNames.filter((n) => !gitignoreCovers(readIf(path.join(abs, ".gitignore")) ?? "", n));
    if (exposed.length) findings.push({ severity: "warn", title: `.gitignore doesn't cover ${exposed.join(", ")}`, detail: `${exposed.join(", ")} ${exposed.length === 1 ? "isn't" : "aren't"} ignored by git, so one git add . would commit your secrets.${exposed.includes(".env") ? " A rule like .env*.local only covers the .local files." : ""}`, fix: ["Add .env* to .gitignore (and !.env.example to keep the example)", "Check with: git check-ignore -v .env"], file: ".gitignore", url: ref("/tools/env-leak-checker") });
  }

  // Personal Claude Code files. CLAUDE.md setups (ours included) put personal overrides in .claude/settings.local.json
  // and personal notes in CLAUDE.local.md. Claude Code only gitignores settings.local.json when it creates the file
  // itself, so a hand-made one (or CLAUDE.local.md) goes out with the next git add .
  const personal = [".claude/settings.local.json", "CLAUDE.local.md"].filter((n) => fs.existsSync(path.join(abs, n)));
  const personalTracked = gitTracked(abs, personal);
  if (personalTracked.length)
    findings.push({ severity: "warn", title: `Personal Claude Code file committed: ${personalTracked.join(", ")}`, detail: "These hold your own permissions, allowed commands and notes, not team rules, so they don't belong in the repo (allowed commands can include tokens or private paths). Teammates also get your overrides.", fix: [`git rm --cached ${personalTracked.join(" ")}`, `Add ${personalTracked.join(" and ")} to .gitignore`, "Shared rules go in AGENTS.md or .claude/settings.json instead"], file: ".gitignore" });
  else if (personal.length) {
    const exposed = (inGitRepo(abs) ? gitNotIgnored(abs, personal) : null)
      ?? personal.filter((n) => !gitignoreCovers(readIf(path.join(abs, ".gitignore")) ?? "", n));
    if (exposed.length) findings.push({ severity: "warn", title: `.gitignore doesn't cover ${exposed.join(", ")}`, detail: `${exposed.length === 1 ? "This is a personal Claude Code file" : "These are personal Claude Code files"} (your own permissions, allowed commands or notes), so one git add . would commit ${exposed.length === 1 ? "it" : "them"} for everyone.`, fix: [`Add ${exposed.join(" and ")} to .gitignore`, `Check with: git check-ignore -v ${exposed[0]}`], file: ".gitignore" });
  }

  // Node.js version: .nvmrc, .node-version, .tool-versions, GitHub Actions and the Node running this command (Dec 9, 2026).
  // next 16 refuses to run below 20.9 (checked on next 16.4.5 with Node 18.20.8 and 20.8.1: next build exits right away).
  const nextMajor = (() => { try { const j = JSON.parse(pkgText); const sp = j?.dependencies?.next ?? j?.devDependencies?.next; return typeof sp === "string" ? parseVer(sp)?.major ?? null : null; } catch { return null; } })();
  if (nextMajor != null && nextMajor >= 16) {
    const old: string[] = [];
    for (const n of [".nvmrc", ".node-version", ".tool-versions"]) {
      const t = readIf(path.join(abs, n)); if (t == null) continue;
      const r = nodeVersionFileMax(t);
      if (r && belowNextNode(r.max)) old.push(`${n} (${r.shown})`);
    }
    const wfDir = path.join(abs, ".github", "workflows");
    let wfs: string[] = []; try { wfs = fs.readdirSync(wfDir).filter((n) => /\.ya?ml$/.test(n)).sort(); } catch { /* no workflows */ }
    for (const n of wfs) {
      const t = readIf(path.join(wfDir, n)); if (t == null) continue;
      t.split(/\r?\n/).forEach((line, i) => {
        const m = /^\s*(?:-\s+)?(node-version|node_version|node)\s*:\s*([^#]+?)\s*(?:#.*)?$/.exec(line);
        if (!m || m[2].includes("${{")) return;
        const items = m[2].startsWith("[") ? m[2].replace(/^\[|\]$/g, "").split(",") : [m[2]];
        const bad = items.map((x) => x.trim().replace(/^["']|["']$/g, "")).filter((x) => { if (!x) return false; const r = nodeVersionFileMax(x)?.max ?? nodeRangeMax(x); return r != null && belowNextNode(r); });
        if (bad.length) old.push(`.github/workflows/${n}:${i + 1} (${bad.join(", ")})`);
      });
    }
    if (old.length)
      findings.push({ severity: "warn", title: `Node.js older than 20.9 set in ${old.join(", ")}`, detail: `Next.js ${nextMajor} needs Node.js 20.9 or newer, so next build and next dev stop right away wherever these files pick the version: nvm use, CI and some hosts read them (checked on next 16.4.5 with Node 18.20.8 and 20.8.1). The error reads: ${NEXT_NODE_ERROR}`, fix: ["Use Node 22 or 24: put 22 in .nvmrc (or .node-version), node-version: 22 in actions/setup-node", "Set \"engines\": { \"node\": \">=22\" } in package.json so every place agrees", "Then nvm use, npm ci and npm run build"], file: old[0].split(" ")[0].replace(/:\d+$/, "") });
    const nodeNow = /^\d+\.\d+\.\d+$/.test(process.env.VIBEBOOT_DOCTOR_NODE ?? "") ? process.env.VIBEBOOT_DOCTOR_NODE! : process.versions.node; // env override for tests
    const [ma, mi] = nodeNow.split(".").map(Number);
    if (ma < 20 || (ma === 20 && mi < 9))
      findings.push({ severity: "warn", title: `This shell runs Node.js ${nodeNow}, and Next.js ${nextMajor} needs 20.9 or newer`, detail: `npm run build and npm run dev stop here before building anything. The error reads: ${NEXT_NODE_ERROR.replace("18.20.8", nodeNow)}`, fix: ["Install Node 22 or 24 (nvm install 22 && nvm use 22), then npm ci and npm run build"] });
  }

  // tsconfig.json baseUrl with TypeScript 7 (TS5102) or 6 (TS5101): tsc and next build stop (Dec 13, 2026, see tsBaseUrlProblem).
  {
    let tsSpec: string | undefined;
    try { const j = JSON.parse(pkgText); const sp = j?.devDependencies?.typescript ?? j?.dependencies?.typescript; if (typeof sp === "string") tsSpec = sp; } catch { /* reported above */ }
    const bu = tsBaseUrlProblem(readIf(path.join(abs, "tsconfig.json")), tsSpec, installedVersion(abs, "typescript"));
    if (bu?.ts === 7)
      findings.push({ severity: "warn", title: `tsconfig.json:${bu.line} sets baseUrl, which TypeScript 7 removed`, detail: `${bu.why}, so npx tsc and next build stop with: error TS5102: Option 'baseUrl' has been removed. Please remove it from your configuration. (Failed to type check). "ignoreDeprecations" doesn't help on 7 (checked on next 16.4.5 with typescript 7.0.2).`, fix: ['Delete "baseUrl" from compilerOptions in tsconfig.json', 'Start every paths target with ./ like "@/*": ["./src/*"] (or ["./*"] without a src folder)', 'Bare imports like "components/x"? Add "*": ["./src/*"] to paths', "Then npx tsc --noEmit and npm run build"], file: "tsconfig.json", url: ref("/fix/nextjs/typescript-7-baseurl-removed") });
    else if (bu?.ts === 6)
      findings.push({ severity: "warn", title: `tsconfig.json:${bu.line} sets baseUrl, which TypeScript 6 rejects`, detail: `${bu.why}, so npx tsc and next build stop with: error TS5101: Option 'baseUrl' is deprecated and will stop functioning in TypeScript 7.0 (Failed to type check, checked on next 16.4.5 with typescript 6.0.3). "ignoreDeprecations": "6.0" silences it on 6 only.`, fix: ['Delete "baseUrl" and start every paths target with ./ like "@/*": ["./src/*"]', 'Or for now add "ignoreDeprecations": "6.0" to compilerOptions (stops working on TypeScript 7)', "Then npx tsc --noEmit and npm run build"], file: "tsconfig.json", url: ref("/fix/nextjs/typescript-7-baseurl-removed") });
  }

  // Dependency install scripts npm 12 will skip (allowScripts). Only with a package-lock.json, the file npm itself reads.
  const lockText = readIf(path.join(abs, "package-lock.json"));
  if (lockText != null && !("error" in pkg)) {
    const unc = findUncoveredInstallScripts(pkgText, lockText);
    if (unc.length) {
      const scripts = (() => { try { return JSON.parse(pkgText).scripts ?? {}; } catch { return {}; } })() as Record<string, string>;
      const prisma = unc.some((u) => ["@prisma/client", "prisma", "@prisma/engines"].includes(u.name));
      const ownGenerate = Object.entries(scripts).some(([k, v]) => ["postinstall", "prepare", "build"].includes(k) && typeof v === "string" && /prisma\s+generate/.test(v));
      const names = unc.map((u) => `${u.name}@${u.version}`);
      const list = names.slice(0, 5).join(", ") + (names.length > 5 ? ` and ${names.length - 5} more` : "");
      findings.push({
        severity: prisma && !ownGenerate ? "warn" : "info",
        title: `Install scripts not covered by allowScripts: ${list}`,
        detail: `npm 12 skips these dependency scripts on install and still exits 0. npm 11.16 and newer only warn, so they run today but not on a machine or CI image with npm 12, and whatever they set up (a native binary, a generated client) is missing there.${prisma ? (ownGenerate ? " Your own prisma generate script still creates the Prisma client, so this is a heads up." : " With Prisma and no prisma generate in your own scripts, the client is never generated and the first import fails with Cannot find module '.prisma/client/default' (checked with npm 12.2.3 and @prisma/client 6.19.3).") : ""}`,
        fix: ["Review the list: npm install-scripts ls", "Approve only what you need, name only so upgrades stay covered: npm install-scripts approve --no-allow-scripts-pin <pkg> (or deny <pkg> for the rest)", "Commit the allowScripts field in package.json, then run npm rebuild", ...(prisma && !ownGenerate ? ["Prisma: also add \"postinstall\": \"prisma generate\" to your scripts"] : [])],
        file: "package.json",
        url: ref("/fix/nextjs/npm-install-scripts-blocked"),
      });
    }
  }

  // NEXT_PUBLIC_ destructured from process.env (undefined in the browser)
  const client: string[] = [], server: string[] = [];
  const shortAi: string[] = [], edgeAi: string[] = [], textLoops: string[] = [];
  const priceIds: string[] = [];
  const rawBody: { at: string; why: string }[] = [];
  const prismaLocal: string[] = [], prismaFiles: { at: string; cached: boolean }[] = [];
  const serverEnvInClient: { at: string; names: string[] }[] = [];
  const browserState: string[] = [], browserTopClient: string[] = [], browserTopOther: string[] = [];
  const runnerImports: { file: string; line: number; pkg: string }[] = [];
  const globalTests: { file: string; line: number; name: string }[] = [];
  const cfgName = ["next.config.ts", "next.config.mjs", "next.config.js", "next.config.cjs", "next.config.mts"].find((n) => fs.existsSync(path.join(abs, n)));
  const cfgText = cfgName ? readIf(path.join(abs, cfgName)) : "";
  const cfgEnv = stack.includes("Next.js") && cfgText != null ? nextConfigEnvKeys(cfgText) : null;
  for (const f of sourceFiles(abs)) {
    let t: string | null = null;
    try { if (fs.statSync(path.join(abs, f)).size <= 512_000) t = readIf(path.join(abs, f)); } catch { /* unreadable */ }
    if (t == null) continue;
    if (t.includes("NEXT_PUBLIC_")) for (const h of findEnvDestructures(t)) (isClientFile(t) ? client : server).push(`${f}:${h.line} (${h.names.join(", ")})`);
    if (cfgEnv && !cfgEnv.unknown && t.includes("process") && !isTestFile(f) && isClientFile(t)) for (const h of findServerEnvReads(t, cfgEnv.keys)) serverEnvInClient.push({ at: `${f}:${h.line} (${h.names.join(", ")})`, names: h.names });
    if (t.includes("textStream")) for (const line of findTextStreamLoops(t)) textLoops.push(`${f}:${line}`);
    if (!isTestFile(f) && !isScriptFile(f) && !/(?:^|\/)(?:sw|service-worker|[\w.-]*\.worker)\.[cm]?[jt]sx?$/.test(f) && /\b(?:window|document|localStorage|sessionStorage|navigator)\b/.test(t)) {
      const isClient = isClientFile(t);
      for (const h of findBrowserGlobals(t)) {
        if (h.kind === "state") { if (isClient) browserState.push(`${f}:${h.line} (${h.name})`); }
        else (isClient ? browserTopClient : browserTopOther).push(`${f}:${h.line} (${h.name})`);
      }
    }
    if (t.includes("constructEvent") && !isTestFile(f)) for (const h of findParsedWebhookBodies(t, f)) rawBody.push({ at: `${f}:${h.line}`, why: h.why });
    if (t.includes("PrismaClient") && !isTestFile(f) && !isScriptFile(f)) for (const h of findPrismaClients(t)) {
      if (h.local) prismaLocal.push(`${f}:${h.line}`);
      else if (!prismaFiles.some((p) => p.at.startsWith(`${f}:`))) prismaFiles.push({ at: `${f}:${h.line}`, cached: h.cached });
    }
    if (isRunnerFile(f) && /vitest|@jest\/globals|@playwright\/test/.test(t)) for (const h of findRunnerImports(t)) runnerImports.push({ file: f, line: h.line, pkg: h.pkg });
    if (/\.[cm]?tsx?$/.test(f) && isTestFile(f)) { const g = findUndeclaredTestGlobals(t); if (g) globalTests.push({ file: f, line: g.line, name: g.name }); }
    if (t.includes("price_") && !isTestFile(f)) for (const h of findStripePriceIds(t)) priceIds.push(`${f}:${h.line} (${h.id.slice(0, 10)}…)`);
    if (isSegmentFile(f) && (t.includes("maxDuration") || t.includes("runtime"))) {
      const a = findAiRouteLimits(t);
      if (a.maxDuration) shortAi.push(`${f}:${a.maxDuration.line} (${a.maxDuration.seconds}s)`);
      if (a.edge) edgeAi.push(`${f}:${a.edge.line}`);
    }
  }
  const envFix = ["Write each one out in full, e.g. const apiUrl = process.env.NEXT_PUBLIC_API_URL", "Then rebuild: the value is copied in when next build runs"];
  const where = (l: string[]) => l.slice(0, 3).join("; ") + (l.length > 3 ? `; and ${l.length - 3} more` : "");
  if (client.length) findings.push({ severity: "warn", title: `NEXT_PUBLIC_ destructured from process.env in a client file: ${where(client)}`, detail: "Next.js only swaps in NEXT_PUBLIC_ values written out as process.env.NEXT_PUBLIC_NAME. Destructured like this, the value is undefined in the browser (checked on Next.js 16.4.5 with Turbopack and webpack).", fix: envFix, file: client[0].split(":")[0], url: ref("/fix/nextjs/next-public-env-undefined") });
  if (server.length) findings.push({ severity: "info", title: `NEXT_PUBLIC_ destructured from process.env: ${where(server)}`, detail: "Fine in server only code, but if this file is ever imported by a \"use client\" component the value is undefined in the browser. Next.js only swaps in values written out as process.env.NEXT_PUBLIC_NAME.", fix: envFix.slice(0, 1), file: server[0].split(":")[0], url: ref("/fix/nextjs/next-public-env-undefined") });
  if (serverEnvInClient.length) {
    const names = [...new Set(serverEnvInClient.flatMap((h) => h.names))];
    const secret = names.some((n) => /KEY|SECRET|TOKEN|PASSWORD|PASS|PRIVATE|CREDENTIAL|DATABASE_URL|_DSN$/i.test(n) && !/PUBLISHABLE/i.test(n));
    const keep = "If it's a secret (API key, token, password, database URL), keep it on the server: read it in a route handler, server action or server component and pass only the result to this component. Don't add NEXT_PUBLIC_ to a secret, that ships it to every visitor";
    const pub = "If it's safe to show anyone (a site URL, a Stripe publishable key), rename it to NEXT_PUBLIC_ in .env and on your host, write it out as process.env.NEXT_PUBLIC_NAME, then rebuild";
    findings.push({ severity: "warn", title: `Server only env var read in a client file: ${where(serverEnvInClient.map((h) => h.at))}`, detail: "Next.js only copies NEXT_PUBLIC_ variables, NODE_ENV and keys from the env option in next.config into the browser bundle. Anything else read in a \"use client\" file is undefined in the browser, so the code silently falls back or breaks (checked on Next.js 16.4.5).", fix: secret ? [keep, pub] : [pub, keep], file: serverEnvInClient[0].at.split(":")[0], url: ref("/fix/nextjs/next-public-env-undefined") });
  }
  // window / document / localStorage read while the server renders (ReferenceError: window is not defined)
  const winUrl = ref("/fix/nextjs/window-not-defined");
  const ssrWhy = "Next.js renders \"use client\" components on the server first, and the server has no window, document, localStorage or navigator.";
  if (browserState.length) findings.push({ severity: "warn", title: `window, document or localStorage read in useState's initial value: ${where(browserState)}`, detail: `${ssrWhy} The initial value of useState (the lazy () => form too) is computed there, so a static page fails next build at the prerender step with ReferenceError: localStorage is not defined, and a dynamic page throws it on the server instead (checked on Next.js 16.4.5 with React 19.3).`, fix: ["Start useState with a safe default (null or \"dark\") and read the real value in a useEffect, which only runs in the browser", "Don't wrap it in typeof window checks: the server and the browser then render different HTML and React reports a hydration mismatch"], file: browserState[0].split(":")[0], url: winUrl });
  const topFix = ["Move the read inside the function that needs it, and call that function from a useEffect or an event handler", "If a package or file needs window when it's imported, load it with next/dynamic and ssr: false from a small \"use client\" wrapper, or with await import() inside the effect"];
  const topWhy = "This line runs the moment the file is imported, and Next.js imports Client Components and the files they use on the server too, so a static page fails next build at the prerender step with ReferenceError: window is not defined (checked on Next.js 16.4.5).";
  if (browserTopClient.length) findings.push({ severity: "warn", title: `window, document or localStorage read at the top level of a client file: ${where(browserTopClient)}`, detail: `${ssrWhy} ${topWhy}`, fix: topFix, file: browserTopClient[0].split(":")[0], url: winUrl });
  if (browserTopOther.length) findings.push({ severity: "info", title: `window, document or localStorage read at the top level of a file: ${where(browserTopOther)}`, detail: `${topWhy} Fine if this file is only ever loaded in the browser (through next/dynamic with ssr: false, or await import() inside an effect).`, fix: topFix, file: browserTopOther[0].split(":")[0], url: winUrl });

  // AI SDK streaming routes that Vercel will cut off early
  const aiUrl = ref("/fix/nextjs/ai-sdk-stream-timeout");
  if (shortAi.length) findings.push({ severity: "info", title: `Short maxDuration on an AI streaming route: ${where(shortAi)}`, detail: "On Vercel the time limit includes every second spent streaming the answer, so a long reply from a reasoning model or a tool calling loop stops halfway once this many seconds pass, and useChat can throw Connection closed. With Fluid compute the default is already 300 seconds on every plan, so this line lowers it.", fix: ["Raise it, e.g. export const maxDuration = 300 (the most Hobby allows; Pro and Enterprise go up to 800, or 1800 in beta)", "Or delete the line to get your project's default", "Redeploy, then check the seconds in any \"Task timed out after N seconds\" log line"], file: shortAi[0].split(":")[0], url: aiUrl });
  if (edgeAi.length) findings.push({ severity: "info", title: `Edge runtime on an AI streaming route: ${where(edgeAi)}`, detail: "On Vercel an Edge function has to start its response within 25 seconds, so a slow first token from the model fails before anything streams. Node.js functions get the full duration.", fix: ["Remove export const runtime = \"edge\" unless something in this route needs Edge", "Then set export const maxDuration if you need more than your project's default"], file: edgeAi[0].split(":")[0], url: aiUrl });

  if (textLoops.length) findings.push({ severity: "info", title: `AI SDK textStream hides provider errors: ${where(textLoops)}`, detail: "streamText's textStream skips error parts, so a wrong API key, an account with no credits (OpenAI 429 insufficient_quota) or a provider outage just ends this loop with no text, and the catch around it never runs. Users get a blank answer, and any refund, retry or error message in that catch is skipped (checked with ai 7.0.142).", fix: ["Loop over result.stream instead (fullStream on older AI SDK versions): yield part.text when part.type is \"text-delta\", throw part.error when part.type is \"error\"", "Or pass onError to streamText, keep the error, and handle it after the loop"], file: textLoops[0].split(":")[0], url: ref("/fix/nextjs/openai-429-quota") });

  if (priceIds.length) findings.push({ severity: "info", title: `Stripe price id written into code: ${where(priceIds)}`, detail: "Test mode and live mode are separate in Stripe, so a test price_ id in code fails in production with No such price (a similar object exists in test mode), and checkout breaks for every buyer. Fine only if this exact id is a live price used nowhere else.", fix: ["Read the id from an env var instead, e.g. process.env.STRIPE_PRICE_ID, with the test id in .env.local and the live id on your host", "Copy the product to live mode in the Stripe Dashboard and use the new live price_ id there", "Check one: stripe prices retrieve price_... (add --live for the live key)"], file: priceIds[0].split(":")[0], url: ref("/fix/stripe/no-such-price") });

  const p2024 = ref("/fix/prisma/p2024-pool-timeout");
  const prismaFix = ["Create the client once in lib/db.ts: const g = globalThis as unknown as { prisma?: PrismaClient }; export const db = g.prisma ?? new PrismaClient(); if (process.env.NODE_ENV !== \"production\") g.prisma = db", "Import db from that file everywhere instead of calling new PrismaClient()"];
  if (prismaLocal.length) findings.push({ severity: "warn", title: `new PrismaClient() inside a function: ${where(prismaLocal)}`, detail: "This makes a new client, with its own connection pool, every time the function runs, so every request in a route handler or server action opens more database connections. Under real traffic that ends in P2024 Timed out fetching a new connection from the connection pool, or too many clients already.", fix: prismaFix, file: prismaLocal[0].split(":")[0], url: p2024 });
  if (prismaFiles.length > 1) findings.push({ severity: "info", title: `PrismaClient created in ${prismaFiles.length} files: ${where(prismaFiles.map((p) => p.at))}`, detail: "Each PrismaClient has its own connection pool, so the app holds one pool per file against the same database connection limit.", fix: prismaFix, file: prismaFiles[0].at.split(":")[0], url: p2024 });
  const uncached = prismaFiles.filter((p) => !p.cached);
  if (stack.includes("Next.js") && uncached.length) findings.push({ severity: "info", title: `PrismaClient without the globalThis cache: ${where(uncached.map((p) => p.at))}`, detail: "In next dev every save of this file runs it again and makes another client with its own pool (checked on Next.js 16.4.5 with Prisma 6.19.3: 3 saves made 3 more clients; with the cache, none). Production builds run it once, but a long dev session can hit P2024 or too many clients already.", fix: prismaFix.slice(0, 1), file: uncached[0].at.split(":")[0], url: p2024 });
  if (rawBody.length) findings.push({ severity: "warn", title: `Stripe webhook verified against a parsed body: ${where(rawBody.map((r) => r.at))}`, detail: `constructEvent gets ${rawBody[0].why}. Stripe signs the exact bytes it sent, so every event fails with No signatures found matching the expected signature (or Webhook payload must be provided as a string or a Buffer, or Body is unusable), the route returns 400 and no subscription is ever saved (checked with stripe 23.0.0).`, fix: ["Read the body once as text: const body = await req.text(), then stripe.webhooks.constructEvent(body, signature, secret)", "Don't call req.json() before it; use event.data.object after verification instead", "Pages Router: export const config = { api: { bodyParser: false } } and pass the raw Buffer"], file: rawBody[0].at.split(":")[0], url: ref("/fix/stripe/missing-raw-body") });

  // Test files importing a test runner that isn't installed or declared (Dec 10, 2026)
  if (runnerImports.length && !("error" in pkg)) {
    const declared = (() => { try { const j = JSON.parse(pkgText); return new Set(["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"].flatMap((k) => Object.keys(j?.[k] ?? {}))); } catch { return new Set<string>(); } })();
    const tsText = readIf(path.join(abs, "tsconfig.json"));
    const missing = TEST_RUNNERS.filter((r) => !declared.has(r));
    for (const r of missing) {
      const hits = runnerImports.filter((h) => h.pkg === r && tsconfigCovers(tsText, h.file) === true && !runnerAvailable(abs, path.dirname(path.join(abs, h.file)), r));
      if (!hits.length) continue;
      const at = hits.map((h) => `${h.file}:${h.line}`);
      const isNext = stack.includes("Next.js");
      const install = r === "vitest" ? "npm install --save-dev vitest@4 (Vitest 5 wants @types/node 22 or newer, and create-next-app still adds @types/node 20, so a plain npm install --save-dev vitest stops with ERESOLVE)" : `npm install --save-dev ${r}`;
      findings.push({
        severity: "warn",
        title: `Tests import ${r}, which isn't installed: ${where(at)}`,
        detail: `${r} isn't in package.json, and tsconfig.json type checks ${hits.length === 1 ? "this file" : "these files"}, so ${isNext ? "next build" : "tsc"} stops with: Cannot find module '${r}' or its corresponding type declarations${isNext ? ", then Failed to type check (checked on next 16.4.5 with tests copied into a fresh app)" : ""}. ${r === "vitest" ? "npm test has nothing to run either." : ""}`.trim(),
        fix: [install, ...(r === "vitest" ? ["Add a vitest.config.mts that maps @/ to src/ (resolve.alias) if the tests import @/ paths, and \"test\": \"vitest run\" to scripts"] : []), "Or, if you don't want these tests, delete them or add their folder to exclude in tsconfig.json"],
        file: hits[0].file,
        url: ref("/fix/nextjs/test-runner-not-installed"),
      });
    }
  }

  // Test files using Vitest globals without importing them (Dec 14, 2026, see findUndeclaredTestGlobals)
  if (globalTests.length && !("error" in pkg)) {
    let hasVitest = false; try { const j = JSON.parse(pkgText!); hasVitest = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"].some((k) => j?.[k]?.vitest); } catch { /* not json */ }
    hasVitest = hasVitest || fs.existsSync(path.join(abs, "node_modules", "vitest", "package.json"));
    const tsText = readIf(path.join(abs, "tsconfig.json"));
    if (hasVitest && vitestGlobalsTyped(abs, tsText) === false) {
      const hits = globalTests.filter((h) => tsconfigCovers(tsText, h.file) === true);
      if (hits.length) {
        const isNext = stack.includes("Next.js");
        const at = hits.map((h) => `${h.file}:${h.line} (${h.name})`);
        findings.push({
          severity: "warn",
          title: `Tests use Vitest globals like describe, it, expect or vi without importing them: ${where(at)}`,
          detail: `Vitest only provides describe, it, expect, vi and the hooks as globals when you turn that on. These files call them without importing them from "vitest", and tsconfig.json doesn't load the vitest/globals types, so ${isNext ? "next build stops at Running TypeScript" : "tsc stops"} with: error TS2582: Cannot find name 'describe'. Do you need to install type definitions for a test runner?${isNext ? ", then Failed to type check" : ""} (reproduced Dec 14, 2026 on next 16.4.5 with vitest 4.1.12). vitest run fails too with ReferenceError: describe is not defined, unless vitest.config sets test.globals to true.`,
          fix: ['Import them in each test file: import { describe, it, expect, vi } from "vitest" (list only the ones the file uses)', 'Or keep the globals: set test: { globals: true } in vitest.config, and add "vitest/globals" to compilerOptions.types in tsconfig.json (if types is not set yet, list the types you already rely on too, such as "node")', "Then npx tsc --noEmit, npm test and npm run build"],
          file: hits[0].file,
        });
      }
    }
  }

  // middleware.ts on Next.js 16
  for (const n of ["middleware.ts", "middleware.js", "src/middleware.ts", "src/middleware.js"]) {
    const t = readIf(path.join(abs, n)); if (t == null || !looksLikeMiddleware(t)) continue;
    const next16 = !("error" in pkg) && pkg.findings.some((f) => f.entry === "middleware-to-proxy");
    if (!next16) continue;
    const r = checkMiddleware(t);
    findings.push({ severity: "warn", title: `${n} should be ${n.replace("middleware", "proxy")} on Next.js 16`, detail: `Next.js 16 renamed middleware to proxy. ${r.changes.length} change${r.changes.length === 1 ? "" : "s"} needed: ${r.changes.map((x) => x.title).join("; ")}.`, fix: ["Paste the file into the converter for the rewritten proxy.ts and a diff"], file: n, url: ref("/tools/middleware-to-proxy") });
  }
  // drop the generic "middleware is now proxy" info when we found the real file, or when there's no middleware at all
  const hasMw = findings.some((f) => /should be .*proxy/.test(f.title));
  const hasProxy = ["proxy.ts", "proxy.js", "src/proxy.ts", "src/proxy.js"].some((n) => fs.existsSync(path.join(abs, n)));
  const anyMwFile = ["middleware.ts", "middleware.js", "src/middleware.ts", "src/middleware.js"].some((n) => fs.existsSync(path.join(abs, n)));
  // and the generic "check the webhook route" note when the parsed body warning already names the file
  const list = findings.filter((f) => !(f.title === "Next.js 16: middleware.ts is now proxy.ts" && (hasMw || hasProxy || !anyMwFile)) && !(rawBody.length && f.severity === "info" && /: check the webhook route$/.test(f.title)));

  const order = { leak: 0, warn: 1, info: 2, ok: 3 } as const;
  list.sort((a, b) => order[a.severity] - order[b.severity]);
  const n = (s: Finding["severity"]) => list.filter((f) => f.severity === s).length;
  if (json) { console.log(JSON.stringify({ mode: "project", dir: abs, stack, findings: list }, null, 2)); return n("leak") ? 1 : 0; }

  say(`${bold("VibeBoot Doctor")} ${dim(VERSION)}  ${abs}`);
  say(dim(`Stack: ${stack.join(", ") || "unknown"}. Checked package.json${lockText != null ? ", package-lock.json" : ""}${envNames.length ? ", " + envNames.join(", ") : ""}${hasMw ? ", middleware" : ""}, source files. Nothing left this machine.`));
  say();
  for (const f of list) {
    say(`${tag[f.severity]}  ${bold(f.title)}`);
    say(wrap(f.detail, "      "));
    f.fix?.forEach((x) => say(wrap(`- ${x}`, "      ")));
    if (f.url) say(`      ${dim(f.url)}`);
    say();
  }
  const summary = `${n("leak")} leak${n("leak") === 1 ? "" : "s"}, ${n("warn")} warning${n("warn") === 1 ? "" : "s"}, ${n("info")} note${n("info") === 1 ? "" : "s"}, ${n("ok")} ok`;
  say((n("leak") ? red : n("warn") ? yellow : green)(bold(summary)));
  say(dim(`Got an error instead? npx github:vibeboot/vibeboot-doctor "<paste the error>"`));
  return n("leak") ? 1 : 0;
}

function toolOf(href: string) {
  const m = /\/tools\/(nextjs|authjs|prisma|stripe-webhook)/.exec(href); const t = m?.[1] ?? "nextjs";
  return t === "stripe-webhook" ? "stripe" : t;
}

async function main() {
  const args = process.argv.slice(2);
  const json = args.includes("--json");
  const rest = args.filter((a) => !["--json", "--no-color"].includes(a));
  if (rest.includes("-h") || rest.includes("--help")) { help(); return 0; }
  if (rest.includes("-v") || rest.includes("--version")) { console.log(VERSION); return 0; }
  let code: number;
  if (rest[0] === "-") {
    const chunks: Buffer[] = []; for await (const ch of process.stdin) chunks.push(ch as Buffer);
    code = errorMode(Buffer.concat(chunks).toString("utf8"), json);
  } else if (rest.length && !(fs.existsSync(rest[0]) && fs.statSync(rest[0]).isDirectory())) {
    code = errorMode(rest.join(" "), json);
  } else code = projectMode(rest[0] ?? ".", json);
  if (!json) {
    say(dim(`Want these handled from day one? VibeBoot starters (SaaS $49, AI Chatbot $59, one-time): ${SITE}/?ref=doctor-cli#starters`));
    console.log(out.join("\n"));
  }
  return code;
}
main().then((c) => process.exit(c), (e) => { console.error(e); process.exit(2); });
