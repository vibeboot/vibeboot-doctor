// Smoke tests for the bundled CLI (bin/vibeboot-doctor.mjs). Run: npm test (Node 18+, needs git).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const BIN = fileURLToPath(new URL("../bin/vibeboot-doctor.mjs", import.meta.url));
const VERSION = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
const CLOSING = /^Want these handled from day one\? VibeBoot starters \(SaaS \$49, AI Chatbot \$59, one-time\): https:\/\/vibeboot\.dev\/\?ref=doctor-cli#starters$/;
const run = (args, opts = {}) => spawnSync(process.execPath, [BIN, ...args], { encoding: "utf8", env: { ...process.env, NO_COLOR: "1", VIBEBOOT_DOCTOR_NODE: "22.0.0" }, ...opts });
const lastLine = (s) => s.trimEnd().split("\n").at(-1);

function project(files, { git = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vbd-"));
  for (const [n, c] of Object.entries(files)) fs.writeFileSync(path.join(dir, n), c);
  if (git) {
    const g = (...a) => execFileSync("git", ["-C", dir, ...a], { stdio: "ignore" });
    g("init", "-q"); g("add", "-A"); g("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "init");
  }
  return dir;
}
const PKG = JSON.stringify({ dependencies: { next: "16.5.0", react: "19.3.0", "react-dom": "19.3.0" } });

test("--version matches package.json", () => {
  const r = run(["--version"]);
  assert.equal(r.status, 0);
  assert.equal(r.stdout.trim(), VERSION);
});

test("project scan with no .env in a git repo: exit 0, no LEAK, closing starters line", () => {
  const dir = project({ "package.json": PKG, "README.md": "x" }, { git: true });
  const r = run([dir]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /LEAK/);
  assert.match(lastLine(r.stdout), CLOSING);
  assert.equal(r.stdout.match(/ref=doctor-cli/g).length, 1);
});

test("committed .env is reported as a LEAK with exit 1", () => {
  const dir = project({ "package.json": PKG, ".env": "STRIPE_SECRET_KEY=sk_live_" + "x".repeat(24) + "\n" }, { git: true });
  const r = run([dir]);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /LEAK\s+Committed to git: \.env/);
  assert.doesNotMatch(r.stdout, /x{24}/, "secret value must be masked");
  assert.match(lastLine(r.stdout), CLOSING);
});

test("error mode matches a pasted error and ends with the starters line", () => {
  const r = run(["Error: [auth][error] MissingSecret: Please define a `secret`."]);
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /Best match/);
  assert.match(lastLine(r.stdout), CLOSING);
});

test("--json output stays pure JSON (no closing line)", () => {
  const dir = project({ "package.json": PKG });
  const r = run([dir, "--json"]);
  const j = JSON.parse(r.stdout);
  assert.equal(j.mode, "project");
  assert.doesNotMatch(r.stdout, /ref=doctor-cli/);
});

test("placeholder AUTH_SECRET from a template is a WARN, value masked", () => {
  for (const v of ["replace-with-a-long-random-string", "changeme", "your-secret-here", "paste-the-output-of-npx-auth-secret"]) {
    const dir = project({ "package.json": PKG, ".gitignore": ".env*\n", ".env": `AUTH_SECRET="${v}"\n` });
    const r = run([dir]);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /WARN\s+\.env:1 AUTH_SECRET/, v);
    assert.match(r.stdout, /Placeholder auth secret/, v);
    assert.match(r.stdout, /openssl rand -base64 32/, v);
  }
});

test("a real random AUTH_SECRET is not flagged", () => {
  const dir = project({ "package.json": PKG, ".gitignore": ".env*\n", ".env": 'AUTH_SECRET="k3Jq9vB7wZ2mN8pL4tR6yU1oI5aS0dFgH7jK2lQ9xC4="\n' });
  const r = run([dir]);
  assert.equal(r.status, 0);
  assert.doesNotMatch(r.stdout, /AUTH_SECRET/);
});

test("MissingSecret advice never tells people to run npx auth secret", () => {
  const r = run(["[auth][error] MissingSecret: Please define a `secret`"]);
  assert.match(r.stdout, /openssl rand -base64 32/);
  assert.doesNotMatch(r.stdout, /Generate one: npx auth secret/);
  assert.doesNotMatch(r.stdout, /paste-the-output-of-npx-auth-secret/);
});

test(".env not covered by .gitignore is a WARN (asks git; .env*.local only covers .local files)", () => {
  const env = { "package.json": PKG, ".env": "DATABASE_URL=file:./dev.db\n" };
  const cases = [
    { gi: ".env*.local\n", git: true, warn: true },
    { gi: ".env*.local\n", git: false, warn: true },
    { gi: ".env*\n!.env\n", git: true, warn: true },
    { gi: ".env*\n!.env\n", git: false, warn: true },
    { gi: ".env*\n!.env.example\n", git: true, warn: false },
    { gi: "/.env\n", git: false, warn: false },
    { gi: "**/.env\n", git: false, warn: false },
    { gi: ".env\n", git: true, warn: false },
  ];
  for (const { gi, git, warn } of cases) {
    const dir = project({ ...env, ".gitignore": gi });
    if (git) execFileSync("git", ["-C", dir, "init", "-q"], { stdio: "ignore" });
    const r = run([dir]);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const label = `${JSON.stringify(gi)} git=${git}`;
    if (warn) assert.match(r.stdout, /WARN\s+\.gitignore doesn't cover \.env/, label);
    else assert.doesNotMatch(r.stdout, /gitignore doesn't cover/, label);
  }
});

test("a Google redirect_uri_mismatch error matches the Google fix, not the GitHub one", () => {
  const r = run(["Access blocked: This app's request is invalid. Error 400: redirect_uri_mismatch"]);
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /1\. Google: Error 400 redirect_uri_mismatch/);
  assert.match(r.stdout, /fix\/authjs\/google-redirect-uri/);
});

function nested(files, { git = false, add = [] } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vbd-"));
  for (const [n, c] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, n)), { recursive: true }); fs.writeFileSync(path.join(dir, n), c); }
  if (git) {
    const g = (...a) => execFileSync("git", ["-C", dir, ...a], { stdio: "ignore" });
    g("init", "-q"); g("add", "-A"); for (const f of add) g("add", "-f", f);
    g("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "init");
  }
  return dir;
}
const LOCAL = { ".claude/settings.local.json": '{"permissions":{"allow":["Bash(npm test)"]}}\n', "CLAUDE.local.md": "my notes\n" };

test("personal Claude Code files that git would commit are a WARN (git repo and no-git fallback)", () => {
  for (const git of [true, false]) {
    const dir = nested({ "package.json": PKG, ".gitignore": "node_modules\n", ...LOCAL });
    if (git) execFileSync("git", ["-C", dir, "init", "-q"], { stdio: "ignore" });
    const r = run([dir]);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /WARN\s+\.gitignore doesn't cover \.claude\/settings\.local\.json, CLAUDE\.local\.md/, `git=${git}`);
  }
});

test("personal Claude Code files covered by .gitignore are not flagged (exact paths, a .claude/ folder rule, a name rule)", () => {
  for (const gi of [".claude/settings.local.json\nCLAUDE.local.md\n", ".claude/\n*.local.md\n", "settings.local.json\n/CLAUDE.local.md\n"]) {
    for (const git of [true, false]) {
      const dir = nested({ "package.json": PKG, ".gitignore": gi, ...LOCAL });
      if (git) execFileSync("git", ["-C", dir, "init", "-q"], { stdio: "ignore" });
      const r = run([dir]);
      assert.doesNotMatch(r.stdout, /Claude Code file/, `${JSON.stringify(gi)} git=${git}`);
    }
  }
});

test("a committed personal Claude Code file is a WARN with the git rm --cached fix, not a LEAK", () => {
  const dir = nested({ "package.json": PKG, ".gitignore": "", ".claude/settings.local.json": LOCAL[".claude/settings.local.json"] }, { git: true });
  const r = run([dir]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /WARN\s+Personal Claude Code file committed: \.claude\/settings\.local\.json/);
  assert.match(r.stdout, /git rm --cached \.claude\/settings\.local\.json/);
  assert.doesNotMatch(r.stdout, /LEAK/);
});

test("error mode knows all 88 fixes, incl. Dynamic server usage and NEXT_PUBLIC_ undefined", () => {
  assert.match(run(["--help"]).stdout, /against 88 known fixes/);
  const d = run(["Error: Dynamic server usage: Route /account couldn't be rendered statically because it used `cookies`."]);
  assert.equal(d.status, 0, d.stdout);
  assert.match(d.stdout, /fix\/nextjs\/dynamic-server-usage/);
  const e = run(["process.env.NEXT_PUBLIC_API_URL is undefined in production"]);
  assert.equal(e.status, 0, e.stdout);
  assert.match(e.stdout, /fix\/nextjs\/next-public-env-undefined/);
});

test("Failed to find Server Action routes to the deploy skew fix, not the Stripe 404 fix", () => {
  const r = run(['Error: Failed to find Server Action "40d650713d088e2cf3a250dc2a0b7835251e498bcb". This request might be from an older or newer deployment.']);
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /fix\/nextjs\/failed-to-find-server-action/);
  assert.doesNotMatch(r.stdout.split("\n").slice(0, 6).join("\n"), /not-found-404/);
  const b = run(['Server Action "40d650713d088e2cf3a250dc2a0b7835251e498bcb" was not found on the server.']);
  assert.match(b.stdout, /fix\/nextjs\/failed-to-find-server-action/);
});

