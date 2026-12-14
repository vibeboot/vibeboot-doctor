# vibeboot-doctor

Checks a Next.js project for the mistakes AI coding agents make most, and matches pasted errors against 88 verified fixes for Next.js, Auth.js, Prisma and Stripe.

```bash
# in your project folder
npx github:vibeboot/vibeboot-doctor

# got an error? paste it
npx github:vibeboot/vibeboot-doctor "Error: Event handlers cannot be passed to Client Component props."

# or pipe a failing build into it
npm run build 2>&1 | npx github:vibeboot/vibeboot-doctor -
```

Node 18 or newer. No dependencies. It runs offline, uploads nothing, and never prints a secret: env values are masked (`sk_live_••••1234`).

## What it checks

| Check | Why it matters |
| --- | --- |
| Secret keys behind `NEXT_PUBLIC_` (Stripe, OpenAI, Anthropic, database URLs and more) in your `.env*` files | Next.js ships every `NEXT_PUBLIC_` value to the browser |
| `.env` files committed to git, or missing from `.gitignore` | One `git add .` and your keys are public |
| `NEXT_PUBLIC_` values destructured from `process.env` (`const { NEXT_PUBLIC_API_URL } = process.env`) in your source files | Next.js only inlines `process.env.NEXT_PUBLIC_NAME` written out in full, so these are `undefined` in the browser |
| Env vars without `NEXT_PUBLIC_` (`process.env.OPENAI_API_KEY`) read in a `"use client"` file (keys from the `env` option in `next.config` are allowed) | Only `NEXT_PUBLIC_`, `NODE_ENV` and `next.config` `env` keys reach the browser, so anything else is `undefined` there (checked on Next.js 16.4.5). Secrets should stay on the server, not get a `NEXT_PUBLIC_` prefix |
| AI SDK streaming routes (`streamText` and friends) with `export const maxDuration` under 60 seconds or `runtime = "edge"` | Vercel counts streaming time, so long answers stop halfway; Edge must start responding within 25 seconds |
| `for await` loops over `streamText(...).textStream` in a file with no `onError` | `textStream` skips error parts, so a wrong API key, no credits (OpenAI 429 `insufficient_quota`) or an outage ends as a blank answer and your `catch` never runs |
| Stripe `price_` ids written into code as a whole string (test files skipped) | Test mode and live mode are separate, so a test price id fails in production with `No such price` and checkout breaks |
| Personal Claude Code files (`.claude/settings.local.json`, `CLAUDE.local.md`) committed or not in `.gitignore` | They hold your own allowed commands and notes, not team rules |
| `middleware.ts` on Next.js 16 | Renamed to `proxy.ts`; agents keep writing the old file |
| `next` as a range or `latest`, and `next` / `eslint-config-next` drift | Each install can build against a different Next.js |
| `next` below 16.5.0 | The Next.js security release announced for December 15, 2026 ships on the 16.5.x line only, so the Doctor gives the exact 16.5.0 upgrade steps now |
| NextAuth v4 vs Auth.js v5 (and the v4 Prisma adapter) | Agents mix the two APIs |
| `prisma generate` missing from build/postinstall, CLI and client version drift | The classic Vercel "outdated Prisma Client" error |
| `prisma` on Prisma 8 (or `latest` / `*`) next to `@prisma/client` 6 or 7 | Prisma 8 has no `prisma generate`, `db push` or `migrate dev`, so they stop with `[CLI.V7_COMMAND] ... is a Prisma 7 command and is not available in Prisma 8`. On Dec 11, 2026 npm's latest tag for `prisma` was `8.0.0-rc.43` while `@prisma/client` was `7.10.1`, so `npm install -D prisma` installs the mismatched pair. The fix pins the CLI to your client version (`npm install --save-dev --save-exact prisma@7.10.1`, checked Dec 12, 2026) |
| `typescript` on 7 (or `latest` / `next` / `*`) next to `eslint-config-next` or `typescript-eslint` | TypeScript 7 ships without the compiler API, so ESLint stops with `typescript-eslint does not support TS 7.0.` before it lints a file, while `tsc` and `next build` still pass (reproduced Dec 12, 2026 with eslint-config-next 16.4.5 and typescript 7.0.2, npm's latest since July 8, 2026). The fix is `npm install --save-dev typescript@6`, or npm aliases that keep 7 for `tsc` |
| `baseUrl` in `tsconfig.json` when the TypeScript that runs is 6 or 7 (the installed one, or the `package.json` range when nothing is installed) | `npx tsc` and `next build` stop with `error TS5102: Option 'baseUrl' has been removed` on 7 and `error TS5101: Option 'baseUrl' is deprecated` on 6 (Failed to type check). `"ignoreDeprecations": "6.0"` only helps on 6. Checked Dec 13, 2026 on next 16.4.5 with typescript 7.0.2, 6.0.3 and 5.9.3 (5 passes). The warning gives the file line and the `paths` rewrite |
| Stripe webhooks that pass a parsed body to `constructEvent` (`JSON.stringify(await req.json())`, a `.json()` result, `req.body`, or `req.json()` read before `req.text()`) | Stripe signs the exact bytes it sent, so every event fails with `No signatures found matching the expected signature` and no subscription is saved |
| `new PrismaClient()` inside a function (route handler, server action), in more than one file, or without the `globalThis` cache in a Next.js app (tests, seeds and scripts skipped) | Each client has its own connection pool, so you hit `P2024 Timed out fetching a new connection from the connection pool` or `too many clients already`; in `next dev` every save of the file makes another client |
| Dependency install scripts in `package-lock.json` that `allowScripts` in `package.json` doesn't cover (same matching as npm 12.2.3: name only, exact pins and `||` lists count, ranges and tags don't) | npm 12 skips them and still exits 0, so a native binary or the Prisma client is missing on the next machine or CI image (npm 11.16 and newer only warn). A warning when Prisma is uncovered and you have no own `prisma generate` script |
| `window`, `document`, `localStorage`, `sessionStorage` or `navigator` read in the initial value of `useState` (also the lazy `() =>` form) in a `"use client"` file, or at the top level of a file (useEffect, event handlers, functions and `typeof` checks skipped) | Next.js renders Client Components on the server too, so a static page fails `next build` with `ReferenceError: window is not defined` (checked on Next.js 16.4.5 with React 19.3). Top level reads outside `"use client"` files are a note, since a file only loaded through `next/dynamic` with `ssr: false` is fine |
| A Node.js version older than Next.js 16 needs: `engines.node` that can't reach 20.9 (or only allows Node 20), and `.nvmrc`, `.node-version`, `.tool-versions` or GitHub Actions `node-version` values below 20.9, plus the Node running the Doctor itself (Next.js 15 and older skipped) | Next.js 16 needs Node.js 20.9 or newer, so `next build` and `next dev` stop right away with `You are using Node.js 18.20.8. For Next.js, Node.js version ">=20.9.0" is required.` (checked on Next.js 16.4.5 with Node 18.20.8 and 20.8.1). Node 20 reached end of life on April 30, 2026, and Vercel picks the Node version from `engines.node` and only offers 22.x, 24.x and 26.x |
| A `.ts` or `.tsx` test (or vitest / jest / playwright config or setup file) that imports `vitest`, `@jest/globals` or `@playwright/test` when no `package.json` up to the project root lists it and it isn't in `node_modules`, and `tsconfig.json` includes the file (`include` / `exclude` honored, JS tests skipped) | `next build` type checks test files too, so it stops with `Cannot find module 'vitest' or its corresponding type declarations` and `Failed to type check` (checked Dec 10, 2026 on Next.js 16.4.5 with Vitest tests copied into a fresh app). For Vitest the fix says `vitest@4`: Vitest 5 wants `@types/node` 22 or newer and create-next-app still adds 20, so a plain install stops with ERESOLVE |
| A `.ts` or `.tsx` test that calls `describe`, `it`, `expect`, `vi` or the hooks without importing them from `vitest`, when the project has vitest and `tsconfig.json` includes the file but doesn't load the `vitest/globals` types (in `compilerOptions.types` or a `/// <reference types="vitest/globals" />` file) | tsc and `next build` stop with `error TS2582: Cannot find name 'describe'` (or `TS2304: Cannot find name 'vi'`), then `Failed to type check` (reproduced Dec 14, 2026 on Next.js 16.4.5 with vitest 4.1.12). Fix: import them from `vitest`, or set `test: { globals: true }` in the vitest config and add `"vitest/globals"` to `types`. Pasting the error also gets this explanation |
| Stripe installed | Points you at the raw-body check for webhook signatures |