const W = '"use client";\nimport { useEffect } from "react";\n';
test("NEXT_PUBLIC_ destructured from process.env in a \"use client\" file is a WARN with file:line", () => {
  const dir = nested({
    "package.json": PKG,
    "src/app/widget.tsx": W + "// a comment\nconst { NEXT_PUBLIC_API_URL, NEXT_PUBLIC_APP_NAME: name } = process.env;\nexport default function W() { return null; }\n",
    "node_modules/x/index.js": '"use client";\nconst { NEXT_PUBLIC_X } = process.env;\n',
  });
  const r = run([dir]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /WARN\s+NEXT_PUBLIC_ destructured from process\.env in a client file: src\/app\/widget\.tsx:4 \(NEXT_PUBLIC_API_URL, NEXT_PUBLIC_APP_NAME\)/);
  assert.match(r.stdout, /fix\/nextjs\/next-public-env-undefined/);
  assert.doesNotMatch(r.stdout, /node_modules/);
});

test("NEXT_PUBLIC_ written out in full is not flagged; destructuring in server code is only a note", () => {
  const ok = nested({ "package.json": PKG, "src/app/w.tsx": W + "const url = process.env.NEXT_PUBLIC_API_URL;\nconst { NODE_ENV } = process.env;\n// const { NEXT_PUBLIC_OLD } = process.env;\n/* const { NEXT_PUBLIC_B } = process.env; */\n" });
  const a = run([ok]);
  assert.doesNotMatch(a.stdout, /destructured/, a.stdout);
  const srv = nested({ "package.json": PKG, "src/lib/config.ts": "export const { NEXT_PUBLIC_SITE_URL } = process.env;\n" });
  const b = run([srv, "--json"]);
  const f = JSON.parse(b.stdout).findings.filter((x) => /destructured/.test(x.title));
  assert.equal(f.length, 1);
  assert.equal(f[0].severity, "info");
  assert.equal(f[0].file, "src/lib/config.ts");
});

test("a plain Vercel timeout matches the AI SDK maxDuration fix first, not the Stripe webhook one", () => {
  const r = run(["Vercel Runtime Timeout Error: Task timed out after 30 seconds"]);
  assert.equal(r.status, 0, r.stdout);
  const first = r.stdout.split("\n").find((l) => /^1\. /.test(l));
  assert.match(first, /AI SDK stream stops or times out on Vercel/);
  assert.match(r.stdout, /fix\/nextjs\/ai-sdk-stream-timeout/);
  const s = run(["Stripe webhook: Task timed out after 10 seconds"]);
  assert.match(s.stdout.split("\n").find((l) => /^1\. /.test(l)), /Timed out \/ not returning 2xx fast/);
});

const AI_ROUTE = 'import { streamText } from "ai";\nimport { openai } from "@ai-sdk/openai";\n\n';
test("short maxDuration and Edge runtime on an AI streaming route are notes with file:line", () => {
  const dir = nested({
    "package.json": PKG,
    "src/app/api/chat/route.ts": AI_ROUTE + "export const maxDuration = 30;\nexport const runtime = \"edge\";\nexport async function POST(req: Request) { return streamText({ model: openai(\"x\"), prompt: \"hi\" }).toUIMessageStreamResponse(); }\n",
  });
  const r = run([dir]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /INFO\s+Short maxDuration on an AI streaming route: src\/app\/api\/chat\/route\.ts:4 \(30s\)/);
  assert.match(r.stdout, /INFO\s+Edge runtime on an AI streaming route: src\/app\/api\/chat\/route\.ts:5/);
  assert.match(r.stdout, /fix\/nextjs\/ai-sdk-stream-timeout/);
  assert.doesNotMatch(r.stdout, /WARN/);
});

test("no AI note for a long maxDuration, a non AI route, commented out lines or files outside app/", () => {
  const dir = nested({
    "package.json": PKG,
    "app/api/chat/route.ts": AI_ROUTE + "export const maxDuration = 300;\n// export const runtime = \"edge\";\n/* export const maxDuration = 10; */\nexport async function POST() { return streamText({}).toTextStreamResponse(); }\n",
    "app/api/cron/route.ts": "export const maxDuration = 10;\nexport const runtime = \"edge\";\nexport async function GET() { return new Response(\"ok\"); }\n",
    "src/lib/ai.ts": AI_ROUTE + "export const maxDuration = 10;\n",
  });
  const r = run([dir, "--json"]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).findings.filter((f) => /AI streaming route/.test(f.title)), []);
});

test("NEXT_PUBLIC_ destructuring quoted inside a string (docs, fix text) is not flagged", () => {
  const dir = nested({
    "package.json": PKG,
    "src/lib/fixes.ts": 'export const tip = "Don\'t destructure it: const { NEXT_PUBLIC_API_URL } = process.env is undefined in the browser";\nexport const t2 = `const { NEXT_PUBLIC_B } = process.env`;\n',
    "src/app/c.tsx": W + 'const url = "a//b"; const { NEXT_PUBLIC_REAL } = process.env;\n',
  });
  const r = run([dir, "--json"]);
  const f = JSON.parse(r.stdout).findings.filter((x) => /destructured/.test(x.title));
  assert.equal(f.length, 1, r.stdout);
  assert.match(f[0].title, /src\/app\/c\.tsx:3 \(NEXT_PUBLIC_REAL\)/);
  assert.doesNotMatch(r.stdout, /fixes\.ts|NEXT_PUBLIC_B/);
});

test("an OpenAI 429 quota or rate limit error matches the openai-429-quota fix first", () => {
  for (const text of [
    "429 You exceeded your current quota, please check your plan and billing details. insufficient_quota",
    "AI_RetryError: Failed after 3 attempts. Last error: You exceeded your current quota",
    "Rate limit reached for gpt-4o-mini in organization org-abc on tokens per min (TPM): Limit 200000, Used 199500, Requested 1200.",
  ]) {
    const r = run([text]);
    assert.equal(r.status, 0, r.stdout);
    assert.match(r.stdout.split("\n").find((l) => /^1\. /.test(l)), /OpenAI 429 in a chat app/, text);
    assert.match(r.stdout, /fix\/nextjs\/openai-429-quota/);
  }
});

test("a for await loop over streamText's textStream is a note (provider errors never reach the catch)", () => {
  const dir = nested({
    "package.json": PKG,
    "src/lib/ai/provider.ts": AI_ROUTE + "export async function* chat() {\n  const result = streamText({ model: openai(\"x\"), prompt: \"hi\" });\n  try {\n    for await (const chunk of result.textStream) yield chunk;\n  } catch (e) { console.error(e); }\n}\n",
  });
  const r = run([dir]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /INFO\s+AI SDK textStream hides provider errors: src\/lib\/ai\/provider\.ts:7/);
  assert.match(r.stdout, /fix\/nextjs\/openai-429-quota/);
  assert.match(r.stdout, /result\.stream/);
  assert.doesNotMatch(r.stdout, /WARN/);
});

test("no textStream note with an onError, a stream loop, textStream in a comment or string, or no streamText", () => {
  const dir = nested({
    "package.json": PKG,
    "src/a.ts": AI_ROUTE + "const r = streamText({ model: openai(\"x\"), prompt: \"hi\", onError: ({ error }) => { failed = error; } });\nfor await (const c of r.textStream) out += c;\n",
    "src/b.ts": AI_ROUTE + "const r = streamText({ model: openai(\"x\"), prompt: \"hi\" });\nfor await (const p of r.stream) { if (p.type === \"error\") throw p.error; }\n// for await (const c of r.textStream) out += c;\nconst doc = \"for await (const c of r.textStream)\";\n",
    "src/c.ts": "import { streamObject } from \"ai\";\nconst r = streamObject({});\nfor await (const c of r.textStream) out += c;\n",
  });
  const r = run([dir, "--json"]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).findings.filter((f) => /textStream/.test(f.title)), []);
});

test("Stripe No such price / No such customer (test and live mixed) matches the no-such-price fix first", () => {
  for (const text of [
    "No such price: 'price_1Abc'; a similar object exists in test mode, but a live mode key was used to make this request.",
    "StripeInvalidRequestError: No such customer: 'cus_Q1w2e3'; code: resource_missing",
  ]) {
    const r = run([text]);
    assert.equal(r.status, 0, r.stdout);
    assert.match(r.stdout.split("\n").find((l) => /^1\. /.test(l)), /No such price \/ No such customer/, text);
    assert.match(r.stdout, /fix\/stripe\/no-such-price/);
  }
});

test("Stripe Customer Portal \"No configuration provided\" (test or live mode) matches the billing portal fix first, not the Auth.js Configuration error", () => {
  for (const text of [
    "StripeInvalidRequestError: No configuration provided and your test mode default configuration has not been created. Provide a configuration or create your default by saving your customer portal settings in test mode at https://dashboard.stripe.com/test/settings/billing/portal.",
    "No configuration provided and your live mode default configuration has not been created. Provide a configuration or create your default by saving your customer portal settings in live mode at https://dashboard.stripe.com/settings/billing/portal.",
  ]) {
    const r = run([text]);
    assert.equal(r.status, 0, r.stdout);
    assert.match(r.stdout.split("\n").find((l) => /^1\. /.test(l)), /No configuration provided \(Stripe billing portal\)/, text);
    assert.match(r.stdout, /fix\/stripe\/portal-no-configuration/);
  }
});

test("a Stripe price id written into code is a note with file:line (test mode ids fail in live mode)", () => {
  const dir = nested({
    "package.json": PKG,
    "src/app/api/checkout/route.ts": "import Stripe from \"stripe\";\nconst stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);\nexport async function POST() {\n  return stripe.checkout.sessions.create({ mode: \"subscription\", line_items: [{ price: \"price_1URG2uRFS02Lh8PfIaO63DWB\", quantity: 1 }] });\n}\n",
  });
  const r = run([dir]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /INFO\s+Stripe price id written into code: src\/app\/api\/checkout\/route\.ts:4/);
  assert.match(r.stdout, /fix\/stripe\/no-such-price/);
  assert.doesNotMatch(r.stdout, /price_1URG2uRFS02Lh8PfIaO63DWB/);
  assert.doesNotMatch(r.stdout, /WARN|LEAK/);
});

test("no price id note for env vars, ids quoted inside longer text, comments, short placeholders or test files", () => {
  const dir = nested({
    "package.json": PKG,
    "src/a.ts": "const price = process.env.STRIPE_PRICE_ID!;\n// e.g. \"price_1URG2uRFS02Lh8PfIaO63DWB\"\n/* \"price_1URG2uRFS02Lh8PfIaO63DWB\" */\n",
    "src/b.ts": "export const msg = \"No such price: 'price_1URG2uRFS02Lh8PfIaO63DWB'; a similar object exists in test mode\";\nexport const ph = \"price_123\";\n",
    "tests/checkout.test.ts": "const id = \"price_1URG2uRFS02Lh8PfIaO63DWB\";\n",
    "src/lib/stripe.spec.ts": "const id = 'price_1URG2uRFS02Lh8PfIaO63DWB';\n",
  });
  const r = run([dir, "--json"]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).findings.filter((f) => /price id/.test(f.title)), []);
});