Each finding links to the full write-up at [vibeboot.dev/fix](https://vibeboot.dev/fix?ref=github), with a copy-paste prompt for your agent.

Exit code is `1` when it finds a leak (or no error match), so you can drop it into CI. `--json` prints machine-readable output.

## Where the fixes come from

Every entry is the same data as the free web tools at [vibeboot.dev/tools/doctor](https://vibeboot.dev/tools/doctor?ref=github), each reproduced and checked against the versions listed in its output (for example Next.js 16.4.5). `bin/vibeboot-doctor.mjs` is a single bundled file; `src/cli.ts` is its entry point.

## GitHub Action

Drop it into CI so every pull request fails when an agent leaks a secret or writes `middleware.ts` on Next.js 16.

```yaml
# .github/workflows/vibeboot-doctor.yml
name: VibeBoot Doctor
on: pull_request
jobs:
  doctor:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: vibeboot/vibeboot-doctor@0ce6978ae1433fb6d4ba2036b940d3efffbb10dc # v0.1.30
```

The example pins a full commit SHA, so a new Doctor version never changes your CI until you bump it. To update, swap in the SHA of a newer commit from the [commit list](https://github.com/vibeboot/vibeboot-doctor/commits/main). If you'd rather always run the latest, use `@main`.

What it does: checks out the PR, runs the bundled `bin/vibeboot-doctor.mjs` from the exact ref you pinned (no npx fetch) on the working tree, and exits `1` on a leak (same as the CLI). Optional `json: "true"` input for machine-readable output. No secrets, no telemetry, MIT.

An example workflow lives at [`.github/workflows/vibeboot-doctor.yml`](.github/workflows/vibeboot-doctor.yml). Full write-up: [vibeboot.dev/tools/doctor](https://vibeboot.dev/tools/doctor?ref=github).

## Made by VibeBoot

Free and MIT. If you'd rather start from a project where all of this is already handled, the [VibeBoot starters](https://vibeboot.dev/?ref=github#starters) are Next.js 16 + Auth.js + Prisma + Stripe kits with Cursor rules that stop agents re-breaking it.