test("Module not found: Can't resolve '@/...' matches the alias fix first, and Can't resolve 'fs' keeps the Node built-in fix", () => {
  for (const text of [
    "Error: Module not found: Can't resolve '@/components/Header'\nImport map: aliased to relative './src/components/Header' inside of [project]/",
    "./src/app/page.tsx\nModule not found: Can't resolve '@/lib/utils'",
    "Module not found: Can't resolve '~/components/ui/button'",
  ]) {
    const r = run([text]);
    assert.equal(r.status, 0, r.stdout);
    assert.match(r.stdout.split("\n").find((l) => /^1\. /.test(l)), /Can't resolve '@\/\.\.\.' on deploy/, text);
    assert.match(r.stdout, /fix\/nextjs\/module-not-found-alias/);
  }
  const fs = run(["./src/app/blog/page.tsx:2:1\nError: Module not found: Can't resolve 'fs'"]);
  assert.equal(fs.status, 0, fs.stdout);
  assert.match(fs.stdout.split("\n").find((l) => /^1\. /.test(l)), /Can't resolve 'fs'/);
  assert.match(fs.stdout, /fix\/nextjs\/module-not-found-fs/);
});

test("relative path and TypeScript TS2307 resolve errors open the alias fix, not the Node built-in fix", () => {
  for (const text of [
    "./src/app/page.tsx:1:1\nError: Module not found: Can't resolve '../components/Header'",
    "./src/app/page.tsx\nModule not found: Can't resolve './Header'",
    "src/app/page.tsx(1,20): error TS2307: Cannot find module '@/lib/db' or its corresponding type declarations.",
  ]) {
    const r = run([text]);
    assert.equal(r.status, 0, r.stdout);
    assert.match(r.stdout.split("\n").find((l) => /^1\. /.test(l)) ?? "", /Can't resolve '@\/\.\.\.' on deploy/, text);
    assert.match(r.stdout, /fix\/nextjs\/module-not-found-alias/);
  }
  for (const mod of ["fs", "child_process", "node:crypto"]) {
    const r = run([`Module not found: Can't resolve '${mod}'`]);
    assert.match(r.stdout.split("\n").find((l) => /^1\. /.test(l)), /Can't resolve 'fs'/, mod);
  }
});

test("Next.js 16 project with no middleware file: no generic middleware to proxy note", () => {
  const dir = project({ "package.json": PKG });
  const r = run([dir, "--json"]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).findings.filter((f) => /middleware/i.test(f.title)), []);
});

test("Next.js 16 project with a middleware.ts still gets the proxy warning", () => {
  const dir = project({ "package.json": PKG, "middleware.ts": 'import { NextResponse } from "next/server";\nexport function middleware(req) { return NextResponse.next(); }\nexport const config = { matcher: ["/dashboard/:path*"] };\n' });
  const r = run([dir, "--json"]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(JSON.parse(r.stdout).findings.some((f) => /middleware\.ts should be proxy\.ts/.test(f.title)), r.stdout);
});

test("Stripe status codes match only as whole numbers: a real 307 still opens the redirect fix", () => {
  const r = run(["Stripe webhook delivery failed: 307 Temporary Redirect"]);
  assert.match(r.stdout.split("\n").find((l) => /^1\. /.test(l)), /307 \/ 308 \/ 301 redirect/);
  const ts = run(["src/app/page.tsx(1,20): error TS2307: Cannot find module '@/lib/db' or its corresponding type declarations.", "--json"]);
  assert.deepEqual(JSON.parse(ts.stdout).matches.filter((m) => m.tool === "stripe"), []);
});

test("missing npm package errors open the package fix (reproduced on next 16.4.5, tsc, node and @prisma/client 6.19.3)", () => {
  for (const text of [
    "./src/lib/stripe.ts:1:1\nError: Module not found: Can't resolve 'stripe'",
    "./src/lib/stripe.ts\nModule not found: Can't resolve 'stripe'\nDid you mean './stripe'?",
    "./src/lib/db.ts:1:1\nError: Module not found: Can't resolve '@prisma/client'",
    "src/lib/stripe.ts(1,20): error TS2307: Cannot find module 'stripe' or its corresponding type declarations.",
    "Error: Cannot find module '@prisma/client'",
    "Error [ERR_MODULE_NOT_FOUND]: Cannot find package '@prisma/client' imported from /app/prisma/seed.mjs",
    "./node_modules/@prisma/client/index-browser.js\nModule not found: Can't resolve '.prisma/client/index-browser'",
    "Error: Cannot find module '.prisma/client/default'",
    "src/lib/db.ts(1,10): error TS2305: Module '\"@prisma/client\"' has no exported member 'PrismaClient'.",
  ]) {
    const r = run([text]);
    assert.equal(r.status, 0, r.stdout);
    assert.match(r.stdout.split("\n").find((l) => /^1\. /.test(l)) ?? "", /package not installed/, text);
    assert.match(r.stdout, /fix\/nextjs\/module-not-found-package/);
  }
});

test("Node built-ins, aliases and relative paths keep their own fixes after the package entry", () => {
  for (const [text, want] of [
    ["Error: Module not found: Can't resolve 'fs'", /Can't resolve 'fs'/],
    ["Module not found: Can't resolve 'node:crypto'", /Can't resolve 'fs'/],
    ["Error: Module not found: Can't resolve '@/components/Header'", /Can't resolve '@\/\.\.\.' on deploy/],
    ["Module not found: Can't resolve '../components/Header'", /Can't resolve '@\/\.\.\.' on deploy/],
    ["error TS2307: Cannot find module '@/lib/db' or its corresponding type declarations.", /Can't resolve '@\/\.\.\.' on deploy/],
    ["Error: @prisma/client did not initialize yet. Please run \"prisma generate\" and try to import it again.", /did not initialize yet/],
  ]) {
    const r = run([text]);
    assert.match(r.stdout.split("\n").find((l) => /^1\. /.test(l)) ?? "", want, text);
    assert.doesNotMatch(r.stdout, /module-not-found-package/, text);
  }
});

const WH_HEAD = "import Stripe from \"stripe\";\nconst stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);\nexport async function POST(req: Request) {\n  const sig = req.headers.get(\"stripe-signature\")!;\n";
test("Stripe webhook verified against a parsed body is a warning with file:line (every event fails signature checks)", () => {
  const cases = {
    "src/app/api/a/route.ts": WH_HEAD + "  const event = stripe.webhooks.constructEvent(JSON.stringify(await req.json()), sig, process.env.STRIPE_WEBHOOK_SECRET!);\n  return Response.json({ ok: event.id });\n}\n",
    "src/app/api/b/route.ts": WH_HEAD + "  const body = await req.json();\n  const event = await stripe.webhooks.constructEventAsync(body, sig, process.env.STRIPE_WEBHOOK_SECRET!);\n  return Response.json({ ok: event.id });\n}\n",
    "src/app/api/c/route.ts": WH_HEAD + "  console.log(await req.json());\n  const event = stripe.webhooks.constructEvent(await req.text(), sig, process.env.STRIPE_WEBHOOK_SECRET!);\n  return Response.json({ ok: event.id });\n}\n",
    "pages/api/webhook.ts": "import Stripe from \"stripe\";\nconst stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);\nexport default function handler(req: any, res: any) {\n  const event = stripe.webhooks.constructEvent(req.body, req.headers[\"stripe-signature\"], process.env.STRIPE_WEBHOOK_SECRET!);\n  res.json({ ok: event.id });\n}\n",
  };
  const dir = nested({ "package.json": JSON.stringify({ dependencies: { next: "16.5.0", react: "19.3.0", "react-dom": "19.3.0", stripe: "23.0.0" } }), ...cases });
  const r = run([dir, "--json"]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const f = JSON.parse(r.stdout).findings.filter((x) => /parsed body/.test(x.title));
  assert.equal(f.length, 1, r.stdout);
  assert.equal(f[0].severity, "warn");
  assert.match(f[0].title, /pages\/api\/webhook\.ts:4/);
  assert.match(f[0].title, /src\/app\/api\/a\/route\.ts:5/);
  assert.match(f[0].title, /src\/app\/api\/b\/route\.ts:6/);
  assert.match(f[0].title, /and 1 more/);
  assert.match(f[0].url, /fix\/stripe\/missing-raw-body/);
  const t = run([dir]);
  assert.match(t.stdout, /WARN\s+Stripe webhook verified against a parsed body/);
  assert.doesNotMatch(t.stdout, /check the webhook route/);
});

test("no parsed body warning for raw text or Buffer bodies, comments, strings, test files or Express raw", () => {
  const dir = nested({
    "package.json": PKG,
    "src/app/api/stripe/webhook/route.ts": WH_HEAD + "  // never: constructEvent(JSON.stringify(await req.json()), sig, s)\n  const body = await req.text();\n  const event = stripe.webhooks.constructEvent(body, sig, process.env.STRIPE_WEBHOOK_SECRET!);\n  const data = JSON.parse(body);\n  return Response.json({ ok: event.id, data });\n}\n",
    "src/app/api/buf/route.ts": WH_HEAD + "  const event = stripe.webhooks.constructEvent(Buffer.from(await req.arrayBuffer()), sig, process.env.STRIPE_WEBHOOK_SECRET!);\n  return Response.json({ ok: event.id });\n}\n",
    "src/lib/doc.ts": "export const wrong = \"stripe.webhooks.constructEvent(JSON.stringify(await req.json()), sig, secret)\";\n",
    "tests/webhook.test.ts": "stripe.webhooks.constructEvent(JSON.stringify(payload), header, secret);\n",
    "src/app/api/express/route.ts": "app.post('/wh', express.raw({ type: 'application/json' }), (req, res) => { stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], s); });\n",
  });
  const r = run([dir, "--json"]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).findings.filter((x) => /parsed body/.test(x.title)), []);
});

const PRISMA_PKG = JSON.stringify({ dependencies: { next: "16.5.0", react: "19.3.0", "react-dom": "19.3.0", "@prisma/client": "6.19.3" }, devDependencies: { prisma: "6.19.3" }, scripts: { build: "prisma generate && next build" } });
const SINGLETON = "import { PrismaClient } from \"@prisma/client\";\nconst g = globalThis as unknown as { prisma?: PrismaClient };\nexport const db = g.prisma ?? new PrismaClient();\nif (process.env.NODE_ENV !== \"production\") g.prisma = db;\n";
test("PrismaClient per request is a warning; several files and no globalThis cache are notes (P2024 too many connections)", () => {
  const dir = nested({
    "package.json": PRISMA_PKG,
    "src/app/api/users/route.ts": "import { PrismaClient } from \"@prisma/client\";\nexport async function GET() {\n  const prisma = new PrismaClient();\n  return Response.json(await prisma.user.findMany());\n}\n",
    "src/app/actions.ts": "\"use server\";\nimport { PrismaClient } from \"@prisma/client\";\nexport async function save(name: string) {\n  const db: PrismaClient = new PrismaClient();\n  await db.user.create({ data: { name } });\n}\n",
    "src/lib/db.ts": "import { PrismaClient } from \"@prisma/client\";\nexport const db = new PrismaClient();\n",
    "src/lib/other.ts": "import { PrismaClient } from \"@prisma/client\";\n\nexport const prisma = new PrismaClient({ log: [\"error\"] });\n",
  });
  const r = run([dir, "--json"]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const all = JSON.parse(r.stdout).findings;
  const w = all.filter((x) => /new PrismaClient\(\) inside a function/.test(x.title));
  assert.equal(w.length, 1, r.stdout);
  assert.equal(w[0].severity, "warn");
  assert.match(w[0].title, /src\/app\/api\/users\/route\.ts:3/);
  assert.match(w[0].title, /src\/app\/actions\.ts:4/);
  assert.match(w[0].url, /fix\/prisma\/p2024-pool-timeout/);
  const files = all.filter((x) => /PrismaClient created in 2 files/.test(x.title));
  assert.equal(files.length, 1, r.stdout);
  assert.equal(files[0].severity, "info");
  assert.match(files[0].title, /src\/lib\/db\.ts:2; src\/lib\/other\.ts:3/);
  const cache = all.filter((x) => /without the globalThis cache/.test(x.title));
  assert.equal(cache.length, 1, r.stdout);
  assert.equal(cache[0].severity, "info");
  const t = run([dir]);
  assert.match(t.stdout, /WARN\s+new PrismaClient\(\) inside a function/);
});

test("no PrismaClient findings for the globalThis singleton, factories, comments, strings, tests, seeds and scripts", () => {
  const dir = nested({
    "package.json": PRISMA_PKG,
    "src/lib/db.ts": SINGLETON + "// never: const prisma = new PrismaClient() in a handler\n",
    "src/lib/doc.ts": "export const wrong = \"export async function GET() { const prisma = new PrismaClient() }\";\n",
    "tests/db.test.ts": "import { PrismaClient } from \"@prisma/client\";\nit(\"x\", () => { const prisma = new PrismaClient(); void prisma; });\n",
    "prisma/seed.ts": "import { PrismaClient } from \"@prisma/client\";\nasync function main() { const prisma = new PrismaClient(); await prisma.$disconnect(); }\nmain();\n",
    "scripts/backfill.ts": "import { PrismaClient } from \"@prisma/client\";\nasync function main() { const prisma = new PrismaClient(); void prisma; }\nmain();\n",
  });
  const r = run([dir, "--json"]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).findings.filter((x) => /PrismaClient/.test(x.title)), []);
  // a factory function behind the globalThis cache is one client, not one per call
  const f = nested({ "package.json": PRISMA_PKG, "src/lib/db.ts": "import { PrismaClient } from \"@prisma/client\";\nconst createClient = () => new PrismaClient({ log: [\"error\"] });\nfunction make() { return new PrismaClient(); }\nconst g = globalThis as unknown as { p?: PrismaClient };\nexport const db = g.p ?? (process.env.X ? make() : createClient());\nif (process.env.NODE_ENV !== \"production\") g.p = db;\n" });
  const r2 = run([f, "--json"]);
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.deepEqual(JSON.parse(r2.stdout).findings.filter((x) => /PrismaClient/.test(x.title)), []);
  // Cloudflare D1 adapter with one client per binding in a WeakMap (our own demo's db.ts)
  const d1 = nested({ "package.json": PRISMA_PKG, "src/lib/db.ts": "import { PrismaClient } from \"@prisma/client\";\nimport { PrismaD1 } from \"@prisma/adapter-d1\";\nconst clients = new WeakMap<object, PrismaClient>();\nexport function getDb(binding: object) {\n  let client = clients.get(binding);\n  if (!client) {\n    client = new PrismaClient({ adapter: new PrismaD1(binding as never) });\n    clients.set(binding, client);\n  }\n  return client;\n}\n" });
  const r3 = run([d1, "--json"]);
  assert.equal(r3.status, 0, r3.stdout + r3.stderr);
  assert.deepEqual(JSON.parse(r3.stdout).findings.filter((x) => /PrismaClient/.test(x.title)), []);
});

// Server only env vars in "use client" files (reproduced Dec 2, 2026 on next 16.4.5: undefined in the browser)
const envWarn = (dir) => JSON.parse(run([dir, "--json"]).stdout).findings.filter((x) => /Server only env var/.test(x.title));
test("server only env var read in a \"use client\" file is a WARN with file:line, secrets get the keep it on the server fix first", () => {
  const dir = nested({
    "package.json": PKG,
    "src/app/chat.tsx": W + "const key = process.env.OPENAI_API_KEY;\nconst { STRIPE_SECRET_KEY, NEXT_PUBLIC_OK, NODE_ENV } = process.env;\nexport default function C() { return null; }\n",
    "node_modules/x/index.js": '"use client";\nconst a = process.env.SOME_SECRET;\n',
  });
  const r = run([dir]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /WARN\s+Server only env var read in a client file: src\/app\/chat\.tsx:3 \(OPENAI_API_KEY\); src\/app\/chat\.tsx:4 \(STRIPE_SECRET_KEY\)/);
  assert.match(r.stdout, /fix\/nextjs\/next-public-env-undefined/);
  assert.doesNotMatch(r.stdout, /node_modules|SOME_SECRET/);
  const f = envWarn(dir);
  assert.equal(f.length, 1);
  assert.doesNotMatch(f[0].title, /NEXT_PUBLIC_OK|NODE_ENV/);
  assert.equal(f[0].severity, "warn");
  assert.match(f[0].fix[0], /keep it on the server/);
  assert.match(f[0].fix[0], /Don't add NEXT_PUBLIC_ to a secret/);
});

test("a publishable key gets the rename to NEXT_PUBLIC_ fix first", () => {
  const dir = nested({ "package.json": PKG, "src/components/pay.tsx": W + "const pk = process.env?.STRIPE_PUBLISHABLE_KEY;\n" });
  const f = envWarn(dir);
  assert.equal(f.length, 1);
  assert.match(f[0].title, /src\/components\/pay\.tsx:3 \(STRIPE_PUBLISHABLE_KEY\)/);
  assert.match(f[0].fix[0], /rename it to NEXT_PUBLIC_/);
});

test("server only env vars are fine in server files, tests, comments, strings and next.config env keys", () => {
  const ok = nested({
    "package.json": PKG,
    "next.config.ts": "// env: { NOT_THIS: 1 }\nconst config = { reactStrictMode: true, env: { APP_VERSION: process.env.npm_package_version, \"BUILD_ID\": \"x\", nested: { NO: 1 } } };\nexport default config;\n",
    "src/app/a.tsx": W + "const v = process.env.APP_VERSION;\nconst b = process.env.BUILD_ID;\nconst n = process.env.NODE_ENV;\nconst p = process.env.NEXT_PUBLIC_SITE_URL;\n// process.env.SECRET_IN_COMMENT\nconst s = \"process.env.SECRET_IN_STRING\";\n",
    "src/lib/server.ts": "export const key = process.env.OPENAI_API_KEY;\n",
    "src/app/a.test.tsx": W + "const k = process.env.TEST_ONLY;\n",
    "tests/x.tsx": W + "const k = process.env.TEST_ONLY2;\n",
  });
  assert.deepEqual(envWarn(ok), []);
  // nested keys are not top level env keys, so NO is still flagged
  const nestedKey = nested({ "package.json": PKG, "next.config.ts": "export default { env: { A: \"1\", nested: { NO: 1 } } };\n", "src/app/b.tsx": W + "const x = process.env.A + process.env.NO;\n" });
  const g = envWarn(nestedKey);
  assert.equal(g.length, 1);
  assert.match(g[0].title, /b\.tsx:3 \(NO\)$/);
});

test("next.config env set from a variable or spread keeps the check quiet instead of guessing", () => {
  for (const cfg of ["const env = { A: \"1\" };\nexport default { env };\n", "const shared = {};\nexport default { env: { ...shared } };\n", "export default { env: loadEnv() };\n"]) {
    const dir = nested({ "package.json": PKG, "next.config.mjs": cfg, "src/app/c.tsx": W + "const x = process.env.A;\n" });
    assert.deepEqual(envWarn(dir), [], cfg);
  }
});

// allowScripts (npm 12 skips dependency install scripts that package.json doesn't approve)
const R = (n, v) => `https://registry.npmjs.org/${n}/-/${n.split("/").pop()}-${v}.tgz`;
const LOCK = JSON.stringify({ name: "x", lockfileVersion: 3, packages: {
  "": { name: "x" },
  "node_modules/@prisma/client": { version: "6.19.3", resolved: R("@prisma/client", "6.19.3"), hasInstallScript: true },
  "node_modules/@prisma/engines": { version: "6.19.3", resolved: R("@prisma/engines", "6.19.3"), hasInstallScript: true },
  "node_modules/prisma": { version: "6.19.3", resolved: R("prisma", "6.19.3"), hasInstallScript: true },
  "node_modules/unrs-resolver": { version: "1.12.2", resolved: R("unrs-resolver", "1.12.2"), hasInstallScript: true },
  "node_modules/only-on-aix": { version: "1.0.0", resolved: R("only-on-aix", "1.0.0"), hasInstallScript: true, optional: true, os: ["aix"], cpu: ["ppc64"] },
  "node_modules/next": { version: "16.4.5", resolved: R("next", "16.4.5") },
  "node_modules/foo/node_modules/bundled": { version: "1.0.0", hasInstallScript: true, inBundle: true },
} });
const scriptsFinding = (pkg, lock = LOCK) => {
  const dir = project({ "package.json": JSON.stringify(pkg), ...(lock ? { "package-lock.json": lock } : {}) });
  const r = run([dir, "--json"]); assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout).findings.filter((f) => /allowScripts/.test(f.title));
};
const BASE = { dependencies: { next: "16.5.0", "@prisma/client": "6.19.3" }, devDependencies: { prisma: "6.19.3" } };
test("dependency install scripts not covered by allowScripts: a WARN when Prisma has no own prisma generate, a note when it does", () => {
  const w = scriptsFinding(BASE);
  assert.equal(w.length, 1);
  assert.equal(w[0].severity, "warn");
  assert.equal(w[0].title, "Install scripts not covered by allowScripts: @prisma/client@6.19.3, @prisma/engines@6.19.3, prisma@6.19.3, unrs-resolver@1.12.2");
  assert.match(w[0].detail, /npm 12 skips/);
  assert.match(w[0].detail, /Cannot find module '\.prisma\/client\/default'/);
  assert.match(w[0].url, /\/fix\/nextjs\/npm-install-scripts-blocked\?ref=cli$/);
  assert.ok(w[0].fix.some((f) => /postinstall/.test(f)));
  const n = scriptsFinding({ ...BASE, scripts: { postinstall: "prisma generate" } });
  assert.equal(n.length, 1);
  assert.equal(n[0].severity, "info");
  assert.match(n[0].detail, /Your own prisma generate script still creates the Prisma client/);
  assert.ok(!n[0].fix.some((f) => /postinstall/.test(f)));
});
test("allowScripts coverage follows npm 12 rules: names, exact pins, || lists, denials; not ranges, tags, =pins or stale pins", () => {
  const titles = (allowScripts) => scriptsFinding({ ...BASE, scripts: { postinstall: "prisma generate" }, allowScripts }).map((f) => f.title.split(": ")[1]);
  // the VibeBoot starters' own list: nothing to report (packages for another os are skipped, bundled deps can't be approved)
  assert.deepEqual(titles({ "@prisma/client": true, "@prisma/engines": true, prisma: true, "unrs-resolver": true }), []);
  assert.deepEqual(titles({ "@prisma/client": true, "@prisma/engines": true, prisma: true, "unrs-resolver": false }), []);
  // checked against npm 12.2.3 npm install-scripts ls on the same lockfile
  assert.deepEqual(titles({ "prisma@6.19.2": true, "@prisma/client": true, "@prisma/engines": false }), ["prisma@6.19.3, unrs-resolver@1.12.2"]);
  assert.deepEqual(titles({ "prisma@^6": true, "@prisma/client@6.19.3": true }), ["@prisma/engines@6.19.3, prisma@6.19.3, unrs-resolver@1.12.2"]);
  assert.deepEqual(titles({ "prisma@6.19.2 || 6.19.3": true, "@prisma/client@*": true, "@prisma/engines@v6.19.3": true, "unrs-resolver@=1.12.2": true }), ["@prisma/engines@6.19.3, unrs-resolver@1.12.2"]);
  assert.deepEqual(titles({ "prisma@6.19.3": false, "@prisma/client@6.19.3": true, "@prisma/engines@v6.19.2 || v6.19.3": true, "unrs-resolver": true }), []);
  assert.deepEqual(titles({ "@prisma/client": true, "@prisma/engines": true, prisma: true, "unrs-resolver@latest": true }), ["unrs-resolver@1.12.2"]);
});
test("no allowScripts finding without a package-lock.json, with a broken lockfile, or when nothing has install scripts", () => {
  assert.deepEqual(scriptsFinding(BASE, null), []);
  assert.deepEqual(scriptsFinding(BASE, "{ not json"), []);
  assert.deepEqual(scriptsFinding(BASE, JSON.stringify({ lockfileVersion: 3, packages: { "": {}, "node_modules/next": { version: "16.4.5" } } })), []);
});

// Dec 15, 2026 Next.js security release ships on the 16.5.x line only (announced Dec 1)
const nextWarn = (spec) => {
  const r = run(["--json", project({ "package.json": JSON.stringify({ dependencies: { next: spec, react: "19.3.0", "react-dom": "19.3.0" } }) })]);
  return r.stdout;
};
test("next below 16.5.0 gets a WARN with the exact 16.5.0 upgrade steps; 16.5.0 and newer do not", () => {
  const r = run([project({ "package.json": JSON.stringify({ dependencies: { next: "16.4.5", react: "19.3.0", "react-dom": "19.3.0" } }) })]);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /WARN\s+next 16\.4\.5 is not on 16\.5 yet, and the Dec 15 security release only ships on 16\.5\.x/);
  assert.match(r.stdout, /npm install --save-exact next@16\.5\.0 eslint-config-next@16\.5\.0/);
  assert.match(r.stdout, /blog\/nextjs-16-5-upgrade-security-release\?ref=cli/);
  assert.match(r.stdout, /1 warning/);
  for (const ok of ["16.5.0", "16.5.1", "16.6.0"]) assert.doesNotMatch(nextWarn(ok), /not on 16\.5 yet/, ok);
});
test("next 16.4.5 finding no longer tells people to install 16.4.5 and 16.x ranges get the drift note", () => {
  assert.doesNotMatch(nextWarn("16.3.0"), /npm install next@16\.4\.5/);
  assert.match(nextWarn("16.3.0"), /16\.5\.0 upgrade[^"]*covers these|one upgrade covers both/);
  assert.match(nextWarn("^16.4.0"), /npm ls next/);
  assert.match(nextWarn("^16.4.0"), /may already install a newer 16\.x/);
});

test("window is not defined routes to the SSR fix, incl. localStorage and the ssr: false build error", () => {
  for (const t of [
    'Error occurred prerendering page "/dashboard".\nReferenceError: window is not defined',
    "ReferenceError: localStorage is not defined",
    "⨯ ReferenceError: document is not defined",
    "Error: `ssr: false` is not allowed with `next/dynamic` in Server Components. Please move it into a Client Component.",
  ]) {
    const r = run([t]);
    assert.equal(r.status, 0, r.stdout);
    assert.match(r.stdout, /fix\/nextjs\/window-not-defined/, t);
  }
});

// window / document / localStorage read while the server renders (reproduced Dec 7 and Dec 8, 2026 on next 16.4.5 + react 19.3.0:
// useState(localStorage.getItem()), the lazy useState(() => ...) and a top level window helper imported by a client file fail next build)
const winFindings = (dir) => JSON.parse(run([dir, "--json"]).stdout).findings.filter((x) => /window, document or localStorage/.test(x.title));
test("browser globals in useState's initial value or at a file's top level are found with file:line", () => {
  const dir = nested({
    "package.json": PKG,
    "src/components/theme.tsx": "\"use client\";\nimport { useState } from \"react\";\nexport function Theme() {\n  const [t] = useState(localStorage.getItem(\"theme\") ?? \"dark\");\n  return <p>{t}</p>;\n}\n",
    "src/components/lazy.tsx": "'use client'\nimport { useState } from 'react'\nexport function Lazy() {\n  const [w] = useState<number>(\n    () => window.innerWidth\n  )\n  return <p>{w}</p>\n}\n",
    "src/components/ua.tsx": "\"use client\";\nconst ua = navigator.userAgent;\nexport function Ua() { return <p>{ua}</p>; }\n",
    "src/lib/browser.ts": "export const host = window.location.host;\nexport function h() { return host; }\n",
  });
  const all = winFindings(dir);
  const state = all.find((x) => /useState's initial value/.test(x.title));
  assert.equal(state?.severity, "warn", JSON.stringify(all));
  assert.match(state.title, /src\/components\/lazy\.tsx:5 \(window\)/);
  assert.match(state.title, /src\/components\/theme\.tsx:4 \(localStorage\)/);
  assert.match(state.url, /fix\/nextjs\/window-not-defined/);
  const topClient = all.find((x) => /top level of a client file/.test(x.title));
  assert.equal(topClient?.severity, "warn");
  assert.match(topClient.title, /src\/components\/ua\.tsx:2 \(navigator\)/);
  const topOther = all.find((x) => /top level of a file/.test(x.title));
  assert.equal(topOther?.severity, "info");
  assert.match(topOther.title, /src\/lib\/browser\.ts:1 \(window\)/);
  assert.doesNotMatch(topOther.title, /ua\.tsx/);
  assert.match(run([dir]).stdout, /WARN\s+window, document or localStorage read in useState's initial value/);
});

test("no browser global finding for useEffect, handlers, functions, typeof guards, comments, strings, tests, scripts or workers", () => {
  const dir = nested({
    "package.json": PKG,
    "src/components/ok.tsx": "\"use client\";\nimport { useEffect, useState } from \"react\";\n// never: useState(localStorage.getItem(\"x\"))\nconst doc = \"const w = window.innerWidth\";\nexport const width = () => window.innerWidth;\nfunction read() { return localStorage.getItem(\"t\"); }\nconst isBrowser = typeof window !== \"undefined\";\nconst w0 = typeof window === \"undefined\" ? 0 : window.innerWidth;\nexport function Ok() {\n  const [t, setT] = useState(\"dark\");\n  const [n] = useState(() => (typeof window === \"undefined\" ? 0 : window.innerWidth));\n  useEffect(() => { setT(localStorage.getItem(\"t\") ?? \"dark\"); document.title = t; }, [t]);\n  return <button onClick={() => navigator.clipboard.writeText(t)}>{doc}{n}{w0}{String(isBrowser)}{read()}</button>;\n}\n",
    "src/lib/guarded.ts": "if (typeof window !== \"undefined\") {\n  window.addEventListener(\"load\", () => {});\n}\nexport const store = { get: () => localStorage.getItem(\"k\") };\nexport class Box { w = 0; size() { return window.innerWidth; } }\n",
    "src/lib/my.window.ts": "export const myWindow = { location: 1 };\nexport const x = myWindow.location;\nconst obj = { document: 1 };\nexport const y = obj.document;\n",
    "tests/dom.test.ts": "const w = window.innerWidth;\n",
    "scripts/check.ts": "const d = document.title;\n",
    "src/sw.ts": "self.addEventListener(\"fetch\", () => {});\nconst n = navigator.onLine;\n",
    "src/app/page.tsx": "export default function Page() { return <p>hi</p>; }\n",
  });
  assert.deepEqual(winFindings(dir), []);
});

// P2022 (reproduced Dec 8, 2026 on prisma / @prisma/client 6.19.3 + SQLite: a field added and generated but never pushed)
test("P2022 column does not exist routes to its own fix, P2021 table errors keep theirs", () => {
  for (const t of [
    "PrismaClientKnownRequestError:\nInvalid `prisma.user.findMany()` invocation:\n\nThe column `main.User.plan` does not exist in the current database.",
    "The column `plan` does not exist in the current database.",
    "code: 'P2022'",
  ]) {
    const r = run([t]);
    assert.equal(r.status, 0, r.stdout);
    assert.match(r.stdout.split("\n").find((l) => /^1\. /.test(l)) ?? "", /P2022/, t);
    assert.match(r.stdout, /fix\/prisma\/p2022/, t);
  }
  const r = run(["The table `public.Invoice` does not exist in the current database."]);
  assert.match(r.stdout.split("\n").find((l) => /^1\. /.test(l)) ?? "", /P2021/, r.stdout);
});

// Node.js version (reproduced Dec 9, 2026: next 16.4.5 build and dev exit right away on Node 18.20.8 and 20.8.1, engines ">=20.9.0")
const nodeFindings = (dir) => JSON.parse(run([dir, "--json"]).stdout).findings.filter((f) => /engines\.node|Node\.js older than 20\.9/.test(f.title));
test("engines.node that can't reach Node 20.9 (or 22+) on Next.js 16 is a WARN; open ranges, no engines and Next 15 are not flagged", () => {
  const pkg = (node, next = "16.5.0") => JSON.stringify({ dependencies: { next }, ...(node ? { engines: { node } } : {}) });
  for (const [node, re] of [["18.x", /engines\.node is "18\.x", but next 16\.5\.0 needs Node\.js 20\.9 or newer/], ["^18.17.0", /needs Node\.js 20\.9/], ["~20.8", /needs Node\.js 20\.9/], ["20.x", /only allows Node\.js 20 or older/], ["^20.9.0", /end of life on April 30, 2026/]]) {
    const f = nodeFindings(project({ "package.json": pkg(node) }));
    assert.equal(f.length, 1, node); assert.equal(f[0].severity, "warn", node); assert.match(f[0].title, re, node);
  }
  for (const node of [">=18", ">=20.9.0", "22.x", "20.x || 22.x", "*", "lts", undefined]) assert.deepEqual(nodeFindings(project({ "package.json": pkg(node) })), [], String(node));
  assert.deepEqual(nodeFindings(project({ "package.json": pkg("18.x", "15.5.0") })), []);
});

test(".nvmrc, .node-version, .tool-versions and GitHub Actions below Node 20.9 are one WARN with file:line; 20.9+, 22 and matrix expressions are not", () => {
  const PKG16 = JSON.stringify({ dependencies: { next: "16.5.0" } });
  const wf = "jobs:\n  b:\n    strategy:\n      matrix:\n        node: [18, 20, 22]\n    steps:\n      - uses: actions/setup-node@v4\n        with:\n          node-version: ${{ matrix.node }}\n      - uses: actions/setup-node@v4\n        with:\n          node-version: '18.x' # old\n";
  const f = nodeFindings(nested({ "package.json": PKG16, ".nvmrc": "v18.20.4\n", ".node-version": "lts/hydrogen\n", ".tool-versions": "python 3.12\nnodejs 20.8.1\n", ".github/workflows/ci.yml": wf }));
  assert.equal(f.length, 1, JSON.stringify(f)); assert.equal(f[0].severity, "warn");
  assert.equal(f[0].title, "Node.js older than 20.9 set in .nvmrc (v18.20.4), .node-version (lts/hydrogen), .tool-versions (20.8.1), .github/workflows/ci.yml:5 (18), .github/workflows/ci.yml:12 (18.x)");
  assert.match(f[0].detail, /For Next\.js, Node\.js version ">=20\.9\.0" is required/);
  const ok = "jobs:\n  b:\n    steps:\n      - uses: actions/setup-node@v4\n        with:\n          node-version: ${{ matrix.node }}\n          node-version-file: .nvmrc\n      - with:\n          node-version: 22\n";
  assert.deepEqual(nodeFindings(nested({ "package.json": PKG16, ".nvmrc": "22\n", ".node-version": "20.9.0\n", ".tool-versions": "nodejs 24.1.0\n", ".github/workflows/ci.yml": ok })), []);
  assert.deepEqual(nodeFindings(nested({ "package.json": JSON.stringify({ dependencies: { next: "15.5.0" } }), ".nvmrc": "18\n" })), []);
});

test("running the Doctor itself on Node below 20.9 in a Next.js 16 project is a WARN; 20.9 and newer, or Next 15, are not", () => {
  const dir = project({ "package.json": PKG });
  const at = (v, d = dir) => JSON.parse(run([d, "--json"], { env: { ...process.env, NO_COLOR: "1", VIBEBOOT_DOCTOR_NODE: v } }).stdout).findings.filter((f) => /^This shell runs Node\.js/.test(f.title));
  const f = at("18.20.8");
  assert.equal(f.length, 1); assert.equal(f[0].severity, "warn");
  assert.equal(f[0].title, "This shell runs Node.js 18.20.8, and Next.js 16 needs 20.9 or newer");
  assert.match(f[0].detail, /You are using Node\.js 18\.20\.8\. For Next\.js, Node\.js version ">=20\.9\.0" is required\./);
  assert.equal(at("20.8.1").length, 1);
  for (const v of ["20.9.0", "22.0.0", "24.11.1"]) assert.deepEqual(at(v), [], v);
  assert.deepEqual(at("18.20.8", project({ "package.json": JSON.stringify({ dependencies: { next: "15.5.0" } }) })), []);
});

// Dec 10, 2026: tests that import a test runner the project doesn't have make next build fail its type check.
function tree(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vbd-"));
  for (const [n, c] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, n)), { recursive: true }); fs.writeFileSync(path.join(dir, n), c); }
  return dir;
}
const NEXT_TSCONFIG = `{
  // create-next-app style, with comments and a trailing comma
  "compilerOptions": { "strict": true, "paths": { "@/*": ["./src/*"] }, },
  "include": ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
  "exclude": ["node_modules"],
}`;
const VTEST = `import { describe, it, expect } from "vitest";\ndescribe("x", () => it("y", () => expect(1).toBe(1)));\n`;

test("tests importing vitest without vitest installed or declared are a WARN with file:line and the vitest@4 install", () => {
  const dir = tree({ "package.json": PKG, "tsconfig.json": NEXT_TSCONFIG, "tests/billing.test.ts": "// billing\n" + VTEST, "src/lib/a.ts": "export const a = 1;\n" });
  const r = run([dir, "--json"]);
  const f = JSON.parse(r.stdout).findings.find((x) => /^Tests import vitest, which isn't installed/.test(x.title));
  assert.ok(f, r.stdout);
  assert.equal(f.severity, "warn");
  assert.match(f.title, /tests\/billing\.test\.ts:2/);
  assert.match(f.detail, /Cannot find module 'vitest' or its corresponding type declarations, then Failed to type check/);
  assert.ok(f.fix.some((x) => x.startsWith("npm install --save-dev vitest@4")));
});

test("no runner WARN when vitest is declared, resolvable, excluded or outside include, in JS tests, or only in a comment", () => {
  const cases = [
    { "package.json": JSON.stringify({ dependencies: { next: "16.5.0" }, devDependencies: { vitest: "^4.1.12" } }), "tsconfig.json": NEXT_TSCONFIG, "tests/a.test.ts": VTEST },
    { "package.json": PKG, "tsconfig.json": NEXT_TSCONFIG, "tests/a.test.ts": VTEST, "node_modules/vitest/package.json": "{\"name\":\"vitest\"}" },
    { "package.json": PKG, "tsconfig.json": NEXT_TSCONFIG.replace('"exclude": ["node_modules"]', '"exclude": ["node_modules", "tests"]'), "tests/a.test.ts": VTEST },
    { "package.json": PKG, "tsconfig.json": NEXT_TSCONFIG.replace('"exclude": ["node_modules"]', '"exclude": ["node_modules", "**/*.test.ts"]'), "tests/a.test.ts": VTEST },
    { "package.json": PKG, "tsconfig.json": '{ "include": ["src"] }', "tests/a.test.ts": VTEST },
    { "package.json": PKG, "tsconfig.json": NEXT_TSCONFIG, "tests/a.test.js": VTEST },
    { "package.json": PKG, "tsconfig.json": NEXT_TSCONFIG, "tests/a.test.ts": "// import { it } from \"vitest\";\nexport {};\n" },
    { "package.json": PKG, "tests/a.test.ts": VTEST },
  ];
  cases.forEach((files, i) => {
    const r = run([tree(files), "--json"]);
    const hit = JSON.parse(r.stdout).findings.filter((x) => /^Tests import /.test(x.title));
    assert.equal(hit.length, 0, `case ${i}: ${JSON.stringify(hit)}`);
  });
});

test("@playwright/test and @jest/globals imports without the package are WARNs too, with their own install line", () => {
  const dir = tree({ "package.json": PKG, "tsconfig.json": NEXT_TSCONFIG, "e2e/home.spec.ts": "import { test } from '@playwright/test';\ntest('x', async () => {});\n", "src/__tests__/a.test.tsx": "import { expect, it } from \"@jest/globals\";\nit('x', () => expect(1).toBe(1));\n" });
  const fs2 = JSON.parse(run([dir, "--json"]).stdout).findings.filter((x) => /^Tests import /.test(x.title));
  assert.deepEqual(fs2.map((x) => x.title.split(",")[0]).sort(), ["Tests import @jest/globals", "Tests import @playwright/test"]);
  assert.ok(fs2.find((x) => x.title.includes("@playwright/test")).fix.includes("npm install --save-dev @playwright/test"));
  assert.match(fs2.find((x) => x.title.includes("@jest/globals")).title, /src\/__tests__\/a\.test\.tsx:1/);
});

test("a nested test project with its own package.json declaring the runner is not flagged", () => {
  const dir = tree({ "package.json": PKG, "tsconfig.json": NEXT_TSCONFIG, "e2e/package.json": JSON.stringify({ devDependencies: { "@playwright/test": "^1.41.2" } }), "e2e/tests/a.spec.ts": "import { test } from '@playwright/test';\n" });
  const hit = JSON.parse(run([dir, "--json"]).stdout).findings.filter((x) => /^Tests import /.test(x.title));
  assert.equal(hit.length, 0, JSON.stringify(hit));
});

// Dec 11, 2026: error mode routes a missing test runner to the new fix page instead of the generic missing package fix or the Stripe 404.
test("missing test runner errors route to test-runner-not-installed", () => {
  for (const t of [
    "tests/billing-portal.test.ts(4,75): error TS2307: Cannot find module 'vitest' or its corresponding type declarations.",
    "vitest.config.mts(4,30): error TS2307: Cannot find module 'vitest/config' or its corresponding type declarations.",
    "Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'vitest' imported from /app/node_modules/.vite-temp/vitest.config.mts.timestamp-1.mjs",
    "__tests__/x.test.ts(1,38): error TS2307: Cannot find module '@jest/globals' or its corresponding type declarations.",
    "e2e/home.spec.ts(1,30): error TS2307: Cannot find module '@playwright/test' or its corresponding type declarations.",
    "> vitest run\nsh: 1: vitest: not found",
  ]) {
    const r = run(["--json", t]);
    const top = JSON.parse(r.stdout).matches[0];
    assert.equal(top?.id, "test-runner-not-installed", t);
  }
  for (const t of ["Cannot find module 'stripe'", "Cannot find module 'vitest-mock-extended'", "./src/lib/stripe.ts:1:1\nError: Module not found: Can't resolve 'stripe'"]) {
    assert.equal(JSON.parse(run(["--json", t]).stdout).matches[0]?.id, "module-not-found-package", t);
  }
  assert.equal(JSON.parse(run(["--json", "Webhook delivery failed: HTTP status code 404 (Not Found)"]).stdout).matches[0]?.id, "not-found-404");
});

test("the runner WARN links to the test runner fix page", () => {
  const dir = tree({ "package.json": PKG, "tsconfig.json": NEXT_TSCONFIG, "tests/billing.test.ts": VTEST });
  const f = JSON.parse(run([dir, "--json"]).stdout).findings.find((x) => /^Tests import vitest, which isn't installed/.test(x.title));
  assert.ok(f, "no runner finding");
  assert.match(f.url ?? "", /fix\/nextjs\/test-runner-not-installed\?ref=cli/);
});

// Dec 12, 2026: sync with the site's Dec 11 evening Prisma 7/8 fix pages (86 fixes). 0.1.27 sent the Prisma 8 CLI error to
// "did not initialize yet", whose fix is to run prisma generate, the command that fails.
test("Prisma 8 CLI and Prisma 7 P1012 errors route to their fix pages", () => {
  const cases = [
    ["✘ [CLI.V7_COMMAND] `prisma generate` is a Prisma 7 command and is not available in Prisma 8", "prisma-8-v7-command"],
    ["`prisma db push` is a Prisma 7 command and is not available in Prisma 8", "prisma-8-v7-command"],
    ["Error code: P1012\nerror: The datasource property `url` is no longer supported in schema files. Move connection URLs for Migrate to `prisma.config.ts`", "datasource-url-removed"],
  ];
  for (const [t, id] of cases) {
    const m = JSON.parse(run(["--json", t]).stdout).matches[0];
    assert.equal(m?.id, id, t);
  }
  assert.match(run(["no such error text here zzz"]).stdout, /No match among 88 known/);
});

test("prisma 8 release candidate next to @prisma/client 7 warns and links the fix page with the exact pin", () => {
  const pkg = (prisma) => JSON.stringify({ scripts: { build: "prisma generate && next build" }, dependencies: { next: "16.5.0", "@prisma/client": "^7.10.1" }, devDependencies: { prisma } });
  for (const spec of ["^8.0.0-rc.43", "latest", "*"]) {
    const dir = project({ "package.json": pkg(spec) });
    const fs2 = JSON.parse(run([dir, "--json"]).stdout).findings;
    const f = fs2.find((x) => /prisma/.test(x.title) && x.severity === "warn");
    assert.ok(f, spec + " no warn: " + JSON.stringify(fs2.map((x) => x.title)));
    assert.match(f.url ?? "", /fix\/prisma\/prisma-8-v7-command\?ref=cli/, spec);
    assert.ok((f.fix ?? []).includes("npm install --save-dev --save-exact prisma@7.10.1"), spec + " " + JSON.stringify(f.fix));
    assert.equal(fs2.filter((x) => /prisma and @prisma\/client differ/.test(x.title)).length, 0, spec);
  }
  // Same version on both: no warning. A plain minor mismatch still gets the generic warning, not the Prisma 8 one.
  const same = project({ "package.json": pkg("7.10.1") });
  assert.equal(JSON.parse(run([same, "--json"]).stdout).findings.filter((x) => /prisma/i.test(x.title) && x.severity === "warn").length, 0);
  const minor = project({ "package.json": pkg("7.9.0") });
  const g = JSON.parse(run([minor, "--json"]).stdout).findings.filter((x) => x.severity === "warn" && /prisma/.test(x.title));
  assert.deepEqual(g.map((x) => x.title), ["prisma and @prisma/client differ (7.9.0 vs ^7.10.1)"]);
});

// Dec 13, 2026: sync with the site's Dec 12 TypeScript 7 fix pages (88 fixes). 0.1.28 sent TS5102 (baseUrl removed) and TS5108 to
// Auth.js error=Configuration (the word "configuration") and had no match for TS5101, TS5090 or the typescript-eslint crash.
test("TypeScript 7 tsconfig and typescript-eslint errors route to their fix pages, never to Auth.js Configuration", () => {
  const ts7 = "typescript-7-baseurl-removed";
  const cases = [
    ["tsconfig.json(30,5): error TS5102: Option 'baseUrl' has been removed. Please remove it from your configuration.\n  Use '\"paths\": {\"*\": [\"./*\"]}' instead.\nFailed to type check.", ts7],
    ["error TS5101: Option 'baseUrl' is deprecated and will stop functioning in TypeScript 7.0. Specify compilerOption '\"ignoreDeprecations\": \"6.0\"' to silence this error.", ts7],
    ["tsconfig.json(27,9): error TS5090: Non-relative paths are not allowed. Did you forget a leading './'?", ts7],
    ["tsconfig.json(15,25): error TS5108: Option 'moduleResolution=node10' has been removed. Please remove it from your configuration.", ts7],
    ["tsconfig.json(4,15): error TS5102: Option 'target=ES5' has been removed. Please remove it from your configuration.", ts7],
    ["Option 'downlevelIteration' has been removed. Please remove it from your configuration.", ts7],
    ["Error: typescript-eslint does not support TS 7.0.", "typescript-eslint-ts7"],
  ];
  for (const [t, id] of cases) {
    const ms = JSON.parse(run(["--json", t]).stdout).matches;
    assert.equal(ms[0]?.id, id, t);
    assert.ok(!ms.some((m) => m.id === "configuration"), "Auth.js Configuration listed for: " + t);
  }
  // Auth.js Configuration still wins for its own errors
  assert.equal(JSON.parse(run(["--json", "https://my-app.com/api/auth/error?error=Configuration"]).stdout).matches[0]?.id, "configuration");
  assert.equal(JSON.parse(run(["--json", "There is a problem with the server configuration. Check the server logs for more information."]).stdout).matches[0]?.id, "configuration");
});

test("typescript 7 next to eslint-config-next warns and links the typescript-eslint fix page", () => {
  const pkg = (ts) => JSON.stringify({ dependencies: { next: "16.5.0", react: "19.3.0", "react-dom": "19.3.0" }, devDependencies: { eslint: "^9", "eslint-config-next": "16.5.0", typescript: ts } });
  for (const spec of ["^7.0.2", "latest"]) {
    const f = JSON.parse(run([project({ "package.json": pkg(spec) }), "--json"]).stdout).findings.find((x) => /typescript-eslint/.test(x.title));
    assert.ok(f, spec);
    assert.match(f.url ?? "", /fix\/nextjs\/typescript-eslint-ts7\?ref=cli/);
  }
  for (const spec of ["^5", "6.0.3", "npm:@typescript/typescript6@^6.0.2"])
    assert.ok(!JSON.parse(run([project({ "package.json": pkg(spec) }), "--json"]).stdout).findings.some((x) => /typescript-eslint/.test(x.title)), spec);
});

test("tsconfig.json baseUrl warns on TypeScript 7 (TS5102) and 6 (TS5101), with the line, and stays quiet on 5", () => {
  const pkg = (ts) => JSON.stringify({ dependencies: { next: "16.5.0", react: "19.3.0", "react-dom": "19.3.0" }, devDependencies: { typescript: ts } });
  const TSC = `{
  // comment with "baseUrl": "." inside, must not count
  "compilerOptions": {
    "strict": true,
    "baseUrl": ".",
    "paths": { "@/*": ["./src/*"] },
  },
}`;
  const find = (files) => JSON.parse(run([tree(files), "--json"]).stdout).findings.find((x) => /baseUrl/.test(x.title));
  // The installed version is what runs; without node_modules the package.json range decides.
  let f = find({ "package.json": pkg("^7.0.2"), "tsconfig.json": TSC, "node_modules/typescript/package.json": JSON.stringify({ name: "typescript", version: "7.0.2" }) });
  assert.ok(f, "ts 7 installed");
  assert.equal(f.title, "tsconfig.json:5 sets baseUrl, which TypeScript 7 removed");
  assert.match(f.detail, /TS5102/);
  assert.match(f.url ?? "", /fix\/nextjs\/typescript-7-baseurl-removed\?ref=cli/);
  f = find({ "package.json": pkg("latest"), "tsconfig.json": TSC });
  assert.ok(f && /TypeScript 7 removed/.test(f.title) && /latest/.test(f.detail), "latest, not installed");
  f = find({ "package.json": pkg("6.0.3"), "tsconfig.json": TSC });
  assert.ok(f && /TypeScript 6 rejects/.test(f.title) && /TS5101/.test(f.detail), "ts 6");
  // ignoreDeprecations 6.0 is enough on 6 only
  const IGN = TSC.replace('"baseUrl": ".",', '"baseUrl": ".", "ignoreDeprecations": "6.0",');
  assert.equal(find({ "package.json": pkg("6.0.3"), "tsconfig.json": IGN }), undefined, "ts 6 + ignoreDeprecations");
  assert.ok(find({ "package.json": pkg("^7.0.2"), "tsconfig.json": IGN }), "ts 7 + ignoreDeprecations still warns");
  // TypeScript 5 (range or installed) and tsconfigs without baseUrl: nothing
  assert.equal(find({ "package.json": pkg("^5"), "tsconfig.json": TSC }), undefined, "^5");
  assert.equal(find({ "package.json": pkg("latest"), "tsconfig.json": TSC, "node_modules/typescript/package.json": JSON.stringify({ name: "typescript", version: "5.9.3" }) }), undefined, "5.9.3 installed");
  assert.equal(find({ "package.json": pkg("^7.0.2"), "tsconfig.json": NEXT_TSCONFIG }), undefined, "no baseUrl");
});

// Dec 14, 2026: Vitest globals used without an import. Reproduced on the SaaS starter (next 16.4.5, vitest 4.1.12): deleting the
// import line gives TS2582 Cannot find name 'describe' and TS2304 Cannot find name 'vi' from tsc and next build.
const GP = (extra = {}) => ({
  "package.json": JSON.stringify({ dependencies: { next: "16.5.0", react: "19.3.0", "react-dom": "19.3.0" }, devDependencies: { vitest: "^4.1.12" } }),
  "tsconfig.json": JSON.stringify({ compilerOptions: { strict: true }, include: ["**/*.ts"] }),
  ...extra,
});
const gwarns = (dir) => JSON.parse(run([dir, "--json"]).stdout).findings.filter((x) => /Tests use Vitest globals/.test(x.title));

test("tests using describe, it, expect or vi without importing them are a WARN with file:line", () => {
  const d = project(GP({ "ga.test.ts": 'describe("x", () => {\n  it("y", () => { expect(1).toBe(1); });\n});\n' }));
  const w = gwarns(d);
  assert.equal(w.length, 1);
  assert.match(w[0].title, /ga\.test\.ts:1 \(describe\)/);
  const v = project(GP({ "gb.test.ts": 'import { describe } from "vitest";\ndescribe("x", () => { vi.fn(); });\n' }));
  assert.match(gwarns(v)[0].title, /gb\.test\.ts:2 \(vi\)/);
});

test("no globals WARN when imported, typed via types or a reference d.ts, excluded, extended, or without vitest", () => {
  const G = 'describe("x", () => {\n  it("y", () => { expect(1).toBe(1); });\n});\n';
  const quiet = [
    GP({ "ga.test.ts": 'import {\n  describe,\n  it,\n  expect,\n} from "vitest";\n' + G }),
    GP({ "ga.test.ts": G, "tsconfig.json": JSON.stringify({ compilerOptions: { types: ["vitest/globals"] }, include: ["**/*.ts"] }) }),
    GP({ "ga.test.ts": G, "env.d.ts": '/// <reference types="vitest/globals" />\n' }),
    GP({ "ga.test.ts": G, "tsconfig.json": JSON.stringify({ include: ["src/**/*.ts"] }) }),
    GP({ "ga.test.ts": G, "tsconfig.json": JSON.stringify({ extends: "./base.json", include: ["**/*.ts"] }) }),
    GP({ "ga.test.ts": G, "package.json": JSON.stringify({ dependencies: { next: "16.5.0" }, devDependencies: { jest: "^29" } }) }),
    GP({ "ga.test.ts": '// describe("c", () => {})\nconst s = "it(1)";\nconst r = /expect\\(/;\n' }),
    GP({ "ga.ts": G }),
  ];
  for (const files of quiet) assert.equal(gwarns(project(files)).length, 0, JSON.stringify(files));
});

test("error mode explains Cannot find name 'describe' (TS2582) and 'vi' (TS2304) instead of only No match", () => {
  const a = run(["ga.test.ts(16,1): error TS2582: Cannot find name 'describe'. Do you need to install type definitions for a test runner?"]);
  assert.match(a.stdout, /No match among 88/);
  assert.match(a.stdout, /uses describe, it, expect or vi without importing them/);
  assert.match(a.stdout, /import \{ describe, it, expect, vi \} from "vitest"/);
  assert.match(run(["error TS2304: Cannot find name 'vi'."]).stdout, /without importing them/);
  assert.doesNotMatch(run(["error TS2304: Cannot find name 'foo'."]).stdout, /without importing them/);
  assert.doesNotMatch(run(["Cannot find name 'it'."]).stdout, /without importing them/);
});

test("TypeScript 7 removed option errors point to the tsconfig checker as well as the baseUrl page", () => {
  const a = run(["error TS5108: Option 'target=ES5' has been removed. Please remove it from your configuration."]);
  assert.match(a.stdout, /fix\/nextjs\/typescript-7-baseurl-removed/);
  assert.match(a.stdout, /tools\/typescript-7-tsconfig-checker\?ref=cli/);
  assert.doesNotMatch(run(["Error: typescript-eslint does not support TS 7.0."]).stdout, /typescript-7-tsconfig-checker/);
});
