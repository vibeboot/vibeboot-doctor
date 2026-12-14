// ../vibeboot-doctor/src/cli.ts
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";

// src/lib/nextjs-errors.ts
var CHECKED_ON = "November 9, 2026";
var CHECKED_ISO = "2026-11-09";
var VERSIONS = "Next.js 16.4.5 \xB7 React 19.3";
var NEXT_ERRORS = [
  {
    id: "hook-in-server-component",
    agent: true,
    quick: 'move the hook into a "use client" component',
    name: "useState / useEffect in a Server Component",
    where: "build error",
    looksLike: 'Error: You\'re importing a module that depends on `useState` into a React Server Component module. This API is only available in Client Components. To fix, mark the file (or its parent) with the `"use client"` directive.',
    match: ["into a react server component module", "only available in client components", "depends on `usestate`", "depends on `useeffect`", "usestate", "useeffect", "useref", "usecontext", "createcontext"],
    means: 'Every file in the App Router is a Server Component unless it (or a file that imports it) starts with "use client". Hooks like useState, useEffect, useRef and createContext only work in Client Components.',
    causes: ["The agent added state or an effect to a page.tsx or layout.tsx", "A component from a tutorial written for the Pages Router", "A context provider placed straight into layout.tsx"],
    fix: ['Move the interactive part into its own file that starts with "use client"', "Keep page.tsx a Server Component and render the new component from it", `Don't mark the whole page "use client" just to silence the error: you lose server data fetching and metadata`],
    code: { file: "src/components/counter.tsx", body: '"use client";\n\nimport { useState } from "react";\n\nexport function Counter() {\n  const [n, setN] = useState(0);\n  return <button onClick={() => setN(n + 1)}>{n}</button>;\n}' },
    prompt: `Next.js build fails because a Server Component imports a client-only hook. Find the component that uses the hook, move only the interactive part into a new file that starts with "use client", and keep page.tsx and layout.tsx as Server Components. Don't add "use client" to the page itself.`
  },
  {
    id: "event-handlers",
    agent: true,
    quick: "put the onClick inside a Client Component",
    name: "Event handlers cannot be passed to Client Component props",
    where: "next build (prerender)",
    looksLike: 'Error occurred prerendering page "/pricing".\nError: Event handlers cannot be passed to Client Component props.\n  {onClick: function onClick, children: ...}\n            ^^^^^^^^^^^^^^^^\nIf you need interactivity, consider converting part of this to a Client Component.',
    match: ["event handlers cannot be passed to client component props", "if you need interactivity, consider converting", "onclick: function", "onchange: function", "onsubmit: function"],
    means: `A Server Component rendered an element with onClick, onChange or any prop starting with "on" set to a function. Functions can't be sent from the server to the browser, so rendering stops.`,
    causes: ["onClick added to a <button> directly in page.tsx", "A Server Component passes onSomething={() => \u2026} to a Client Component", "It often only shows up at next build, when the page is prerendered"],
    fix: ['Move the button (and its handler) into a "use client" component', "Or keep it on the server: use a <form action={serverAction}> instead of onClick", "If the child is already a Client Component, define the handler inside it instead of passing it down"],
    prompt: 'next build fails with "Event handlers cannot be passed to Client Component props". Find the Server Component that sets an on* prop to a function, and either move that element into a "use client" component or replace the handler with a Server Action used as a form action. Show me the diff.'
  },
  {
    id: "functions-to-client",
    name: "Functions cannot be passed directly to Client Components",
    where: "next build (prerender)",
    looksLike: 'Error: Functions cannot be passed directly to Client Components unless you explicitly expose it by marking it with "use server". Or maybe you meant to call this function rather than return it.',
    match: ["functions cannot be passed directly to client components", 'unless you explicitly expose it by marking it with "use server"', "or maybe you meant to call this function"],
    means: "Same rule as above for props not named on*: a Server Component passed a plain function (a formatter, a callback, a render prop) to a Client Component.",
    causes: ["formatPrice={(n) => \u2026} passed from a page to a client chart or table", "A render prop like renderItem from a Server Component", "Passing a function reference when you meant to pass its result"],
    fix: ["Pass data, not functions: call the function on the server and pass the result", "Or import the helper directly inside the Client Component", 'If it must run on the server when the client calls it, make it a Server Action in a "use server" file'],
    prompt: "A Server Component passes a function prop to a Client Component and Next.js refuses to serialize it. Find it, then either pass the computed value instead, import the helper inside the client file, or turn it into a Server Action if it needs server access."
  },
  {
    id: "plain-objects",
    name: "Only plain objects can be passed to Client Components",
    where: "next build (prerender)",
    looksLike: "Error: Only plain objects, and a few built-ins, can be passed to Client Components from Server Components. Classes or null prototypes are not supported.\n  {v: {c: 5}}\n      ^^^^^^",
    match: ["only plain objects, and a few built-ins, can be passed to client components", "classes or null prototypes are not supported", "only plain objects"],
    means: "Props going from a Server Component to a Client Component are serialized. Class instances can't be: Prisma Decimal values, SDK objects (a Stripe or OpenAI response object), Mongoose documents, or your own classes.",
    causes: ["Passing a Prisma row with a Decimal column straight to a client table", "Passing a whole SDK response object instead of the fields you need", "Objects created with Object.create(null)"],
    fix: ["Map to plain fields before passing: { id, name, price: Number(row.price) }", "Convert Decimal with .toNumber() or .toString()", "Only pass what the client actually renders"],
    code: { file: "src/app/dashboard/page.tsx", body: "const rows = await db.product.findMany();\n- return <Table rows={rows} />\n+ return <Table rows={rows.map((r) => ({ id: r.id, name: r.name, price: r.price.toNumber() }))} />" },
    prompt: "Next.js says only plain objects can be passed to Client Components. Find the prop that carries a class instance (Prisma Decimal, an SDK object or a custom class) and map it to plain serializable fields on the server before passing it down."
  },
  {
    id: "use-client-position",
    agent: true,
    quick: 'move "use client" to line 1',
    name: '"use client" must be placed before other expressions',
    where: "build error",
    looksLike: 'Error: The "use client" directive must be placed before other expressions. Move it to the top of the file to resolve this issue.',
    match: ["directive must be placed before other expressions", "move it to the top of the file", '"use client" directive'],
    means: "The directive only counts as the very first statement in the file. If an import comes first, the file silently stays a Server Component and this error (often with a hook error next to it) appears.",
    causes: ['An agent inserted imports above "use client"', "A license header or 'use strict' line above it (comments are fine, code isn't)"],
    fix: ['Make "use client" the first line of the file, above all imports', "Re-run the build: any hook errors from the same file usually disappear too"],
    prompt: `Next.js says the "use client" directive must be placed before other expressions. Move it to line 1 of every file where it's below an import, and don't change anything else.`
  },
  {
    id: "metadata-in-client",
    name: 'export "metadata" from a "use client" page',
    where: "build error",
    looksLike: 'Error: You are attempting to export "metadata" from a component marked with "use client", which is disallowed. "metadata" must be resolved on the server before the page component is rendered. Keep your page as a Server Component and move Client Component logic to a separate file.',
    match: ['you are attempting to export "metadata"', 'you are attempting to export "generatemetadata"', "must be resolved on the server before the page component is rendered", "you are attempting to export"],
    means: `metadata and generateMetadata only work in Server Components. Once a page has "use client" at the top, it can't export them.`,
    causes: ["The page was turned into a Client Component to fix a hook error", "An agent added SEO metadata to an existing client page"],
    fix: ['Remove "use client" from page.tsx so it can export metadata', 'Move the interactive part into a separate "use client" component and render it from the page'],
    prompt: 'Next.js refuses to export metadata from a "use client" page. Split it: keep page.tsx as a Server Component that exports metadata, and move the interactive code into a new client component file it renders.'
  },
  {
    id: "async-client-component",
    name: "async Client Component",
    where: "browser console",
    looksLike: "Dashboard is an async Client Component. Only Server Components can be async at the moment. This error is often caused by accidentally adding `'use client'` to a module that was originally written for the server.",
    match: ["is an async client component", "only server components can be async", "accidentally adding `'use client'`", "async client component"],
    means: `Client Components can't be async functions. This usually means "use client" was added to a component that awaits data on the server. It can build fine and only fail in the browser.`,
    causes: ['"use client" added to an async page or component to fix a hook error', "await fetch() or await db\u2026 inside a client file"],
    fix: ['Keep the async data loading in a Server Component (no "use client")', "Pass the loaded data as props to a small client component for the interactive bits", "In a Client Component, read a promise passed from the server with React's use() inside <Suspense>"],
    prompt: 'React says a component is an async Client Component. Find it, remove "use client" if it fetches data on the server, and move any hooks or event handlers into a separate client child that receives the data as props.'
  },
  {
    id: "server-only-in-client",
    name: "'server-only' cannot be imported from a Client Component module",
    where: "build error",
    looksLike: `Error: You're importing a module that depends on "server-only" into a React Client Component module. This API is only available in Server Components but one of its parents is marked with "use client", so this module is also a Client Component.`,
    match: ["'server-only' cannot be imported from a client component module", 'depends on "server-only"', "server-only", "into a react client component module"],
    means: 'A file marked with import "server-only" (on purpose, to keep secrets on the server) ended up in a client bundle. Any file a "use client" file imports becomes client code too.',
    causes: ["A client component imports a helper from lib/ that reads env secrets or the database", "A shared utils file mixes client-safe helpers and server-only ones"],
    fix: ["Don't import that module from the client: call it from a Server Component or Server Action instead", "Split the file: client-safe helpers in one module, server-only code in another", `Keep the import "server-only" line: it's what caught the leak`],
    prompt: 'Next.js blocks a "server-only" module from a Client Component. Show me the import chain from the "use client" file to that module, then split or move the code so the client only gets what it needs through props or a Server Action. Keep the server-only guard.'
  },
  {
    id: "module-not-found-fs",
    agent: true,
    quick: "keep Node APIs in server code",
    name: "Module not found: Can't resolve 'fs'",
    where: "build error",
    looksLike: `./src/app/blog/page.tsx:2:1
Error: Module not found: Can't resolve 'fs'
> 2 | import fs from "fs";`,
    match: ["can't resolve 'fs'", "can't resolve 'path'", "can't resolve 'net'", "can't resolve 'tls'", "can't resolve 'child_process'", "can't resolve 'crypto'", "can't resolve 'node:", "module not found"],
    means: "Code that uses a Node.js API (fs, path, net, tls, child_process) is being bundled for the browser, where those modules don't exist.",
    causes: ['fs or path used inside a "use client" file', "A client component imports a helper that reads files, or a Node-only package (database drivers, nodemailer)", "A typo in an import path also gives Module not found, for your own files"],
    fix: ["Read files or call Node APIs in a Server Component, route handler or Server Action", "Pass the result to the client component as props", 'Add import "server-only" to modules that must never reach the browser'],
    prompt: `Next.js can't resolve a Node built-in (like fs) in the browser bundle. Trace which "use client" file imports it, move the Node code into a Server Component or Server Action, and add import "server-only" to that module.`
  },
  {
    id: "module-not-found-alias",
    quick: "check the Import map line, then the file's exact case in git",
    name: "Module not found: Can't resolve '@/...' on deploy",
    where: "build error",
    looksLike: `./src/app/page.tsx:1:1
Error: Module not found: Can't resolve '@/components/Header'
> 1 | import { Header } from "@/components/Header";
Import map: aliased to relative './src/components/Header' inside of [project]/`,
    match: ["can't resolve '@/", "import map: aliased to relative", "can't resolve '~/", "cannot find module '@/", "can't resolve './", "can't resolve '../", "case sensitive", "case-sensitive", "tsconfig paths", "module not found"],
    means: "The @/ alias comes from the paths setting in tsconfig.json (or jsconfig.json). Next.js swaps @/ for a real folder and then looks for that exact file. With Turbopack, the line under the error tells you which half broke. If it says Import map: aliased to relative './src/components/Header', the alias worked and that file is missing on the build machine, usually because of letter case or because git never got it. If there is no Import map line at all, Next.js never read your paths setting, so tsconfig.json is missing from the build or failed to parse. It works on your laptop because macOS and Windows ignore letter case by default and your local folder has every file. Vercel, Docker images and most CI runners build on Linux, which is case sensitive, and they only get what is in git.",
    causes: ["Letter case. The file is header.tsx but the import says Header, or git still has the old name after you renamed it on a Mac. Linux treats them as two different files", "The file or folder was never committed. A line like lib/ in .gitignore (common in Python templates) also ignores src/lib at any depth", 'paths points at the wrong folder, like "@/*": ["./*"] after the code moved into src/, so @/components looks in ./components', "tsconfig.json isn't in the build. A Dockerfile that copies only src/ and package.json, or a .dockerignore that leaves it out (no Import map line in the error)", "tsconfig.json extends a base config from another folder that the build can't see, so Next.js fails to parse it and the alias is gone (the build also prints An issue occurred while parsing a tsconfig.json file)"],
    fix: ["Read the line under the error. Import map: aliased to relative './src/...' means look for that exact path. No Import map line means fix tsconfig.json first", "Run git ls-files src/components to see the exact case git has. If it differs, rename it with git mv (for example git mv src/components/header.tsx src/components/Header.tsx) or fix the import, then commit and push", "Run git check-ignore -v on the missing file. If a .gitignore line matches, change lib/ to /lib/ (root only) or remove it, then git add the folder", `Make paths match where the code lives. With a src folder it's "@/*": ["./src/*"], without one it's "@/*": ["./*"]`, "Docker: copy tsconfig.json into the build stage before RUN npm run build (COPY . . with a .dockerignore that skips node_modules and .next is simplest)", "Before you push, build a fresh clone the way the server does: git clone . /tmp/check, then npm ci and npm run build in it. That catches files git doesn't have. On a Mac it won't catch case, so keep the git ls-files check", "Same error with a relative path like Can't resolve '../components/Header'? The paths and tsconfig.json steps don't apply. It's letter case or a file git doesn't have, so run the git ls-files and git check-ignore steps. TypeScript reports the same problem as Cannot find module '@/lib/db' or its corresponding type declarations (TS2307)"],
    code: { "file": "terminal", "body": '# 1. What exact name does git have? Linux builds are case sensitive.\ngit ls-files src/components | grep -i header\ngit mv src/components/header.tsx src/components/Header.tsx   # if the case is wrong\n\n# 2. Is the file ignored or never committed?\ngit check-ignore -v src/lib/site.ts\ngit status --short\n\n# 3. Build what the server builds: a clean clone of what is committed\ngit clone . /tmp/check && cd /tmp/check && npm ci && npm run build\n\n# tsconfig.json with a src folder:\n#   "paths": { "@/*": ["./src/*"] }' },
    prompt: `My Next.js build fails on deploy with Module not found: Can't resolve '@/...' but works locally. Read the full error and tell me whether it has an Import map: aliased to relative line. If it does, check that exact path against git ls-files (exact letter case) and git check-ignore -v, and fix the import or rename the file with git mv. If it doesn't, check that tsconfig.json has paths "@/*" pointing at the folder my code is really in (./src/* if I use src), that any extends target exists in the repo, and that my Dockerfile or CI copies tsconfig.json before next build. Don't switch the imports to relative paths to hide it. List every file you changed.`
  },
  {
    id: "module-not-found-package",
    quick: "install it where package.json lives and commit both lock files, or run prisma generate",
    name: "Module not found: Can't resolve 'stripe' (package not installed)",
    where: "build error",
    looksLike: `./src/lib/stripe.ts:1:1
Error: Module not found: Can't resolve 'stripe'
> 1 | import Stripe from "stripe";

https://nextjs.org/docs/messages/module-not-found`,
    match: ["can't resolve '.prisma/client", "cannot find module '.prisma/client", "cannot find package '", "has no exported member 'prismaclient'", "module not found"],
    means: "The name in quotes has no ./ and no @/ in front, so Next.js treats it as an npm package and looks for it in node_modules. It isn't there. This is an install problem, not a path problem. It often works on your laptop because you or the agent ran npm install there, but the build server only installs what is listed in the package.json and lock file you committed. Node scripts say the same thing as Cannot find module 'stripe' (or Cannot find package '@prisma/client' imported from ... for ES modules), and TypeScript says TS2307 Cannot find module 'stripe' or its corresponding type declarations. A name that starts with .prisma/client is different: @prisma/client is installed, but the client it generates into node_modules was never created because prisma generate didn't run.",
    causes: ['The agent wrote import Stripe from "stripe" but never installed the package, or installed it in a different folder (the repo root instead of the app folder in a monorepo)', "It was installed on your machine but the updated package.json or package-lock.json was never committed, so the build server doesn't install it", "It is in devDependencies and the build installs production dependencies only (npm ci --omit=dev, or NODE_ENV=production set before npm ci in a Dockerfile)", "Can't resolve '.prisma/client/index-browser' or Cannot find module '.prisma/client/default': prisma generate never ran. The install skipped scripts (npm install --ignore-scripts, or pnpm 10, which doesn't run dependency install scripts unless you allow them) and the build script has no generate step", "webpack sometimes adds Did you mean './stripe'? because you have a file called stripe.ts. Ignore that hint, the import really wants the npm package"],
    fix: ["Read the name in quotes. No ./ and no @/ in front means it's an npm package. If it starts with @/ or ./ it's a path problem, see the Can't resolve '@/...' fix instead", "Install it in the folder that has your app's package.json, using the exact name from the error: npm install stripe (for a scoped name use the first two parts, like @prisma/client)", "Run git status. package.json and package-lock.json should show as changed. Commit both and push, or the build server still won't have the package", "If the build or the running app needs a package that sits in devDependencies, move it to dependencies, or don't set NODE_ENV=production before npm ci in your Dockerfile", `For .prisma/client or Module '@prisma/client' has no exported member 'PrismaClient' (TS2305), run npx prisma generate. Then make it automatic with "postinstall": "prisma generate" and a build script of prisma generate && next build`, "Before you push, build a fresh clone the way the server does: git clone . /tmp/check, then npm ci and npm run build in it. A package that was never saved to package.json fails there first"],
    code: { "file": "terminal", "body": `# 1. Is it in package.json and installed?
grep '"stripe"' package.json
npm ls stripe

# 2. Install it where your app's package.json is, then commit both files
npm install stripe
git add package.json package-lock.json
git commit -m "Add stripe"

# 3. Prisma: .prisma/client means the client was never generated
npx prisma generate
#    package.json, so every install and build generates it:
#    "postinstall": "prisma generate",
#    "build": "prisma generate && next build"

# 4. Build what the server builds: a clean clone of what is committed
git clone . /tmp/check && cd /tmp/check && npm ci && npm run build` },
    prompt: `My Next.js build fails with Module not found: Can't resolve '<package>' (or Cannot find module '<package>'). Check whether that package is listed in package.json and installed in node_modules in the folder where next build runs. If it's missing, install it there with npm install and remind me to commit package.json and package-lock.json. If it's only in devDependencies but the build or the app needs it, move it to dependencies. If the error mentions .prisma/client, run prisma generate and add "postinstall": "prisma generate" and a build script of "prisma generate && next build". Don't swap the import for a different package and don't change import paths. List every file you changed.`
  },
  {
    id: "prisma-in-browser",
    name: "PrismaClient is unable to run in this browser environment",
    where: "browser console",
    looksLike: "Error: PrismaClient is unable to run in this browser environment, or has been bundled for the browser (running in `Chrome`).",
    match: ["prismaclient is unable to run in this browser environment", "has been bundled for the browser", "prismaclient is unable"],
    means: "A Client Component imports your database client (often through lib/db.ts). Database code can only run on the server.",
    causes: ['A "use client" component imports db from @/lib/db', "A shared file exports both db queries and client helpers"],
    fix: ["Query the database in a Server Component or Server Action and pass the rows down as plain objects", 'Add import "server-only" to lib/db.ts so the build fails early next time'],
    code: { file: "src/lib/db.ts", body: 'import "server-only";\nimport { PrismaClient } from "@prisma/client";\n\nexport const db = new PrismaClient();' },
    prompt: 'Prisma is being bundled into the browser. Find which "use client" file imports the database client, move the query into a Server Component or Server Action, and add import "server-only" to the db module.'
  },
  {
    id: "server-actions-async",
    name: "Server Actions must be async functions",
    where: "build error",
    looksLike: "Error: Server Actions must be async functions.",
    match: ["server actions must be async functions", "only async functions are allowed to be exported in a", '"use server" file'],
    means: 'Every function exported from a file that starts with "use server" (or marked "use server" inline) is a Server Action, and Server Actions have to be async.',
    causes: ["A plain helper or constant exported from actions.ts", 'An agent put "use server" at the top of a utils file'],
    fix: ["Make each exported action async", 'Move non-action helpers and constants out of the "use server" file', `Don't use "use server" to mean "server-only": that's what import "server-only" is for`],
    code: { file: "src/app/actions.ts", body: '"use server";\n\n- export function save(formData: FormData) {\n+ export async function save(formData: FormData) {\n    // \u2026\n  }' },
    prompt: 'Next.js says Server Actions must be async. In every "use server" file, make exported actions async and move any non-action exports (helpers, constants, types used at runtime) into a separate module.'
  },
  {
    id: "failed-to-find-server-action",
    quick: "set NEXT_SERVER_ACTIONS_ENCRYPTION_KEY at build time and reload stale tabs",
    name: "Failed to find Server Action (after a new deploy)",
    where: "server log",
    looksLike: 'Error: Failed to find Server Action "40d650713d088e2cf3a250dc2a0b7835251e498bcb". This request might be from an older or newer deployment.\n\nServer Action "40d650713d088e2cf3a250dc2a0b7835251e498bcb" was not found on the server.\n(browser console, after the form POST comes back 409)',
    match: ["failed to find server action", "was not found on the server", "this request might be from an older or newer deployment", "older or newer deployment", "server reference id did not match", "unrecognizedactionerror", "next_server_actions_encryption_key", "docs/messages/failed-to-find-server-action"],
    means: "Every Server Action gets an ID when next build runs, and the page in the browser keeps the IDs from the build it was loaded from. If you deploy while someone has the page open, their next form submit sends an old ID, the new server can't find it and answers 409, and the form does nothing. The surprise is that you don't have to touch the action for this to happen. In our Next.js 16.4.5 test the IDs changed on every clean build of the same code, because next build signs them with a random key it keeps in .next/cache and renews every 14 days. Many CI and Docker builds start without that cache, so every deploy breaks every open tab.",
    causes: ["You deployed while users had the page open, and the build started without .next/cache (CI, Docker, a fresh clone), so every action got a new ID", "You renamed, moved or deleted the action, so its ID is gone for real", "Self hosting on more than one server or container, each with its own build, so a request built on one instance lands on another", "A CDN or the browser served an old cached HTML page or JS chunk after the deploy", 'The message says "Server Reference ID did not match the expected format" instead: client and server run different Next.js versions, or a bot or security scanner is sending junk requests'],
    fix: ["Set NEXT_SERVER_ACTIONS_ENCRYPTION_KEY where next build runs, to a base64 key of 16, 24 or 32 bytes (openssl rand -base64 32). Keep the same value for every build and every instance. In our test two clean builds with the same key gave the same action IDs, and an old tab kept working across the redeploy", "Treat it like a secret. Store it in your host's or CI's secret settings, never in a NEXT_PUBLIC_ variable or in git", "Self hosting several instances? Build once and ship the same .next output to all of them instead of building on each one", "On Vercel, turn on Skew Protection in Project Settings so the old deployment keeps answering old tabs for a while", "Changed or removed an action on purpose? No key can save those old tabs. Catch the error with unstable_isUnrecognizedActionError from next/navigation and reload the page, like the code below. In our test that turned a dead click into a fresh page", "Don't cache HTML for long at your CDN, so new visitors get the page that matches the current build"],
    code: { file: "src/app/save-button.tsx", body: '"use client";\nimport { unstable_isUnrecognizedActionError } from "next/navigation";\nimport { saveNote } from "./actions";\n\nexport function SaveButton() {\n  async function onClick() {\n    try {\n      await saveNote(new FormData());\n    } catch (err) {\n      // The tab is older than the deploy. Reload to get the new build.\n      if (unstable_isUnrecognizedActionError(err)) return window.location.reload();\n      throw err;\n    }\n  }\n  return <button onClick={onClick}>Save</button>;\n}' },
    prompt: `My Next.js app logs "Failed to find Server Action ... This request might be from an older or newer deployment" after deploys, and users who had the page open get a form that does nothing. Tell me where next build runs for this project (CI, Docker, the host) and add NEXT_SERVER_ACTIONS_ENCRYPTION_KEY there as a secret build time variable with one fixed base64 value of 32 bytes, the same for every build and every instance. Don't put it in a NEXT_PUBLIC_ variable or commit it. If we run more than one instance, make sure they all use one build output. Then, for client components that call Server Actions directly, wrap the call in try/catch and reload the page when unstable_isUnrecognizedActionError from next/navigation returns true. Don't rename or move any existing actions. List every file you changed.`
  },
  {
    id: "npm-install-scripts-blocked",
    quick: "run npm install-scripts ls, approve what you trust, then rebuild",
    name: "npm warn install-scripts: not covered by allowScripts",
    where: "build warning",
    looksLike: "npm warn install-scripts 3 packages had install scripts blocked because they are not covered by allowScripts:\nnpm warn install-scripts   @prisma/client@6.19.3 (postinstall: node scripts/postinstall.js)\nnpm warn install-scripts   prisma@6.19.3 (preinstall: node scripts/preinstall-entry.js)\nnpm warn install-scripts   @prisma/engines@6.19.3 (postinstall: node scripts/postinstall.js)\nnpm warn install-scripts\nnpm warn install-scripts Run `npm install-scripts ls` to review, or `npm install-scripts approve <pkg>` to allow.",
    match: ["install scripts blocked because they are not covered by allowscripts", "install scripts not yet covered by allowscripts", "not covered by allowscripts", "npm warn install-scripts", "npm install-scripts", "allowscripts", "install scripts blocked"],
    means: `Some of your dependencies run a script while they install (Prisma generates its client, some packages download a native binary). npm 12 no longer runs those scripts unless your package.json lists the package under allowScripts. On npm 11.16 and newer the same list is only a warning and the scripts still run, so the warning today is a heads up for the day your CI or a teammate moves to npm 12. When the script is blocked the install still says "added N packages" and exits 0. The break shows up later. In our test of @prisma/client 6.19.3 with no own postinstall step, npm 11.21.1 ran the script and left a placeholder client, while npm 12.2.3 blocked it and the first import failed with Cannot find module '.prisma/client/default'.`,
    causes: ["A fresh project or CI image with npm 12 (or a Node release that bundles it) installing Prisma, a native module or any package that needs a postinstall step", "Your package.json has no allowScripts field yet, so every dependency script counts as not reviewed", "You approved with the default command, which writes pinned entries like prisma@6.19.3, and a later upgrade moved to a version that is no longer covered", "A coding agent ran npm install with --ignore-scripts or approved everything with --all without looking at the list"],
    fix: ["Read the list first: npm install-scripts ls. Each line is a package and the script it wants to run", "Approve only the ones you recognise and need, for example npm install-scripts approve prisma @prisma/client @prisma/engines. Skip packages you don't use or trust, and use npm install-scripts deny <pkg> for those so a later approve --all leaves them out", "Add --no-allow-scripts-pin if you want the entry to survive upgrades. The default pins the exact version you approved, so every bump needs a new review", "Commit the allowScripts field in package.json so CI and teammates get the same answer, then run npm rebuild so the scripts that were blocked actually run", 'Prisma only: running npx prisma generate also fixes the missing client, and adding "postinstall": "prisma generate" to your own scripts makes the client independent of the dependency scripts. The VibeBoot starters already keep prisma generate as their own postinstall step, so the client is created either way', "Don't paste approve --all into a project you haven't read. Blocking install scripts is the point: it stops a hijacked dependency from running code on your machine the moment you install"],
    code: { file: "package.json", body: '{\n  "scripts": {\n    "postinstall": "prisma generate"\n  },\n  "allowScripts": {\n    "@prisma/client": true,\n    "@prisma/engines": true,\n    "prisma": true\n  }\n}' },
    prompt: "npm warns that dependency install scripts are not covered by allowScripts (npm 12 blocks them). Run npm install-scripts ls and show me the list before changing anything. Then add an allowScripts field to package.json that sets true only for packages this project really needs to run scripts (Prisma and its engines, plus a native module we use, if any) and false for the rest, using name only entries. Keep the postinstall prisma generate script, run npm rebuild, then npm run build and the tests. Don't use approve --all and don't add --ignore-scripts. List every package you approved and why."
  },
  {
    id: "use-search-params-suspense",
    agent: true,
    quick: "wrap the component in <Suspense>",
    name: "useSearchParams() should be wrapped in a suspense boundary",
    where: "next build (prerender)",
    looksLike: '\u2A2F useSearchParams() should be wrapped in a suspense boundary at page "/login". Read more: https://nextjs.org/docs/messages/missing-suspense-with-csr-bailout\nError occurred prerendering page "/login".',
    match: ["should be wrapped in a suspense boundary", "missing-suspense-with-csr-bailout", "usesearchparams()", "usesearchparams"],
    means: "A Client Component reads the URL query with useSearchParams on a page Next.js prerenders. The query isn't known at build time, so Next.js needs a <Suspense> boundary to render a fallback there. next dev doesn't complain; next build does.",
    causes: ["A login or search page reads ?error= or ?q= with useSearchParams", "The hook sits in a component used in layout.tsx, so every page fails"],
    fix: ["Wrap the component that calls useSearchParams in <Suspense> in its parent", "Or read searchParams in the page (a Server Component prop) and pass the value down"],
    code: { file: "src/app/login/page.tsx", body: 'import { Suspense } from "react";\nimport { LoginForm } from "./login-form"; // calls useSearchParams()\n\nexport default function Page() {\n  return (\n    <Suspense fallback={null}>\n      <LoginForm />\n    </Suspense>\n  );\n}' },
    prompt: "next build fails: useSearchParams() should be wrapped in a suspense boundary. Find every component that calls useSearchParams and wrap where it's rendered in <Suspense> with a sensible fallback. Don't make the whole page dynamic to work around it."
  },
  {
    id: "blocking-route",
    agent: true,
    quick: "<Suspense> around it, or export const instant = false",
    name: "Next.js encountered runtime / uncached data during prerendering (cacheComponents)",
    where: "next build (prerender)",
    looksLike: 'Error: Route "/dashboard": Next.js encountered uncached or runtime data during prerendering.\n\n`fetch(...)`, `cookies()`, `headers()`, `params`, `searchParams`, or `connection()` accessed outside of `<Suspense>` prevents the route from being prerendered\u2026\n\nWays to fix this:\n  - [stream] Provide a placeholder with `<Suspense fallback={...}>` around the data access\n  - [cache] \u2026 `"use cache"`\n  - [block] Set `export const instant = false` to allow a blocking route',
    match: ["encountered uncached or runtime data during prerendering", "encountered runtime data during prerendering", "encountered uncached data during prerendering", "blocking-prerender", "accessed outside of `<suspense>`", "export const instant = false", "cachecomponents", "instant-shell-url-data"],
    means: "With cacheComponents on (the Next.js 16 model), every route gets a prerendered shell. Reading cookies(), headers(), params, searchParams, auth() or an uncached database or fetch call outside <Suspense> would block that shell, so the build stops and lists three ways out.",
    causes: ["const session = await auth() at the top of a page", 'A database query in a page with no "use cache" and no <Suspense>', "Reading searchParams in a layout"],
    fix: ["[stream] Move the data access into a child component and wrap it in <Suspense fallback={\u2026}>", `[cache] Add "use cache" to data that's the same for every visitor (not for cookies or auth)`, "[block] For fully per-user pages like a dashboard, add export const instant = false"],
    code: { file: "src/app/dashboard/page.tsx", body: 'import { Suspense } from "react";\n\nexport default function Page() {\n  return (\n    <Suspense fallback={<p>Loading\u2026</p>}>\n      <Account /> {/* awaits auth() and the DB inside */}\n    </Suspense>\n  );\n}\n\n// or, for a page that is per-user anyway:\n// export const instant = false;' },
    prompt: 'next build fails because a route reads runtime or uncached data outside <Suspense> (cacheComponents is on). For this route, move the cookies/auth/DB access into a child component wrapped in <Suspense>, or add "use cache" if the data is the same for everyone, or export const instant = false if the page is fully per-user. Explain which one you picked.'
  },
  {
    id: "dynamic-server-usage",
    quick: "call unstable_rethrow(err) first in the catch",
    name: "Dynamic server usage: Route couldn't be rendered statically because it used cookies",
    where: "build warning",
    looksLike: "Error: Dynamic server usage: Route /account couldn't be rendered statically because it used `cookies`. See more info here: https://nextjs.org/docs/messages/dynamic-server-error\n  digest: 'DYNAMIC_SERVER_USAGE'",
    match: ["dynamic server usage", "couldn't be rendered statically because it used", "dynamic_server_usage", "dynamic-server-error", "because it used revalidate: 0 fetch", 'with `dynamic = "error"` couldn\'t be rendered statically'],
    means: 'During next build, Next.js tries to prerender every page. When a page calls cookies(), headers(), searchParams or a fetch with cache: "no-store", Next.js throws a special internal error to stop and mark the route as dynamic. If your own try/catch catches it and logs it, you see this scary message in the build log. In our Next.js 16.4.5 test the build still passed, the route was listed as dynamic (\u0192) and cookies worked per request with next start. Nothing is broken yet, but the same catch also swallows notFound() and redirect().',
    causes: ["cookies(), headers() or auth() wrapped in a try/catch that logs every error", 'A fetch with cache: "no-store" inside try/catch (the log says "because it used revalidate: 0 fetch")', "A helper like getUser() that catches everything and is called from a page or layout", 'export const dynamic = "error" on that route. Then it isn\'t a log line but a failed build: Route /x with `dynamic = "error"` couldn\'t be rendered statically because it used `headers()`'],
    fix: ["Call unstable_rethrow(err) from next/navigation as the first line of the catch. It rethrows only Next.js internal errors, so the route goes dynamic quietly and your real errors still get handled", "Or move the cookies() or headers() call above the try, so only the risky part is wrapped", `Don't add export const dynamic = "force-static" to hide it. In our test headers() then came back empty (user agent was null)`, "If the page should be static, stop reading cookies or headers there and move that part into a Client Component or a Route Handler", 'If you set export const dynamic = "error" on purpose, either remove the request data from that route or remove the setting'],
    code: { file: "src/app/account/page.tsx", body: 'import { cookies } from "next/headers";\nimport { unstable_rethrow } from "next/navigation";\n\nexport default async function Page() {\n  let theme = "light";\n  try {\n    const jar = await cookies();\n    theme = jar.get("theme")?.value ?? theme;\n  } catch (err) {\n    unstable_rethrow(err); // Next.js errors\n    console.error(err);\n  }\n  return <p>{theme}</p>;\n}' },
    prompt: `next build logs "Dynamic server usage: Route ... couldn't be rendered statically because it used cookies" (or headers, or a no-store fetch). Find every try/catch in pages, layouts and the helpers they call that wraps cookies(), headers(), auth(), searchParams or a no-store fetch. Add unstable_rethrow(err) from next/navigation as the first line of each catch, or move the request API call above the try. Don't add export const dynamic = "force-static" or remove the error logging. List each file you change.`
  },
  {
    id: "params-promise",
    agent: true,
    quick: "const { slug } = await params",
    name: "params.slug is undefined (params is a Promise)",
    where: "silent bug",
    looksLike: `Property 'slug' does not exist on type 'Promise<{ slug: string; }>'.  \xB7  page renders "undefined"`,
    match: ["does not exist on type 'promise<", "params.slug", "params.id", "searchparams.", "params is a promise", "sync-dynamic-apis", "was accessed directly with", "must be unwrapped with"],
    means: `Since Next.js 15, params and searchParams are Promises. Code from older tutorials reads params.slug directly. In our Next.js 16.4.5 test build (and 16.4.3 before it) that didn't fail at all: the page just rendered "undefined".`,
    causes: ["The page is typed { params: { slug: string } } (the old shape), so TypeScript doesn't catch it", "Agents trained on Next.js 13/14 examples", "Same for searchParams, cookies() and headers(): all async now"],
    fix: ["Type params as a Promise and await it in Server Components", "In a Client Component, unwrap it with React's use(params)", "Search the codebase for params. and searchParams. without an await"],
    code: { file: "src/app/blog/[slug]/page.tsx", body: "export default async function Page({\n  params,\n}: {\n  params: Promise<{ slug: string }>;\n}) {\n  const { slug } = await params;\n  // \u2026\n}" },
    prompt: "This is a Next.js 16 app, where params, searchParams, cookies() and headers() are async. Find every page, layout, route handler and generateMetadata that reads them synchronously, type them as Promises and await them (or use() in Client Components). List each file you change."
  },
  {
    id: "generate-static-params-export",
    name: "missing generateStaticParams() with output: export",
    where: "build error",
    looksLike: 'Error: Page "/blog/[slug]" is missing "generateStaticParams()" so it cannot be used with "output: export" config.',
    match: ['is missing "generatestaticparams()"', 'cannot be used with "output: export"', "generatestaticparams", "output: export"],
    means: "A static export has no server, so every dynamic route has to list its pages at build time.",
    causes: ["A new [slug] or [id] route in a site deployed as static files", 'generateStaticParams exists but sits in a "use client" page'],
    fix: ["Export generateStaticParams() from the page and return every slug", "If the route really needs a server (per-user data), drop output: export and deploy to a host that runs Next.js"],
    code: { file: "src/app/blog/[slug]/page.tsx", body: "export async function generateStaticParams() {\n  const posts = await getPosts();\n  return posts.map((p) => ({ slug: p.slug }));\n}" },
    prompt: "next build fails because a dynamic route has no generateStaticParams and the app uses output: export. Add generateStaticParams that returns every value for this route from the same data source the page reads."
  },
  {
    id: "next-image-host",
    name: "next/image hostname is not configured",
    where: "dev overlay",
    looksLike: 'Error: Invalid src prop (https://avatars.githubusercontent.com/u/1) on `next/image`, hostname "avatars.githubusercontent.com" is not configured under images in your `next.config.js`',
    match: ["is not configured under images in your", "next-image-unconfigured-host", "invalid src prop", "remotepatterns"],
    means: "next/image only optimizes remote images from hosts you allow. Avatars from GitHub or Google sign-in, Stripe product images and CMS images all need an entry.",
    causes: ["Showing session.user.image from an OAuth provider", "Images from a CMS, S3 bucket or Supabase Storage"],
    fix: ["Add the host to images.remotePatterns in next.config.ts", "Be specific (protocol, hostname, path) instead of allowing every host"],
    code: { file: "next.config.ts", body: 'const nextConfig = {\n  images: {\n    remotePatterns: [new URL("https://avatars.githubusercontent.com/**")],\n  },\n};' },
    prompt: "next/image rejects a remote hostname. Add a specific images.remotePatterns entry in next.config.ts for this host (protocol, hostname and a path pattern if possible). Don't allow all hosts."
  },
  {
    id: "hydration-mismatch",
    agent: true,
    quick: "no Date.now / Math.random / window during render",
    name: "Hydration failed: server HTML didn't match the client",
    where: "browser console",
    looksLike: "Hydration failed because the server rendered text didn't match the client. As a result this tree will be regenerated on the client.\n  \xB7 A tree hydrated but some attributes of the server rendered HTML didn't match the client properties.",
    match: ["hydration failed because", "didn't match the client", "a tree hydrated but some attributes", "hydration", "text content does not match", "suppresshydrationwarning"],
    means: "React rendered the page on the server, then got different output in the browser. Something in render depends on the time, randomness, the browser or the user's locale.",
    causes: ["new Date(), Date.now() or Math.random() in render", 'if (typeof window !== "undefined") branches, or reading localStorage during render', "toLocaleString() with a different server and browser locale or time zone", "Invalid HTML nesting like <p> inside <p> or <div> inside <p>", "Browser extensions that add attributes to <html> or <body>"],
    fix: ["Move browser-only values into useEffect, or render them in a Client Component loaded with next/dynamic and ssr: false", "Format dates with an explicit timeZone, or on the server only", "Fix invalid nesting the error points at", "For extension attributes only: suppressHydrationWarning on <html> (it only applies one level deep)"],
    prompt: "React reports a hydration mismatch. Find what renders differently on the server and in the browser (dates, random values, window/localStorage checks, locale formatting, invalid HTML nesting) and fix the cause. Don't add suppressHydrationWarning except for extension attributes on <html> or <body>."
  },
  {
    id: "window-not-defined",
    agent: true,
    quick: "read window, document or localStorage in useEffect, not during render",
    name: "ReferenceError: window is not defined",
    where: "next build (prerender)",
    looksLike: 'Error occurred prerendering page "/dashboard". Read more: https://nextjs.org/docs/messages/prerender-error\nReferenceError: window is not defined\n    at <unknown> (src/components/width.tsx:2:37)\n> 2 | export function Width() { const w = window.innerWidth; return <p>{w}</p>; }\nExport encountered an error on /dashboard/page: /dashboard, exiting the build.',
    match: ["window is not defined", "document is not defined", "localstorage is not defined", "sessionstorage is not defined", "navigator is not defined", "self is not defined", "`ssr: false` is not allowed with `next/dynamic` in server components", "ssr: false"],
    means: `"use client" doesn't mean the code only runs in the browser. Next.js still renders Client Components on the server first, to send real HTML, and the server has no window, document, localStorage or navigator. So any line that touches them while the component renders, or while a file is imported, throws a ReferenceError there. On a static page that fails next build at the prerender step (in our test the build stopped at the first page that did it). On a dynamic page the build passes and the page returns a 500, with the error only in the server log. In next dev you only see it once you open that page, so it often shows up first in CI or on deploy.`,
    causes: ['Reading window.innerWidth, document.title or navigator in the body of a component, even one marked "use client"', 'useState(localStorage.getItem("theme")): the initial value is computed on the server too', "A browser only package (charts, maps, editors, analytics snippets) that touches window the moment it is imported", "Your own helper file with window or document at the top level, imported by a Client Component", 'next/dynamic with ssr: false placed in a page.tsx or layout.tsx. That fails the build with "`ssr: false` is not allowed with `next/dynamic` in Server Components"'],
    fix: ['Move the read into useEffect and keep a safe default in state (null or "dark"). useEffect never runs on the server, so the first HTML uses the default and the browser fills in the real value right after', "For values used in event handlers, read window inside the handler. It only runs in the browser", 'For a package that needs window at import time, load it with next/dynamic and ssr: false from a small "use client" wrapper file, then render that wrapper from your page. Or import it inside the effect or handler with await import("the-package")', `Don't fix it with if (typeof window !== "undefined") in render. The build passes, but the server and the browser render different output, which is a hydration mismatch`, "Run next build locally before you push. That's where static pages show this error, with the file and line"],
    code: { file: "src/components/theme.tsx", body: '"use client";\nimport { useEffect, useState } from "react";\n\nexport function Theme() {\n  // A safe default for the server render.\n  const [theme, setTheme] = useState("dark");\n\n  // Runs only in the browser, after the first paint.\n  useEffect(() => {\n    setTheme(localStorage.getItem("theme") ?? "dark");\n  }, []);\n\n  return <p>Theme: {theme}</p>;\n}\n\n// A package that needs window when imported: wrap it in a client file.\n// src/components/chart-client.tsx\n// "use client";\n// import dynamic from "next/dynamic";\n// export const Chart = dynamic(() => import("./chart"), { ssr: false });' },
    prompt: `next build fails with "ReferenceError: window is not defined" (or document, localStorage, navigator) while prerendering a page. Use the file and line from the error. If window, document, localStorage or navigator is read during render or in useState's initial value, move that read into a useEffect and keep a safe default in state. If it's read in an event handler, leave it there. If a package touches window when it's imported, load it with next/dynamic and ssr: false from a small "use client" wrapper file (not from page.tsx or layout.tsx), or import it inside the effect. Don't add typeof window checks in render and don't mark the page force-dynamic to hide it. Run next build again and list every file you changed.`
  },
  {
    id: "test-runner-not-installed",
    agent: true,
    quick: "install the test runner the tests import (vitest@4, Jest or Playwright) and commit package.json and the lockfile",
    name: "Cannot find module 'vitest' or its corresponding type declarations",
    where: "build error",
    looksLike: "  Running TypeScript ...\ntests/billing-portal.test.ts(4,75): error TS2307: Cannot find module 'vitest' or its corresponding type declarations.\nvitest.config.mts(4,30): error TS2307: Cannot find module 'vitest/config' or its corresponding type declarations.\nFailed to type check.\n\nJest and Playwright tests fail the same way:\n__tests__/x.test.ts(1,38): error TS2307: Cannot find module '@jest/globals' or its corresponding type declarations.\ne2e/home.spec.ts(1,30): error TS2307: Cannot find module '@playwright/test' or its corresponding type declarations.",
    match: ["cannot find module 'vitest'", 'cannot find module "vitest"', "cannot find module `vitest`", "can't resolve 'vitest'", "cannot find package 'vitest'", "cannot find module 'vitest/config'", "cannot find module '@jest/globals'", "cannot find module '@playwright/test'", "vitest: not found", "vitest: command not found", "jest: not found", "jest: command not found", "playwright: not found", "playwright: command not found"],
    means: `Your tests, or the Vitest config, import a test runner that isn't in node_modules. next build type checks every TypeScript file that tsconfig.json includes, and the default tsconfig.json from create-next-app includes **/*.ts, **/*.tsx and **/*.mts, so test files are checked too and the build stops at "Running TypeScript" with Failed to type check. next dev and your app code are fine, which is why this often shows up first in CI or on Vercel. It happens when an agent writes tests but never installs the runner, when the runner is installed but package.json or the lockfile wasn't committed, or when node_modules is out of date after a pull.`,
    causes: ["An agent added Vitest, Jest or Playwright tests, or copied them from a starter or kit, without installing the test runner", "The runner is in package.json but package.json or package-lock.json wasn't committed, so npm ci on the build server never installs it", "You pulled changes that added tests and didn't run npm install or npm ci", 'npm install --save-dev vitest was tried and stopped with ERESOLVE: Vitest 5.1.2 wants @types/node 22 or newer, and create-next-app 16.5.1 still adds "@types/node": "^20"'],
    fix: ["Run npm install (or npm ci) first. If the runner is already in package.json, that alone fixes it", "If it isn't listed, install it as a dev dependency. For Vitest use vitest@4: npm install --save-dev vitest@4. Vitest 5 wants @types/node 22 or newer, so on a project with @types/node ^20 a plain npm install --save-dev vitest stops with ERESOLVE. For Jest use npm install --save-dev jest @types/jest (plus ts-jest or next/jest if your config needs it). For Playwright use npm install --save-dev @playwright/test", 'Check the test script: Vitest needs "test": "vitest run" in package.json, and a vitest.config.mts that maps @/ to src/ if the tests import @/ paths', "Run git status and commit package.json and package-lock.json together, or the build server still won't have the runner", `If you don't want these tests, delete them, or add their folder and the Vitest config to "exclude" in tsconfig.json so next build stops type checking them`, "Run npx tsc --noEmit and npm run build before you push"],
    code: { file: "terminal", body: `# 1. Maybe it's only missing locally or on the server
npm install

# 2. Not listed? Install the runner the tests import
npm install --save-dev vitest@4        # Vitest tests
npm install --save-dev jest @types/jest # Jest tests
npm install --save-dev @playwright/test # Playwright tests

# 3. Vitest: script and @/ alias
npm pkg set scripts.test="vitest run"
# vitest.config.mts
# import { defineConfig } from "vitest/config";
# import { fileURLToPath } from "node:url";
# export default defineConfig({
#   resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
# });

# 4. Commit both files, then build like the server does
git add package.json package-lock.json
npx tsc --noEmit && npm run build` },
    prompt: `next build fails with TS2307 Cannot find module 'vitest' (or 'vitest/config', '@jest/globals', '@playwright/test') or its corresponding type declarations. Find which test runner the failing files import. Run npm install first in case it is listed in package.json but missing from node_modules. If it isn't listed, install it as a dev dependency: vitest@4 for Vitest (not vitest@latest, because Vitest 5 needs @types/node 22 or newer and this project may have ^20), jest and @types/jest for Jest, @playwright/test for Playwright. For Vitest, make sure package.json has "test": "vitest run" and that vitest.config.mts maps @/ to src/ if tests import @/ paths. Don't delete the tests, don't add them to tsconfig exclude and don't add skipLibCheck to hide the error unless I ask. Then run npx tsc --noEmit, npm run build and the tests, and list every file you changed, including package.json and package-lock.json.`
  },
  {
    id: "typescript-7-baseurl-removed",
    agent: true,
    quick: 'delete baseUrl, start every paths target with ./ and map "*" if you import bare paths',
    name: "Option 'baseUrl' has been removed (TypeScript 7)",
    where: "build error",
    looksLike: `  Running TypeScript ...
tsconfig.json(30,5): error TS5102: Option 'baseUrl' has been removed. Please remove it from your configuration.
  Use '"paths": {"*": ["./*"]}' instead.
Failed to type check.

On TypeScript 6 the same line is a deprecation error:
error TS5101: Option 'baseUrl' is deprecated and will stop functioning in TypeScript 7.0. Specify compilerOption '"ignoreDeprecations": "6.0"' to silence this error.

Also removed in 7.0:
error TS5090: Non-relative paths are not allowed. Did you forget a leading './'?
error TS5108: Option 'moduleResolution=node10' has been removed. Please remove it from your configuration.`,
    match: ["option 'baseurl' has been removed", "ts5102", "option 'baseurl' is deprecated", "ts5101", "will stop functioning in typescript 7.0", "non-relative paths are not allowed", "ts5090", "option 'moduleresolution=node10' has been removed", "ts5108", "ts5107", '"ignoredeprecations": "6.0"', "baseurl", "has been removed. please remove it from your configuration"],
    means: `TypeScript 7.0 has been npm's latest typescript since July 8, 2026, and it removed the baseUrl option. next build type checks with whatever typescript is installed, so a tsconfig.json that still has "baseUrl": "." stops the build at Running TypeScript with Failed to type check, even though the code compiled fine a second earlier. TypeScript 6 already flags the same line as TS5101 unless you add ignoreDeprecations, and TypeScript 7 ignores that escape hatch. Two more 7.0 rules show up in the same tsconfig: every paths target has to start with ./ (TS5090), and moduleResolution node (node10) is gone (TS5108). baseUrl also did a second job: it let you import "components/Header" without @/ or ../. Delete it alone and those imports break with Can't resolve 'components/Header' (and TS2307 in tsc).`,
    causes: ['You or an agent ran npm install --save-dev typescript@latest, or package.json says "latest" or "*", so TypeScript jumped from 5 to 7. "typescript": "^5" from create-next-app never jumps to 7 on its own', 'A tsconfig.json from an older create-next-app, a template or a tutorial still has "baseUrl": "." next to paths', 'paths entries written without ./, like "@/*": ["src/*"], which only worked because baseUrl was set', '"moduleResolution": "node" from an old project. Next.js 16 uses "bundler"', 'Code that imports bare folder paths like "components/Header" or "lib/db", which only resolved through baseUrl'],
    fix: ['Delete "baseUrl" from compilerOptions in tsconfig.json', `Start every paths target with ./ so it is relative to tsconfig.json: "@/*": ["./src/*"] (or ["./*"] if you don't use a src folder)`, 'If any file imports bare paths like "components/Header", add "*": ["./src/*"] to paths, the line the error suggests. In our test tsc 7 and next build (Turbopack) both resolved those imports again', 'Change "moduleResolution": "node" to "bundler", the Next.js 16 default', `Don't add "ignoreDeprecations": "6.0". It only quiets TypeScript 6, and TypeScript 7 still stops with TS5102`, "Need a green build before you migrate? Pin the old compiler: npm install --save-dev --save-exact typescript@5.9.3. Then fix tsconfig.json and upgrade on purpose", "Run npx tsc --noEmit and npm run build before you push"],
    code: { file: "tsconfig.json", body: '{\n  "compilerOptions": {\n    // "baseUrl": ".",            <- delete (removed in TypeScript 7)\n    "moduleResolution": "bundler", // not "node"\n    "paths": {\n      "@/*": ["./src/*"],          // targets must start with ./\n      "*": ["./src/*"]            // only if you import "components/Header" style paths\n    }\n  }\n}\n\n# then\nnpx tsc --noEmit && npm run build' },
    prompt: `next build (or npx tsc) fails with TS5102 Option 'baseUrl' has been removed (TypeScript 7), or TS5101 Option 'baseUrl' is deprecated (TypeScript 6). Run npx tsc -v to see the version. In tsconfig.json, delete baseUrl, make every paths target start with ./ (for example "@/*": ["./src/*"]), and change moduleResolution node or node10 to bundler. Search the code for imports that relied on baseUrl (bare paths like "components/x" or "lib/x" that are not packages); if there are any, add "*": ["./src/*"] to paths instead of rewriting them. Don't add ignoreDeprecations and don't downgrade TypeScript unless I ask. Run npx tsc --noEmit and npm run build, and list every file you changed.`
  },
  {
    id: "typescript-eslint-ts7",
    agent: true,
    quick: "go back to typescript@6, or alias typescript to @typescript/typescript6 and keep 7 for tsc",
    name: "typescript-eslint does not support TS 7.0",
    where: "lint error",
    looksLike: "typescript-eslint does not support TS 7.0.\nPlease see https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/#running-side-by-side-with-typescript-6.0 to run typescript-eslint using the TS 6 API.\n\nOops! Something went wrong! :(\n\nESLint: 9.39.5\n\nError: typescript-eslint does not support TS 7.0.\n    at Object.<anonymous> (node_modules/eslint-config-next/node_modules/typescript-eslint/dist/index.js:52:11)",
    match: ["typescript-eslint does not support ts 7", "does not support ts 7.0", "run typescript-eslint using the ts 6 api", "running-side-by-side-with-typescript-6.0", "@typescript/typescript6", "typescript-eslint"],
    means: "TypeScript 7.0 (npm's latest typescript since July 8, 2026) is the new native compiler and ships without the JavaScript API that tools import. Its API comes back in 7.1. eslint-config-next 16.4.5 pulls in typescript-eslint 8.75.0, whose peer range is typescript below 6.1, and it checks the installed version on load and throws for 7 or newer. So ESLint crashes before it lints a single file. npm doesn't stop the upgrade: npm install --save-dev typescript@latest only prints npm warn ERESOLVE overriding peer dependency and finishes. tsc 7 and next build still pass, because Next.js 16 no longer runs ESLint during the build, which is why this usually shows up first in CI or your editor.",
    causes: ["npm install --save-dev typescript@latest, or an agent bumping typescript to 7 while fixing something else", '"typescript": "latest" or "*" in package.json, so a fresh npm install picked up 7.0.2', "Ignoring the npm warn ERESOLVE overriding peer dependency lines during the install"],
    fix: ["Go back to TypeScript 6: npm install --save-dev typescript@6", "That is the fastest fix. In our test ESLint, tsc and next build all passed again on 6.0.3", 'Want TypeScript 7 for type checks? Keep both, the way the TypeScript team suggests: "typescript": "npm:@typescript/typescript6@^6.0.2" (ESLint gets the 6.0 API) and "@typescript/native": "npm:typescript@^7.0.2" (npx tsc runs 7.0.2). Then run npm install', "With only the typescript6 alias, the TypeScript 6 compiler command is tsc6", "Don't remove typescript-eslint from eslint.config.mjs to get past it. You lose the TypeScript rules eslint-config-next turns on", "Don't paper over it with --force or --legacy-peer-deps. The crash is at runtime, not at install", "Commit package.json and package-lock.json, then run npm run lint, npx tsc --noEmit and npm run build"],
    code: { file: "package.json", body: '// Option 1: stay on TypeScript 6\n//   npm install --save-dev typescript@6\n\n// Option 2: TypeScript 7 for tsc, the 6.0 API for ESLint\n{\n  "devDependencies": {\n    "typescript": "npm:@typescript/typescript6@^6.0.2",\n    "@typescript/native": "npm:typescript@^7.0.2"\n  }\n}\n\n# then\nnpm install\nnpm run lint && npx tsc --noEmit && npm run build' },
    prompt: `npm run lint crashes with "typescript-eslint does not support TS 7.0". Run npm ls typescript typescript-eslint to confirm TypeScript 7 is installed. Either install typescript@6 as a dev dependency, or keep TypeScript 7 for type checks with npm aliases in devDependencies: "typescript": "npm:@typescript/typescript6@^6.0.2" and "@typescript/native": "npm:typescript@^7.0.2". Don't remove typescript-eslint or eslint-config-next from the ESLint config, and don't use --force or --legacy-peer-deps. Run npm install, then npm run lint, npx tsc --noEmit and npm run build, and list every file you changed, including package.json and package-lock.json.`
  },
  {
    id: "middleware-to-proxy",
    agent: true,
    quick: "rename middleware.ts to proxy.ts",
    name: 'The "middleware" file convention is deprecated',
    where: "build warning",
    looksLike: '\u26A0 The "middleware" file convention is deprecated. Please use "proxy" instead.\n\n  To migrate automatically, run:\n  npx @next/codemod@canary middleware-to-proxy .',
    match: ['the "middleware" file convention is deprecated', 'please use "proxy" instead', "middleware-to-proxy", "middleware.ts", "middleware"],
    means: "Next.js 16 renamed middleware.ts to proxy.ts. Agents keep creating middleware.ts because most examples predate the rename. Proxy runs on the Node.js runtime, and the runtime option isn't allowed in proxy files.",
    causes: ["An agent added auth or redirects in middleware.ts", "Code copied from Next.js 13\u201315 or Auth.js v4 examples"],
    fix: ["Run npx @next/codemod@canary middleware-to-proxy . or rename the file and the exported function to proxy", 'Remove any export const runtime = "edge" from it', "Keep matchers in export const config as before"],
    code: { file: "src/proxy.ts", body: 'import { NextResponse, type NextRequest } from "next/server";\n\nexport function proxy(request: NextRequest) {\n  return NextResponse.next();\n}\n\nexport const config = { matcher: ["/dashboard/:path*"] };' },
    prompt: "This is Next.js 16: middleware.ts is deprecated in favor of proxy.ts. Migrate it (rename the file and the exported function to proxy, keep the matcher config, remove any runtime export) and check nothing else imports the old file."
  },
  {
    id: "version-pinning",
    agent: true,
    quick: "pin next, commit the lockfile, use npm ci",
    name: "npm ci: package.json and package-lock.json are not in sync",
    where: "build error",
    looksLike: "npm error `npm ci` can only install packages when your package.json and package-lock.json or npm-shrinkwrap.json are in sync. Please update your lock file with `npm install` before continuing.",
    match: ["can only install packages when your package.json and package-lock.json", "are in sync", "does not satisfy next@", "lock file's next@", "npm ci", "eusage", "next@latest", "lockfile", "package-lock"],
    means: "Someone (often an agent fixing something else) changed the next version in package.json without updating package-lock.json, so a clean install refuses to run. The lockfile is what pins the exact version you tested: a range like ^16.4.3 in package.json allows any later 16.x, so without a committed lockfile each install can build against a different Next.js.",
    causes: ["An agent edited the next, react or eslint-config-next version in package.json, or ran npm install next@latest, while fixing something else", `package-lock.json is in .gitignore, wasn't committed, or was deleted to "fix" an install error`, "next, eslint-config-next and react changed in different commits"],
    fix: ["See what's installed: npm ls next react react-dom", "Pin an exact version you have tested (no ^), and make it 16.4.5 or later since 16.4.5 is the Nov 3, 2026 security release: npm pkg set dependencies.next=16.4.5 devDependencies.eslint-config-next=16.4.5, run npm install to update package-lock.json, then commit both files together", "Use npm ci in CI and deploy builds so installs match the lockfile exactly", "Upgrade on purpose in its own branch: npx @next/codemod@canary upgrade latest, then run the build and tests"],
    code: { file: "terminal", body: 'npm ls next react react-dom\nnpm pkg set dependencies.next=16.4.5 devDependencies.eslint-config-next=16.4.5\nnpm install\ngit add package.json package-lock.json\ngit commit -m "Pin next to 16.4.5"\nnpm ci && npm run build' },
    prompt: "npm ci fails because package.json and package-lock.json are out of sync on next. Don't upgrade anything. Find which commit changed the next/react/eslint-config-next versions, restore the last version the app built with, pin it as an exact version (no ^), regenerate the lockfile with npm install, and confirm npm ci && npm run build pass. If that version is below 16.4.5 (the Nov 3, 2026 Next.js security release), tell me before pinning it. List every version you changed."
  },
  {
    id: "next-public-env-undefined",
    quick: "set it where next build runs, then redeploy",
    name: "NEXT_PUBLIC_ env var is undefined in production (or stuck on the old value)",
    where: "silent bug",
    looksLike: "console.log(process.env.NEXT_PUBLIC_API_URL)\n// undefined\n\nWorks with npm run dev. On the deployed site it's undefined, or still the old value after you changed it in the hosting dashboard.",
    match: ["process.env.next_public_", "next_public_", "undefined in production", "env var is undefined", "environment variable is undefined", "env variable undefined", "undefined after deploy"],
    means: "Next.js copies NEXT_PUBLIC_ values into the JavaScript bundle when next build runs. The browser never reads your host's env vars. If the variable wasn't set where the build ran, undefined is baked in, and changing it later does nothing until the app is built again. In our Next.js 16.4.5 test, server code kept the build time value of a NEXT_PUBLIC_ variable too, while a variable without the prefix was read fresh at request time on a dynamic page.",
    causes: ["The value only lives in .env.local, which isn't committed, so the build on Vercel, Netlify or CI never saw it", "It was added or changed in the hosting dashboard after the last build, and nothing was redeployed", "It's set for Preview but not Production (or the other way round) in Vercel's environment settings", "Docker: it's passed with docker run -e at runtime, but next build ran during docker build, where it wasn't set", "The name has no NEXT_PUBLIC_ prefix, so it's server only and undefined in the browser", "One build or image is promoted from staging to production, so the public value is frozen from whichever environment built it"],
    fix: ["Add the variable in your host's settings for the environment that builds (Production, Preview or both)", "Start a new deployment so next build runs again with the value. Changing it in the dashboard doesn't touch a build that already exists", "Write it out in full: process.env.NEXT_PUBLIC_API_URL. Don't destructure it: const { NEXT_PUBLIC_API_URL } = process.env came back undefined in the browser in our test with both Turbopack and webpack (npx github:vibeboot/vibeboot-doctor flags it in your repo). The Next.js docs say process.env[name] and const env = process.env lookups are not inlined either. In our test process.env[name] only worked with Turbopack, so don't count on either", "Docker: declare it in the Dockerfile with ARG and then ENV, both before RUN npm run build, and pass the value with --build-arg when you run docker build", "If the value must change without a rebuild, drop the prefix: read a plain variable in a Server Component that renders per request (await connection() first) and pass it down as a prop", "Never put a secret in a NEXT_PUBLIC_ variable. Everything with that prefix ships to every visitor"],
    code: { file: "src/app/page.tsx", body: 'import { connection } from "next/server";\nimport Widget from "./widget";\n\n// Read per request: a new value needs\n// a restart, not a rebuild.\nexport default async function Page() {\n  await connection();\n  return <Widget apiUrl={process.env.API_URL} />;\n}' },
    prompt: "A NEXT_PUBLIC_ environment variable is undefined (or stale) in production but works locally. Find every place it's read and make sure each one is written as process.env.NEXT_PUBLIC_NAME in full (no process.env[name], no destructuring). Tell me exactly where it has to be set so it exists when next build runs on my host, and for which environment, then remind me to redeploy. If the value must change without a rebuild, or is a secret, move it to a server only variable read in a dynamically rendered Server Component and pass it down as a prop. Don't add fallback values that hide a missing variable."
  },
  {
    id: "ai-sdk-stream-timeout",
    quick: "raise export const maxDuration in the chat route",
    name: "AI SDK stream stops or times out on Vercel (maxDuration)",
    where: "Vercel runtime log",
    looksLike: "Vercel Runtime Timeout Error: Task timed out after 30 seconds\n504 Gateway Timeout  FUNCTION_INVOCATION_TIMEOUT\n\nbrowser: Uncaught (in promise) Error: Connection closed",
    match: ["vercel runtime timeout error", "task timed out after", "maxduration", "error: connection closed", "function_invocation_timeout", "streamtext", "usechat", "stream stops", "response cut off", "chopped off"],
    means: "Vercel stops a function when it reaches its maximum duration, and for a chat route that time includes every second spent streaming the answer. Nothing crashes in your code. The stream just ends, the UI keeps half an answer, useChat can throw Connection closed, and the log says Task timed out after N seconds. N is the limit that fired. With Fluid compute, which is on by default for projects created since April 23, 2025, the default is 300 seconds on every plan. So if N is 30, look for export const maxDuration = 30 in your route: the AI SDK chat examples include that line, and it lowers the limit. If N is 10 or 15, the project most likely has Fluid compute turned off, where the old defaults of 10 seconds on Hobby and 15 on Pro still apply.",
    causes: ["export const maxDuration = 30 copied from the AI SDK examples, then a reasoning model or a tool calling loop runs longer than 30 seconds", "An older project with Fluid compute turned off (10 seconds default on Hobby, 15 on Pro)", "No maxDuration in the route and a low Default Max Duration in Project Settings, Functions, or a functions maxDuration in vercel.json", 'export const runtime = "edge" on the chat route. Edge has to start the response within 25 seconds, so a slow first token fails before anything streams', "The model or a tool call hangs with no deadline, so the function waits until the limit"],
    fix: ["Set export const maxDuration = 300 in the route file that streams, like app/api/chat/route.ts. 300 is the most Hobby allows. Pro and Enterprise can go up to 800, or up to 1800 in beta when set per function on a supported Node.js version", "Check the seconds in the log line. That number is the limit you hit, and it tells you which setting to change", "Calling the model from a Server Action? Put maxDuration in the page.tsx that uses the action. Next.js applies it to the Server Actions on that page", "If the log says 10 or 15, turn on Fluid compute in Project Settings, Functions, then redeploy", 'Remove export const runtime = "edge" from the chat route unless you really need Edge. Node.js functions get the full duration', "Redeploy and confirm: next build writes the value to .next/server/functions-config-manifest.json, and vercel inspect <deployment url> --json shows it as timeout", "If answers really need longer than your plan allows, cap them with maxOutputTokens or move the work into a background job instead of one request"],
    code: { "file": "src/app/api/chat/route.ts", "body": "// Vercel counts streaming time too. Hobby max is 300, Pro and Enterprise 800 (1800 in beta).\nexport const maxDuration = 300;\n\nexport async function POST(req: Request) {\n  // your streamText(...) call and stream response stay exactly as they are\n}\n\n// Server Action instead of a route? Put the same export in the page.tsx that uses it." },
    prompt: `My AI SDK chat works locally, but on Vercel long answers stop halfway and the log says "Vercel Runtime Timeout Error: Task timed out after N seconds". Find every route handler, and every page that uses a Server Action, that calls streamText or generateText. List each export const maxDuration and export const runtime you find, plus any functions maxDuration in vercel.json. Then set export const maxDuration = 300 in the chat route file (or in the page.tsx that uses the Server Action) and remove runtime = "edge" from it unless something there needs Edge. Don't change the streaming code. Tell me what each file had before.`
  },
  {
    id: "openai-429-quota",
    quick: "read the 429 message: quota means add credits, rate limit means slow down",
    name: "OpenAI 429 in a chat app: insufficient_quota or rate limit reached",
    where: "server log",
    looksLike: "AI_RetryError: Failed after 3 attempts. Last error: You exceeded your current quota, please check your plan and billing details.\n429  insufficient_quota\n\nRate limit reached for gpt-4o-mini in organization org-... on tokens per min (TPM): Limit 200000, Used 199500, Requested 1200. Please try again in 210ms.",
    match: ["you exceeded your current quota", "insufficient_quota", "rate limit reached for", "rate_limit_exceeded", "credit_balance_exhausted", "spend_limit_exceeded", "usage_limit_exceeded", "check your plan and billing details", "statuscode: 429", "status code 429", "429 too many requests", "openai 429", "failed after 3 attempts"],
    means: 'OpenAI uses the same 429 status for two different problems, and the message tells you which one you have. "You exceeded your current quota" (type insufficient_quota, or a newer code like credit_balance_exhausted or project_spend_limit_exceeded) is about billing: the API account has no prepaid credits left or hit a spend limit. Waiting and retrying never fixes that one. "Rate limit reached for ... per min" means you sent too many requests or tokens for your usage tier in a short window, and it clears on its own. The AI SDK treats every 429 as retryable and retries twice by default, so a quota error still takes a few seconds and then lands in your log as AI_RetryError: Failed after 3 attempts. In the browser, useChat only gets "An error occurred." because the AI SDK hides server errors from the client unless you pass onError.',
    causes: ["No prepaid credits on the API account. A new account, or credits that ran out, fails on the very first call", "A ChatGPT Plus or Pro subscription but no API credits. ChatGPT and the API are billed separately", "A monthly spend limit you set on the organization or project was reached (organization_spend_limit_exceeded or project_spend_limit_exceeded)", "The API key belongs to a different organization or project than the one you added credits to", "Too many requests or tokens per minute for your usage tier, often from a loop, parallel calls, or one key shared by several apps", "Your own retry loop on top of the SDK's two retries, so one failed call turns into many"],
    fix: ["Read the message before changing code. Quota or billing wording means money, rate limit wording means speed", "Quota: add credits in the API billing settings on platform.openai.com, for the same organization and project your key belongs to. A ChatGPT subscription does not cover API calls", "Spend limit: raise or remove it in your organization or project limits, or wait for the monthly reset", "Rate limit: check your tier in Settings, Organization, Limits, send fewer or smaller requests, and wait for the Retry-After header. The AI SDK already waits for Retry-After when it is under 60 seconds", "Don't wrap billing errors in retry loops. If you retry yourself, set maxRetries: 0 on that call so the retries don't stack", "Pass onError to toUIMessageStreamResponse so users see a real message instead of An error occurred, and unwrap RetryError to read the status and body", "Cap usage per user on the server, a daily message or token limit checked before the model call, so one user can't drain your credits"],
    code: { "file": "src/app/api/chat/route.ts", "body": 'import { APICallError, RetryError, streamText } from "ai";\n\n// A message the user can act on instead of "An error occurred."\nfunction chatError(error: unknown): string {\n  const e = RetryError.isInstance(error) ? error.lastError : error;\n  console.error("[chat]", e);\n  if (APICallError.isInstance(e) && e.statusCode === 429) {\n    const text = `${e.message} ${e.responseBody ?? ""}`;\n    if (/quota|credit|spend_limit|usage_limit|billing/i.test(text))\n      return "The AI service is out of credits right now. Please try again later.";\n    return "Lots of people are chatting right now. Try again in a few seconds.";\n  }\n  return "Something went wrong. Please try again.";\n}\n\n// In POST, keep your streamText(...) call and return:\n//   return result.toUIMessageStreamResponse({ onError: chatError });' },
    prompt: "My Next.js chat app calls OpenAI through the AI SDK and fails with a 429. From the server log, tell me if it's a billing error (You exceeded your current quota, insufficient_quota, credit_balance_exhausted or a spend limit) or a rate limit (Rate limit reached for ... per min), and what I need to change in my OpenAI account for each. Don't add retry loops for billing errors. In the chat route, pass an onError to toUIMessageStreamResponse that unwraps RetryError, logs the full error on the server and returns a short message the user can act on. Then list every place that calls the model in a loop or in parallel, and tell me whether a per user daily limit is checked on the server before the model call."
  },
  {
    id: "max-update-depth",
    name: "Maximum update depth exceeded",
    where: "browser console",
    looksLike: "Maximum update depth exceeded. This can happen when a component calls setState inside useEffect, but useEffect either doesn't have a dependency array, or one of the dependencies changes on every render.",
    match: ["maximum update depth exceeded", "too many re-renders", "calls setstate inside useeffect"],
    means: "A component keeps updating its own state in a loop, so React stops it. It's a React error, but agents cause it often when they wire up effects.",
    causes: ["setState in a useEffect with no dependency array", "An object or array created during render used as an effect dependency", "onClick={setOpen(true)} instead of onClick={() => setOpen(true)}"],
    fix: ["Give the effect a dependency array, and only list values that really change", "Memoize object or array dependencies, or depend on their primitive fields", "Pass a function to event props instead of calling it"],
    prompt: "React hit Maximum update depth exceeded. Find the effect or handler that sets state on every render, explain the loop in one sentence, and fix it with correct dependencies or by passing a function instead of calling it."
  }
];
var NODE_BUILTINS = /* @__PURE__ */ new Set(["assert", "async_hooks", "buffer", "child_process", "cluster", "console", "constants", "crypto", "dgram", "diagnostics_channel", "dns", "domain", "events", "fs", "http", "http2", "https", "inspector", "module", "net", "os", "path", "perf_hooks", "process", "punycode", "querystring", "readline", "repl", "stream", "string_decoder", "sys", "timers", "tls", "trace_events", "tty", "url", "util", "v8", "vm", "wasi", "worker_threads", "zlib"]);
function missingPackage(raw) {
  const re = /(?:can't resolve|cannot find module|cannot find package)\s+['"`]([^'"`\s]+)['"`]/gi;
  for (const m of raw.matchAll(re)) {
    const spec = m[1];
    if (/^(\.{1,2}\/|\/|@\/|~\/|#|node:|[a-z]:[\\/])/i.test(spec) || spec.includes("\\")) continue;
    const name = spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0];
    if (!name || NODE_BUILTINS.has(name)) continue;
    return spec;
  }
  return null;
}
function missingTestRunner(raw) {
  const runners = /* @__PURE__ */ new Set(["vitest", "@jest/globals", "jest", "@playwright/test", "playwright"]);
  const re = /(?:can't resolve|cannot find module|cannot find package)\s+['"`]([^'"`\s]+)['"`]/gi;
  for (const m of raw.matchAll(re)) {
    const spec = m[1].toLowerCase();
    if (runners.has(spec) || spec === "vitest/config") return true;
  }
  return /\b(?:vitest|jest|playwright): (?:command )?not found\b/i.test(raw);
}
function scoreError(e, raw) {
  const q = raw.toLowerCase();
  if (!q.trim()) return 0;
  let s = 0;
  e.match.forEach((m, i) => {
    if (q.includes(m)) s += (i === 0 ? 10 : 4) + Math.min(m.length, 30) / 10;
  });
  if (e.id === "module-not-found-package" && missingPackage(raw) && !missingTestRunner(raw)) s += 14;
  if (e.id === "test-runner-not-installed" && missingTestRunner(raw)) s += 14;
  return s;
}

// src/lib/authjs-errors.ts
var CHECKED_ON2 = "October 27, 2026";
var CHECKED_ISO2 = "2026-10-27";
var VERSIONS2 = "next-auth 5.0.0-beta.32 \xB7 @auth/core 0.41.3 \xB7 Next.js 16.4.5";
var AUTH_ERRORS = [
  {
    id: "configuration",
    name: "error=Configuration",
    where: "browser URL",
    looksLike: "/api/auth/error?error=Configuration",
    match: ["error=configuration", "server error", "there is a problem with the server configuration", "configuration"],
    means: "This is a cover, not the real error. Auth.js only sends a few error types to the browser (AccessDenied, Verification, OAuthAccountNotLinked and a handful more). Everything else, like a missing secret or a database failure, shows up as Configuration so it can't leak details.",
    causes: ["The real error is in your server logs, on a line starting with [auth][error]", "Most often MissingSecret, UntrustedHost or an AdapterError"],
    fix: ["Open the logs where the app runs (Vercel \u2192 Deployments \u2192 Logs, or your terminal)", "Find the [auth][error] line and paste it into the box above", "Add debug: true to your NextAuth config temporarily if the line isn't there"],
    prompt: "Sign-in redirects to /api/auth/error?error=Configuration. Don't guess. Tell me where my server logs are for this host, then read the [auth][error] line and fix only that root cause."
  },
  {
    id: "missing-secret",
    quick: "set AUTH_SECRET on the host, redeploy",
    name: "MissingSecret",
    where: "server log",
    looksLike: "[auth][error] MissingSecret: Please define a `secret`. Read more at https://errors.authjs.dev#missingsecret",
    match: ["missingsecret", "please define a `secret`", "please define a secret", "auth_secret"],
    means: "Auth.js has no secret to encrypt cookies and tokens with. It reads AUTH_SECRET (or AUTH_SECRET_1, _2, _3 for rotation). next-auth v5 still falls back to the old NEXTAUTH_SECRET.",
    causes: ["AUTH_SECRET is in .env.local but not in your host's environment variables", "The variable was added after the last deploy, so the running build doesn't see it", "A typo like AUTH_SECRETS or NEXT_PUBLIC_AUTH_SECRET"],
    fix: ["Generate one: openssl rand -base64 32 (npx auth secret no longer works: the npm auth package is now a different CLI)", "Add AUTH_SECRET to the production environment on your host", "Redeploy so the new value is picked up", "Never prefix it with NEXT_PUBLIC_: that ships it to the browser"],
    code: { file: ".env.local", body: '# at least 32 random characters\nAUTH_SECRET="paste-the-output-of-openssl-rand-base64-32"' },
    prompt: "Auth.js throws MissingSecret in production. Check which env vars my auth.ts reads, confirm AUTH_SECRET is set for the production environment on my host (not only in .env.local), and make sure it is never exposed with a NEXT_PUBLIC_ prefix.",
    prodOnly: true
  },
  {
    id: "untrusted-host",
    quick: "trustHost: true or AUTH_TRUST_HOST=true",
    name: "UntrustedHost",
    where: "server log",
    looksLike: "[auth][error] UntrustedHost: Host must be trusted. URL was: https://your-app.com/api/auth/session. Read more at https://errors.authjs.dev#untrustedhost",
    match: ["untrustedhost", "host must be trusted", "trusthost"],
    means: "Auth.js builds callback URLs from the request's Host header and refuses to trust it by default in production. In development (NODE_ENV not production) it trusts the host automatically, which is why this only appears after you deploy.",
    causes: ["Running next start, Docker, Railway, Fly, Render or a VPS behind a proxy", "Vercel and Cloudflare Pages are detected automatically (VERCEL / CF_PAGES env vars), most other hosts are not"],
    fix: ["Set trustHost: true in your NextAuth config, or", "Set AUTH_TRUST_HOST=true in the production environment", "Setting AUTH_URL also counts as trusting the host"],
    code: { file: "src/auth.ts", body: "export const { handlers, auth, signIn, signOut } = NextAuth({\n  trustHost: true, // needed for next start, Docker and most non-Vercel hosts\n  providers: [GitHub],\n});" },
    prompt: "Auth.js logs UntrustedHost after deploying with next start. Add trustHost: true to the NextAuth config in auth.ts (or tell me to set AUTH_TRUST_HOST=true on the host) and explain why it worked locally.",
    prodOnly: true
  },
  {
    id: "github-redirect-uri",
    quick: "a second GitHub OAuth app for prod",
    name: "GitHub: redirect_uri mismatch",
    where: "GitHub page",
    looksLike: "error=redirect_uri_mismatch \xB7 The redirect_uri is not associated with this application.",
    match: ["redirect_uri_mismatch", "redirect_uri is not associated", "the redirect_uri must match", "redirect_uri", "callback url"],
    means: "The callback URL Auth.js sent to GitHub doesn't match the one registered on your GitHub OAuth app. A GitHub OAuth app has one callback URL, so the app you made for localhost can't also serve production.",
    causes: ["Signing in on production with the localhost OAuth app's client ID", "http vs https, www vs no www, or a different port", "A preview deployment URL that changes on every deploy"],
    fix: ["Create a second GitHub OAuth app for production (github.com/settings/developers)", "Set its callback URL to https://your-domain.com/api/auth/callback/github", "Put that app's ID and secret in production as AUTH_GITHUB_ID and AUTH_GITHUB_SECRET", "For previews, Auth.js supports a stable redirect proxy via AUTH_REDIRECT_PROXY_URL"],
    code: { file: "GitHub OAuth app (production)", body: "Homepage URL:   https://your-domain.com\nCallback URL:   https://your-domain.com/api/auth/callback/github" },
    prompt: "GitHub sign-in fails in production with redirect_uri_mismatch. List the exact callback URL my app sends (base path /api/auth, provider github) for my production domain, and the env vars I need for a separate production GitHub OAuth app.",
    prodOnly: true
  },
  {
    id: "google-redirect-uri",
    quick: "add the prod callback URL to your Google client",
    name: "Google: Error 400 redirect_uri_mismatch",
    where: "Google page",
    looksLike: "Access blocked: This app's request is invalid \xB7 Error 400: redirect_uri_mismatch",
    match: ["error 400: redirect_uri_mismatch", "access blocked: this app's request is invalid", "accounts.google.com", "callback/google", "google", "redirect_uri_mismatch"],
    means: "The redirect_uri Auth.js sent to Google isn't in the Authorized redirect URIs list on the OAuth client your app uses. Google compares the whole string: scheme, host, port, path, case and trailing slash all have to match. Unlike a GitHub OAuth app, one Google client can hold several URIs, so localhost and production can share it.",
    causes: ["Only the localhost callback URL was added to the client, never the production one", "http vs https, www vs no www, or a trailing slash", "The URI was added to a different OAuth client than the AUTH_GOOGLE_ID in production", "A preview deployment URL. Google doesn't allow wildcards, so *.vercel.app can't be registered", "The change was saved a few minutes ago. Google says it can take 5 minutes to a few hours to apply"],
    fix: ["Open the request details on Google's error page (or the redirect_uri= value in the address bar) and copy the exact redirect_uri", "In Google Cloud console go to Google Auth Platform > Clients (older menus: APIs & Services > Credentials) and open the Web client whose ID matches AUTH_GOOGLE_ID", "Under Authorized redirect URIs add your production callback URL (your domain plus /api/auth/callback/google), keep the localhost one, and save", "Make sure production has AUTH_GOOGLE_ID and AUTH_GOOGLE_SECRET from that same client", "For previews, Auth.js supports a stable redirect proxy via AUTH_REDIRECT_PROXY_URL", "Wait a few minutes, then retry in a private window"],
    code: { file: "Google OAuth client (Web application)", body: "Authorized redirect URIs\nhttp://localhost:3000/api/auth/callback/google\nhttps://your-domain.com/api/auth/callback/google" },
    prompt: "Google sign-in fails in production with Error 400: redirect_uri_mismatch. Tell me the exact callback URL my app sends to Google (base path /api/auth, provider google) for my production domain, check that production sets AUTH_GOOGLE_ID and AUTH_GOOGLE_SECRET, and check nothing adds a trailing slash or forces http.",
    prodOnly: true
  },
  {
    id: "localhost-redirect",
    quick: "delete AUTH_URL / NEXTAUTH_URL in prod",
    name: "Redirected to localhost after deploy",
    where: "browser URL",
    looksLike: "https://your-app.com \u2192 sign in \u2192 http://localhost:3000/api/auth/callback/github",
    match: ["localhost:3000", "redirects to localhost", "redirected to localhost", "auth_url", "nextauth_url"],
    means: "If AUTH_URL or NEXTAUTH_URL is set, next-auth v5 rewrites the request's origin to it. A localhost value copied into production sends every user back to localhost.",
    causes: ["NEXTAUTH_URL=http://localhost:3000 copied from a v4 tutorial into the host's env vars", "AUTH_URL left over from local testing"],
    fix: ["Delete AUTH_URL and NEXTAUTH_URL from production. v5 infers the host from the request", "Only set AUTH_URL when Auth.js lives under a different base path", "Redeploy"],
    prompt: "After deploying, sign-in sends users to localhost. Find every place AUTH_URL or NEXTAUTH_URL is set or read, and tell me which ones to remove for production on Auth.js v5.",
    prodOnly: true
  },
  {
    id: "oauth-account-not-linked",
    name: "OAuthAccountNotLinked",
    where: "browser URL",
    looksLike: "/login?error=OAuthAccountNotLinked",
    match: ["oauthaccountnotlinked", "another account already exists with the same e-mail", "already associated with another user", "accountnotlinked"],
    means: "Someone already has an account with this email, created with a different sign-in method (say, a magic link), and now tries GitHub. For security, Auth.js won't attach the new provider to an existing user who isn't signed in.",
    causes: ["Same email used with email magic link first, GitHub second (or the reverse)", "Test users left in your dev database"],
    fix: ['Show a friendly message on your sign-in page: "Sign in the way you did the first time"', "Let signed-in users link extra providers from their account page", "allowDangerousEmailAccountLinking: true on a provider turns on auto-linking. Only use it if you trust that provider to verify emails"],
    code: { file: "src/app/login/page.tsx", body: 'const messages: Record<string, string> = {\n  OAuthAccountNotLinked: "That email already has an account. Sign in the way you did the first time.",\n  Verification: "That sign-in link expired or was already used. Request a new one.",\n};' },
    prompt: "Users who signed up with a magic link get OAuthAccountNotLinked when they try GitHub. Show a clear message for ?error=OAuthAccountNotLinked on my sign-in page. Don't enable allowDangerousEmailAccountLinking unless I confirm."
  },
  {
    id: "verification",
    name: "error=Verification",
    where: "browser URL",
    looksLike: "/api/auth/error?error=Verification",
    match: ["error=verification", "verification", "link is no longer valid", "token has expired"],
    means: "The magic-link token wasn't found or has expired. Each link works once, and the email provider's default lifetime is 24 hours.",
    causes: ["The link was clicked twice, or a newer link replaced it", "The link is older than 24 hours", "The verification token was written to a different database than the one the app reads now"],
    fix: ["Ask the user to request a new link, and say so on the error page", "Make sure dev and prod don't share or swap DATABASE_URL", "Raise maxAge on the email provider only if you have a reason to"],
    prompt: "Magic-link sign-in lands on error=Verification. Check my email provider config, the VerificationToken table and DATABASE_URL per environment, and add a 'request a new link' message for this error."
  },
  {
    id: "missing-adapter",
    name: "MissingAdapter",
    where: "server log",
    looksLike: "[auth][error] MissingAdapter: Email login requires an adapter. Read more at https://errors.authjs.dev#missingadapter",
    match: ["missingadapter", "requires an adapter", "email login requires an adapter", "database session requires an adapter"],
    means: 'Magic links (Email / Nodemailer / Resend providers) and session: { strategy: "database" } both need a database adapter to store tokens and sessions.',
    causes: ["Added the Nodemailer or Resend provider without an adapter", 'Set strategy: "database" without an adapter', "Imported the adapter but passed it in only one of two config files"],
    fix: ["Install @auth/prisma-adapter (v5 adapters live under @auth/, not @next-auth/)", "Pass adapter: PrismaAdapter(db) to NextAuth", "Add the User, Account, Session and VerificationToken models and run a migration"],
    code: { file: "src/auth.ts", body: 'import { PrismaAdapter } from "@auth/prisma-adapter";\nimport { db } from "@/lib/db";\n\nexport const { handlers, auth, signIn, signOut } = NextAuth({\n  adapter: PrismaAdapter(db),\n  session: { strategy: "database" },\n  providers,\n});' },
    prompt: "Auth.js says MissingAdapter. Wire @auth/prisma-adapter into auth.ts, check my Prisma schema has the User, Account, Session and VerificationToken models from the Auth.js Prisma adapter docs, and give me the migration command."
  },
  {
    id: "adapter-error",
    quick: "npx prisma migrate deploy on Postgres",
    name: "AdapterError / table does not exist",
    where: "server log",
    looksLike: "[auth][error] AdapterError \u2026 The table `main.User` does not exist in the current database.",
    match: ["adaptererror", "does not exist in the current database", "p2021", "adapter_", "prisma"],
    means: "One of the adapter's database calls failed. The cause line under it says why, and with Prisma it's usually a missing table or an unreachable database.",
    causes: ["Migrations never ran against the production database", "DATABASE_URL points to SQLite on a serverless host, where the file doesn't persist", "Schema models renamed so they no longer match what the adapter expects"],
    fix: ["Run npx prisma migrate deploy against production (or prisma db push while prototyping)", "Use Postgres in production. SQLite files don't survive serverless deploys", "Set debug: true once to see which adapter_ method failed"],
    prompt: "Auth.js logs AdapterError with a Prisma 'table does not exist' cause in production. Check DATABASE_URL and the Prisma provider for prod, then give me the exact migrate command to run and where to run it.",
    prodOnly: true
  },
  {
    id: "invalid-check",
    name: "InvalidCheck (PKCE / state)",
    where: "server log",
    looksLike: "[auth][error] InvalidCheck: pkceCodeVerifier value could not be parsed. Read more at https://errors.authjs.dev#invalidcheck",
    match: ["invalidcheck", "pkcecodeverifier", "state value could not be parsed", "could not be parsed", "nonce"],
    means: "Auth.js sets a short-lived cookie when sign-in starts and checks it when the provider sends the user back. The cookie was missing on the way back.",
    causes: ["Starting on 127.0.0.1 and coming back to localhost (or www vs no www): different cookie jars", "The callback lands on a different domain than the one sign-in started on", "Cookies blocked in the browser, or a custom cookies config"],
    fix: ["Use one exact origin everywhere: the address bar, the OAuth app and any AUTH_URL", "Redirect www to the apex domain (or the reverse) at the host", "Remove custom cookies options unless you need them"],
    prompt: "GitHub sign-in fails with InvalidCheck (pkceCodeVerifier). Check whether sign-in starts and returns on the same origin (localhost vs 127.0.0.1, www vs apex), and whether my config overrides cookies."
  },
  {
    id: "jwt-session-error",
    name: "JWTSessionError",
    where: "server log",
    looksLike: "[auth][error] JWTSessionError: Read more at https://errors.authjs.dev#jwtsessionerror  [auth][cause]: Error: no matching decryption secret",
    match: ["jwtsessionerror", "no matching decryption secret", "jwe", "decryption"],
    means: `With strategy "jwt", Auth.js couldn't decrypt the session cookie. The cookie was encrypted with a different secret, so it's destroyed and the user is signed out.`,
    causes: ["AUTH_SECRET changed (or differs between preview and production)", "An old cookie from another app on localhost:3000"],
    fix: ["For one user: clear cookies for the site and sign in again", "To rotate without signing everyone out, set the new secret as AUTH_SECRET and keep the old one as AUTH_SECRET_1 for a while", "Use the same secret on every deployment that shares the domain"],
    prompt: "Auth.js logs JWTSessionError: no matching decryption secret. Check whether AUTH_SECRET differs between environments and set up AUTH_SECRET_1 rotation if I changed it on purpose."
  },
  {
    id: "session-token-error",
    name: "SessionTokenError",
    where: "server log",
    looksLike: "[auth][error] SessionTokenError: Read more at https://errors.authjs.dev#sessiontokenerror",
    match: ["sessiontokenerror"],
    means: `With strategy "database", Auth.js couldn't read the session from the database. The adapter is misconfigured or the database can't be reached.`,
    causes: ["Database down or DATABASE_URL wrong in this environment", "Connection limit hit on serverless Postgres without pooling"],
    fix: ["Check the cause line and your database dashboard", "Use your provider's pooled connection string on serverless", "Reuse one Prisma client (a global singleton in dev)"],
    prompt: "Auth.js logs SessionTokenError with database sessions. Check DATABASE_URL for this environment, whether I use a pooled connection on serverless, and that my Prisma client is a singleton."
  },
  {
    id: "access-denied",
    name: "AccessDenied",
    where: "browser URL",
    looksLike: "/api/auth/error?error=AccessDenied",
    match: ["accessdenied", "access_denied", "error=accessdenied", "the user has denied"],
    means: "Your signIn callback returned false (or threw), or the user clicked Cancel on the provider's consent screen.",
    causes: ["An allow-list in callbacks.signIn that doesn't include this email", "The user declined on GitHub"],
    fix: ["Log the inputs in callbacks.signIn to see why it returned false", "Return a redirect path string from signIn instead of false to send blocked users somewhere useful"],
    prompt: "Sign-in ends at error=AccessDenied. Show me my callbacks.signIn logic, log why it returns false for this user, and suggest returning a friendly redirect instead."
  },
  {
    id: "missing-csrf",
    name: "MissingCSRF",
    where: "server log",
    looksLike: "[auth][error] MissingCSRF: CSRF token was missing during an action signin. Read more at https://errors.authjs.dev#missingcsrf",
    match: ["missingcsrf", "csrf token was missing", "csrf"],
    means: "A sign-in or sign-out POST arrived without Auth.js's CSRF cookie and token. Often it's a hand-rolled fetch to /api/auth/signin instead of the provided helpers.",
    causes: ["fetch('/api/auth/signin/\u2026', { method: 'POST' }) written by hand", "A form posting to the Auth.js endpoint from another origin"],
    fix: ["Use signIn() from your auth.ts in a Server Action, or signIn from next-auth/react in a Client Component", "Don't call the /api/auth endpoints directly"],
    code: { file: "src/app/login/page.tsx", body: 'import { signIn } from "@/auth";\n\n<form action={async () => { "use server"; await signIn("github", { redirectTo: "/dashboard" }); }}>\n  <button>Sign in with GitHub</button>\n</form>' },
    prompt: "Auth.js logs MissingCSRF. Find any hand-written fetch or form that posts to /api/auth/* and replace it with signIn() from auth.ts in a Server Action."
  },
  {
    id: "v4-imports",
    name: "v4 code in a v5 app (getServerSession, authOptions)",
    where: "build / TypeScript",
    looksLike: `Module '"next-auth"' has no exported member 'NextAuthOptions'. \xB7 getServerSession(authOptions)`,
    match: ["getserversession", "authoptions", "nextauthoptions", "next-auth/next", "next-auth/middleware", "@next-auth/prisma-adapter", "withauth", "gettoken"],
    means: "Your AI agent wrote NextAuth v4 code. A lot of tutorials and training data are from v4, so agents mix the two APIs unless you tell them which version you use.",
    causes: ["getServerSession(authOptions) and next-auth/next imports", "NextAuthOptions (renamed NextAuthConfig)", 'export { default } from "next-auth/middleware"', "@next-auth/prisma-adapter (now @auth/prisma-adapter)"],
    fix: ["Call auth() from your auth.ts everywhere on the server", "Export auth as proxy in proxy.ts (Next.js 16 renamed middleware.ts)", "Add a rule telling your agent the project uses Auth.js v5 and to check package.json before writing auth code"],
    code: { file: "src/app/dashboard/page.tsx", body: '- import { getServerSession } from "next-auth/next"\n- const session = await getServerSession(authOptions)\n+ import { auth } from "@/auth"\n+ const session = await auth()' },
    prompt: "This project uses Auth.js v5 (next-auth@5). Search for getServerSession, authOptions, NextAuthOptions, next-auth/next, next-auth/middleware, getToken and @next-auth/ imports and migrate each one to the v5 auth() API. List every file you change."
  }
];
function scoreError2(e, raw) {
  const q = raw.toLowerCase();
  if (!q.trim()) return 0;
  let s = 0;
  const tsError = /\berror ts\d{4,5}\b|remove it from your configuration/i.test(raw);
  e.match.forEach((m, i) => {
    if (m === "configuration" && tsError) return;
    if (q.includes(m)) s += (i === 0 ? 10 : 4) + Math.min(m.length, 30) / 10;
  });
  const param = /[?&]error=([a-z]+)/i.exec(raw)?.[1]?.toLowerCase();
  if (param && (e.id.replace(/-/g, "") === param || e.name.toLowerCase().replace(/[^a-z]/g, "").startsWith(param) || e.match.includes(`error=${param}`))) s += 20;
  return s;
}

// src/lib/prisma-errors.ts
var CHECKED_ON3 = "October 25, 2026";
var CHECKED_ISO3 = "2026-10-25";
var VERSIONS3 = "Prisma ORM 6.19 \xB7 Next.js 16";
var PRISMA_ERRORS = [
  {
    id: "did-not-initialize",
    agent: true,
    quick: "run prisma generate (and add it to postinstall)",
    name: "@prisma/client did not initialize yet",
    where: "runtime error",
    looksLike: 'Error: @prisma/client did not initialize yet. Please run "prisma generate" and try to import it again.',
    match: ["@prisma/client did not initialize yet", "did not initialize yet", 'please run "prisma generate"', "prisma generate"],
    means: "@prisma/client is only a shell until prisma generate writes the real client for your schema. The code imported it before that ever happened on this machine or in this build.",
    causes: ["The agent ran npm install prisma @prisma/client but never prisma generate", "A fresh clone or CI build where nothing runs prisma generate", "node_modules was cached from a build that had no schema yet"],
    fix: ["Run npx prisma generate once locally", 'Add "postinstall": "prisma generate" to package.json so every install regenerates', "Make the build script prisma generate && next build"],
    snippet: { file: "package.json", body: '"scripts": {\n  "build": "prisma generate && next build",\n  "postinstall": "prisma generate"\n}' },
    prompt: `Prisma says @prisma/client did not initialize yet. Run prisma generate, then make it permanent: add "postinstall": "prisma generate" and change the build script to "prisma generate && next build" in package.json. Don't change the schema.`
  },
  {
    id: "stale-client-types",
    agent: true,
    quick: "run prisma generate after every schema change",
    name: "Property 'x' does not exist on type 'PrismaClient'",
    where: "type error",
    looksLike: "Type error: Property 'invoice' does not exist on type 'PrismaClient<PrismaClientOptions, never, DefaultArgs>'.",
    match: ["does not exist on type 'prismaclient", 'does not exist on type "prismaclient', "prismaclient<prismaclientoptions", "defaultargs>'"],
    means: "The model or field exists in schema.prisma but not in the generated client TypeScript sees. The client is generated code: it only changes when prisma generate runs.",
    causes: ["The agent added a model to schema.prisma and went straight to writing queries", "The model name is singular in the schema (model Invoice) but the code uses db.invoices", "The editor's TypeScript server still has the old types cached"],
    fix: ["Run npx prisma generate (prisma db push and prisma migrate dev also run it)", "Use the lowercase model name: model Invoice becomes db.invoice", "Restart the TypeScript server in your editor if the error stays after generating"],
    prompt: "TypeScript says a model doesn't exist on PrismaClient. Check prisma/schema.prisma for the model and its exact name, run prisma generate (or prisma db push for local dev), and fix any code that uses a plural or misspelled model name. Don't cast db to any."
  },
  {
    id: "vercel-outdated-client",
    agent: true,
    quick: "prisma generate in the build script",
    name: "Prisma has detected that this project was built on Vercel",
    where: "deploy error",
    looksLike: "Prisma has detected that this project was built on Vercel, which caches dependencies. This leads to an outdated Prisma Client because Prisma's auto-generation isn't triggered. To fix this, make sure to run the `prisma generate` command during the build process.",
    match: ["prisma has detected that this project was built on", "which caches dependencies", "outdated prisma client", "auto-generation isn't triggered"],
    means: "Vercel (and Netlify CI) reuse node_modules between builds, so the install step that would normally regenerate the client is skipped. Your deploy runs a client generated for an older schema, or none at all.",
    causes: ["package.json has no postinstall or build step that runs prisma generate", 'The agent removed prisma generate from the build script while "cleaning up"'],
    fix: ["Set the build script to prisma generate && next build", 'Or add "postinstall": "prisma generate"', "Redeploy (no need to clear the cache once the script runs generate)"],
    snippet: { file: "package.json", body: '"scripts": {\n  "build": "prisma generate && next build",\n  "postinstall": "prisma generate"\n}' },
    prompt: 'The Vercel build fails because Prisma Client is outdated (Vercel caches dependencies). Update package.json so the build script is "prisma generate && next build" and add "postinstall": "prisma generate". Show me the diff.'
  },
  {
    id: "browser-bundle",
    agent: true,
    quick: "query in a Server Component, pass plain data down",
    name: "PrismaClient is unable to run in this browser environment",
    where: "browser console",
    looksLike: "Error: PrismaClient is unable to run in this browser environment, or has been bundled for the browser (running in `\u2026`).\nIf this is unexpected, please open an issue: https://pris.ly/prisma-prisma-bug-report",
    match: ["is unable to run in this browser environment", "has been bundled for the browser", "unable to run in this browser"],
    means: "Prisma Client ended up in JavaScript that runs in the browser. It can only run on the server: it needs your database URL and a server-side engine.",
    causes: ['A "use client" component imports db from lib/db.ts', "A shared helper file imports Prisma and is also used by a Client Component", 'The agent fixed a hook error by adding "use client" to a page that queries the database'],
    fix: ["Do the query in a Server Component, Server Action or route handler, and pass plain data to the Client Component as props", 'Add import "server-only" at the top of lib/db.ts, so any client import fails at build time with a clear message', "Split helpers: keep database code in files only the server imports"],
    snippet: { file: "src/lib/db.ts", body: 'import "server-only";\nimport { PrismaClient } from "@prisma/client";\n\nconst globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };\nexport const db = globalForPrisma.prisma ?? new PrismaClient();\nif (process.env.NODE_ENV !== "production") globalForPrisma.prisma = db;' },
    prompt: 'Prisma Client is being bundled into browser code. Find the "use client" file (or a helper it imports) that imports db or @prisma/client, move the query into a Server Component or Server Action, and pass plain serializable data down as props. Add import "server-only" to lib/db.ts.'
  },
  {
    id: "edge-runtime",
    agent: true,
    quick: 'remove runtime = "edge"',
    name: "PrismaClient is not configured to run in Edge Runtime",
    where: "runtime error",
    looksLike: "Error: PrismaClient is not configured to run in Edge Runtime (Vercel Edge Functions, Vercel Edge Middleware, Next.js (Pages Router) Edge API Routes, Next.js (App Router) Edge Route Handlers or Next.js Middleware). In order to run Prisma Client on edge runtime, either:\n- Use Prisma Accelerate: https://pris.ly/d/accelerate\n- Use Driver Adapters: https://pris.ly/d/driver-adapters",
    match: ["is not configured to run in", "in order to run prisma client on edge runtime", "edge runtime (vercel edge functions", "cloudflare workers. in order", "use driver adapters"],
    means: "The default Prisma 6 client needs Node.js. Code that imports it is running on the Edge runtime or Cloudflare Workers, where it can't open a normal database connection.",
    causes: ['export const runtime = "edge" on a route or page that queries the database', "An old middleware.ts (Edge) that calls auth() with a Prisma adapter", "Deploying a Node.js Next.js app to Cloudflare Workers without a driver adapter"],
    fix: ['Delete export const runtime = "edge": the Node.js runtime is the default and runs Prisma fine', "On Next.js 16, rename middleware.ts to proxy.ts: proxy runs on Node.js", "If you really need the edge or Workers, use a driver adapter (Neon, PlanetScale, D1) or Prisma Accelerate"],
    prompt: `Prisma Client fails on the Edge runtime. Find every export const runtime = "edge" in files that import db (directly or through auth), remove it so the route uses the default Node.js runtime, and on Next.js 16 make sure middleware.ts is migrated to proxy.ts. Don't add Prisma Accelerate unless I ask.`
  },
  {
    id: "env-not-found",
    agent: true,
    quick: "DATABASE_URL in .env (not only .env.local)",
    name: "Environment variable not found: DATABASE_URL",
    where: "runtime error",
    looksLike: 'error: Environment variable not found: DATABASE_URL.\n  -->  schema.prisma:8\n   |\n 7 |   provider = "postgresql"\n 8 |   url      = env("DATABASE_URL")',
    match: ["environment variable not found: database_url", "environment variable not found", "missing url environment variable", 'env("database_url")'],
    means: `schema.prisma reads the connection string from env("DATABASE_URL") and it isn't set where this command or server is running.`,
    causes: ["The agent put DATABASE_URL in .env.local: Next.js reads it, but the Prisma 6 CLI only loads .env", "It's set locally but not in the Vercel (or other host) project settings", "It's set for Production but not Preview deployments"],
    fix: ["For local dev, put DATABASE_URL in .env (keep it in .gitignore)", "Add it in your host's environment variables for every environment that builds or runs the app, then redeploy", 'Check the spelling: the name in env("\u2026") must match exactly'],
    prompt: "Prisma can't find DATABASE_URL. Check which env files exist: the Prisma 6 CLI only reads .env, not .env.local. Put DATABASE_URL in .env for local dev, make sure .env is gitignored, and list the hosting environment variables I still need to set. Don't print the secret value."
  },
  {
    id: "url-protocol",
    name: "The URL must start with the protocol postgresql://",
    where: "runtime error",
    looksLike: "error: Error validating datasource `db`: the URL must start with the protocol `postgresql://` or `postgres://`.\n  -->  schema.prisma:8",
    match: ["the url must start with the protocol", "error validating datasource", "must start with the protocol `postgresql://`", "must start with the protocol `file:`"],
    means: "DATABASE_URL is set, but it doesn't match the provider in schema.prisma. Prisma checks the protocol before connecting.",
    causes: ['provider = "postgresql" but DATABASE_URL is still file:./dev.db (or the other way round)', "The Supabase or Neon project URL (https://\u2026) pasted instead of the database connection string", "Quotes or a space copied into the value in the hosting dashboard"],
    fix: ["Make the provider and the URL agree: postgresql:// for Postgres, file: for SQLite", "Copy the connection string from the database's Connect panel, not the API URL", "Paste the raw value in the dashboard, without quotes"],
    prompt: "Prisma says the datasource URL has the wrong protocol. Compare the provider in prisma/schema.prisma with the protocol of DATABASE_URL (don't print the full value, just the scheme) and tell me which one to change. If I'm moving from SQLite to Postgres, update the provider and remind me to run prisma db push or migrate."
  },
  {
    id: "p1001",
    code: "P1001",
    name: "P1001: Can't reach database server",
    where: "runtime error",
    looksLike: "PrismaClientInitializationError: Can't reach database server at `db.example.supabase.co:5432`\n\nPlease make sure your database server is running at `db.example.supabase.co:5432`.",
    match: ["can't reach database server", "p1001", "please make sure your database server is running", "can't reach database"],
    means: "Prisma couldn't open a network connection to the host and port in DATABASE_URL. Nothing about your schema or query yet: it's the network, the host or the database itself.",
    causes: ["The local database (Docker, Postgres.app) isn't running", "A paused free-tier database (Supabase and Neon pause or suspend idle projects)", "The direct host is IPv6-only and your network or host has no IPv6: use the provider's pooler host", "Wrong host or port, or a firewall / IP allow list blocking the server"],
    fix: ["Start or unpause the database, then retry", "Copy a fresh connection string from the provider dashboard (for Supabase from a serverless host, use the pooler connection string)", "Check the host's IP allow list if your provider has one"],
    prompt: "Prisma throws P1001 Can't reach database server. Without printing secrets, check the host and port in DATABASE_URL, tell me whether it's a direct or pooled connection, and list the likely causes for my provider (paused project, IPv6-only direct host, firewall). Don't change the schema."
  },
  {
    id: "p1000",
    code: "P1000",
    name: "P1000: Authentication failed against database server",
    where: "runtime error",
    looksLike: "Authentication failed against database server, the provided database credentials for `postgres` are not valid.\n\nPlease make sure to provide valid database credentials for the database server at the configured address.",
    match: ["authentication failed against database server", "p1000", "credentials for `", "are not valid"],
    means: "The server was reached but rejected the username or password in DATABASE_URL.",
    causes: ["A password with @, #, / or : that isn't URL-encoded, so the URL is parsed wrong", "The database password was reset and the env var still has the old one", "Pooler connection strings that need the user as postgres.<project-ref>, not just postgres"],
    fix: ["URL-encode special characters in the password (@ becomes %40, # becomes %23)", "Copy the full connection string again from the provider and update it everywhere", "Redeploy after changing environment variables"],
    prompt: "Prisma throws P1000 authentication failed. Without printing the password, check whether DATABASE_URL's password contains characters that need URL-encoding and whether the username format matches my provider's pooler. Tell me exactly what to change."
  },
  {
    id: "p2021",
    code: "P2021",
    agent: true,
    quick: "prisma migrate deploy / db push on that database",
    name: "P2021: The table does not exist in the current database",
    where: "query error",
    looksLike: "PrismaClientKnownRequestError:\nInvalid `db.invoice.findMany()` invocation:\n\nThe table `public.Invoice` does not exist in the current database.",
    match: ["does not exist in the current database", "p2021", "the table `", 'relation "', "does not exist"],
    means: "The client knows about the model, but the database it's connected to was never given that table. The schema changed and nobody pushed or migrated this database.",
    causes: ["The agent added a model and ran prisma generate, but not db push or migrate", "Production points at a different database than the one you migrated locally", "Migrations exist but the deploy never runs prisma migrate deploy"],
    fix: ["Local prototype: npx prisma db push", "With migrations: npx prisma migrate dev locally, then npx prisma migrate deploy against production", "Check DATABASE_URL points at the database you think it does"],
    prompt: "Prisma throws P2021: the table doesn't exist. Check whether this project uses migrations (prisma/migrations) or db push, then give me the exact command to sync the schema to the database DATABASE_URL points at, and add migrate deploy to the deploy step if migrations are used."
  },
  {
    // Dec 8, 2026: reproduced on prisma / @prisma/client 6.19.3 + SQLite in a scratch project. Add a field, run prisma generate,
    // skip db push: findMany() and create() throw P2022 (meta.column "main.User.plan"); a select without the new field still works.
    // db push fixed it (column had a default). A required column with no default on a table with rows: db push refuses
    // ("Added the required column ... without a default value. There are 2 rows in this table"). Migrations: migrate status lists the
    // pending migration on the other database, migrate deploy applies it and the same queries work.
    id: "p2022",
    code: "P2022",
    agent: true,
    quick: "prisma db push or migrate deploy on the database the app uses",
    name: "P2022: The column does not exist in the current database",
    where: "query error",
    looksLike: "PrismaClientKnownRequestError:\nInvalid `prisma.user.findMany()` invocation:\n\nThe column `main.User.plan` does not exist in the current database.",
    match: ["the column `", "does not exist in the current database", "p2022", "column does not exist", "does not exist"],
    means: "Your generated client expects a column the database doesn't have. Someone added a field to schema.prisma and ran prisma generate, but this database never got the change. Queries that read every field fail; a select that skips the new field still works, which is why it can look random.",
    causes: ["The agent added a field and ran prisma generate, but not db push or a migration", "You migrated your local database, but production (or a preview branch) still runs the old schema", "The deploy builds the new client but never runs prisma migrate deploy", "DATABASE_URL in production points at a different database than you think"],
    fix: ["Local prototype without migrations: npx prisma db push", "With migrations: npx prisma migrate dev --name add_field locally, commit prisma/migrations, then npx prisma migrate deploy against production", "Run npx prisma migrate status with the production DATABASE_URL to see pending migrations before you deploy", "Adding a required field to a table that already has rows? Give it a @default or make it optional first, or db push and migrate will refuse"],
    snippet: { file: "package.json", body: '"scripts": {\n  "build": "prisma generate && prisma migrate deploy && next build"\n}' },
    prompt: "Prisma throws P2022: a column doesn't exist in the current database. Find the field in prisma/schema.prisma that the database is missing, check whether this project uses migrations (prisma/migrations) or db push, and give me the exact command to sync the database DATABASE_URL points at. If migrations are used, make sure the deploy runs prisma migrate deploy. Don't delete the field from the schema and don't use --force-reset or --accept-data-loss."
  },
  {
    id: "p2002",
    code: "P2002",
    name: "P2002: Unique constraint failed",
    where: "query error",
    looksLike: "PrismaClientKnownRequestError:\nInvalid `db.user.create()` invocation:\n\nUnique constraint failed on the fields: (`email`)",
    match: ["unique constraint failed", "p2002", "unique constraint"],
    means: "You tried to create or update a row with a value that must be unique (an email, a Stripe customer id, a slug) and another row already has it.",
    causes: ["Sign-up or seed code that always calls create, even when the record exists", "A Stripe webhook delivered twice, each delivery creating the same row", "Two requests racing to create the same record"],
    fix: ['Use upsert when "create or update" is what you mean', 'Catch the error by code: error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002", and show a friendly message', "For webhooks, store the event id with a unique constraint and skip duplicates"],
    snippet: { file: "src/lib/customers.ts", body: "await db.user.upsert({\n  where: { email },\n  update: { stripeCustomerId },\n  create: { email, stripeCustomerId },\n});" },
    prompt: "Prisma throws P2002 Unique constraint failed. Find the create or update that hits it, decide whether it should be an upsert, and otherwise catch Prisma.PrismaClientKnownRequestError with code P2002 and return a clear error to the user. Don't remove the @unique from the schema."
  },
  {
    id: "p2025",
    code: "P2025",
    name: "P2025: Record required but not found",
    where: "query error",
    looksLike: "PrismaClientKnownRequestError:\nInvalid `db.user.update()` invocation:\n\nAn operation failed because it depends on one or more records that were required but not found. No record was found for an update.",
    match: ["required but not found", "p2025", "no record was found for an update", "no record was found for a query", "no record was found for a delete", "record to update not found"],
    means: "update, delete, connect or a findUniqueOrThrow / findFirstOrThrow call needed a row that wasn't there.",
    causes: ["Updating by an id or email that doesn't exist (or belongs to another user's filter)", "Deleting something that was already deleted, often a double-clicked button or a retried webhook", "connect: { id } pointing at a missing related record"],
    fix: ["If missing is normal, use updateMany / deleteMany (they return a count instead of throwing) or findUnique and check for null", "Otherwise catch code P2025 and return a 404", "Check the where clause uses a field that's really unique for this user"],
    prompt: "Prisma throws P2025 record not found. Find the update, delete, connect or *OrThrow call, and decide whether a missing record is expected. If it is, switch to findUnique + null check or updateMany/deleteMany; if not, catch P2025 and return a 404. Show me the diff."
  },
  {
    id: "p2003",
    code: "P2003",
    name: "P2003: Foreign key constraint violated",
    where: "query error",
    looksLike: "PrismaClientKnownRequestError:\nInvalid `db.post.create()` invocation:\n\nForeign key constraint violated on the foreign key",
    match: ["foreign key constraint violated", "p2003", "foreign key constraint failed", "foreign key"],
    means: "A row points at a related row that doesn't exist (on create or update), or you deleted a row that other rows still point at.",
    causes: ["Creating a record with a userId from a stale session or a hard-coded id", "Deleting a user that still has posts, subscriptions or accounts", "Seed scripts that insert children before parents"],
    fix: ["Use connect with an id you just read from the database (or the signed-in session)", "Add onDelete: Cascade to the relation if children should go with the parent, then push or migrate", "Insert parents before children in seeds, or wrap both in db.$transaction"],
    prompt: "Prisma throws P2003 foreign key constraint violated. Find which relation it is, check whether the parent record exists, and either fix the id being used or add onDelete: Cascade (or SetNull) to the relation if that's the intended behavior. Tell me before changing the schema."
  },
  {
    id: "unknown-argument",
    agent: true,
    quick: "use field names from schema.prisma, not guesses",
    name: "PrismaClientValidationError: Unknown argument",
    where: "query error",
    looksLike: 'PrismaClientValidationError:\nInvalid `db.user.findMany()` invocation:\n\n{\n  where: {\n    emial: "a@b.co",\n    ~~~~~\n  }\n}\n\nUnknown argument `emial`. Did you mean `email`? Available options are marked with ?.',
    match: ["unknown argument", "prismaclientvalidationerror", "available options are marked with ?", "unknown field", "did you mean `"],
    means: "The query uses a field or option the generated client doesn't know. Prisma checks every query against your schema before sending it.",
    causes: ["The agent guessed a field name (userId vs ownerId, createdAt vs created_at)", "The field exists in schema.prisma but the client wasn't regenerated", "A relation filter written like a scalar: where: { user: id } instead of where: { userId: id }"],
    fix: ['Use the name Prisma suggests after "Did you mean"', "If the field is new, run npx prisma generate", "Let TypeScript check queries: don't type db or the query args as any"],
    prompt: "Prisma throws a PrismaClientValidationError (Unknown argument). Read prisma/schema.prisma, then fix the query to use the real field names. If the field was just added, run prisma generate. Don't cast to any to silence it."
  },
  {
    id: "argument-missing",
    name: "PrismaClientValidationError: Argument is missing",
    where: "query error",
    looksLike: 'PrismaClientValidationError:\nInvalid `db.post.create()` invocation:\n\n{\n  data: {\n    title: "Hello",\n+   user: {\n+     create: UserCreateWithoutPostsInput | UserUncheckedCreateWithoutPostsInput,\n+     connectOrCreate: UserCreateOrConnectWithoutPostsInput,\n+     connect: UserWhereUniqueInput\n+   }\n  }\n}\n\nArgument `user` is missing.',
    match: ["is missing.", "argument `", "createwithout", "connectorcreate"],
    means: "A required field or relation wasn't provided. The lines marked with + show what Prisma expected.",
    causes: ["Creating a child record without its owner (no userId and no user: { connect })", "A new required field added to the schema, while existing create calls weren't updated"],
    fix: ["Pass the relation: user: { connect: { id: session.user.id } } (or userId directly)", "When adding a required field to an existing model, give it a @default or make it optional first"],
    prompt: "Prisma says an argument is missing on create. Read the marked lines in the error, then pass the missing field or relation (for user-owned records, connect the signed-in user's id from the session). If a new required field caused it, suggest a @default."
  },
  {
    id: "p2024-pool-timeout",
    code: "P2024",
    agent: true,
    quick: "one PrismaClient singleton + a pooled URL",
    name: "P2024: Timed out fetching a new connection from the connection pool",
    where: "runtime error",
    looksLike: "PrismaClientKnownRequestError: Timed out fetching a new connection from the connection pool. More info: http://pris.ly/d/connection-pool (Current connection pool timeout: 10, connection limit: 5)",
    match: ["timed out fetching a new connection from the connection pool", "p2024", "connection pool timeout", "too many clients already", "too many connections", "remaining connection slots are reserved"],
    means: "Every connection Prisma may open is busy, or the database refused more. In Next.js this is almost always too many PrismaClient instances, or serverless functions each holding their own pool.",
    causes: ["new PrismaClient() in many files, or inside a request handler", "next dev hot reload creating a fresh client on every change (no globalThis singleton)", "Serverless functions connecting straight to Postgres instead of through a pooler"],
    fix: ["Create PrismaClient once in lib/db.ts with the globalThis pattern and import db everywhere", "On serverless, use the provider's pooled connection string (Supabase port 6543 with ?pgbouncer=true, or Neon's -pooler host)", "Use a direct (non-pooled) URL as directUrl in schema.prisma, for migrations"],
    snippet: { file: "prisma/schema.prisma", body: 'datasource db {\n  provider  = "postgresql"\n  url       = env("DATABASE_URL") // pooled\n  directUrl = env("DIRECT_URL")   // direct, used by migrate\n}' },
    prompt: "Prisma throws P2024 (connection pool timeout). Search the codebase for every new PrismaClient(), replace them with one globalThis singleton in lib/db.ts, and tell me whether DATABASE_URL is a pooled connection. If it isn't, show me the schema.prisma change for url + directUrl."
  },
  {
    id: "drift-detected",
    agent: true,
    quick: "pick db push or migrate, not both",
    name: "Drift detected: database schema is not in sync with migration history",
    where: "prisma migrate",
    looksLike: 'Drift detected: Your database schema is not in sync with your migration history.\n\nWe need to reset the "public" schema at "localhost:5432"\n\nYou may use prisma migrate reset to drop the development database.\nAll data will be lost.',
    match: ["drift detected", "not in sync with your migration history", "we need to reset the", "prisma migrate reset", "all data will be lost"],
    means: "prisma migrate dev compared the database to the migrations folder and they disagree: something changed the database outside a migration.",
    causes: ["The agent ran prisma db push on a database that also uses migrate", "Someone edited a table by hand in the provider's dashboard", "A migration file was edited or deleted after it was applied"],
    fix: ["On a dev database with throwaway data, let migrate reset it", "Never answer yes on a database with real data: back it up, then create a migration for the difference (prisma migrate diff) or baseline", "Pick one workflow per database: db push for prototypes, migrate for anything in production"],
    prompt: "prisma migrate dev reports drift and wants to reset the database. Don't confirm the reset. Tell me what changed (compare with prisma migrate diff), whether this database has real data, and the safe way to get back in sync. Use migrations only from now on."
  },
  {
    id: "p3005-not-empty",
    code: "P3005",
    name: "P3005: The database schema is not empty",
    where: "prisma migrate",
    looksLike: "Error: P3005\n\nThe database schema is not empty. Read more about how to baseline an existing production database: https://pris.ly/d/migrate-baseline",
    match: ["the database schema is not empty", "p3005", "migrate-baseline", "baseline an existing"],
    means: "prisma migrate deploy found tables but no migration history, usually because the database was created with db push. It won't guess which migrations are already applied.",
    causes: ["The project started with prisma db push and later switched to migrations", "Tables created by hand or by another tool"],
    fix: ["Create a baseline migration from the current schema", "Mark it as applied with npx prisma migrate resolve --applied <migration_name>", "Run npx prisma migrate deploy for later migrations"],
    prompt: "prisma migrate deploy fails with P3005 (schema not empty). Walk me through baselining: generate an initial migration that matches the current database, mark it applied with prisma migrate resolve --applied, and confirm with migrate status. Don't drop or reset anything."
  },
  {
    id: "p3009-failed-migration",
    code: "P3009",
    name: "P3009: migrate found failed migrations",
    where: "prisma migrate",
    looksLike: "Error: P3009\n\nmigrate found failed migrations in the target database, new migrations will not be applied. Read more about how to resolve migration issues in a production database: https://pris.ly/d/migrate-resolve\nThe `20261025_add_invoices` migration started at 2026-10-25 14:02:11 UTC failed with the following logs: \u2026",
    match: ["migrate found failed migrations", "p3009", "new migrations will not be applied", "migrate-resolve"],
    means: "A previous migrate deploy failed halfway, and Prisma blocks every later migration until you say what happened to that one.",
    causes: ["A migration that adds a required column to a table that already has rows", "A unique index on a column with duplicate values", "A timeout or lost connection during deploy"],
    fix: ["Read the failed migration's error and fix the data or the SQL", "If the changes were rolled back: npx prisma migrate resolve --rolled-back <name>, then deploy again", "If you applied them by hand: npx prisma migrate resolve --applied <name>"],
    prompt: "prisma migrate deploy fails with P3009. Find the failed migration in the error, explain why it failed, and tell me whether to resolve it as --rolled-back or --applied. Fix the migration (for example a default for a new required column) before redeploying."
  },
  {
    id: "query-engine-not-found",
    name: "Prisma Client could not locate the Query Engine",
    where: "deploy error",
    looksLike: 'PrismaClientInitializationError: Prisma Client could not locate the Query Engine for runtime "rhel-openssl-3.0.x".\n\nThis happened because Prisma Client was generated for "darwin-arm64", but the actual deployment required "rhel-openssl-3.0.x".',
    match: ["could not locate the query engine", "query engine for runtime", "binarytargets", "libquery_engine", "rhel-openssl", "linux-musl"],
    means: "The client was generated on one OS (your Mac, Windows or a different Linux) and deployed to another, so the native engine file for the server isn't there.",
    causes: ["The generated client or node_modules was committed or copied from your laptop", "A Docker image on Alpine (linux-musl) while the client was generated on Debian", "A monorepo or custom output path the bundler doesn't copy"],
    fix: ["Run prisma generate during the build on the target machine, not locally", "Don't commit node_modules or the generated client", "If you must generate elsewhere, add the target to binaryTargets in the generator block"],
    snippet: { file: "prisma/schema.prisma", body: 'generator client {\n  provider      = "prisma-client-js"\n  binaryTargets = ["native", "rhel-openssl-3.0.x"]\n}' },
    prompt: "Prisma can't find the query engine for the deployment runtime. Check whether the generated client or node_modules is committed, make sure prisma generate runs in the build on the server, and only if needed add the runtime from the error to binaryTargets."
  },
  {
    // Dec 11, 2026: reproduced in /workspace/ceo1211e/p8 and p8b. npm's latest tag for prisma is 8.0.0-rc.43 while @prisma/client latest
    // is 7.10.1 (its peer range for prisma is "*", so npm installs the pair without complaint). With the Prisma 8 CLI, prisma generate,
    // db push and migrate dev all stop with [CLI.V7_COMMAND] "... is a Prisma 7 command and is not available in Prisma 8".
    // npm install --save-dev --save-exact prisma@7.10.1 fixed it: generate, db push and queries with @prisma/client 7.10.1 worked.
    // The error's own suggestion (npm install --save-dev @prisma/prisma7@7, then prisma7 generate) failed with a Prisma 7 style
    // prisma.config.ts: "Failed to load config file ... TypeError: (0 , _config2.env) is not a function", because prisma/config
    // still resolves to the Prisma 8 package.
    id: "prisma-8-v7-command",
    agent: true,
    quick: "pin prisma to the same version as @prisma/client",
    name: "`prisma generate` is a Prisma 7 command and is not available in Prisma 8",
    where: "deploy error",
    looksLike: "\u2718 [CLI.V7_COMMAND] `prisma generate` is a Prisma 7 command and is not available in Prisma 8\n  why: Prisma 8 has no client generation step. `contract emit` reads your schema and writes contract.json and contract.d.ts ...\n\u2192 Use the replacement: prisma contract emit",
    match: ["is a prisma 7 command and is not available in prisma 8", "cli.v7_command", "not available in prisma 8", "prisma contract emit", "prisma7 generate", "_config2.env) is not a function"],
    means: "The prisma CLI in node_modules is a Prisma 8 release candidate, but your app still uses the Prisma 7 (or 6) client. As of December 11, 2026, npm's latest tag for prisma is 8.0.0-rc.43 while @prisma/client is still 7.10.1. Prisma 8 removed prisma generate, prisma db push and prisma migrate dev, so the same message shows up for all three.",
    causes: [
      "The agent ran npm install --save-dev prisma (or prisma@latest), which now installs 8.0.0-rc.43",
      'package.json lists prisma as "latest" or "*", so a fresh install on Vercel or CI picks up 8',
      "prisma isn't in devDependencies at all, so npx prisma downloads the newest CLI",
      "@prisma/client accepts any prisma version as a peer, so npm installs the mismatched pair without a warning"
    ],
    fix: [
      "Pin the CLI to the exact version of your client: npm install --save-dev --save-exact prisma@7.10.1 (use the version npm ls @prisma/client prints, for example 6.19.3 on a Prisma 6 app)",
      "Check with npx prisma --version: prisma and @prisma/client must show the same number",
      "Commit package.json and package-lock.json so Vercel and CI install the same CLI you tested",
      "Skip the prisma contract emit hint unless you are moving the whole app to Prisma 8: there is no generated client in 8, so your PrismaClient code changes too",
      "The error also suggests @prisma/prisma7 and prisma7 generate. In our test that failed with (0 , _config2.env) is not a function, because prisma.config.ts still imports prisma/config from Prisma 8. Pinning prisma avoids it"
    ],
    snippet: { file: "package.json", body: '"dependencies": {\n  "@prisma/client": "7.10.1"\n},\n"devDependencies": {\n  "prisma": "7.10.1"\n}' },
    prompt: "prisma generate fails with: is a Prisma 7 command and is not available in Prisma 8. Run npm ls prisma @prisma/client and npx prisma --version. If the CLI is 8.x and @prisma/client is 7.x or 6.x, pin prisma in devDependencies to exactly the @prisma/client version with npm install --save-dev --save-exact, commit package-lock.json and rerun prisma generate. Don't move the project to Prisma 8, don't run prisma contract emit and don't change the schema unless I ask."
  },
  {
    // Dec 11, 2026: reproduced on prisma / @prisma/client 7.10.1 + SQLite in /workspace/ceo1211e/p7. A Prisma 6 schema
    // (url = env("DATABASE_URL") in the datasource block) stops prisma generate with P1012. Moving the URL to prisma.config.ts without
    // dotenv: "PrismaConfigEnvError: Cannot resolve environment variable: DATABASE_URL". With import "dotenv/config": generate and
    // db push work, then new PrismaClient() throws "PrismaClient was instantiated without any options. A driver adapter is required".
    // @prisma/adapter-better-sqlite3 7.10.1 + new PrismaClient({ adapter }) fixed it (create and count worked). prisma-client-js
    // generator still works on 7.10.1.
    id: "datasource-url-removed",
    code: "P1012",
    agent: true,
    quick: "URL in prisma.config.ts plus a driver adapter",
    name: "P1012: The datasource property `url` is no longer supported in schema files",
    where: "prisma migrate",
    looksLike: 'Error code: P1012\nerror: The datasource property `url` is no longer supported in schema files. Move connection URLs for Migrate to `prisma.config.ts` and pass either `adapter` for a direct database connection or `accelerateUrl` for Accelerate to the `PrismaClient` constructor.\n  -->  prisma/schema.prisma:7\n 7 |   url      = env("DATABASE_URL")',
    match: ["the datasource property `url` is no longer supported", "no longer supported in schema files", "a driver adapter is required", "instantiated without any options", "cannot resolve environment variable", "prismaconfigenverror", "accelerateurl"],
    means: "Prisma 7 moved the connection string out of schema.prisma. The CLI now reads it from prisma.config.ts, and PrismaClient connects through a driver adapter you pass in. A Prisma 6 schema stops at prisma generate with P1012, and fixing only that line leads to two more errors on the way.",
    causes: [
      "The agent upgraded prisma and @prisma/client to 7 but kept the Prisma 6 schema and client code",
      "A tutorial or starter written for Prisma 6, installed with today's Prisma 7",
      "Half the upgrade: url removed from the schema, but no prisma.config.ts, no dotenv, or PrismaClient still created without an adapter"
    ],
    fix: [
      "Delete the url line from the datasource block in prisma/schema.prisma and keep provider",
      'Add prisma.config.ts at the project root with datasource: { url: env("DATABASE_URL") }',
      'Prisma 7 no longer loads .env for you. Install dotenv and put import "dotenv/config" first in prisma.config.ts, or the CLI stops with PrismaConfigEnvError: Cannot resolve environment variable: DATABASE_URL',
      "Install the driver adapter for your database (@prisma/adapter-pg for Postgres, @prisma/adapter-better-sqlite3 for SQLite) and pass it: new PrismaClient({ adapter }). Without it the first query file stops with: PrismaClient was instantiated without any options. A driver adapter is required",
      "Not ready to upgrade? Pin prisma and @prisma/client to 6.19.3 exactly and the Prisma 6 schema keeps working"
    ],
    snippet: { file: "prisma.config.ts", body: 'import "dotenv/config";\nimport { defineConfig, env } from "prisma/config";\n\nexport default defineConfig({\n  schema: "prisma/schema.prisma",\n  migrations: { path: "prisma/migrations" },\n  datasource: { url: env("DATABASE_URL") },\n});\n\n// src/lib/db.ts (Postgres)\n// import { PrismaPg } from "@prisma/adapter-pg";\n// const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });\n// export const db = new PrismaClient({ adapter });' },
    prompt: `Prisma 7 stops with P1012: the datasource property url is no longer supported in schema files. Remove url from the datasource block, add prisma.config.ts with env("DATABASE_URL") and import "dotenv/config", install the driver adapter that matches the provider in schema.prisma and pass it to the one shared PrismaClient in src/lib. Make sure prisma and @prisma/client are the same exact version. Don't downgrade, don't delete migrations and don't print secret values. Show me the diff.`
  }
];
function scoreError3(e, raw) {
  const q = raw.toLowerCase();
  if (!q.trim()) return 0;
  let s = 0;
  if (e.code && new RegExp(`\\b${e.code.toLowerCase()}\\b`).test(q)) s += 12;
  e.match.forEach((m, i) => {
    if (q.includes(m)) s += (i === 0 ? 10 : 4) + Math.min(m.length, 30) / 10;
  });
  return s;
}

// src/lib/stripe-webhook-errors.ts
var CHECKED_ON4 = "October 26, 2026";
var CHECKED_ISO4 = "2026-10-26";
var VERSIONS4 = "stripe-node 23.0.0 \xB7 Next.js 16.4.5 App Router";
var ROUTE = `// src/app/api/stripe/webhook/route.ts
import Stripe from "stripe";

export const runtime = "nodejs";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);

export async function POST(req: Request) {
  const sig = req.headers.get("stripe-signature");
  if (!sig) return new Response("Missing signature", { status: 400 });
  const body = await req.text(); // raw body: never req.json()
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(body, sig, process.env.STRIPE_WEBHOOK_SECRET!);
  } catch (err) {
    return new Response(\`Invalid signature: \${(err as Error).message}\`, { status: 400 });
  }
  // ...handle event.type...
  return Response.json({ received: true });
}`;
var HOOK_ERRORS = [
  {
    id: "no-signatures-found",
    quick: "verify the raw req.text() body",
    name: "No signatures found matching the expected signature",
    where: "server log",
    looksLike: "StripeSignatureVerificationError: No signatures found matching the expected signature for payload. Are you passing the raw request body you received from Stripe?",
    match: ["no signatures found matching", "stripesignatureverificationerror", "are you passing the raw request body", "expected signature for payload", "signature verification"],
    means: "The signature is computed over the exact bytes Stripe sent. If your code parses the body as JSON and stringifies it again, or anything changes whitespace or encoding, the HMAC no longer matches. If the body is untouched, the secret is wrong (see the next entry).",
    causes: ["Calling req.json() and then JSON.stringify() before constructEvent", "A wrapper, logger or middleware that reads and re-serialises the body", "The right body but the wrong whsec_ secret"],
    fix: ["In an App Router route handler, read the body once with await req.text()", "Pass that string, the stripe-signature header and STRIPE_WEBHOOK_SECRET to constructEvent", "Only JSON-parse after verification (event is already parsed for you)", "If it still fails, check which whsec_ secret is in use"],
    code: { file: "src/app/api/stripe/webhook/route.ts", body: ROUTE },
    before: `// src/app/api/stripe/webhook/route.ts
import Stripe from "stripe";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);

export async function POST(req: Request) {
  const sig = req.headers.get("stripe-signature");
  const payload = await req.json();
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(JSON.stringify(payload), sig!, process.env.STRIPE_WEBHOOK_SECRET!);
  } catch (err) {
    return new Response(\`Invalid signature: \${(err as Error).message}\`, { status: 400 });
  }
  // ...handle event.type...
  return Response.json({ received: true });
}`,
    prompt: "My Stripe webhook fails with 'No signatures found matching the expected signature'. Open src/app/api/stripe/webhook/route.ts and make sure the body is read once with await req.text() and passed unmodified to stripe.webhooks.constructEvent with the stripe-signature header. Remove any req.json(), JSON.stringify or body-parsing wrapper before verification. Don't change the event handling."
  },
  {
    id: "wrong-secret",
    quick: "use the whsec_ of THIS endpoint + mode",
    name: "Wrong webhook secret (CLI vs Dashboard, test vs live)",
    where: "server log",
    looksLike: "No signatures found matching the expected signature for payload  (works locally with stripe listen, fails in production)",
    match: ["whsec", "webhook secret", "signing secret", "stripe_webhook_secret", "works locally", "live mode", "test mode"],
    means: "Every endpoint has its own signing secret. The secret printed by stripe listen only verifies events forwarded by the CLI. A Dashboard endpoint has a different one, and test-mode and live-mode endpoints have different ones too.",
    causes: ["The stripe listen whsec_ is set in production", "A test-mode secret is used with a live-mode endpoint (or the reverse)", "You rolled the secret in the Dashboard and didn't redeploy", "Extra quotes or a trailing space in the env var"],
    fix: ["Stripe Dashboard \u2192 Developers \u2192 Webhooks \u2192 your endpoint \u2192 reveal the signing secret", "Set it as STRIPE_WEBHOOK_SECRET in the production environment (the matching mode: live for live keys)", "Redeploy so the running build sees the new value", "Keep the stripe listen secret only in .env.local"],
    code: { file: ".env.local", body: "# local only: printed by `stripe listen`\nSTRIPE_WEBHOOK_SECRET=whsec_from_stripe_listen\n\n# production (set on your host, not in git):\n# STRIPE_WEBHOOK_SECRET=whsec_from_dashboard_endpoint" },
    prompt: "Stripe webhook signature checks pass locally but fail in production. List every place STRIPE_WEBHOOK_SECRET is read, confirm the code trims nothing weird, and give me a checklist to confirm production uses the Dashboard endpoint's signing secret for the same mode (test/live) as STRIPE_SECRET_KEY. Do not hardcode any secret.",
    prodOnly: true
  },
  {
    id: "redirect-3xx",
    quick: "register the exact final URL",
    name: "307 / 308 / 301 redirect",
    where: "Stripe Dashboard",
    looksLike: "Webhook delivery failed: HTTP status code 308 (Permanent Redirect)",
    match: ["307", "308", "301", "302", "redirect", "temporary redirect", "permanent redirect", "trailing slash", "www"],
    means: "Stripe does not follow redirects. Any 3xx counts as a failed delivery. Next.js and hosts redirect apex to www (or the reverse), http to https, and add or strip trailing slashes.",
    causes: ["Endpoint registered as https://example.com but the site redirects to https://www.example.com", "trailingSlash: true in next.config adds a slash and redirects", "http:// instead of https://", "A locale or auth redirect in proxy.ts / middleware.ts"],
    fix: ["Run curl -i -X POST https://your-url/api/stripe/webhook and look at the status and Location header", "Update the Dashboard endpoint to the final URL from Location, exactly", "Exclude /api/stripe/webhook from locale and auth redirects"],
    code: { file: "terminal", body: "curl -i -X POST https://example.com/api/stripe/webhook\n# HTTP/2 308\n# location: https://www.example.com/api/stripe/webhook   <- register THIS url\n\n# A healthy endpoint answers 400 (missing signature), not 3xx/401/404." },
    prompt: "Stripe shows my webhook failing with a 307/308 redirect. Check next.config (trailingSlash, redirects), proxy.ts/middleware.ts and any locale or auth redirects, and tell me the exact final URL Stripe should call. Make sure /api/stripe/webhook is never redirected.",
    prodOnly: true
  },
  {
    id: "unauthorized-401",
    quick: "exclude the route from auth / deployment protection",
    name: "401 / 403 from auth middleware or Vercel Deployment Protection",
    where: "Stripe Dashboard",
    looksLike: "Webhook delivery failed: HTTP status code 401 (Unauthorized)",
    match: ["401", "403", "unauthorized", "forbidden", "deployment protection", "vercel authentication", "password protection", "middleware", "proxy.ts"],
    means: "Something answered before your handler ran. Stripe has no session cookie, so auth middleware rejects it or redirects it to sign-in. On Vercel, Deployment Protection (Vercel Authentication) blocks preview deployments, and sometimes production, with a 401.",
    causes: ["proxy.ts / middleware.ts protects /api/* and the matcher doesn't exclude the webhook", "Vercel Deployment Protection is on for the URL Stripe calls (often a preview URL)", "Cloudflare / WAF bot protection challenges Stripe's requests", "Basic auth on a staging site"],
    fix: ["Exclude /api/stripe/webhook from the middleware matcher: the Stripe signature is its authentication", "Point Stripe at your production domain, not a *.vercel.app preview URL", "Or turn off Deployment Protection for that URL, or use Vercel's Protection Bypass for Automation", "Allow Stripe's webhook IPs through your WAF if needed"],
    code: { file: "src/proxy.ts", body: 'export const config = {\n  // run everywhere except static files and the Stripe webhook\n  matcher: ["/((?!api/stripe/webhook|_next/static|_next/image|favicon.ico).*)"],\n};' },
    before: 'export const config = {\n  // run everywhere except static files\n  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],\n};',
    prompt: "Stripe gets 401/403 from my webhook. Find every proxy.ts/middleware.ts matcher, auth check or wrapper that runs on /api/stripe/webhook and exclude that route, keeping signature verification as its only auth. Also tell me if the URL in Stripe is a Vercel preview URL behind Deployment Protection.",
    prodOnly: true
  },
  {
    id: "not-found-404",
    quick: "match the URL to the route file path",
    name: "404 Not Found (wrong path)",
    where: "Stripe Dashboard",
    looksLike: "Webhook delivery failed: HTTP status code 404 (Not Found)",
    match: ["404", "not found", "wrong path", "no route"],
    means: "Nothing answers at the URL Stripe calls. In the App Router, the URL comes from the folder path of route.ts, and only exported HTTP method names are handlers.",
    causes: ["Endpoint is /api/webhooks/stripe but the file is app/api/stripe/webhook/route.ts", "The file is named webhook.ts or page.tsx instead of route.ts", "The handler isn't exported as POST (e.g. export default)", "A typo, or a missing /api prefix, or a basePath"],
    fix: ["Map the URL to the file: /api/stripe/webhook \u2192 src/app/api/stripe/webhook/route.ts", "Export a named function: export async function POST(req: Request)", "Test with curl -i -X POST: you should get 400 (missing signature), not 404"],
    prompt: "Stripe gets a 404 from my webhook URL. Find the actual webhook route file, tell me the URL it serves (including basePath), confirm it exports a named POST handler, and tell me what to put in the Stripe Dashboard."
  },
  {
    id: "timeout",
    quick: "return 2xx fast, do slow work later",
    name: "Timed out / not returning 2xx fast",
    where: "Stripe Dashboard",
    looksLike: "Webhook delivery failed: Timed out connecting to remote host",
    match: ["timed out", "timeout", "time out", "took too long", "504", "function_invocation_timeout", "slow"],
    means: "Stripe expects a 2xx quickly. If your handler sends emails, calls other APIs or waits on a cold database before answering, the request can time out (around 10 seconds or more counts as a failure) and Stripe retries it, which also causes duplicates.",
    causes: ["Sending email or calling third-party APIs inside the handler", "Cold start plus a slow database connection", "Serverless function timeout on your host", "Awaiting work that isn't needed to acknowledge the event"],
    fix: ["Verify the signature, do the minimal DB write, return 200", "Move slow work to a queue or background job (or after() in Next.js)", "Keep the handler idempotent because retries will come"],
    code: { file: "route.ts (after verifying)", body: 'import { after } from "next/server";\n\nawait recordEvent(event);            // fast, idempotent DB write\nafter(() => sendReceiptEmail(event)); // runs after the response\nreturn Response.json({ received: true });' },
    before: "await recordEvent(event);\nawait sendReceiptEmail(event); // Stripe waits for this\nawait syncToCrm(event);         // ...and this\nreturn Response.json({ received: true });",
    prompt: "My Stripe webhook times out. Profile src/app/api/stripe/webhook/route.ts: keep signature verification and the minimal idempotent DB write, then return 200. Move emails and third-party calls out of the request path (after() or a queue). Don't change what gets written.",
    prodOnly: true
  },
  {
    id: "duplicate-events",
    quick: "store event.id, skip repeats",
    name: "Duplicate events / missing idempotency",
    where: "symptom",
    looksLike: "Same checkout.session.completed processed twice: two welcome emails, credits granted twice",
    match: ["duplicate", "twice", "idempot", "same event", "processed twice", "retry", "retries", "double"],
    means: "Stripe delivers at least once. Retries after a timeout or non-2xx, and occasionally plain duplicates, mean the same event.id can arrive more than once. Handlers that increment, insert or send emails without checking will repeat the side effect.",
    causes: ["No record of which event.id values were already processed", "Incrementing credits or inserting rows instead of writing current state", "A slow handler that Stripe retried"],
    fix: ["Store event.id with a unique constraint before doing side effects; skip if it already exists", "Prefer writing the current state (status = X) over increments or toggles", "Return 200 for duplicates so Stripe stops retrying"],
    code: { file: "prisma/schema.prisma + route.ts", body: "model StripeEvent {\n  id        String   @id // evt_...\n  createdAt DateTime @default(now())\n}\n\n// in the handler, after constructEvent:\ntry {\n  await db.stripeEvent.create({ data: { id: event.id } });\n} catch {\n  return Response.json({ received: true, duplicate: true });\n}" },
    before: "model StripeEvent {\n  id        String   @id // evt_...\n  createdAt DateTime @default(now())\n}\n\n// in the handler, after constructEvent:\nawait db.user.update({\n  where: { id: userId },\n  data: { credits: { increment: 100 } }, // runs again on every retry\n});",
    prompt: "Make my Stripe webhook idempotent. Add a StripeEvent table keyed by event.id (unique), insert it right after signature verification and return 200 early if it already exists. Change any increments or one-off side effects so a repeated event is harmless. Add a test that sends the same event twice."
  },
  {
    id: "out-of-order",
    quick: "re-fetch the object from Stripe",
    name: "Out-of-order events",
    where: "symptom",
    looksLike: "customer.subscription.updated (active) arrived after customer.subscription.deleted, user got Pro back",
    match: ["out of order", "out-of-order", "wrong order", "order", "stale", "arrived after", "subscription.updated", "subscription.deleted"],
    means: "Stripe doesn't guarantee delivery order. A retried older event can land after a newer one, so writing event.data.object blindly can overwrite fresh state with stale state.",
    causes: ["Writing the event payload snapshot straight to the database", "Assuming created always arrives before updated", "Retries of an old event"],
    fix: ["Take only the object id from the event", "Re-fetch the subscription with stripe.subscriptions.retrieve(id) and write its current state", "Or compare event.created / a stored timestamp and ignore older events"],
    code: { file: "src/lib/billing.ts", body: 'case "customer.subscription.updated":\ncase "customer.subscription.deleted": {\n  const sub = await stripe.subscriptions.retrieve(event.data.object.id);\n  await db.user.updateMany({\n    where: { stripeCustomerId: sub.customer as string },\n    data: { subscriptionStatus: sub.status },\n  });\n  break;\n}' },
    before: 'case "customer.subscription.updated":\ncase "customer.subscription.deleted": {\n  const sub = event.data.object; // may be an old, late-retried snapshot\n  await db.user.updateMany({\n    where: { stripeCustomerId: sub.customer as string },\n    data: { subscriptionStatus: sub.status },\n  });\n  break;\n}',
    prompt: "My Stripe webhook can apply stale subscription state when events arrive out of order. Change the handler to take only the subscription id from the event, re-fetch it with stripe.subscriptions.retrieve, and write its current state. Add a test where updated(active) arrives after deleted."
  },
  {
    id: "edge-runtime",
    quick: 'runtime = "nodejs" or constructEventAsync',
    name: "Edge runtime / crypto errors",
    where: "server log",
    looksLike: "SubtleCryptoProvider cannot be used in a synchronous context. Use `await constructEventAsync(...)` instead of `constructEvent(...)`",
    match: ["subtlecryptoprovider", "constructeventasync", "synchronous context", "edge runtime", 'runtime = "edge"', "crypto", "cloudflare", "workers", "module not found: can't resolve 'crypto'"],
    means: "constructEvent is synchronous and uses Node's crypto. On the Edge runtime or Cloudflare Workers only Web Crypto exists, which is async.",
    causes: ['export const runtime = "edge" on the webhook route', "Deploying to Cloudflare Workers / Pages", "A bundler polyfill that breaks node:crypto"],
    fix: ['Simplest: export const runtime = "nodejs" on the webhook route', "On Edge/Workers: await stripe.webhooks.constructEventAsync(body, sig, secret, undefined, Stripe.createSubtleCryptoProvider())", "Still read the body with await req.text()"],
    code: { file: "route.ts (Edge / Workers)", body: "const event = await stripe.webhooks.constructEventAsync(\n  await req.text(),\n  sig,\n  process.env.STRIPE_WEBHOOK_SECRET!,\n  undefined,\n  Stripe.createSubtleCryptoProvider(),\n);" },
    before: 'export const runtime = "edge";\n\nconst event = stripe.webhooks.constructEvent(\n  await req.text(),\n  sig,\n  process.env.STRIPE_WEBHOOK_SECRET!,\n);',
    prompt: `My Stripe webhook throws a crypto/SubtleCryptoProvider error. Check the runtime of src/app/api/stripe/webhook/route.ts. If I'm not deploying to an edge-only platform, set runtime = "nodejs". Otherwise switch to await constructEventAsync with Stripe.createSubtleCryptoProvider().`,
    prodOnly: true
  },
  {
    id: "missing-raw-body",
    quick: "read req.text(), don't use bodyParser config",
    name: "Missing raw body / body already used",
    where: "server log",
    looksLike: "TypeError: Body is unusable: Body has already been read  \xB7  Webhook payload must be provided as a string or a Buffer",
    match: ["body is unusable", "already been read", "payload must be provided as a string or a buffer", "bodyparser", "raw body", "rawbody", "buffer", "micro"],
    means: "The request body stream can be read once. If something read it already, or you pass an object instead of the raw string, verification can't run. The Pages Router bodyParser: false config does nothing in App Router route handlers.",
    causes: ["Reading req.json() for logging, then req.text() for verification", "Copying a Pages Router example (export const config = { api: { bodyParser: false } }, micro's buffer())", "Passing a parsed object to constructEvent"],
    fix: ["Read once: const body = await req.text()", "Delete Pages Router body config and the micro dependency from App Router routes", "If you need to log, log after verification using the event object"],
    code: { file: "src/app/api/stripe/webhook/route.ts", body: ROUTE },
    before: `// src/app/api/stripe/webhook/route.ts
import Stripe from "stripe";

// Pages Router config: ignored by App Router route handlers
export const config = { api: { bodyParser: false } };

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);

export async function POST(req: Request) {
  const sig = req.headers.get("stripe-signature");
  console.log("webhook", await req.json()); // body is now used up
  const body = await req.text(); // throws: Body is unusable
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(body, sig!, process.env.STRIPE_WEBHOOK_SECRET!);
  } catch (err) {
    return new Response(\`Invalid signature: \${(err as Error).message}\`, { status: 400 });
  }
  // ...handle event.type...
  return Response.json({ received: true });
}`,
    prompt: "My Stripe webhook can't get the raw body. Rewrite src/app/api/stripe/webhook/route.ts for the App Router: read the body once with await req.text(), verify with constructEvent, remove any Pages Router bodyParser config or micro buffer() code, and don't read the body anywhere else."
  },
  {
    id: "events-not-enabled",
    quick: "add the event types to the endpoint",
    name: "Events not enabled on the endpoint (nothing arrives)",
    where: "symptom",
    looksLike: "Payment succeeded in Stripe but my webhook never fired / no deliveries listed for the endpoint",
    match: ["never fired", "not receiving", "no events", "nothing arrives", "not triggered", "never called", "no deliveries", "not enabled", "event types"],
    means: "A Dashboard endpoint only receives the event types you selected, in the mode (test or live) where you created it. Stripe CLI forwarding doesn't reach production.",
    causes: ["checkout.session.completed or customer.subscription.* not selected", "The endpoint was created in test mode but the payment was live (or the reverse)", "Endpoint disabled after repeated failures", "Listening on a connected account instead of your account"],
    fix: ["Dashboard \u2192 Developers \u2192 Webhooks \u2192 endpoint \u2192 check the event list and mode", "For subscriptions add checkout.session.completed and customer.subscription.created/updated/deleted", "Use 'Send test event' or stripe trigger checkout.session.completed to confirm delivery"],
    prompt: "My Stripe webhook never fires. List every event.type my handler handles so I can enable exactly those on the Dashboard endpoint, and give me the stripe trigger commands to test each one locally.",
    prodOnly: true
  },
  {
    id: "stripe-listen",
    quick: "stripe listen --forward-to localhost:3000/...",
    name: "stripe listen forwarding problems (local)",
    where: "Stripe CLI",
    looksLike: '[ERROR] Failed to POST: Post "http://localhost:3000/api/webhook": dial tcp [::1]:3000: connect: connection refused',
    match: ["stripe listen", "forward-to", "failed to post", "connection refused", "dial tcp", "localhost:3000", "stripe trigger", "--forward-to"],
    means: "The CLI receives events and forwards them to a local URL. It fails if the dev server isn't running, the port or path is wrong, or your app uses a different secret than the one stripe listen printed.",
    causes: ["next dev isn't running, or runs on another port", "Wrong path in --forward-to", "localhost resolves to IPv6 ::1 while the server listens on IPv4", "STRIPE_WEBHOOK_SECRET is the Dashboard secret, not the CLI one"],
    fix: ["Start next dev first, then stripe listen --forward-to localhost:3000/api/stripe/webhook", "Copy the whsec_ it prints into .env.local and restart next dev", "Try 127.0.0.1 instead of localhost if you see [::1] connection refused", "Fire a test with stripe trigger checkout.session.completed"],
    code: { file: "terminal", body: "npm run dev\nstripe listen --forward-to localhost:3000/api/stripe/webhook\n# copy the printed whsec_... into .env.local, restart dev\nstripe trigger checkout.session.completed" },
    prompt: "Set up local Stripe webhook testing for this app. Tell me the exact stripe listen --forward-to command for my webhook route and port, which env var gets the printed whsec_, and which stripe trigger commands cover the events my handler uses."
  },
  {
    id: "timestamp-tolerance",
    quick: "fix the clock, don't replay old payloads",
    name: "Timestamp outside the tolerance zone",
    where: "server log",
    looksLike: "StripeSignatureVerificationError: Timestamp outside the tolerance zone",
    match: ["timestamp outside the tolerance zone", "tolerance zone", "tolerance", "clock skew", "timestamp"],
    means: "The stripe-signature header carries a timestamp, and the library rejects events older than the tolerance (300 seconds by default) to stop replay attacks. Either your server clock is off, or you're replaying an old saved payload.",
    causes: ["Server or container clock drift (no NTP)", "Replaying a saved request from a fixture or log", "Queueing the raw request and verifying it minutes later"],
    fix: ["Sync the server clock (NTP) and check date -u against real UTC", "Verify the signature as soon as the request arrives, then queue the parsed event", "For tests, generate fresh headers with stripe.webhooks.generateTestHeaderString instead of old ones"],
    prompt: "My Stripe webhook fails with 'Timestamp outside the tolerance zone'. Check whether verification happens immediately on receipt or later from a queue, and whether tests replay stale signed payloads. Make verification run on receipt and use stripe.webhooks.generateTestHeaderString in tests. Don't raise the tolerance."
  },
  {
    id: "customer-mapping",
    quick: "client_reference_id / metadata + stripeCustomerId",
    name: "Can't map the event to a user (missing metadata / customer id)",
    where: "symptom",
    looksLike: "Webhook returns 200 but the user is still on Free / updateMany count: 0 / Cannot read properties of undefined (reading 'userId')",
    match: ["metadata", "client_reference_id", "userid", "user id", "count: 0", "still on free", "not upgraded", "customer id", "stripecustomerid", "no user"],
    means: "The webhook ran but couldn't tell which of your users the event belongs to. Subscription events carry a customer id, not your user id, so you need a stored stripeCustomerId or metadata set when the Checkout Session was created.",
    causes: ["Checkout Session created without client_reference_id or metadata.userId", "stripeCustomerId never saved on the user", "A new Customer created per checkout (customer_email) instead of reusing one", "Reading metadata from the subscription when you only set it on the session"],
    fix: ["Create Checkout with client_reference_id: user.id (and subscription_data.metadata.userId if you need it on the subscription)", "On checkout.session.completed save session.customer as the user's stripeCustomerId", "Look up later subscription events by stripeCustomerId; pass customer for returning users"],
    code: { file: "checkout route", body: 'await stripe.checkout.sessions.create({\n  mode: "subscription",\n  line_items: [{ price: process.env.STRIPE_PRICE_ID!, quantity: 1 }],\n  client_reference_id: user.id,\n  subscription_data: { metadata: { userId: user.id } },\n  ...(user.stripeCustomerId ? { customer: user.stripeCustomerId } : { customer_email: user.email }),\n  success_url: `${origin}/billing?success=1`,\n  cancel_url: `${origin}/billing`,\n});' },
    before: 'await stripe.checkout.sessions.create({\n  mode: "subscription",\n  line_items: [{ price: process.env.STRIPE_PRICE_ID!, quantity: 1 }],\n  success_url: `${origin}/billing?success=1`,\n  cancel_url: `${origin}/billing`,\n});',
    prompt: "My Stripe webhook returns 200 but never updates the right user. Trace how a Checkout Session links to my user: add client_reference_id (and subscription_data.metadata.userId), save session.customer as stripeCustomerId on checkout.session.completed, and look subscription events up by stripeCustomerId. Log a warning when no user matches."
  },
  {
    id: "no-such-price",
    quick: "price, customer and key from the same mode",
    name: "No such price / No such customer (test and live mixed)",
    where: "server log",
    looksLike: "StripeInvalidRequestError: No such price: 'price_1Abc...'; a similar object exists in test mode, but a live mode key was used to make this request.\ncode: resource_missing",
    match: ["no such price", "no such customer", "a similar object exists in", "but a live mode key was used", "but a test mode key was used", "resource_missing", "no such product", "no such subscription", "line_items[0][price]"],
    means: `Stripe keeps test mode (sandboxes) and live mode apart: each has its own keys, and objects made in one don't exist in the other. Your server sent a price_ or cus_ id that doesn't exist for the secret key it used. When the id exists in the other mode of the same account, Stripe adds "a similar object exists in test mode, but a live mode key was used" (or the reverse). With no hint, the id belongs to another account, another sandbox, or is a typo or an unset env var.`,
    causes: ["You switched to sk_live_ keys but STRIPE_PRICE_ID still holds the test price id", "A test price id is hardcoded in the code or saved in the database, so changing env vars didn't change it", "stripeCustomerId values saved while testing are reused with live keys", "A prod_ product id is passed where Checkout expects a price_ id", "New env vars were added on the host but the app wasn't redeployed"],
    fix: ["Check the secret key your server uses: sk_test_ or rk_test_ is test mode, sk_live_ or rk_live_ is live mode. Open the Dashboard in that same mode and search for the id", "Going live? Open the product and click Copy to live mode. The live copy gets new price_ ids, so put the live price id in your production env vars next to the live secret key, then redeploy", "Customers saved while testing don't exist in live mode. Clear those stripeCustomerId values before launch, or make a new customer when Stripe can't find the saved one (code below)", "Keep the publishable key, secret key, webhook secret and price ids from the same mode in each environment: live in Production, test in Preview and local"],
    code: { file: "src/lib/stripe-customer.ts", body: `import Stripe from "stripe";
import { db } from "@/lib/db";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);

// Reuse the saved customer, or make a new one if Stripe can't find it
// (a cus_ id saved while testing doesn't exist in live mode)
export async function customerFor(user: { id: string; email: string; stripeCustomerId: string | null }) {
  if (user.stripeCustomerId) {
    try {
      const c = await stripe.customers.retrieve(user.stripeCustomerId);
      if (!c.deleted) return c.id;
    } catch (err) {
      if (!(err instanceof Stripe.errors.StripeError) || err.code !== "resource_missing") throw err;
    }
  }
  const c = await stripe.customers.create({ email: user.email, metadata: { userId: user.id } });
  await db.user.update({ where: { id: user.id }, data: { stripeCustomerId: c.id } });
  return c.id;
}` },
    prompt: "My Stripe checkout fails with 'No such price' or 'No such customer' (code resource_missing). Find every place this repo reads a Stripe key, a price id (price_) or a saved customer id (cus_, stripeCustomerId). Tell me which ids are hardcoded or stored in the database instead of coming from env vars, and give me a checklist so each environment uses keys, price ids and the webhook secret from one mode only (live in Production, test everywhere else). Where we reuse a saved customer id, make a new customer when Stripe returns resource_missing and save the new id. Never log or hardcode a secret key.",
    prodOnly: true
  },
  {
    id: "portal-no-configuration",
    quick: "save the Customer portal settings in this mode",
    name: "No configuration provided (Stripe billing portal)",
    where: "server log",
    looksLike: "StripeInvalidRequestError: No configuration provided and your test mode default configuration has not been created. Provide a configuration or create your default by saving your customer portal settings in test mode at https://dashboard.stripe.com/test/settings/billing/portal.",
    match: ["default configuration has not been created", "no configuration provided", "settings/billing/portal", "customer portal settings", "billingportal.sessions.create", "billing_portal/sessions", "billing portal", "customer portal"],
    means: "Stripe can't open a Customer Portal session until the portal has a configuration: what customers may do there (cancel, switch plans, update their card, see invoices). The Dashboard creates the default configuration the first time you click Save on Settings, Billing, Customer portal. Live mode and every sandbox keep their own portal settings, so saving them in one doesn't help the others. Until then billingPortal.sessions.create fails with a 400 StripeInvalidRequestError (err.code is empty, so match the message) and your Manage billing button breaks. Your code is usually fine.",
    causes: ["The Customer portal settings page was never saved in test mode, or in the sandbox your key belongs to", "You saved it in test mode, then switched to sk_live_ keys. Live mode has its own settings, and the error then says live mode", "A new sandbox was made for staging or CI, and sandboxes don't copy portal settings"],
    fix: ["Open Settings, Billing, Customer portal in the Dashboard, in the same mode as your secret key, choose what customers can do and click Save. The error links straight to it (/test/settings/billing/portal for test, /settings/billing/portal for live). No code change is needed", "Not sure which mode your key is in? sk_test_ or rk_test_ is test mode or a sandbox, sk_live_ or rk_live_ is live mode", "Want customers to switch plans? Add the products and prices they can switch to on the same page", "Before launch, save the portal again in live mode, and subscribe your live webhook endpoint to customer.subscription.updated and customer.subscription.deleted so cancellations made in the portal reach your database", "Create a fresh portal session on every click from a POST route and redirect to its url. The url is short lived, so never store or reuse it (code below)"],
    code: { file: "src/app/api/stripe/portal/route.ts", body: 'import Stripe from "stripe";\nimport { NextResponse } from "next/server";\nimport { auth } from "@/auth";\nimport { db } from "@/lib/db";\n\nconst stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);\nconst appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";\n\n// Called by <form method="POST" action="/api/stripe/portal">.\n// The portal URL is short lived: make a new session on every click.\nexport async function POST() {\n  const session = await auth();\n  if (!session?.user?.id) return NextResponse.redirect(`${appUrl}/login`, 303);\n\n  const user = await db.user.findUnique({ where: { id: session.user.id } });\n  if (!user?.stripeCustomerId) return NextResponse.redirect(`${appUrl}/pricing`, 303);\n\n  try {\n    const portal = await stripe.billingPortal.sessions.create({\n      customer: user.stripeCustomerId,\n      return_url: `${appUrl}/dashboard`,\n    });\n    return NextResponse.redirect(portal.url, 303);\n  } catch (err) {\n    const notSetUp =\n      err instanceof Stripe.errors.StripeInvalidRequestError &&\n      err.message.includes("default configuration has not been created");\n    if (!notSetUp) throw err;\n    // Save Settings > Billing > Customer portal in this key\'s mode.\n    // Test mode, each sandbox and live mode keep separate settings.\n    console.error("Stripe Customer Portal not set up:", err.message);\n    return NextResponse.redirect(`${appUrl}/dashboard?billing=unavailable`, 303);\n  }\n}' },
    prompt: "My Stripe Customer Portal button fails with 'No configuration provided and your test mode default configuration has not been created'. Find where this repo calls billingPortal.sessions.create. Make sure it runs in a POST route handler after checking the signed in user, uses the saved stripeCustomerId, creates a fresh session per click and redirects with 303, and logs a clear message (then sends the user back to the dashboard) when the portal isn't set up for the key's mode. Then give me a checklist: save the Customer portal settings in test mode and again in live mode, and subscribe the live webhook to customer.subscription.updated and customer.subscription.deleted. Never log or hardcode a secret key."
  },
  {
    id: "static-export",
    quick: "deploy the route to a server/runtime",
    name: "Static export can't run API routes",
    where: "build / deploy",
    looksLike: 'Error: export const dynamic = "force-static"/export const revalidate not configured on route "/api/stripe/webhook" with "output: export".  \xB7  404 / 405 Method Not Allowed on the static host',
    match: ['output: "export"', "output: 'export'", "static export", "next export", "405", "method not allowed", "cannot be exported", "not configured on route", "force-static", "github pages", "s3"],
    means: 'With output: "export" Next.js produces only static files. A POST route handler that verifies signatures needs a server or a function runtime. On Next.js 16.4.5 a POST-only webhook route still builds but is left out of the exported files, so the static host returns 404/405; a route handler that also exports GET fails the build with the error above.',
    causes: ['output: "export" in next.config', "Hosting on a static-only host (GitHub Pages, plain S3, a Pages project with no functions)"],
    fix: ['Remove output: "export" and deploy to a host that runs Next.js (Vercel, Node, Docker, OpenNext on Cloudflare)', "Or keep the site static and run the webhook as a separate function / Worker", "Then register that function's URL in Stripe"],
    prompt: 'My Next.js app uses a static export but needs a Stripe webhook. Explain the options for this repo: drop output: "export" and deploy to a Next.js-capable host, or move the webhook into a separate serverless function / Worker. Recommend one and list the exact changes.',
    prodOnly: true
  }
];
function scoreError4(e, raw) {
  const q = raw.toLowerCase();
  if (!q.trim()) return 0;
  let s = 0;
  e.match.forEach((m, i) => {
    const hit = /^\d+$/.test(m) ? new RegExp(`(^|[^0-9a-z])${m}($|[^0-9a-z])`).test(q) : q.includes(m);
    if (hit) s += (i === 0 ? 10 : 4) + Math.min(m.length, 30) / 10;
  });
  const code = /status code (\d{3})|\b(30[1278]|40[134]|405|504)\b/.exec(q);
  const n = code?.[1] ?? code?.[2];
  if (n && e.match.includes(n)) s += 20;
  if (e.id === "timeout" && /task timed out after|vercel runtime timeout|function_invocation_timeout|maxduration|streamtext|usechat/.test(q) && !/stripe|webhook|whsec_|evt_/.test(q)) s = Math.min(s, 5);
  return s;
}

// src/lib/env-leaks.ts
var PUBLIC_PREFIXES = [
  { prefix: "NEXT_PUBLIC_", fw: "Next.js" },
  { prefix: "VITE_", fw: "Vite" },
  { prefix: "EXPO_PUBLIC_", fw: "Expo" },
  { prefix: "NUXT_PUBLIC_", fw: "Nuxt" },
  { prefix: "REACT_APP_", fw: "Create React App" },
  { prefix: "GATSBY_", fw: "Gatsby" },
  { prefix: "PUBLIC_", fw: "SvelteKit / Astro" }
];
var SECRET_VALUES = [
  { re: /^sk_live_/, what: "Stripe live secret key", rotate: "Stripe Dashboard \u2192 Developers \u2192 API keys \u2192 Roll key" },
  { re: /^sk_test_/, what: "Stripe (or Clerk) test secret key", rotate: "your provider's API keys page \u2192 roll the key" },
  { re: /^rk_(live|test)_/, what: "Stripe restricted key", rotate: "Stripe Dashboard \u2192 API keys \u2192 Restricted keys \u2192 Roll" },
  { re: /^whsec_/, what: "Stripe webhook signing secret", rotate: "Stripe Dashboard \u2192 Webhooks \u2192 your endpoint \u2192 Roll secret" },
  { re: /^sk-ant-/, what: "Anthropic API key", rotate: "Anthropic Console \u2192 API keys \u2192 delete and create a new one" },
  { re: /^sk-(proj-|svcacct-)?[A-Za-z0-9_-]{16,}/, what: "OpenAI API key", rotate: "OpenAI platform \u2192 API keys \u2192 revoke and create a new one" },
  { re: /^xai-[A-Za-z0-9]{16,}/, what: "xAI API key", rotate: "xAI console \u2192 API keys \u2192 revoke and create a new one" },
  { re: /^gsk_[A-Za-z0-9]{16,}/, what: "Groq API key", rotate: "Groq console \u2192 API keys \u2192 revoke and create a new one" },
  { re: /^hf_[A-Za-z0-9]{16,}/, what: "Hugging Face token", rotate: "Hugging Face \u2192 Settings \u2192 Access Tokens \u2192 invalidate" },
  { re: /^r8_[A-Za-z0-9]{16,}/, what: "Replicate API token", rotate: "Replicate \u2192 Account \u2192 API tokens \u2192 revoke" },
  { re: /^re_[A-Za-z0-9_]{16,}/, what: "Resend API key", rotate: "Resend \u2192 API Keys \u2192 revoke and create a new one" },
  { re: /^SG\.[A-Za-z0-9_-]{10,}\./, what: "SendGrid API key", rotate: "SendGrid \u2192 Settings \u2192 API Keys \u2192 delete and recreate" },
  { re: /^(ghp_|gho_|ghs_|github_pat_)/, what: "GitHub token", rotate: "GitHub \u2192 Settings \u2192 Developer settings \u2192 tokens \u2192 revoke" },
  { re: /^xox[abprs]-/, what: "Slack token", rotate: "Slack app settings \u2192 OAuth & Permissions \u2192 rotate / reinstall" },
  { re: /^sb_secret_/, what: "Supabase secret key", rotate: "Supabase Dashboard \u2192 Project Settings \u2192 API Keys \u2192 roll the secret key" },
  { re: /^AKIA[0-9A-Z]{16}$/, what: "AWS access key ID", rotate: "AWS IAM \u2192 Users \u2192 Security credentials \u2192 deactivate and delete the key" },
  { re: /^(postgres(ql)?|mysql|mongodb(\+srv)?|redis|rediss|smtps?):\/\/[^:\s/]+:[^@\s]+@/, what: "connection string with a password", rotate: "change the database / SMTP user's password" }
];
var PUBLIC_VALUES = [
  { re: /^pk_(live|test)_/, what: "publishable key (Stripe or Clerk)" },
  { re: /^sb_publishable_/, what: "Supabase publishable key" },
  { re: /^phc_/, what: "PostHog project key" },
  { re: /^https:\/\/[a-f0-9]+@[\w.-]*sentry\.io\//, what: "Sentry DSN" }
];
var SECRET_NAME = /(SECRET|PRIVATE|PASSWORD|PASSWD|SERVICE_ROLE|DATABASE_URL|DB_URL|DIRECT_URL|POSTGRES_URL|MONGODB_URI|REDIS_URL|SMTP_PASS|EMAIL_SERVER|ADMIN_KEY|MASTER_KEY|ACCESS_KEY_ID|SIGNING_KEY|ENCRYPTION_KEY)/;
var SERVER_API_PROVIDER = /(OPENAI|ANTHROPIC|CLAUDE|XAI|GROK|GROQ|MISTRAL|COHERE|GEMINI|GOOGLE_GENERATIVE_AI|DEEPSEEK|PERPLEXITY|TOGETHER|FIREWORKS|OPENROUTER|REPLICATE|HUGGINGFACE|HF|ELEVENLABS|RESEND|SENDGRID|POSTMARK|MAILGUN|TWILIO|UPSTASH|PINECONE|STRIPE_SECRET|GITHUB_TOKEN|SLACK)/;
var isProviderKey = (key) => SERVER_API_PROVIDER.test(key) && /(_KEY|_TOKEN|_SECRET|_API_KEY|_AUTH_TOKEN)$/.test(key);
var PUBLIC_NAME_OK = /(PUBLISHABLE|ANON_KEY|_URL$|APP_NAME|SITE_NAME|POSTHOG_KEY|POSTHOG_HOST|SENTRY_DSN|GA_ID|GA_MEASUREMENT_ID|GTM_ID|PLAUSIBLE|UMAMI|MAPBOX_TOKEN|FIREBASE_|ALGOLIA_APP_ID|ALGOLIA_SEARCH)/;
function mask(v) {
  if (!v) return "(empty)";
  if (v.length <= 6) return "\u2022".repeat(v.length);
  const head = v.match(/^[A-Za-z]+[_-]((live|test|proj|ant|secret|publishable)[_-])?/)?.[0] ?? v.slice(0, 3);
  return `${head.slice(0, 14)}${"\u2022".repeat(Math.min(10, Math.max(4, v.length - head.length - 4)))}${v.slice(-4)}`;
}
function publicPrefix(key) {
  return PUBLIC_PREFIXES.find((p) => key.startsWith(p.prefix));
}
function jwtRole(v) {
  const parts = v.split(".");
  if (parts.length !== 3 || !v.startsWith("eyJ")) return null;
  try {
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const json = JSON.parse(atob(b64 + "=".repeat((4 - b64.length % 4) % 4)));
    return typeof json.role === "string" ? json.role : null;
  } catch {
    return null;
  }
}
function parseEnv(text) {
  const out2 = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const l = raw.trim();
    if (!l || l.startsWith("#")) return;
    const m = l.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*(?:=\s*(.*))?$/);
    if (!m) return;
    let v = (m[2] ?? "").trim();
    let badQuote = false;
    const q = v[0];
    if (q === '"' || q === "'" || q === "`") {
      const end = v.indexOf(q, 1);
      if (end === -1) badQuote = true;
      else v = v.slice(1, end);
    } else {
      v = v.replace(/\s+#.*$/, "");
    }
    out2.push({ key: m[1], value: v, line: i + 1, badQuote });
  });
  return out2;
}
var serverName = (key, prefix) => key.slice(prefix.length);
function leakPrompt(key, prefix) {
  const s = serverName(key, prefix);
  return `${key} is a secret but its ${prefix} prefix puts it in the browser bundle. Rename it to ${s} in every .env file and on the host, read process.env.${s} only in server code (route handlers, server actions, server components) and add import "server-only" to the module that reads it. If a client component needs the result, call a server route instead of passing the key. Don't add the prefix back to make an error go away.`;
}
var AUTH_SECRET_PLACEHOLDER = /replace|change|your|xxx|example|placeholder|paste|^(secret|supersecret|password|test|dev)$/i;
function analyze(text) {
  const vars = parseEnv(text);
  const findings = [];
  const seen = /* @__PURE__ */ new Map();
  for (const { key, value, line, badQuote } of vars) {
    const pp = publicPrefix(key);
    const masked = mask(value);
    const secretVal = SECRET_VALUES.find((p) => p.re.test(value));
    const publicVal = PUBLIC_VALUES.find((p) => p.re.test(value));
    const role = jwtRole(value);
    const prev = seen.get(key);
    seen.set(key, line);
    if (prev) {
      findings.push({ key, line, masked, severity: "warn", title: "Defined twice", detail: `${key} is also set on line ${prev}. Most loaders keep only one of them, so the value you think you're using may not be the one that runs.`, fix: "Delete the duplicate line." });
    }
    if (badQuote) {
      findings.push({ key, line, masked, severity: "warn", title: "Unclosed quote", detail: "The value opens a quote that never closes. Depending on the loader you get the quote character in the value or a parse error.", fix: "Close the quote or remove it." });
    }
    if (pp) {
      if (secretVal) {
        findings.push({ key, line, masked, severity: "leak", title: `${secretVal.what} in the browser`, detail: `${pp.fw} copies every ${pp.prefix} variable into the JavaScript it sends to visitors, so anyone can read this ${secretVal.what} in DevTools. If this build was ever deployed, treat the key as public.`, fix: `Rotate it now (${secretVal.rotate}), then drop the ${pp.prefix} prefix and use it only on the server.`, prompt: leakPrompt(key, pp.prefix) });
        continue;
      }
      if (role === "service_role") {
        findings.push({ key, line, masked, severity: "leak", title: "Supabase service_role key in the browser", detail: "This JWT has role service_role, which skips Row Level Security. In the browser bundle anyone can read and write every table.", fix: "Rotate it in Supabase (Project Settings \u2192 API / JWT keys), use the anon or publishable key in the browser, and keep service_role on the server.", prompt: leakPrompt(key, pp.prefix) });
        continue;
      }
      if (publicVal || role === "anon") {
        findings.push({ key, line, masked, severity: "ok", title: "Public by design", detail: `${role === "anon" ? "Supabase anon key" : publicVal.what}. It's meant to be in the browser; access is limited by the provider (and by Row Level Security for Supabase).` });
        continue;
      }
      if (SECRET_NAME.test(key) || isProviderKey(key)) {
        findings.push({ key, line, masked, severity: "leak", title: "Secret-looking name with a public prefix", detail: `The name says server-only, but the ${pp.prefix} prefix ships the value to every visitor. AI agents often add the prefix to "fix" an undefined env var in a client component.`, fix: `Drop the ${pp.prefix} prefix, read it on the server, and rotate the value if this build was deployed.`, prompt: leakPrompt(key, pp.prefix) });
        continue;
      }
      if (/(_KEY|_TOKEN)$/.test(key) && !PUBLIC_NAME_OK.test(key)) {
        findings.push({ key, line, masked, severity: "warn", title: "Public key: check it's meant to be", detail: `This ends up in the browser bundle. That's fine for keys the provider calls publishable, client-side or browser keys (and you've restricted them), not for anything that can bill you or write data.`, fix: "Check the provider's docs. If it's a server key, drop the prefix and call it from a server route." });
        continue;
      }
      findings.push({ key, line, masked, severity: "ok", title: "Public, looks harmless", detail: "Visible to visitors, which is fine for URLs, names and IDs." });
      continue;
    }
    if (publicVal && /SECRET/.test(key)) {
      findings.push({ key, line, masked, severity: "warn", title: "Publishable key where a secret should be", detail: `${key} holds a ${publicVal.what}. Server calls that need the secret key will fail with an authentication error.`, fix: "Paste the secret key (sk_\u2026) here instead." });
      continue;
    }
    if ((key === "AUTH_SECRET" || key === "NEXTAUTH_SECRET") && value && AUTH_SECRET_PLACEHOLDER.test(value)) {
      findings.push({ key, line, masked, severity: "warn", title: "Placeholder auth secret", detail: "This looks like the example value from a template or guide, not a random secret. Anyone who has seen that example can forge session cookies for your app.", fix: "Generate one with openssl rand -base64 32 and paste it in. Do the same in your host's production env vars." });
      continue;
    }
    if ((key === "AUTH_SECRET" || key === "NEXTAUTH_SECRET") && value && value.length < 32) {
      findings.push({ key, line, masked, severity: "warn", title: "Short auth secret", detail: `${value.length} characters. Auth.js signs and encrypts sessions with it, so use a long random value.`, fix: "Generate one with openssl rand -base64 32." });
      continue;
    }
    if ((key === "NEXTAUTH_URL" || key === "AUTH_URL") && /localhost|127\.0\.0\.1/.test(value)) {
      findings.push({ key, line, masked: value, severity: "info", title: "Localhost auth URL", detail: "Fine on your laptop. If this line reaches production, sign-in redirects users to localhost.", fix: "Leave it out of production env vars (Auth.js v5 works out the URL from the request)." });
      continue;
    }
    if (secretVal || role === "service_role" || SECRET_NAME.test(key) || isProviderKey(key)) {
      findings.push({ key, line, masked, severity: "ok", title: "Server-only secret", detail: "No public prefix, so it stays out of the browser bundle as long as only server code reads it." });
      continue;
    }
    findings.push({ key, line, masked, severity: "ok", title: "Server-only", detail: "Not exposed to the browser." });
  }
  const sk = vars.find((v) => /^(sk|rk)_(live|test)_/.test(v.value));
  const pk = vars.find((v) => /^pk_(live|test)_/.test(v.value) && /STRIPE/.test(v.key));
  if (sk && pk) {
    const skMode = sk.value.includes("_live_") ? "live" : "test";
    const pkMode = pk.value.includes("_live_") ? "live" : "test";
    if (skMode !== pkMode) {
      findings.push({ key: `${sk.key} + ${pk.key}`, line: pk.line, masked: `${skMode} + ${pkMode}`, severity: "warn", title: "Stripe live and test keys mixed", detail: `Your secret key is ${skMode} mode and your publishable key is ${pkMode} mode. Objects made with one don't exist in the other, so checkout fails with "No such price" or "No such customer".`, fix: "Use keys from the same mode, and a webhook secret from that mode too." });
    }
  }
  const order = { leak: 0, warn: 1, info: 2, ok: 3 };
  findings.sort((a, b) => order[a.severity] - order[b.severity] || a.line - b.line);
  return {
    findings,
    vars: vars.length,
    publicVars: vars.filter((v) => publicPrefix(v.key)).length,
    leaks: findings.filter((f) => f.severity === "leak").length,
    warns: findings.filter((f) => f.severity === "warn").length
  };
}

// src/lib/middleware-to-proxy.ts
function convert(src) {
  const changes = [];
  let out2 = src.replace(/\r\n/g, "\n");
  const rep = (re, to, change) => {
    if (re.test(out2)) {
      out2 = out2.replace(re, to);
      changes.push(change);
    }
    re.lastIndex = 0;
  };
  rep(/export\s*\{\s*auth\s+as\s+middleware\s*\}/g, "export { auth as proxy }", {
    kind: "changed",
    title: "export { auth as middleware } \u2192 export { auth as proxy }",
    detail: "Auth.js v5 on Next.js 16 exports its auth function as proxy. Your authorized callback in auth.ts keeps working unchanged."
  });
  rep(/export\s*\{\s*default\s+as\s+middleware\s*\}/g, "export { default as proxy }", {
    kind: "changed",
    title: "Re-export renamed to proxy",
    detail: "The re-exported function is now exported as proxy."
  });
  rep(/export\s+(async\s+)?function\s+middleware\s*\(/g, (_m, a) => `export ${a ?? ""}function proxy(`, {
    kind: "changed",
    title: "export function middleware \u2192 export function proxy",
    detail: "Next.js 16 looks for a function named proxy (or a default export) in proxy.ts. This is the same rename the official middleware-to-proxy codemod makes."
  });
  rep(/export\s+default\s+(async\s+)?function\s+middleware\s*\(/g, (_m, a) => `export default ${a ?? ""}function proxy(`, {
    kind: "changed",
    title: "Default export renamed to proxy",
    detail: "A default export works in proxy.ts too; the function name was updated to match."
  });
  rep(/export\s+const\s+middleware\s*([:=])/g, (_m, c2) => `export const proxy ${c2}`, {
    kind: "changed",
    title: "export const middleware \u2192 export const proxy",
    detail: "Wrapped handlers (for example auth((req) => \u2026)) are exported as proxy."
  });
  if (/export\s*\{[^}]*\bmiddleware\b[^}]*\}/.test(out2) && /(function|const|let)\s+middleware\b/.test(out2)) {
    out2 = out2.replace(/\b(function|const|let)\s+middleware\b/g, "$1 proxy").replace(/(export\s*\{[^}]*)\bmiddleware\b/g, "$1proxy");
    changes.push({ kind: "changed", title: "Local middleware function renamed to proxy", detail: "The declaration and the export list now use proxy." });
  }
  rep(/\bNextMiddleware\b/g, "NextProxy", {
    kind: "changed",
    title: "NextMiddleware \u2192 NextProxy",
    detail: "NextMiddleware is a deprecated alias in Next.js 16; NextProxy is the same type under the new name."
  });
  rep(/\bMiddlewareConfig\b/g, "ProxyConfig", {
    kind: "changed",
    title: "MiddlewareConfig \u2192 ProxyConfig",
    detail: "MiddlewareConfig is a deprecated alias of ProxyConfig in Next.js 16."
  });
  rep(/^[ \t]*export\s+const\s+runtime\s*=\s*['"][^'"]*['"]\s*;?[ \t]*\n?/gm, "", {
    kind: "removed",
    title: "Removed export const runtime",
    detail: "Proxy runs on the Node.js runtime by default, and the Next.js docs say setting the runtime option in a proxy file throws an error. If you needed Edge-only behavior, test it on Node.js."
  });
  rep(/^([ \t]*)runtime\s*:\s*['"][^'"]*['"]\s*,?[ \t]*\n/gm, "", {
    kind: "removed",
    title: "Removed runtime from config",
    detail: "The runtime option isn't available in proxy files. Proxy defaults to Node.js."
  });
  rep(/\bskipMiddlewareUrlNormalize\b/g, "skipProxyUrlNormalize", {
    kind: "changed",
    title: "skipMiddlewareUrlNormalize \u2192 skipProxyUrlNormalize",
    detail: "This flag lives in next.config, where it was renamed too. Update it there."
  });
  if (/next-auth\/middleware|withAuth\s*\(/.test(out2))
    changes.push({ kind: "warn", title: "next-auth v4 withAuth detected", detail: 'withAuth from next-auth/middleware is the v4 API. In Auth.js v5 export auth from your auth.ts instead: export { auth as proxy } from "@/auth" (plus an authorized callback), or wrap it: export const proxy = auth((req) => { \u2026 }).' });
  if (!/export\s+const\s+config\b/.test(out2) && /proxy/.test(out2))
    changes.push({ kind: "warn", title: "No matcher", detail: "Without config.matcher, proxy runs on every request, including _next/static, _next/image and public/ files. An auth redirect there can block your CSS, JS and images." });
  if (/export\s+const\s+config\b/.test(out2) && !/_next\/static|_next|\.\*\\\\\.|matcher\s*:\s*['"\[]\s*['"]\/(api|dashboard|login|admin|app|account|settings)/.test(out2))
    changes.push({ kind: "info", title: "Check the matcher", detail: "Make sure the matcher skips static assets (_next/static, _next/image, favicon.ico) and webhook routes like /api/stripe/webhook, which carry no session cookie." });
  if (/auth|session|token/i.test(out2))
    changes.push({ kind: "info", title: "Still check auth where the data is", detail: "The Next.js and Auth.js docs both say not to rely on proxy alone. Server Functions are POSTs to the page that uses them, so a matcher change can silently drop coverage. Call await auth() in every protected page, route handler and server action." });
  if (/\bmiddleware\b/.test(out2.replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, "").replace(/(['"`])(?:\\.|(?!\1).)*\1/g, "")))
    changes.push({ kind: "warn", title: "middleware is still referenced", detail: "Some code still uses the name middleware (for example a helper or a chain). Rename it if it refers to this function." });
  if (!changes.some((c2) => c2.kind === "changed" || c2.kind === "removed") && out2.trim())
    changes.unshift({ kind: "info", title: "Nothing to rename", detail: "No middleware export was found. If this is already a proxy.ts, it may be fine as is. Rename the file to proxy.ts either way." });
  if (out2.trim())
    changes.unshift({ kind: "changed", title: "Rename the file: middleware.ts \u2192 proxy.ts", detail: "Same location as before: the project root, or src/ if your app lives there (next to app/ or pages/). Delete the old middleware.ts so you don't keep two." });
  return { output: out2, changes };
}

// src/lib/fixer-meta.ts
var ruleHref = (file) => `/tools/cursor-rules-pack#rule-${file.replace(/\.(mdc|md)$/, "")}`;
var APP = "nextjs-app-router.mdc";
var WF = "00-workflow.mdc";
var SEC = "security.mdc";
var HOOK = "stripe-webhooks.mdc";
var RULES = {
  authjs: {
    "v4-imports": { file: WF, why: "makes the agent check the installed next-auth version in package.json before writing auth code, so v4 examples don't land in a v5 app." }
  },
  nextjs: {
    "hook-in-server-component": { file: APP, why: 'puts "use client" only on the small leaf that needs state or effects.' },
    "event-handlers": { file: APP, why: "keeps pages as Server Components and moves onClick into a small client leaf." },
    "functions-to-client": { file: APP, why: "only serializable props cross to client components, and no functions other than Server Actions." },
    "plain-objects": { file: APP, why: "only plain objects, arrays, primitives and Dates are passed from server to client." },
    "metadata-in-client": { file: APP, why: "pages stay Server Components and titles come from the Metadata API." },
    "async-client-component": { file: APP, why: "data is fetched with async/await in Server Components, not inside client components." },
    "server-only-in-client": { file: APP, why: "server-only modules (database clients, secret readers) are never imported into client components." },
    "module-not-found-fs": { file: APP, why: "Node-only and server-only modules stay out of client components." },
    "prisma-in-browser": { file: SEC, why: 'database modules start with import "server-only", so a client import fails at build time instead of in the browser.' },
    "blocking-route": { file: APP, why: "with cacheComponents on, request-time data (cookies, session, per-user queries) goes inside <Suspense>." },
    "params-promise": { file: APP, why: "params and searchParams are awaited: const { slug } = await params." },
    "middleware-to-proxy": { file: APP, why: "on Next.js 16 the agent writes proxy.ts exporting proxy instead of middleware.ts." },
    "version-pinning": { file: WF, why: "the agent doesn't bump next, react or other framework packages unless the task asks for it." }
  },
  prisma: {
    "browser-bundle": { file: SEC, why: `database modules start with import "server-only", so they can't end up in a client bundle.` },
    "unknown-argument": { file: WF, why: "the agent searches the schema instead of inventing field names, and trusts the installed types over memory." },
    "argument-missing": { file: WF, why: "the agent reads the schema and installed types before writing a query, instead of guessing required fields." }
  },
  stripe: {
    "no-signatures-found": { file: HOOK, why: "reads the body once with await req.text() and verifies it before anything else." },
    "wrong-secret": { file: HOOK, why: "one whsec_ secret per endpoint and environment, and test keys never paired with live secrets." },
    "redirect-3xx": { file: HOOK, why: "excludes the webhook path from auth, locale and trailing-slash redirects." },
    "unauthorized-401": { file: HOOK, why: "keeps the webhook path out of your auth layer, since a 401 counts as a failed delivery." },
    "timeout": { file: HOOK, why: "returns 2xx once the event is recorded and runs slow work afterwards." },
    "duplicate-events": { file: HOOK, why: "records each event.id under a unique constraint and returns 200 for repeats without doing the work again." },
    "out-of-order": { file: HOOK, why: "re-fetches the object from Stripe instead of trusting event order or event.data.object." },
    "edge-runtime": { file: HOOK, why: "keeps the webhook handler on the Node.js runtime." },
    "missing-raw-body": { file: HOOK, why: "never calls req.json() before verifying the signature." },
    "events-not-enabled": { file: HOOK, why: "checks the production endpoint is subscribed to every event type the handler switches on." },
    "stripe-listen": { file: HOOK, why: "uses the whsec_ that stripe listen prints, only for local forwarding." },
    "customer-mapping": { file: "stripe.mdc", why: "sets client_reference_id (or metadata.userId) on every Checkout Session." },
    "no-such-price": { file: "stripe.mdc", why: "price ids live in server env vars, test keys stay in local and preview, and live keys only exist in production." },
    "portal-no-configuration": { file: "stripe.mdc", why: "sends users to the Customer Portal (billingPortal.sessions.create) from the server for plan changes, cancellation and invoices." }
  }
};
var LISTEN = "stripe listen --forward-to localhost:3000/api/stripe/webhook";
var ENV = "# put the whsec_... it prints in .env.local, then restart npm run dev";
var LOCAL = [LISTEN, ENV, "stripe trigger checkout.session.completed"];
var PROD = [
  "curl -i -X POST https://<your-domain>/api/stripe/webhook",
  "# expect 400 (missing signature) from your handler, not 3xx, 401, 403, 404 or 405",
  "stripe events resend evt_... --webhook-endpoint=we_...",
  "# we_... is the endpoint id in the Dashboard; add --live for a live-mode event"
];
var OK200 = "stripe listen prints [200] for every forwarded event, not 400 or 500.";
var PROD_OK = "curl gets 400 from your own handler, and the resent event shows a 200 delivery on the endpoint in the Dashboard.";
var STRIPE_VERIFY = {
  "no-signatures-found": { lines: LOCAL, expect: OK200 },
  "wrong-secret": { lines: [...LOCAL, "stripe events resend evt_... --webhook-endpoint=we_...", "# then the deployed endpoint; add --live for a live-mode event"], expect: "Local events return [200], and the resent event shows a 200 delivery on the deployed endpoint." },
  "redirect-3xx": { lines: PROD, expect: PROD_OK },
  "unauthorized-401": { lines: PROD, expect: PROD_OK },
  "not-found-404": { lines: PROD, expect: PROD_OK },
  "timeout": { lines: LOCAL, expect: "stripe listen prints [200] right away, before any slow work (emails, provisioning) finishes." },
  "duplicate-events": { lines: [...LOCAL, "stripe events resend evt_...   # the evt_ id stripe listen printed", "stripe events resend evt_...   # same id again"], expect: "All three deliveries return [200], the database changed once, and there's one stored row for that event id." },
  "out-of-order": { lines: [LISTEN, ENV, "stripe trigger customer.subscription.updated", "stripe events resend evt_...   # the customer.subscription.created event from that run"], expect: "After the older event is replayed, the stored subscription still matches what the Dashboard shows." },
  "edge-runtime": { lines: LOCAL, expect: OK200 },
  "missing-raw-body": { lines: LOCAL, expect: OK200 },
  "events-not-enabled": { lines: [LISTEN, ENV, "stripe trigger invoice.payment_failed", "# test-mode Dashboard endpoints receive triggered events too"], expect: "The event reaches your local handler with [200] and shows up as a delivery on the test-mode endpoint in the Dashboard." },
  "stripe-listen": { lines: [LISTEN, "stripe listen --print-secret   # the whsec_ to put in .env.local", "stripe trigger checkout.session.completed"], expect: OK200 },
  "timestamp-tolerance": { lines: ["date -u   # should match real UTC", ...LOCAL], expect: "Fresh events verify and return [200]. Don't raise the tolerance to make old payloads pass." },
  "customer-mapping": { lines: [LISTEN, ENV, "stripe trigger checkout.session.completed --add checkout_session:client_reference_id=<test-user-id>", "# the fixture is a one-time payment; also run one subscription checkout in test mode"], expect: "That test user's row gets the Stripe customer id, and a later subscription event finds the same user." },
  "no-such-price": { lines: ["stripe prices retrieve price_...   # with the same key your server uses; add --live for a live key", "stripe customers retrieve cus_...   # a saved stripeCustomerId"], expect: "Both return the object instead of resource_missing, and a checkout started from your deployed app opens the Stripe page." },
  "portal-no-configuration": { lines: ["stripe billing_portal configurations list --is-default=true   # same key as your server; add --live for live mode", "stripe billing_portal sessions create --customer=cus_... --return-url=http://localhost:3000/dashboard"], expect: "The list shows a configuration with is_default true, and the session command prints a url on billing.stripe.com. Repeat with your live key before launch." },
  "static-export": { lines: PROD, expect: "curl gets 400 from your webhook function instead of 404 or 405, and the resent event shows a 200 delivery." }
};
var NOV9 = { on: "November 9, 2026", iso: "2026-11-09" };
var NOV12 = { on: "November 12, 2026", iso: "2026-11-12" };
var NOV18 = { on: "November 18, 2026", iso: "2026-11-18" };
var NOV19 = { on: "November 19, 2026", iso: "2026-11-19" };
var NOV20 = { on: "November 20, 2026", iso: "2026-11-20" };
var NOV21 = { on: "November 21, 2026", iso: "2026-11-21" };
var NOV23 = { on: "November 23, 2026", iso: "2026-11-23" };
var NOV30 = { on: "November 30, 2026", iso: "2026-11-30" };
var DEC5 = { on: "December 5, 2026", iso: "2026-12-05" };
var DEC3 = { on: "December 3, 2026", iso: "2026-12-03" };
var DEC7 = { on: "December 7, 2026", iso: "2026-12-07" };
var DEC12 = { on: "December 12, 2026", iso: "2026-12-12" };
var DEC11 = { on: "December 11, 2026", iso: "2026-12-11" };
var DEC8 = { on: "December 8, 2026", iso: "2026-12-08" };
var VERIFIED_ON = {
  // Re-checked on Next.js 16.4.5 on 2026-11-09 (scratch app next build/next start, same results as 16.4.3).
  // Entries not listed keep their tool's CHECKED date (docs, dashboard, CLI or OAuth-provider checks not re-run).
  stripe: { ...Object.fromEntries(["no-signatures-found", "redirect-3xx", "unauthorized-401", "not-found-404", "edge-runtime", "missing-raw-body", "timestamp-tolerance", "static-export"].map((id) => [id, NOV9])), "no-such-price": NOV21, "portal-no-configuration": DEC3 },
  authjs: { ...Object.fromEntries(["missing-secret", "untrusted-host", "v4-imports"].map((id) => [id, NOV9])), "google-redirect-uri": NOV12 },
  nextjs: { "next-public-env-undefined": NOV19, "dynamic-server-usage": NOV18, "ai-sdk-stream-timeout": NOV20, "openai-429-quota": NOV20, "module-not-found-alias": NOV23, "module-not-found-package": NOV23, "failed-to-find-server-action": NOV30, "npm-install-scripts-blocked": DEC5, "window-not-defined": DEC7, "test-runner-not-installed": DEC11, "typescript-7-baseurl-removed": DEC12, "typescript-eslint-ts7": DEC12 },
  prisma: { p2022: DEC8, "prisma-8-v7-command": DEC11, "datasource-url-removed": DEC11 }
};

// src/lib/doctor.ts
var FIXER = {
  nextjs: { href: "/tools/nextjs-error-fixer", label: "Next.js error fixer", cta: "nextjs-error-fixer", versions: VERSIONS, on: CHECKED_ON, iso: CHECKED_ISO },
  authjs: { href: "/tools/authjs-error-fixer", label: "Auth.js error fixer", cta: "authjs-error-fixer", versions: VERSIONS2, on: CHECKED_ON2, iso: CHECKED_ISO2 },
  prisma: { href: "/tools/prisma-error-fixer", label: "Prisma error fixer", cta: "prisma-error-fixer", versions: VERSIONS3, on: CHECKED_ON3, iso: CHECKED_ISO3 },
  stripe: { href: "/tools/stripe-webhook-fixer", label: "Stripe webhook fixer", cta: "stripe-webhook-fixer", versions: VERSIONS4, on: CHECKED_ON4, iso: CHECKED_ISO4 }
};
function rule(tool, id) {
  const r = RULES[tool][id];
  return r ? { file: r.file, href: ruleHref(r.file), why: r.why.charAt(0).toUpperCase() + r.why.slice(1) } : void 0;
}
function toHit(tool, e, score) {
  const f = FIXER[tool];
  const later = VERIFIED_ON[tool]?.[e.id];
  return {
    tool,
    id: e.id,
    name: e.name,
    where: e.where,
    means: e.means,
    fix: e.fix,
    code: typeof e.code === "object" ? e.code : e.snippet,
    prompt: e.prompt,
    score,
    entryHref: `${f.href}#${e.id}`,
    fixer: f.label,
    cta: f.cta,
    versions: f.versions,
    verified: later?.on ?? f.on,
    verifiedIso: later?.iso ?? f.iso,
    rule: rule(tool, e.id)
  };
}
var SOURCES = [
  ["nextjs", NEXT_ERRORS, scoreError],
  ["authjs", AUTH_ERRORS, scoreError2],
  ["prisma", PRISMA_ERRORS, scoreError3],
  ["stripe", HOOK_ERRORS, scoreError4]
];
var ENTRY_COUNT = SOURCES.reduce((n, [, list]) => n + list.length, 0);
var ENTRY_COUNTS = Object.fromEntries(SOURCES.map(([t, list]) => [t, list.length]));
function matchErrors(raw, limit = 3) {
  const all = [];
  for (const [tool, list, score] of SOURCES) {
    for (const e of list) {
      const s = score(e, raw);
      if (s > 0) all.push(toHit(tool, e, s));
    }
  }
  all.sort((a, b) => b.score - a.score);
  const top = all[0]?.score ?? 0;
  return all.filter((h, i) => i === 0 || h.score >= Math.max(6, top * 0.35)).slice(0, limit);
}
function entryById(tool, id) {
  const src = SOURCES.find(([t]) => t === tool);
  const e = src?.[1].find((x) => x.id === id);
  return e ? toHit(tool, e, 0) : void 0;
}
function parseVer(spec) {
  const s = spec.trim();
  const m = /^(?:\^|~|>=|=)?\s*v?(\d+)(?:\.(\d+|x|\*))?(?:\.(\d+|x|\*))?(-[0-9A-Za-z.-]+)?$/.exec(s);
  if (!m) return null;
  const n = (x) => x && /^\d+$/.test(x) ? Number(x) : 0;
  return { major: Number(m[1]), minor: n(m[2]), patch: n(m[3]), pre: m[4]?.slice(1) ?? "", exact: /^\d/.test(s) && !!m[3] && /^\d+$/.test(m[3]), raw: s };
}
function cmp(a, b) {
  return a.major - b[0] || a.minor - b[1] || a.patch - b[2];
}
var show = (name, spec) => `${name} ${spec}`;
var NEXT_NODE_MIN = [20, 9, 0];
var NEXT_NODE_ERROR = 'You are using Node.js 18.20.8. For Next.js, Node.js version ">=20.9.0" is required.';
var vnum = (a, b = 0, c2 = 0) => a * 1e6 + b * 1e3 + c2;
function nodeRangeMax(spec) {
  const INF = Infinity;
  let best = -1;
  for (const altRaw of spec.split("||")) {
    const alt = altRaw.trim().replace(/^v/, "");
    let lo = 0, hi = INF;
    const hy = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?\s+-\s+v?(\d+)(?:\.(\d+|x|\*))?(?:\.(\d+|x|\*))?$/.exec(alt);
    const toks = hy ? [] : alt.split(/\s+/).filter(Boolean);
    if (hy) {
      lo = vnum(+hy[1], +(hy[2] ?? 0), +(hy[3] ?? 0));
      hi = hy[5] && /\d/.test(hy[5]) ? hy[6] && /\d/.test(hy[6]) ? vnum(+hy[4], +hy[5], +hy[6]) + 1 : vnum(+hy[4], +hy[5] + 1) : vnum(+hy[4] + 1);
    }
    for (const t of toks) {
      const m = /^(\^|~|>=|<=|>|<|=)?v?(\d+|x|\*)(?:\.(\d+|x|\*))?(?:\.(\d+|x|\*))?(?:-[0-9A-Za-z.-]+)?$/.exec(t);
      if (!m) {
        if (/^(\*|x|latest)$/i.test(t)) continue;
        return null;
      }
      const op = m[1] ?? "";
      if (!/\d/.test(m[2])) continue;
      const a = +m[2], bx = m[3] === void 0 || !/\d/.test(m[3]), cx = m[4] === void 0 || !/\d/.test(m[4]);
      const b = bx ? 0 : +m[3], c2 = cx ? 0 : +m[4];
      const v = vnum(a, b, c2);
      const next = bx ? vnum(a + 1) : cx ? vnum(a, b + 1) : v + 1;
      if (op === ">=") lo = Math.max(lo, v);
      else if (op === ">") lo = Math.max(lo, next);
      else if (op === "<") hi = Math.min(hi, v);
      else if (op === "<=") hi = Math.min(hi, next);
      else if (op === "^") {
        lo = Math.max(lo, v);
        hi = Math.min(hi, a > 0 ? vnum(a + 1) : bx ? vnum(1) : vnum(0, b + 1));
      } else if (op === "~") {
        lo = Math.max(lo, v);
        hi = Math.min(hi, bx ? vnum(a + 1) : vnum(a, b + 1));
      } else {
        lo = Math.max(lo, v);
        hi = Math.min(hi, next);
      }
    }
    if (hi > lo) best = Math.max(best, hi);
  }
  return best < 0 ? null : best;
}
function nodeVersionFileMax(text) {
  const line = text.split(/\r?\n/).map((l2) => l2.replace(/#.*/, "").trim()).find((l2) => /^(?:nodejs\s+|node\s+)?\S/.test(l2) && (!/\s/.test(l2) || /^(?:nodejs|node)\s/.test(l2)));
  if (!line) return null;
  const v = line.replace(/^(?:nodejs|node)\s+/, "").trim();
  const lts = { argon: 4, boron: 6, carbon: 8, dubnium: 10, erbium: 12, fermium: 14, gallium: 16, hydrogen: 18, iron: 20, jod: 22, krypton: 24 };
  const l = /^lts\/([a-z]+)$/i.exec(v);
  if (l) {
    const maj = lts[l[1].toLowerCase()];
    return maj ? { shown: v, max: vnum(maj + 1) } : null;
  }
  const max = /^v?\d+(?:\.\d+){0,2}$/.test(v) ? nodeRangeMax(v) : null;
  return max == null ? null : { shown: v, max };
}
var belowNextNode = (max) => max <= vnum(...NEXT_NODE_MIN);
var below22 = (max) => max <= vnum(22);
function checkPackageJson(text) {
  let pkg;
  try {
    pkg = JSON.parse(text);
  } catch (e) {
    return { error: `That isn't valid JSON yet (${e.message.replace(/^JSON\.parse: /, "")}). Paste the whole package.json, including the outer { }.` };
  }
  if (!pkg || typeof pkg !== "object") return { error: "That isn't a package.json object." };
  const deps = { ...pkg.devDependencies ?? {}, ...pkg.dependencies ?? {} };
  const scripts = pkg.scripts ?? {};
  const has = (n) => typeof deps[n] === "string";
  const out2 = [];
  const stack = [];
  if (has("next")) {
    stack.push("Next.js");
    const spec = deps.next;
    const v = parseVer(spec);
    if (!v) {
      if (/^(latest|canary|\*|x)$/i.test(spec.trim()))
        out2.push({
          severity: "warn",
          title: `next is "${spec}", not a version`,
          entry: "version-pinning",
          detail: "Every fresh install can build against a different Next.js. Pin the exact version you last tested and commit package-lock.json.",
          fix: entryById("nextjs", "version-pinning")?.fix,
          rule: rule("nextjs", "version-pinning"),
          link: { href: `${FIXER.nextjs.href}#version-pinning`, label: "Full entry in the Next.js error fixer" },
          cta: FIXER.nextjs.cta
        });
    } else {
      if (v.major < 16) {
        out2.push({
          severity: "info",
          title: `${show("next", spec)} is older than Next.js 16`,
          detail: `The Next.js fixes here are verified on ${VERSIONS}. Some only apply after upgrading (proxy.ts instead of middleware.ts, params as a Promise), so tell your agent which version you're on before it writes code from newer examples. Also note: the security release Vercel announced for December 15, 2026 names only the 16.5.x line, so check the advisories that day for whether ${v.major}.x gets fixes at all.`,
          rule: rule("nextjs", "version-pinning"),
          link: { href: FIXER.nextjs.href, label: "Next.js error fixer" },
          cta: FIXER.nextjs.cta
        });
      } else {
        if (cmp(v, [16, 5, 0]) < 0)
          out2.push({
            severity: "warn",
            title: `${show("next", spec)} is not on 16.5 yet, and the Dec 15 security release only ships on 16.5.x`,
            detail: `Vercel announced a Next.js security release for Tuesday, December 15, 2026 (8 high, 1 medium and 1 low severity) on the 16.5.x line, with no 16.4 backport mentioned. Get onto 16.5.0 this week so December 15 is a one line patch bump, not a minor upgrade under pressure.${v.exact ? "" : " Your range may already install a newer 16.x, so check what you actually run with npm ls next."}`,
            fix: ["npm ls next", "npm install --save-exact next@16.5.0 eslint-config-next@16.5.0", "npx tsc --noEmit && npm test && rm -rf .next && npm run build", "Commit package.json and package-lock.json together"],
            link: { href: "/blog/nextjs-16-5-upgrade-security-release", label: "What the 16.5 upgrade changed on two real apps" }
          });
        else
          out2.push({
            severity: "ok",
            title: `${show("next", spec)} is on the 16.5 line`,
            detail: `The security release Vercel announced for December 15, 2026 ships on 16.5.x, so for you it's a patch bump. Pin it exactly when it lands (npm install --save-exact) and commit the lockfile.`,
            link: { href: "/blog/nextjs-16-5-upgrade-security-release", label: "Dec 15 patch plan" }
          });
        if (cmp(v, [16, 4, 5]) < 0)
          out2.push({
            severity: "warn",
            title: `${show("next", spec)} is older than 16.4.5, the Nov 3, 2026 security release`,
            detail: `Next.js 16.4.5 fixes 7 moderate advisories, including cross-user disclosure and cache poisoning in 'use cache', an SVG bypass in image optimization and an HttpOnly cookie exposure on Edge runtime routes. The 16.5.0 upgrade above includes these fixes too, so one upgrade covers both. (The fixes here are verified on ${VERSIONS}.)`,
            link: { href: "https://github.com/vercel/next.js/releases/tag/v16.4.5", label: "Next.js v16.4.5 release notes" }
          });
        const mw = entryById("nextjs", "middleware-to-proxy");
        out2.push({
          severity: "info",
          title: "Next.js 16: middleware.ts is now proxy.ts",
          entry: "middleware-to-proxy",
          detail: mw?.means ?? "Next.js 16 renamed middleware.ts to proxy.ts.",
          fix: mw?.fix,
          rule: rule("nextjs", "middleware-to-proxy"),
          link: { href: "/tools/middleware-to-proxy", label: "Convert middleware.ts to proxy.ts" },
          cta: "middleware-to-proxy"
        });
      }
      if (!v.exact)
        out2.push({
          severity: "warn",
          title: `next uses a range (${spec})`,
          entry: "version-pinning",
          detail: "A range like ^16.4.3 allows any later 16.x, so without a committed lockfile each install can build against a different Next.js. Agents also bump it while fixing something else.",
          fix: entryById("nextjs", "version-pinning")?.fix,
          rule: rule("nextjs", "version-pinning"),
          link: { href: `${FIXER.nextjs.href}#version-pinning`, label: "Full entry in the Next.js error fixer" },
          cta: FIXER.nextjs.cta
        });
    }
    const en = pkg.engines && typeof pkg.engines.node === "string" ? pkg.engines.node : null;
    const nmax = en && v && v.major >= 16 ? nodeRangeMax(en) : null;
    if (en && nmax != null && belowNextNode(nmax))
      out2.push({
        severity: "warn",
        title: `engines.node is "${en}", but ${show("next", spec)} needs Node.js 20.9 or newer`,
        detail: `Next.js 16 checks the Node version before doing anything, so next build and next dev stop right away on older Node (checked Dec 9, 2026 on next 16.4.5 with Node 18.20.8 and 20.8.1). The error reads: ${NEXT_NODE_ERROR} Hosts that read engines.node pick a Node from this range, and Vercel uses it over the project setting.`,
        fix: ['Set "engines": { "node": ">=22" } in package.json (or "24.x" to stay on one major)', "Match it in .nvmrc and in CI (actions/setup-node node-version), then run nvm use, npm ci and npm run build", "Commit package.json and package-lock.json together"],
        link: { href: "https://vercel.com/docs/functions/runtimes/node-js/node-js-versions", label: "Node.js versions Vercel offers" }
      });
    else if (en && nmax != null && below22(nmax))
      out2.push({
        severity: "warn",
        title: `engines.node "${en}" only allows Node.js 20 or older, and Node 20 reached end of life on April 30, 2026`,
        detail: "Node 20 gets no more security fixes, and Vercel now offers only 22.x, 24.x and 26.x (checked Dec 9, 2026). It uses engines.node over the project setting, so this range matches none of them.",
        fix: ['Set "engines": { "node": ">=22" } in package.json (or "24.x" to stay on one major)', "Match it in .nvmrc and in CI (actions/setup-node node-version), then run nvm use, npm ci and npm run build"],
        link: { href: "https://vercel.com/docs/functions/runtimes/node-js/node-js-versions", label: "Node.js versions Vercel offers" }
      });
    const esl = deps["eslint-config-next"];
    const ev = esl ? parseVer(esl) : null;
    if (v && ev && (ev.major !== v.major || ev.minor !== v.minor || ev.patch !== v.patch))
      out2.push({
        severity: "warn",
        title: `next and eslint-config-next differ (${spec} vs ${esl})`,
        entry: "version-pinning",
        detail: "next, eslint-config-next and react changing in different commits is a common way package.json and package-lock.json drift apart. Keep next and eslint-config-next on the same version.",
        rule: rule("nextjs", "version-pinning"),
        link: { href: `${FIXER.nextjs.href}#version-pinning`, label: "Full entry in the Next.js error fixer" },
        cta: FIXER.nextjs.cta
      });
    const tsSpec = deps.typescript;
    const tsv = tsSpec ? parseVer(tsSpec) : null;
    const tsFloat = !!tsSpec && /^(latest|next|\*|x)$/i.test(tsSpec.trim());
    if ((tsv && tsv.major >= 7 || tsFloat) && (esl || has("typescript-eslint") || has("@typescript-eslint/parser")))
      out2.push({
        severity: "warn",
        title: tsFloat ? `typescript is "${tsSpec}", and ESLint uses typescript-eslint` : `typescript ${tsSpec} is TypeScript 7, and ESLint uses typescript-eslint`,
        entry: "typescript-eslint-ts7",
        detail: `${tsFloat ? `"${tsSpec}" installs TypeScript 7 on a fresh install (npm's latest typescript since July 8, 2026). ` : ""}TypeScript 7 ships without the compiler API, and typescript-eslint (pulled in by eslint-config-next) stops ESLint with "typescript-eslint does not support TS 7.0." before it lints a file. tsc and next build still pass, so it shows up in CI first.`,
        fix: ["npm install --save-dev typescript@6", 'Or keep TypeScript 7 for tsc with npm aliases: "typescript": "npm:@typescript/typescript6@^6.0.2" and "@typescript/native": "npm:typescript@^7.0.2", then npm install', "Run npm run lint, npx tsc --noEmit and npm run build"],
        rule: rule("nextjs", "typescript-eslint-ts7"),
        link: { href: "/fix/nextjs/typescript-eslint-ts7", label: "Full fix page" },
        cta: FIXER.nextjs.cta
      });
  } else {
    out2.push({ severity: "info", title: "No next dependency found", detail: "The Doctor's package.json checks are written for Next.js apps. Error matching still works for any pasted error." });
  }
  if (has("next-auth")) {
    stack.push("Auth.js");
    const spec = deps["next-auth"];
    const v = parseVer(spec);
    const e = entryById("authjs", "v4-imports");
    if (v && v.major <= 4)
      out2.push({
        severity: "warn",
        title: `next-auth ${spec} is NextAuth v4`,
        entry: "v4-imports",
        detail: `Most new examples (and the Auth.js fixer, checked on ${VERSIONS2}) are Auth.js v5: auth() instead of getServerSession(authOptions), NextAuthConfig instead of NextAuthOptions. Agents mix the two APIs unless you tell them which version you use.`,
        fix: ["Say which version you're on in AGENTS.md (for example: This project uses NextAuth v4, don't use the v5 auth() API), or migrate to Auth.js v5 on purpose, in its own branch", ...e ? [`Migrating? ${e.fix[0]}`] : []],
        rule: rule("authjs", "v4-imports"),
        link: { href: `${FIXER.authjs.href}#v4-imports`, label: "v4 vs v5 entry in the Auth.js error fixer" },
        cta: FIXER.authjs.cta
      });
    else if (v)
      out2.push({ severity: "ok", title: `next-auth ${spec} is Auth.js v5`, detail: `Matches what the Auth.js fixer is checked on (${VERSIONS2}). If your agent writes getServerSession or authOptions, that's v4 code.`, rule: rule("authjs", "v4-imports"), link: { href: FIXER.authjs.href, label: "Auth.js error fixer" } });
  }
  if (has("@next-auth/prisma-adapter"))
    out2.push({
      severity: "warn",
      title: "@next-auth/prisma-adapter is the v4 adapter",
      entry: "v4-imports",
      detail: "With Auth.js v5 the Prisma adapter is @auth/prisma-adapter. The old package is a sign of v4 code in the project.",
      fix: ["npm uninstall @next-auth/prisma-adapter", "npm install @auth/prisma-adapter", "Change the import in your auth.ts"],
      rule: rule("authjs", "v4-imports"),
      link: { href: `${FIXER.authjs.href}#v4-imports`, label: "v4 vs v5 entry in the Auth.js error fixer" },
      cta: FIXER.authjs.cta
    });
  if (has("@prisma/client") || has("prisma")) {
    stack.push("Prisma");
    const gen = /prisma\s+generate/;
    if (!gen.test(scripts.build ?? "") && !gen.test(scripts.postinstall ?? "")) {
      const e = entryById("prisma", "vercel-outdated-client");
      out2.push({
        severity: "warn",
        title: "Nothing runs prisma generate on install or build",
        entry: "vercel-outdated-client",
        detail: 'Vercel and Netlify reuse node_modules between builds, so the client can be generated for an older schema, or not at all ("did not initialize yet").',
        fix: e?.fix,
        rule: rule("prisma", "vercel-outdated-client"),
        link: { href: `${FIXER.prisma.href}#vercel-outdated-client`, label: "Full entry in the Prisma error fixer" },
        cta: FIXER.prisma.cta
      });
    } else {
      out2.push({ severity: "ok", title: "prisma generate runs on install or build", detail: 'That prevents the Vercel outdated-client and "did not initialize yet" errors.', link: { href: FIXER.prisma.href, label: "Prisma error fixer" } });
    }
    const a = deps.prisma, b = deps["@prisma/client"];
    const va = a ? parseVer(a) : null, vb = b ? parseVer(b) : null;
    const floating = !!a && /^(latest|next|\*|x)$/i.test(a.trim());
    if (vb && vb.major < 8 && (va && va.major >= 8 || floating)) {
      const pin = `${vb.major}.${vb.minor}.${vb.patch}`;
      out2.push({
        severity: "warn",
        title: floating ? `prisma is "${a}" next to @prisma/client ${b}` : `prisma ${a} is Prisma 8, @prisma/client ${b} is Prisma ${vb.major}`,
        entry: "prisma-8-v7-command",
        detail: `${floating ? `"${a}" lets a fresh install pick the newest prisma CLI. On December 11, 2026 npm's latest tag for prisma was a Prisma 8 release candidate (8.0.0-rc.43). ` : ""}Prisma 8 has no prisma generate, prisma db push or prisma migrate dev, so they stop with CLI.V7_COMMAND ("is a Prisma 7 command and is not available in Prisma 8") while your app still uses the Prisma ${vb.major} client.`,
        fix: [`npm install --save-dev --save-exact prisma@${pin}`, "Commit package.json and package-lock.json together, then run npx prisma generate"],
        rule: rule("prisma", "prisma-8-v7-command"),
        link: { href: `${FIXER.prisma.href}#prisma-8-v7-command`, label: "Full entry in the Prisma error fixer" },
        cta: FIXER.prisma.cta
      });
    } else if (va && vb && (va.major !== vb.major || va.minor !== vb.minor || va.patch !== vb.patch))
      out2.push({
        severity: "warn",
        title: `prisma and @prisma/client differ (${a} vs ${b})`,
        detail: "The CLI that generates the client and the runtime package should be the same version. Prisma's upgrade steps install both together.",
        fix: ["Install both at the same version, e.g. npm pkg set devDependencies.prisma=<version> dependencies.@prisma/client=<version>", "npm install, then npx prisma generate"],
        link: { href: FIXER.prisma.href, label: "Prisma error fixer" },
        cta: FIXER.prisma.cta
      });
    else if (b && !a)
      out2.push({ severity: "info", title: "@prisma/client without the prisma CLI", detail: "prisma generate needs the prisma package (usually a devDependency) at the same version as @prisma/client.", link: { href: FIXER.prisma.href, label: "Prisma error fixer" } });
  }
  if (has("stripe")) {
    stack.push("Stripe");
    const e = entryById("stripe", "no-signatures-found");
    out2.push({
      severity: "info",
      title: `${show("stripe", deps.stripe)}: check the webhook route`,
      entry: "no-signatures-found",
      detail: `The most common Stripe failure in the App Router is "No signatures found matching the expected signature": the handler parsed the body before verifying it. Read it once with await req.text() and pass that to constructEvent. Checked on ${VERSIONS4}.`,
      fix: e?.fix.slice(0, 3),
      rule: rule("stripe", "no-signatures-found"),
      link: { href: FIXER.stripe.href, label: `Stripe webhook fixer (${HOOK_ERRORS.length} failures)` },
      cta: FIXER.stripe.cta
    });
  }
  const order = { warn: 0, info: 1, ok: 2 };
  out2.sort((x, y) => order[x.severity] - order[y.severity]);
  return { name: pkg.name, deps: Object.keys(deps).length, findings: out2, stack };
}
function checkEnv(text) {
  const r = analyze(text);
  return { leaks: r.leaks, warns: r.warns, vars: r.vars, findings: r.findings.filter((f) => f.severity === "leak" || f.severity === "warn").slice(0, 4) };
}
function looksLikeMiddleware(text) {
  return /export\s+(default\s+)?(async\s+)?function\s+middleware\b|as\s+middleware\s*\}|export\s+const\s+middleware\s*=|next-auth\/middleware/.test(text);
}
function checkMiddleware(text) {
  return convert(text);
}

// ../vibeboot-doctor/src/cli.ts
var VERSION = "0.1.30";
var SITE = "https://vibeboot.dev";
var ref = (p) => /^https?:\/\//i.test(p) ? p : `${SITE}${p}${p.includes("?") ? "&" : "?"}ref=cli`;
var fixUrl = (h) => ref(`/fix/${h.tool}/${h.id}`);
var tty = process.stdout.isTTY && !process.env.NO_COLOR;
var c = (code) => (s) => tty ? `\x1B[${code}m${s}\x1B[0m` : s;
var green = c("38;2;57;255;20");
var red = c("31");
var yellow = c("33");
var dim = c("2");
var bold = c("1");
var out = [];
var say = (s = "") => out.push(s);
var wrap = (s, ind = "    ", w = Math.min(process.stdout.columns || 88, 100)) => {
  const words = s.split(/\s+/);
  const lines = [];
  let cur = "";
  for (const wd of words) {
    if ((ind + cur + " " + wd).length > w && cur) {
      lines.push(ind + cur);
      cur = wd;
    } else cur = cur ? cur + " " + wd : wd;
  }
  if (cur) lines.push(ind + cur);
  return lines.join("\n");
};
var tag = { warn: yellow("WARN"), info: dim("INFO"), ok: green(" OK "), leak: red("LEAK") };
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
function printHit(h, i) {
  say(`${green(`${i + 1}.`)} ${bold(h.name)} ${dim(`(${h.fixer}, ${h.where})`)}`);
  say(wrap(h.means));
  h.fix.forEach((f) => say(wrap(`- ${f}`, "    ")));
  if (h.code) {
    say(dim(`    ${h.code.file}:`));
    h.code.body.split("\n").forEach((l) => say(dim(`      ${l}`)));
  }
  say(`    ${dim("Prompt for your agent:")}`);
  say(wrap(h.prompt, "      "));
  say(`    ${dim("Verified on")} ${h.versions}, ${h.verified}. ${dim("Full fix:")} ${fixUrl(h)}`);
  if (h.tool === "nextjs" && h.id === "typescript-7-baseurl-removed") say(`    ${dim("More than baseUrl? Check the whole tsconfig.json:")} ${ref("/tools/typescript-7-tsconfig-checker")}`);
  say();
}
function errorMode(text, json) {
  const hits = matchErrors(text, 3);
  if (json) {
    console.log(JSON.stringify({ mode: "error", matches: hits.map((h) => ({ ...h, url: fixUrl(h) })) }, null, 2));
    return hits.length ? 0 : 1;
  }
  if (!hits.length) {
    say(`No match among ${ENTRY_COUNT} known Next.js, Auth.js, Prisma and Stripe webhook errors.`);
    if (/Cannot find name '(describe|it|test|expect|vi|suite|beforeEach|afterEach|beforeAll|afterAll)'/.test(text) && (/TS2582|TS2593|test runner/.test(text) || /Cannot find name '(vi|describe|beforeEach|afterEach|beforeAll|afterAll)'/.test(text))) {
      say("This looks like a Vitest test file that uses describe, it, expect or vi without importing them.");
      say(wrap(`- Import them in that file: import { describe, it, expect, vi } from "vitest" (only the ones it uses). Or, to keep globals, set test: { globals: true } in vitest.config and add "vitest/globals" to compilerOptions.types in tsconfig.json.`, "  "));
      say(wrap(`- If vitest is installed, this is not a missing package. A missing runner gives TS2307 Cannot find module 'vitest' instead.`, "  "));
      say(wrap(`- Then npx tsc --noEmit, npm test and npm run build. Scan the project to find every such file: npx github:vibeboot/vibeboot-doctor`, "  "));
    }
    say(dim(`Paste the first error line plus a few lines after it. Browse every fix: ${ref("/fix")}`));
  } else {
    say(bold(`Best match${hits.length > 1 ? "es" : ""} for your error:`));
    say();
    hits.forEach(printHit);
  }
  return hits.length ? 0 : 1;
}
function readIf(p) {
  try {
    return fs.readFileSync(p, "utf8");
  } catch {
    return null;
  }
}
function gitTracked(dir, files) {
  if (!files.length) return [];
  try {
    const r = execFileSync("git", ["-C", dir, "ls-files", "--", ...files], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return r.split("\n").filter(Boolean);
  } catch {
    return [];
  }
}
function inGitRepo(dir) {
  try {
    return execFileSync("git", ["-C", dir, "rev-parse", "--is-inside-work-tree"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() === "true";
  } catch {
    return false;
  }
}
function gitNotIgnored(dir, files) {
  if (!files.length) return [];
  try {
    const r = spawnSync("git", ["-C", dir, "check-ignore", "--", ...files], { encoding: "utf8" });
    if (r.status !== 0 && r.status !== 1) return null;
    const ignored = new Set(r.stdout.split("\n").filter(Boolean));
    return files.filter((f) => !ignored.has(f));
  } catch {
    return null;
  }
}
function gitignoreCovers(gitignore, file) {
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
    const re = new RegExp("^" + line.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*/g, "\0").replace(/\*/g, "[^/]*").replace(/\u0000/g, ".*").replace(/\?/g, "[^/]") + "$");
    const hit = parts.some((_, i) => {
      if (dirOnly && i === parts.length - 1) return false;
      return re.test(anchored ? parts.slice(0, i + 1).join("/") : parts[i]);
    });
    if (hit) ignored = !negate;
  }
  return ignored;
}
var SRC_SKIP = /* @__PURE__ */ new Set(["node_modules", ".next", ".git", "out", "build", "dist", "coverage", ".vercel", ".turbo", ".netlify", "public"]);
var SRC_EXT = /\.(tsx?|jsx?|mjs|cjs)$/;
var stripComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).replace(/(^|[^:"'`\\])\/\/[^\n]*/g, (m, a) => a + " ".repeat(m.length - a.length));
function blankNonCode(text) {
  const o = text.split("");
  let i = 0;
  const blank = (from, to) => {
    for (let k = from; k < to; k++) if (o[k] !== "\n") o[k] = " ";
  };
  while (i < text.length) {
    const ch = text[i], nx = text[i + 1];
    if (ch === "/" && nx === "/") {
      const e = text.indexOf("\n", i);
      const end = e < 0 ? text.length : e;
      blank(i, end);
      i = end;
    } else if (ch === "/" && nx === "*") {
      const e = text.indexOf("*/", i + 2);
      const end = e < 0 ? text.length : e + 2;
      blank(i, end);
      i = end;
    } else if (ch === '"' || ch === "'" || ch === "`") {
      let j = i + 1;
      while (j < text.length && text[j] !== ch && !(ch !== "`" && text[j] === "\n")) j += text[j] === "\\" ? 2 : 1;
      blank(i + 1, Math.min(j, text.length));
      i = j + 1;
    } else i++;
  }
  return o.join("");
}
function findEnvDestructures(text) {
  const hits = [];
  const code = blankNonCode(text);
  const re = /\b(?:const|let|var)\s*\{([^{}]*)\}\s*=\s*process\.env\b(?!\s*\.)/g;
  for (let m; m = re.exec(code); ) {
    const names = [...new Set(m[1].match(/\bNEXT_PUBLIC_[A-Za-z0-9_]+/g) ?? [])];
    if (names.length) hits.push({ line: code.slice(0, m.index).split("\n").length, names });
  }
  return hits;
}
var CLIENT_ENV_OK = (name) => /^(?:NEXT_PUBLIC_|__NEXT)/.test(name) || ["NODE_ENV", "NEXT_RUNTIME", "NEXT_DEPLOYMENT_ID", "TURBOPACK"].includes(name);
function findServerEnvReads(text, allowed = /* @__PURE__ */ new Set()) {
  const code = blankNonCode(text);
  const byLine = /* @__PURE__ */ new Map();
  const add = (index, name) => {
    if (!name || CLIENT_ENV_OK(name) || allowed.has(name)) return;
    const line = code.slice(0, index).split("\n").length;
    const l = byLine.get(line) ?? [];
    if (!l.includes(name)) l.push(name);
    byLine.set(line, l);
  };
  const dot = /\bprocess\.env\s*\??\.\s*([A-Za-z_$][\w$]*)/g;
  for (let m; m = dot.exec(code); ) add(m.index, m[1]);
  const des = /\b(?:const|let|var)\s*\{([^{}]*)\}\s*=\s*process\.env\b(?!\s*\??\.)/g;
  for (let m; m = des.exec(code); ) for (const part of m[1].split(",")) {
    const key = part.split(/[:=]/)[0].trim();
    if (/^[A-Za-z_$][\w$]*$/.test(key)) add(m.index, key);
  }
  return [...byLine].sort((a, b) => a[0] - b[0]).map(([line, names]) => ({ line, names }));
}
function nextConfigEnvKeys(text) {
  const keys = /* @__PURE__ */ new Set();
  const m = /(?:^|[{,\s])env\s*(:|,|\})/m.exec(text.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, ""));
  if (!m) return { keys, unknown: false };
  const t = text.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, "");
  if (m[1] !== ":") return { keys, unknown: true };
  let i = m.index + m[0].length;
  while (/\s/.test(t[i] ?? "")) i++;
  if (t[i] !== "{") return { keys, unknown: true };
  let depth = 0, j = i;
  for (; j < t.length; j++) {
    if (t[j] === "{") depth++;
    else if (t[j] === "}" && --depth === 0) break;
  }
  const body = t.slice(i + 1, j);
  if (/\.\.\./.test(body)) return { keys, unknown: true };
  let d = 0, top = "";
  for (const ch of body) {
    if ("{[(".includes(ch)) d++;
    else if ("}])".includes(ch)) d--;
    else if (d === 0) top += ch;
  }
  for (const k of top.matchAll(/(?:^|,)\s*["'`]?([A-Za-z_$][\w$]*)["'`]?\s*(?=[:,]|$)/g)) keys.add(k[1]);
  return { keys, unknown: false };
}
var AI_CALL = /\b(?:streamText|streamObject|streamUI|generateText|generateObject)\s*\(|\.(?:toUIMessageStreamResponse|toDataStreamResponse|toTextStreamResponse)\s*\(|from\s*["'](?:ai|@ai-sdk\/[\w-]+)["']/;
var isSegmentFile = (rel) => /(?:^|\/)app\/(?:.*\/)?(?:route|page|layout)\.(?:tsx?|jsx?|mjs)$/.test(rel);
function findAiRouteLimits(text, minSeconds = 60) {
  const code = stripComments(text);
  if (!AI_CALL.test(code)) return {};
  const lineOf = (i) => code.slice(0, i).split("\n").length;
  const r = {};
  const md = /\bexport\s+const\s+maxDuration\s*(?::\s*number\s*)?=\s*(\d+(?:_\d+)*)\b/.exec(code);
  if (md) {
    const seconds = Number(md[1].replace(/_/g, ""));
    if (seconds < minSeconds) r.maxDuration = { line: lineOf(md.index), seconds };
  }
  const edge = /\bexport\s+const\s+runtime\s*(?::\s*string\s*)?=\s*["'](?:experimental-)?edge["']/.exec(code);
  if (edge) r.edge = { line: lineOf(edge.index) };
  return r;
}
function findTextStreamLoops(text) {
  const code = blankNonCode(text);
  if (!/\bstreamText\s*\(/.test(code) || /\bonError\b/.test(code)) return [];
  const lines = [];
  const re = /\bfor\s+await\s*\(\s*(?:const|let|var)?\s*[\w$]+\s+of\s+[\w$.?]*\btextStream\b/g;
  for (let m; m = re.exec(code); ) lines.push(code.slice(0, m.index).split("\n").length);
  return lines;
}
function findStripePriceIds(text) {
  const hits = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i], nx = text[i + 1];
    if (ch === "/" && nx === "/") {
      const e = text.indexOf("\n", i);
      i = e < 0 ? text.length : e;
    } else if (ch === "/" && nx === "*") {
      const e = text.indexOf("*/", i + 2);
      i = e < 0 ? text.length : e + 2;
    } else if (ch === '"' || ch === "'" || ch === "`") {
      let j = i + 1;
      while (j < text.length && text[j] !== ch && !(ch !== "`" && text[j] === "\n")) j += text[j] === "\\" ? 2 : 1;
      const body = text.slice(i + 1, j);
      if (/^price_[A-Za-z0-9]{14,}$/.test(body)) hits.push({ line: text.slice(0, i).split("\n").length, id: body });
      i = j + 1;
    } else i++;
  }
  return hits;
}
function findParsedWebhookBodies(text, rel = "") {
  const code = blankNonCode(text);
  const hits = [];
  const re = /\.constructEvent(?:Async)?\s*\(/g;
  const lineOf = (i) => code.slice(0, i).split("\n").length;
  const nextRoute = /(?:^|\/)(?:app|pages)\//.test(rel);
  for (let m; m = re.exec(code); ) {
    let i = m.index + m[0].length, depth = 0;
    const start = i;
    for (; i < code.length; i++) {
      const ch = code[i];
      if ("([{".includes(ch)) depth++;
      else if (")]}".includes(ch)) {
        if (!depth) break;
        depth--;
      } else if (ch === "," && !depth) break;
    }
    const arg = code.slice(start, i).trim();
    let why = "";
    if (/^JSON\.stringify\s*\(/.test(arg)) why = "re-stringified JSON (JSON.stringify), which never matches the bytes Stripe signed";
    else if (/^(?:await\s+)?[\w$.]+\.json\s*\(\s*\)$/.test(arg)) why = "a parsed object from .json()";
    else if (/^[A-Za-z_$][\w$]*$/.test(arg)) {
      const decl = new RegExp(`\\b(?:const|let|var)\\s+${arg.replace(/\$/g, "\\$")}\\s*(?::[^=]+)?=\\s*(await\\s+[\\w$.]+\\.json\\s*\\(\\s*\\)|JSON\\.(?:parse|stringify)\\s*\\()`).exec(code);
      if (decl) why = decl[1].startsWith("JSON.stringify") ? "re-stringified JSON (JSON.stringify), which never matches the bytes Stripe signed" : decl[1].startsWith("JSON.parse") ? "a parsed object (JSON.parse)" : `${arg}, a parsed object from .json()`;
    } else if (nextRoute && /^[\w$]+\.body$/.test(arg) && !/\b(?:express|bodyParser)\.raw\s*\(/.test(code)) why = `${arg}, which in Next.js is a parsed object (Pages Router) or a stream (App Router), not the raw text`;
    if (!why) {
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
function findPrismaClients(text) {
  const code = blankNonCode(text);
  const hits = [];
  const cached = /\bglobal(?:This)?\b|\bnew\s+(?:Weak)?Map\b|\bPrismaD1\b/.test(code);
  const re = /\bnew\s+PrismaClient\s*\(/g;
  for (let m; m = re.exec(code); ) {
    const before = code.slice(0, m.index);
    let depth = 0;
    for (const ch of before) {
      if (ch === "{") depth++;
      else if (ch === "}") depth = Math.max(0, depth - 1);
    }
    const local = depth > 0 && /\b(?:const|let|var)\s+[A-Za-z_$][\w$]*\s*(?::[^=;]+)?=\s*$/.test(before);
    hits.push({ line: before.split("\n").length, local, cached });
  }
  return hits;
}
var BROWSER_GLOBAL = /(?<![\w$.])(window|document|localStorage|sessionStorage|navigator)\s*(?:\?\.|\.|\[)/g;
function findBrowserGlobals(text) {
  const code = blankNonCode(text);
  const hits = [];
  const lineAt = (i) => code.slice(0, i).split("\n").length;
  const inState = [];
  const st = /\buseState\b\s*(?:<[^()]*?>)?\s*\(/g;
  for (let m; m = st.exec(code); ) {
    const start = m.index + m[0].length;
    let depth = 1, j = start;
    for (; j < code.length && depth > 0; j++) {
      if (code[j] === "(") depth++;
      else if (code[j] === ")") depth--;
    }
    const arg = code.slice(start, j - 1);
    inState.push([start, j]);
    if (/\btypeof\b/.test(arg)) continue;
    const g2 = new RegExp(BROWSER_GLOBAL.source, "g");
    const b = g2.exec(arg);
    if (b) hits.push({ line: lineAt(start + b.index), name: b[1], kind: "state" });
  }
  const g = new RegExp(BROWSER_GLOBAL.source, "g");
  for (let m; m = g.exec(code); ) {
    if (inState.some(([a, b]) => m.index >= a && m.index < b)) continue;
    const before = code.slice(0, m.index);
    let depth = 0;
    for (const ch of before) {
      if (ch === "{") depth++;
      else if (ch === "}") depth = Math.max(0, depth - 1);
    }
    if (depth > 0) continue;
    const stmt = before.slice(Math.max(before.lastIndexOf(";"), before.lastIndexOf("}")) + 1);
    if (/=>|\bfunction\b|\btypeof\b|\bclass\b/.test(stmt)) continue;
    hits.push({ line: lineAt(m.index), name: m[1], kind: "top" });
  }
  return hits;
}
function findUncoveredInstallScripts(pkgText, lockText, platform = process.platform, arch = process.arch) {
  let pkg, lock;
  try {
    pkg = JSON.parse(pkgText);
    lock = JSON.parse(lockText);
  } catch {
    return [];
  }
  if (!lock || typeof lock.packages !== "object" || !lock.packages) return [];
  const allow = pkg && typeof pkg.allowScripts === "object" && pkg.allowScripts && !Array.isArray(pkg.allowScripts) ? Object.keys(pkg.allowScripts) : [];
  const fits = (list, v) => {
    if (!Array.isArray(list) || !list.length) return true;
    const neg = list.filter((x) => x.startsWith("!")).map((x) => x.slice(1)), pos = list.filter((x) => !x.startsWith("!"));
    return !neg.includes(v) && (!pos.length || pos.includes(v));
  };
  const EXACT = /^v?\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/;
  const covered = (name, version) => allow.some((k) => {
    if (k === name) return true;
    if (!k.startsWith(name + "@")) return false;
    const spec = k.slice(name.length + 1).trim();
    if (spec === "" || spec === "*") return true;
    const alts = spec.split("||").map((x) => x.trim());
    if (alts.length === 1) return spec === version;
    return alts.every((x) => EXACT.test(x)) && alts.some((x) => x.replace(/^v/, "") === version);
  });
  const seen = /* @__PURE__ */ new Map();
  for (const [key, e] of Object.entries(lock.packages)) {
    if (!key || !e || !e.hasInstallScript || e.link || e.inBundle) continue;
    const i = key.lastIndexOf("node_modules/");
    if (i < 0) continue;
    const reg = typeof e.resolved === "string" ? /^https?:\/\/[^/]+\/(.+)\/-\/[^/]+-(\d[^/]*)\.tgz(?:[?#].*)?$/.exec(e.resolved) : null;
    const name = reg ? decodeURIComponent(reg[1]) : key.slice(i + "node_modules/".length);
    const version = String(e.version ?? (reg ? reg[2] : ""));
    if (!fits(e.os, platform) || !fits(e.cpu, arch)) continue;
    if (!covered(name, version) && !seen.has(`${name}@${version}`)) seen.set(`${name}@${version}`, name);
  }
  return [...seen.entries()].map(([nv, name]) => ({ name, version: nv.slice(name.length + 1) })).sort((a, b) => a.name.localeCompare(b.name));
}
var isScriptFile = (rel) => /(?:^|\/)(?:prisma|scripts?)\/|(?:^|\/)seed\.[cm]?[jt]s$/.test(rel);
var isTestFile = (rel) => /(?:^|\/)(?:__tests__|tests?|e2e|fixtures?|__mocks__)\/|\.(?:test|spec)\.[cm]?[jt]sx?$/.test(rel);
var isClientFile = (text) => /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*["']use client["']/.test(text);
var TEST_RUNNERS = ["vitest", "@jest/globals", "@playwright/test"];
var isRunnerFile = (rel) => /\.[cm]?tsx?$/.test(rel) && !/\.d\.[cm]?ts$/.test(rel) && (isTestFile(rel) || /(?:^|\/)(?:vitest|vite|jest|playwright)\.(?:config|setup|workspace)[\w.-]*\.[cm]?tsx?$/.test(rel));
function findRunnerImports(text) {
  const t = stripComments(text);
  const out2 = [];
  const re = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["'](vitest|@jest\/globals|@playwright\/test)(?:\/[^"'\s]*)?["']/g;
  for (let m; m = re.exec(t); ) if (!out2.some((o) => o.pkg === m[1])) out2.push({ line: t.slice(0, m.index).split("\n").length, pkg: m[1] });
  return out2;
}
function parseJsonc(text) {
  let out2 = "", i = 0;
  while (i < text.length) {
    const c2 = text[i];
    if (c2 === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out2 += text.slice(i, j + 1);
      i = j + 1;
    } else if (c2 === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
    } else if (c2 === "/" && text[i + 1] === "*") {
      const e = text.indexOf("*/", i + 2);
      i = e < 0 ? text.length : e + 2;
    } else {
      out2 += c2;
      i++;
    }
  }
  return JSON.parse(out2.replace(/,(\s*[}\]])/g, "$1"));
}
var tsGlob = (pat) => {
  const p = pat.replace(/^\.\//, "").replace(/\/+$/, "");
  const segs = p.split("/");
  if (!/[*?]/.test(p) && !/\.[a-z0-9]+$/i.test(segs[segs.length - 1])) return (rel) => rel === p || rel.startsWith(p + "/");
  const re = new RegExp("^" + segs.map((seg, i) => {
    const last = i === segs.length - 1;
    if (seg === "**") return last ? ".*" : "(?:[^/]+/)*";
    return seg.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]") + (last ? "" : "/");
  }).join("") + "$");
  return (rel) => re.test(rel);
};
function tsconfigCovers(tsText, rel) {
  if (tsText == null) return null;
  let j;
  try {
    j = parseJsonc(tsText);
  } catch {
    return null;
  }
  if (!j || typeof j !== "object") return null;
  if (j.include === void 0 && j.extends !== void 0) return null;
  const inc = Array.isArray(j.include) ? j.include.filter((x) => typeof x === "string") : j.files ? [] : ["**/*"];
  const exc = Array.isArray(j.exclude) ? j.exclude.filter((x) => typeof x === "string") : [];
  const files = Array.isArray(j.files) ? j.files.filter((x) => typeof x === "string").map((f) => f.replace(/^\.\//, "")) : [];
  if (files.includes(rel)) return true;
  return inc.some((p) => tsGlob(p)(rel)) && !exc.some((p) => tsGlob(p)(rel));
}
var TEST_GLOBALS = ["suite", "test", "describe", "it", "expect", "expectTypeOf", "assertType", "assert", "vitest", "vi", "beforeAll", "afterAll", "beforeEach", "afterEach", "aroundEach", "aroundAll", "onTestFailed", "onTestFinished"];
function stripCode(text) {
  let out2 = "", i = 0;
  const n = text.length;
  let prev = "";
  while (i < n) {
    const c2 = text[i];
    if (c2 === "/" && text[i + 1] === "/") {
      while (i < n && text[i] !== "\n") {
        out2 += " ";
        i++;
      }
      continue;
    }
    if (c2 === "/" && text[i + 1] === "*") {
      const e = text.indexOf("*/", i + 2);
      const end = e < 0 ? n : e + 2;
      out2 += text.slice(i, end).replace(/[^\n]/g, " ");
      i = end;
      continue;
    }
    if (c2 === '"' || c2 === "'" || c2 === "`") {
      out2 += c2;
      i++;
      while (i < n && text[i] !== c2) {
        if (text[i] === "\\") {
          out2 += "  ";
          i += 2;
          continue;
        }
        if (text[i] === "\n" && c2 !== "`") break;
        out2 += text[i] === "\n" ? "\n" : " ";
        i++;
      }
      if (i < n) {
        out2 += text[i];
        i++;
      }
      prev = c2;
      continue;
    }
    if (c2 === "/" && (prev === "" || "(,=:[!&|?{};+-*%<>~^".includes(prev))) {
      let j = i + 1, cls = false, ok = false;
      while (j < n && text[j] !== "\n") {
        if (text[j] === "\\") {
          j += 2;
          continue;
        }
        if (text[j] === "[") cls = true;
        else if (text[j] === "]") cls = false;
        else if (text[j] === "/" && !cls) {
          ok = true;
          break;
        }
        j++;
      }
      if (ok) {
        out2 += "/" + " ".repeat(j - i - 1) + "/";
        i = j + 1;
        prev = "/";
        continue;
      }
    }
    out2 += c2;
    if (!/\s/.test(c2)) prev = c2;
    i++;
  }
  return out2;
}
function findUndeclaredTestGlobals(text) {
  const code = stripCode(text);
  const names = TEST_GLOBALS.join("|");
  const declared = /* @__PURE__ */ new Set();
  for (const m of code.matchAll(/\b(?:import|export)\s+(?:type\s+)?([^;]*?)\s+from\b/g)) {
    const clause = m[1];
    const braces = clause.match(/\{([\s\S]*)\}/);
    if (braces) for (const part of braces[1].split(",")) {
      const bits = part.trim().replace(/^type\s+/, "").split(/\s+as\s+/);
      const local = (bits[1] ?? bits[0]).trim();
      if (local) declared.add(local);
    }
    const def = clause.replace(/\{[\s\S]*\}/, "").replace(/,/g, " ").trim().split(/\s+/)[0];
    if (def && def !== "*" && /^[\w$]+$/.test(def)) declared.add(def);
    const star = clause.match(/\*\s+as\s+([\w$]+)/);
    if (star) declared.add(star[1]);
  }
  for (const m of code.matchAll(/\b(?:const|let|var|function|class)\s+([\w$]+)/g)) declared.add(m[1]);
  for (const m of code.matchAll(/\b(?:const|let|var)\s*\{([^}]*)\}/g)) for (const part of m[1].split(",")) {
    const bits = part.split(":");
    const local = (bits[1] ?? bits[0]).split("=")[0].trim();
    if (local) declared.add(local);
  }
  for (const m of code.matchAll(/\bdeclare\s+(?:const|let|var|function)\s+([\w$]+)/g)) declared.add(m[1]);
  const re = new RegExp(`(^|[^\\w$.'"\`])(${names})\\b(?=\\s*(?:\\.\\w+)*\\s*\\()`, "g");
  for (let m; m = re.exec(code); ) {
    const name = m[2];
    if (declared.has(name)) continue;
    return { name, line: code.slice(0, m.index + m[1].length).split("\n").length };
  }
  return null;
}
function vitestGlobalsTyped(abs, tsText) {
  if (tsText == null) return false;
  let j;
  try {
    j = parseJsonc(tsText);
  } catch {
    return null;
  }
  const types = j?.compilerOptions?.types;
  if (Array.isArray(types) && types.some((t) => typeof t === "string" && /^(vitest\/globals|@jest\/globals|jest|mocha)$/.test(t))) return true;
  if (types === void 0 && j?.extends !== void 0) return null;
  const stack = [""];
  let seen = 0;
  while (stack.length && seen < 4e3) {
    const rel = stack.pop();
    let ents;
    try {
      ents = fs.readdirSync(path.join(abs, rel), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of ents) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      seen++;
      if (e.isDirectory()) {
        if (!SRC_SKIP.has(e.name) && !e.name.startsWith(".")) stack.push(r);
      } else if (e.isFile() && /\.d\.[cm]?ts$/.test(e.name)) {
        const t = readIf(path.join(abs, r)) ?? "";
        if (/\/\/\/\s*<reference\s+(?:types|path)\s*=\s*["'][^"']*(?:vitest\/globals|@jest\/globals|jest|mocha)/.test(t)) return true;
        if (/\bdeclare\s+(?:const|let|var|function)\s+(?:describe|it|test|expect|vi)\b/.test(t)) return true;
        if (/\b(?:vitest\/globals|@jest\/globals)\b/.test(t) && /\bimport\b/.test(t)) return true;
      }
    }
  }
  return false;
}
function tsBaseUrlProblem(tsText, spec, installed) {
  if (tsText == null) return null;
  let j;
  try {
    j = parseJsonc(tsText);
  } catch {
    return null;
  }
  const co = j && typeof j === "object" ? j.compilerOptions : void 0;
  if (!co || typeof co !== "object" || co.baseUrl === void 0) return null;
  const line = stripCommentsKeepStrings(tsText).match(/^[\s\S]*?"baseUrl"\s*:/)?.[0].split("\n").length ?? 1;
  const inst = installed ? parseVer(installed)?.major ?? null : null;
  const float = !!spec && /^(latest|next|\*|x)$/i.test(spec.trim());
  const sv = spec ? parseVer(spec)?.major ?? null : null;
  if (inst != null ? inst >= 7 : sv != null && sv >= 7 || float)
    return { line, ts: 7, why: inst != null ? `typescript ${installed} is installed` : float ? `package.json asks for typescript "${spec}", which installs TypeScript 7 (npm's latest typescript since July 8, 2026)` : `package.json asks for typescript ${spec}` };
  if ((inst != null ? inst === 6 : sv === 6) && co.ignoreDeprecations !== "6.0")
    return { line, ts: 6, why: inst != null ? `typescript ${installed} is installed` : `package.json asks for typescript ${spec}` };
  return null;
}
function stripCommentsKeepStrings(text) {
  let out2 = "", i = 0;
  while (i < text.length) {
    const c2 = text[i];
    if (c2 === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out2 += text.slice(i, j + 1);
      i = j + 1;
    } else if (c2 === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") {
        out2 += " ";
        i++;
      }
    } else if (c2 === "/" && text[i + 1] === "*") {
      const e = text.indexOf("*/", i + 2);
      const end = e < 0 ? text.length : e + 2;
      out2 += text.slice(i, end).replace(/[^\n]/g, " ");
      i = end;
    } else {
      out2 += c2;
      i++;
    }
  }
  return out2;
}
function installedVersion(from, pkgName) {
  for (let d = from; ; d = path.dirname(d)) {
    const t = readIf(path.join(d, "node_modules", pkgName, "package.json"));
    if (t) try {
      const v = JSON.parse(t)?.version;
      return typeof v === "string" ? v : null;
    } catch {
      return null;
    }
    if (path.dirname(d) === d) return null;
  }
}
function runnerAvailable(abs, from, pkgName) {
  for (let d = from; ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, "node_modules", pkgName, "package.json"))) return true;
    if (d.length > abs.length && d.startsWith(abs)) {
      const t = readIf(path.join(d, "package.json"));
      if (t) try {
        const j = JSON.parse(t);
        if (["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"].some((k) => j?.[k]?.[pkgName])) return true;
      } catch {
      }
    }
    if (path.dirname(d) === d) return false;
  }
}
function sourceFiles(root, max = 4e3) {
  const outFiles = [];
  const stack = [""];
  while (stack.length && outFiles.length < max) {
    const rel = stack.pop();
    let ents;
    try {
      ents = fs.readdirSync(path.join(root, rel), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of ents) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!SRC_SKIP.has(e.name) && !e.name.startsWith(".")) stack.push(r);
      } else if (e.isFile() && SRC_EXT.test(e.name) && !/\.d\.ts$/.test(e.name)) outFiles.push(r);
    }
  }
  return outFiles.sort();
}
function projectMode(dir, json) {
  const abs = path.resolve(dir);
  const pkgText = readIf(path.join(abs, "package.json"));
  if (pkgText == null) {
    console.error(`No package.json in ${abs}. Run this in your project folder, or pass an error message in quotes.`);
    return 2;
  }
  const findings = [];
  const pkg = checkPackageJson(pkgText);
  let stack = [];
  if ("error" in pkg) findings.push({ severity: "warn", title: "package.json didn't parse", detail: pkg.error, file: "package.json" });
  else {
    stack = pkg.stack;
    pkg.findings.forEach((f) => findings.push({ severity: f.severity, title: f.title, detail: f.detail, fix: f.fix, file: "package.json", url: f.entry && f.link ? ref(f.link.href.startsWith("/tools/") && f.link.href.includes("#") ? `/fix/${toolOf(f.link.href)}/${f.entry}` : f.link.href) : f.link ? ref(f.link.href) : void 0 }));
  }
  const envNames = fs.readdirSync(abs).filter((n2) => /^\.env(\..+)?$/.test(n2) && !/\.(example|sample|template)$/.test(n2));
  let leaks = 0;
  for (const n2 of envNames) {
    const t = readIf(path.join(abs, n2));
    if (t == null) continue;
    const r = checkEnv(t);
    leaks += r.leaks;
    r.findings.forEach((f) => findings.push({ severity: f.severity === "leak" ? "leak" : "warn", title: `${n2}:${f.line} ${f.key} (${f.masked})`, detail: `${f.title}. ${f.detail}`, fix: f.fix ? [f.fix] : void 0, file: n2, url: ref("/tools/env-leak-checker") }));
  }
  const tracked = gitTracked(abs, envNames);
  if (tracked.length)
    findings.push({ severity: "leak", title: `Committed to git: ${tracked.join(", ")}`, detail: "Anyone with the repo can read these values. Remove the file from git, add .env* to .gitignore, and rotate every key that was in it (it stays in git history).", fix: [`git rm --cached ${tracked.join(" ")}`, "echo '.env*' >> .gitignore  (keep .env.example if you have one: add !.env.example)", "Rotate the keys in each provider's dashboard"], url: ref("/tools/env-leak-checker") });
  else if (envNames.length) {
    const exposed = (inGitRepo(abs) ? gitNotIgnored(abs, envNames) : null) ?? envNames.filter((n2) => !gitignoreCovers(readIf(path.join(abs, ".gitignore")) ?? "", n2));
    if (exposed.length) findings.push({ severity: "warn", title: `.gitignore doesn't cover ${exposed.join(", ")}`, detail: `${exposed.join(", ")} ${exposed.length === 1 ? "isn't" : "aren't"} ignored by git, so one git add . would commit your secrets.${exposed.includes(".env") ? " A rule like .env*.local only covers the .local files." : ""}`, fix: ["Add .env* to .gitignore (and !.env.example to keep the example)", "Check with: git check-ignore -v .env"], file: ".gitignore", url: ref("/tools/env-leak-checker") });
  }
  const personal = [".claude/settings.local.json", "CLAUDE.local.md"].filter((n2) => fs.existsSync(path.join(abs, n2)));
  const personalTracked = gitTracked(abs, personal);
  if (personalTracked.length)
    findings.push({ severity: "warn", title: `Personal Claude Code file committed: ${personalTracked.join(", ")}`, detail: "These hold your own permissions, allowed commands and notes, not team rules, so they don't belong in the repo (allowed commands can include tokens or private paths). Teammates also get your overrides.", fix: [`git rm --cached ${personalTracked.join(" ")}`, `Add ${personalTracked.join(" and ")} to .gitignore`, "Shared rules go in AGENTS.md or .claude/settings.json instead"], file: ".gitignore" });
  else if (personal.length) {
    const exposed = (inGitRepo(abs) ? gitNotIgnored(abs, personal) : null) ?? personal.filter((n2) => !gitignoreCovers(readIf(path.join(abs, ".gitignore")) ?? "", n2));
    if (exposed.length) findings.push({ severity: "warn", title: `.gitignore doesn't cover ${exposed.join(", ")}`, detail: `${exposed.length === 1 ? "This is a personal Claude Code file" : "These are personal Claude Code files"} (your own permissions, allowed commands or notes), so one git add . would commit ${exposed.length === 1 ? "it" : "them"} for everyone.`, fix: [`Add ${exposed.join(" and ")} to .gitignore`, `Check with: git check-ignore -v ${exposed[0]}`], file: ".gitignore" });
  }
  const nextMajor = (() => {
    try {
      const j = JSON.parse(pkgText);
      const sp = j?.dependencies?.next ?? j?.devDependencies?.next;
      return typeof sp === "string" ? parseVer(sp)?.major ?? null : null;
    } catch {
      return null;
    }
  })();
  if (nextMajor != null && nextMajor >= 16) {
    const old = [];
    for (const n2 of [".nvmrc", ".node-version", ".tool-versions"]) {
      const t = readIf(path.join(abs, n2));
      if (t == null) continue;
      const r = nodeVersionFileMax(t);
      if (r && belowNextNode(r.max)) old.push(`${n2} (${r.shown})`);
    }
    const wfDir = path.join(abs, ".github", "workflows");
    let wfs = [];
    try {
      wfs = fs.readdirSync(wfDir).filter((n2) => /\.ya?ml$/.test(n2)).sort();
    } catch {
    }
    for (const n2 of wfs) {
      const t = readIf(path.join(wfDir, n2));
      if (t == null) continue;
      t.split(/\r?\n/).forEach((line, i) => {
        const m = /^\s*(?:-\s+)?(node-version|node_version|node)\s*:\s*([^#]+?)\s*(?:#.*)?$/.exec(line);
        if (!m || m[2].includes("${{")) return;
        const items = m[2].startsWith("[") ? m[2].replace(/^\[|\]$/g, "").split(",") : [m[2]];
        const bad = items.map((x) => x.trim().replace(/^["']|["']$/g, "")).filter((x) => {
          if (!x) return false;
          const r = nodeVersionFileMax(x)?.max ?? nodeRangeMax(x);
          return r != null && belowNextNode(r);
        });
        if (bad.length) old.push(`.github/workflows/${n2}:${i + 1} (${bad.join(", ")})`);
      });
    }
    if (old.length)
      findings.push({ severity: "warn", title: `Node.js older than 20.9 set in ${old.join(", ")}`, detail: `Next.js ${nextMajor} needs Node.js 20.9 or newer, so next build and next dev stop right away wherever these files pick the version: nvm use, CI and some hosts read them (checked on next 16.4.5 with Node 18.20.8 and 20.8.1). The error reads: ${NEXT_NODE_ERROR}`, fix: ["Use Node 22 or 24: put 22 in .nvmrc (or .node-version), node-version: 22 in actions/setup-node", 'Set "engines": { "node": ">=22" } in package.json so every place agrees', "Then nvm use, npm ci and npm run build"], file: old[0].split(" ")[0].replace(/:\d+$/, "") });
    const nodeNow = /^\d+\.\d+\.\d+$/.test(process.env.VIBEBOOT_DOCTOR_NODE ?? "") ? process.env.VIBEBOOT_DOCTOR_NODE : process.versions.node;
    const [ma, mi] = nodeNow.split(".").map(Number);
    if (ma < 20 || ma === 20 && mi < 9)
      findings.push({ severity: "warn", title: `This shell runs Node.js ${nodeNow}, and Next.js ${nextMajor} needs 20.9 or newer`, detail: `npm run build and npm run dev stop here before building anything. The error reads: ${NEXT_NODE_ERROR.replace("18.20.8", nodeNow)}`, fix: ["Install Node 22 or 24 (nvm install 22 && nvm use 22), then npm ci and npm run build"] });
  }
  {
    let tsSpec;
    try {
      const j = JSON.parse(pkgText);
      const sp = j?.devDependencies?.typescript ?? j?.dependencies?.typescript;
      if (typeof sp === "string") tsSpec = sp;
    } catch {
    }
    const bu = tsBaseUrlProblem(readIf(path.join(abs, "tsconfig.json")), tsSpec, installedVersion(abs, "typescript"));
    if (bu?.ts === 7)
      findings.push({ severity: "warn", title: `tsconfig.json:${bu.line} sets baseUrl, which TypeScript 7 removed`, detail: `${bu.why}, so npx tsc and next build stop with: error TS5102: Option 'baseUrl' has been removed. Please remove it from your configuration. (Failed to type check). "ignoreDeprecations" doesn't help on 7 (checked on next 16.4.5 with typescript 7.0.2).`, fix: ['Delete "baseUrl" from compilerOptions in tsconfig.json', 'Start every paths target with ./ like "@/*": ["./src/*"] (or ["./*"] without a src folder)', 'Bare imports like "components/x"? Add "*": ["./src/*"] to paths', "Then npx tsc --noEmit and npm run build"], file: "tsconfig.json", url: ref("/fix/nextjs/typescript-7-baseurl-removed") });
    else if (bu?.ts === 6)
      findings.push({ severity: "warn", title: `tsconfig.json:${bu.line} sets baseUrl, which TypeScript 6 rejects`, detail: `${bu.why}, so npx tsc and next build stop with: error TS5101: Option 'baseUrl' is deprecated and will stop functioning in TypeScript 7.0 (Failed to type check, checked on next 16.4.5 with typescript 6.0.3). "ignoreDeprecations": "6.0" silences it on 6 only.`, fix: ['Delete "baseUrl" and start every paths target with ./ like "@/*": ["./src/*"]', 'Or for now add "ignoreDeprecations": "6.0" to compilerOptions (stops working on TypeScript 7)', "Then npx tsc --noEmit and npm run build"], file: "tsconfig.json", url: ref("/fix/nextjs/typescript-7-baseurl-removed") });
  }
  const lockText = readIf(path.join(abs, "package-lock.json"));
  if (lockText != null && !("error" in pkg)) {
    const unc = findUncoveredInstallScripts(pkgText, lockText);
    if (unc.length) {
      const scripts = (() => {
        try {
          return JSON.parse(pkgText).scripts ?? {};
        } catch {
          return {};
        }
      })();
      const prisma = unc.some((u) => ["@prisma/client", "prisma", "@prisma/engines"].includes(u.name));
      const ownGenerate = Object.entries(scripts).some(([k, v]) => ["postinstall", "prepare", "build"].includes(k) && typeof v === "string" && /prisma\s+generate/.test(v));
      const names = unc.map((u) => `${u.name}@${u.version}`);
      const list2 = names.slice(0, 5).join(", ") + (names.length > 5 ? ` and ${names.length - 5} more` : "");
      findings.push({
        severity: prisma && !ownGenerate ? "warn" : "info",
        title: `Install scripts not covered by allowScripts: ${list2}`,
        detail: `npm 12 skips these dependency scripts on install and still exits 0. npm 11.16 and newer only warn, so they run today but not on a machine or CI image with npm 12, and whatever they set up (a native binary, a generated client) is missing there.${prisma ? ownGenerate ? " Your own prisma generate script still creates the Prisma client, so this is a heads up." : " With Prisma and no prisma generate in your own scripts, the client is never generated and the first import fails with Cannot find module '.prisma/client/default' (checked with npm 12.2.3 and @prisma/client 6.19.3)." : ""}`,
        fix: ["Review the list: npm install-scripts ls", "Approve only what you need, name only so upgrades stay covered: npm install-scripts approve --no-allow-scripts-pin <pkg> (or deny <pkg> for the rest)", "Commit the allowScripts field in package.json, then run npm rebuild", ...prisma && !ownGenerate ? ['Prisma: also add "postinstall": "prisma generate" to your scripts'] : []],
        file: "package.json",
        url: ref("/fix/nextjs/npm-install-scripts-blocked")
      });
    }
  }
  const client = [], server = [];
  const shortAi = [], edgeAi = [], textLoops = [];
  const priceIds = [];
  const rawBody = [];
  const prismaLocal = [], prismaFiles = [];
  const serverEnvInClient = [];
  const browserState = [], browserTopClient = [], browserTopOther = [];
  const runnerImports = [];
  const globalTests = [];
  const cfgName = ["next.config.ts", "next.config.mjs", "next.config.js", "next.config.cjs", "next.config.mts"].find((n2) => fs.existsSync(path.join(abs, n2)));
  const cfgText = cfgName ? readIf(path.join(abs, cfgName)) : "";
  const cfgEnv = stack.includes("Next.js") && cfgText != null ? nextConfigEnvKeys(cfgText) : null;
  for (const f of sourceFiles(abs)) {
    let t = null;
    try {
      if (fs.statSync(path.join(abs, f)).size <= 512e3) t = readIf(path.join(abs, f));
    } catch {
    }
    if (t == null) continue;
    if (t.includes("NEXT_PUBLIC_")) for (const h of findEnvDestructures(t)) (isClientFile(t) ? client : server).push(`${f}:${h.line} (${h.names.join(", ")})`);
    if (cfgEnv && !cfgEnv.unknown && t.includes("process") && !isTestFile(f) && isClientFile(t)) for (const h of findServerEnvReads(t, cfgEnv.keys)) serverEnvInClient.push({ at: `${f}:${h.line} (${h.names.join(", ")})`, names: h.names });
    if (t.includes("textStream")) for (const line of findTextStreamLoops(t)) textLoops.push(`${f}:${line}`);
    if (!isTestFile(f) && !isScriptFile(f) && !/(?:^|\/)(?:sw|service-worker|[\w.-]*\.worker)\.[cm]?[jt]sx?$/.test(f) && /\b(?:window|document|localStorage|sessionStorage|navigator)\b/.test(t)) {
      const isClient = isClientFile(t);
      for (const h of findBrowserGlobals(t)) {
        if (h.kind === "state") {
          if (isClient) browserState.push(`${f}:${h.line} (${h.name})`);
        } else (isClient ? browserTopClient : browserTopOther).push(`${f}:${h.line} (${h.name})`);
      }
    }
    if (t.includes("constructEvent") && !isTestFile(f)) for (const h of findParsedWebhookBodies(t, f)) rawBody.push({ at: `${f}:${h.line}`, why: h.why });
    if (t.includes("PrismaClient") && !isTestFile(f) && !isScriptFile(f)) for (const h of findPrismaClients(t)) {
      if (h.local) prismaLocal.push(`${f}:${h.line}`);
      else if (!prismaFiles.some((p) => p.at.startsWith(`${f}:`))) prismaFiles.push({ at: `${f}:${h.line}`, cached: h.cached });
    }
    if (isRunnerFile(f) && /vitest|@jest\/globals|@playwright\/test/.test(t)) for (const h of findRunnerImports(t)) runnerImports.push({ file: f, line: h.line, pkg: h.pkg });
    if (/\.[cm]?tsx?$/.test(f) && isTestFile(f)) {
      const g = findUndeclaredTestGlobals(t);
      if (g) globalTests.push({ file: f, line: g.line, name: g.name });
    }
    if (t.includes("price_") && !isTestFile(f)) for (const h of findStripePriceIds(t)) priceIds.push(`${f}:${h.line} (${h.id.slice(0, 10)}\u2026)`);
    if (isSegmentFile(f) && (t.includes("maxDuration") || t.includes("runtime"))) {
      const a = findAiRouteLimits(t);
      if (a.maxDuration) shortAi.push(`${f}:${a.maxDuration.line} (${a.maxDuration.seconds}s)`);
      if (a.edge) edgeAi.push(`${f}:${a.edge.line}`);
    }
  }
  const envFix = ["Write each one out in full, e.g. const apiUrl = process.env.NEXT_PUBLIC_API_URL", "Then rebuild: the value is copied in when next build runs"];
  const where = (l) => l.slice(0, 3).join("; ") + (l.length > 3 ? `; and ${l.length - 3} more` : "");
  if (client.length) findings.push({ severity: "warn", title: `NEXT_PUBLIC_ destructured from process.env in a client file: ${where(client)}`, detail: "Next.js only swaps in NEXT_PUBLIC_ values written out as process.env.NEXT_PUBLIC_NAME. Destructured like this, the value is undefined in the browser (checked on Next.js 16.4.5 with Turbopack and webpack).", fix: envFix, file: client[0].split(":")[0], url: ref("/fix/nextjs/next-public-env-undefined") });
  if (server.length) findings.push({ severity: "info", title: `NEXT_PUBLIC_ destructured from process.env: ${where(server)}`, detail: 'Fine in server only code, but if this file is ever imported by a "use client" component the value is undefined in the browser. Next.js only swaps in values written out as process.env.NEXT_PUBLIC_NAME.', fix: envFix.slice(0, 1), file: server[0].split(":")[0], url: ref("/fix/nextjs/next-public-env-undefined") });
  if (serverEnvInClient.length) {
    const names = [...new Set(serverEnvInClient.flatMap((h) => h.names))];
    const secret = names.some((n2) => /KEY|SECRET|TOKEN|PASSWORD|PASS|PRIVATE|CREDENTIAL|DATABASE_URL|_DSN$/i.test(n2) && !/PUBLISHABLE/i.test(n2));
    const keep = "If it's a secret (API key, token, password, database URL), keep it on the server: read it in a route handler, server action or server component and pass only the result to this component. Don't add NEXT_PUBLIC_ to a secret, that ships it to every visitor";
    const pub = "If it's safe to show anyone (a site URL, a Stripe publishable key), rename it to NEXT_PUBLIC_ in .env and on your host, write it out as process.env.NEXT_PUBLIC_NAME, then rebuild";
    findings.push({ severity: "warn", title: `Server only env var read in a client file: ${where(serverEnvInClient.map((h) => h.at))}`, detail: 'Next.js only copies NEXT_PUBLIC_ variables, NODE_ENV and keys from the env option in next.config into the browser bundle. Anything else read in a "use client" file is undefined in the browser, so the code silently falls back or breaks (checked on Next.js 16.4.5).', fix: secret ? [keep, pub] : [pub, keep], file: serverEnvInClient[0].at.split(":")[0], url: ref("/fix/nextjs/next-public-env-undefined") });
  }
  const winUrl = ref("/fix/nextjs/window-not-defined");
  const ssrWhy = 'Next.js renders "use client" components on the server first, and the server has no window, document, localStorage or navigator.';
  if (browserState.length) findings.push({ severity: "warn", title: `window, document or localStorage read in useState's initial value: ${where(browserState)}`, detail: `${ssrWhy} The initial value of useState (the lazy () => form too) is computed there, so a static page fails next build at the prerender step with ReferenceError: localStorage is not defined, and a dynamic page throws it on the server instead (checked on Next.js 16.4.5 with React 19.3).`, fix: ['Start useState with a safe default (null or "dark") and read the real value in a useEffect, which only runs in the browser', "Don't wrap it in typeof window checks: the server and the browser then render different HTML and React reports a hydration mismatch"], file: browserState[0].split(":")[0], url: winUrl });
  const topFix = ["Move the read inside the function that needs it, and call that function from a useEffect or an event handler", `If a package or file needs window when it's imported, load it with next/dynamic and ssr: false from a small "use client" wrapper, or with await import() inside the effect`];
  const topWhy = "This line runs the moment the file is imported, and Next.js imports Client Components and the files they use on the server too, so a static page fails next build at the prerender step with ReferenceError: window is not defined (checked on Next.js 16.4.5).";
  if (browserTopClient.length) findings.push({ severity: "warn", title: `window, document or localStorage read at the top level of a client file: ${where(browserTopClient)}`, detail: `${ssrWhy} ${topWhy}`, fix: topFix, file: browserTopClient[0].split(":")[0], url: winUrl });
  if (browserTopOther.length) findings.push({ severity: "info", title: `window, document or localStorage read at the top level of a file: ${where(browserTopOther)}`, detail: `${topWhy} Fine if this file is only ever loaded in the browser (through next/dynamic with ssr: false, or await import() inside an effect).`, fix: topFix, file: browserTopOther[0].split(":")[0], url: winUrl });
  const aiUrl = ref("/fix/nextjs/ai-sdk-stream-timeout");
  if (shortAi.length) findings.push({ severity: "info", title: `Short maxDuration on an AI streaming route: ${where(shortAi)}`, detail: "On Vercel the time limit includes every second spent streaming the answer, so a long reply from a reasoning model or a tool calling loop stops halfway once this many seconds pass, and useChat can throw Connection closed. With Fluid compute the default is already 300 seconds on every plan, so this line lowers it.", fix: ["Raise it, e.g. export const maxDuration = 300 (the most Hobby allows; Pro and Enterprise go up to 800, or 1800 in beta)", "Or delete the line to get your project's default", 'Redeploy, then check the seconds in any "Task timed out after N seconds" log line'], file: shortAi[0].split(":")[0], url: aiUrl });
  if (edgeAi.length) findings.push({ severity: "info", title: `Edge runtime on an AI streaming route: ${where(edgeAi)}`, detail: "On Vercel an Edge function has to start its response within 25 seconds, so a slow first token from the model fails before anything streams. Node.js functions get the full duration.", fix: ['Remove export const runtime = "edge" unless something in this route needs Edge', "Then set export const maxDuration if you need more than your project's default"], file: edgeAi[0].split(":")[0], url: aiUrl });
  if (textLoops.length) findings.push({ severity: "info", title: `AI SDK textStream hides provider errors: ${where(textLoops)}`, detail: "streamText's textStream skips error parts, so a wrong API key, an account with no credits (OpenAI 429 insufficient_quota) or a provider outage just ends this loop with no text, and the catch around it never runs. Users get a blank answer, and any refund, retry or error message in that catch is skipped (checked with ai 7.0.142).", fix: ['Loop over result.stream instead (fullStream on older AI SDK versions): yield part.text when part.type is "text-delta", throw part.error when part.type is "error"', "Or pass onError to streamText, keep the error, and handle it after the loop"], file: textLoops[0].split(":")[0], url: ref("/fix/nextjs/openai-429-quota") });
  if (priceIds.length) findings.push({ severity: "info", title: `Stripe price id written into code: ${where(priceIds)}`, detail: "Test mode and live mode are separate in Stripe, so a test price_ id in code fails in production with No such price (a similar object exists in test mode), and checkout breaks for every buyer. Fine only if this exact id is a live price used nowhere else.", fix: ["Read the id from an env var instead, e.g. process.env.STRIPE_PRICE_ID, with the test id in .env.local and the live id on your host", "Copy the product to live mode in the Stripe Dashboard and use the new live price_ id there", "Check one: stripe prices retrieve price_... (add --live for the live key)"], file: priceIds[0].split(":")[0], url: ref("/fix/stripe/no-such-price") });
  const p2024 = ref("/fix/prisma/p2024-pool-timeout");
  const prismaFix = ['Create the client once in lib/db.ts: const g = globalThis as unknown as { prisma?: PrismaClient }; export const db = g.prisma ?? new PrismaClient(); if (process.env.NODE_ENV !== "production") g.prisma = db', "Import db from that file everywhere instead of calling new PrismaClient()"];
  if (prismaLocal.length) findings.push({ severity: "warn", title: `new PrismaClient() inside a function: ${where(prismaLocal)}`, detail: "This makes a new client, with its own connection pool, every time the function runs, so every request in a route handler or server action opens more database connections. Under real traffic that ends in P2024 Timed out fetching a new connection from the connection pool, or too many clients already.", fix: prismaFix, file: prismaLocal[0].split(":")[0], url: p2024 });
  if (prismaFiles.length > 1) findings.push({ severity: "info", title: `PrismaClient created in ${prismaFiles.length} files: ${where(prismaFiles.map((p) => p.at))}`, detail: "Each PrismaClient has its own connection pool, so the app holds one pool per file against the same database connection limit.", fix: prismaFix, file: prismaFiles[0].at.split(":")[0], url: p2024 });
  const uncached = prismaFiles.filter((p) => !p.cached);
  if (stack.includes("Next.js") && uncached.length) findings.push({ severity: "info", title: `PrismaClient without the globalThis cache: ${where(uncached.map((p) => p.at))}`, detail: "In next dev every save of this file runs it again and makes another client with its own pool (checked on Next.js 16.4.5 with Prisma 6.19.3: 3 saves made 3 more clients; with the cache, none). Production builds run it once, but a long dev session can hit P2024 or too many clients already.", fix: prismaFix.slice(0, 1), file: uncached[0].at.split(":")[0], url: p2024 });
  if (rawBody.length) findings.push({ severity: "warn", title: `Stripe webhook verified against a parsed body: ${where(rawBody.map((r) => r.at))}`, detail: `constructEvent gets ${rawBody[0].why}. Stripe signs the exact bytes it sent, so every event fails with No signatures found matching the expected signature (or Webhook payload must be provided as a string or a Buffer, or Body is unusable), the route returns 400 and no subscription is ever saved (checked with stripe 23.0.0).`, fix: ["Read the body once as text: const body = await req.text(), then stripe.webhooks.constructEvent(body, signature, secret)", "Don't call req.json() before it; use event.data.object after verification instead", "Pages Router: export const config = { api: { bodyParser: false } } and pass the raw Buffer"], file: rawBody[0].at.split(":")[0], url: ref("/fix/stripe/missing-raw-body") });
  if (runnerImports.length && !("error" in pkg)) {
    const declared = (() => {
      try {
        const j = JSON.parse(pkgText);
        return new Set(["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"].flatMap((k) => Object.keys(j?.[k] ?? {})));
      } catch {
        return /* @__PURE__ */ new Set();
      }
    })();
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
        fix: [install, ...r === "vitest" ? ['Add a vitest.config.mts that maps @/ to src/ (resolve.alias) if the tests import @/ paths, and "test": "vitest run" to scripts'] : [], "Or, if you don't want these tests, delete them or add their folder to exclude in tsconfig.json"],
        file: hits[0].file,
        url: ref("/fix/nextjs/test-runner-not-installed")
      });
    }
  }
  if (globalTests.length && !("error" in pkg)) {
    let hasVitest = false;
    try {
      const j = JSON.parse(pkgText);
      hasVitest = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"].some((k) => j?.[k]?.vitest);
    } catch {
    }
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
          file: hits[0].file
        });
      }
    }
  }
  for (const n2 of ["middleware.ts", "middleware.js", "src/middleware.ts", "src/middleware.js"]) {
    const t = readIf(path.join(abs, n2));
    if (t == null || !looksLikeMiddleware(t)) continue;
    const next16 = !("error" in pkg) && pkg.findings.some((f) => f.entry === "middleware-to-proxy");
    if (!next16) continue;
    const r = checkMiddleware(t);
    findings.push({ severity: "warn", title: `${n2} should be ${n2.replace("middleware", "proxy")} on Next.js 16`, detail: `Next.js 16 renamed middleware to proxy. ${r.changes.length} change${r.changes.length === 1 ? "" : "s"} needed: ${r.changes.map((x) => x.title).join("; ")}.`, fix: ["Paste the file into the converter for the rewritten proxy.ts and a diff"], file: n2, url: ref("/tools/middleware-to-proxy") });
  }
  const hasMw = findings.some((f) => /should be .*proxy/.test(f.title));
  const hasProxy = ["proxy.ts", "proxy.js", "src/proxy.ts", "src/proxy.js"].some((n2) => fs.existsSync(path.join(abs, n2)));
  const anyMwFile = ["middleware.ts", "middleware.js", "src/middleware.ts", "src/middleware.js"].some((n2) => fs.existsSync(path.join(abs, n2)));
  const list = findings.filter((f) => !(f.title === "Next.js 16: middleware.ts is now proxy.ts" && (hasMw || hasProxy || !anyMwFile)) && !(rawBody.length && f.severity === "info" && /: check the webhook route$/.test(f.title)));
  const order = { leak: 0, warn: 1, info: 2, ok: 3 };
  list.sort((a, b) => order[a.severity] - order[b.severity]);
  const n = (s) => list.filter((f) => f.severity === s).length;
  if (json) {
    console.log(JSON.stringify({ mode: "project", dir: abs, stack, findings: list }, null, 2));
    return n("leak") ? 1 : 0;
  }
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
function toolOf(href) {
  const m = /\/tools\/(nextjs|authjs|prisma|stripe-webhook)/.exec(href);
  const t = m?.[1] ?? "nextjs";
  return t === "stripe-webhook" ? "stripe" : t;
}
async function main() {
  const args = process.argv.slice(2);
  const json = args.includes("--json");
  const rest = args.filter((a) => !["--json", "--no-color"].includes(a));
  if (rest.includes("-h") || rest.includes("--help")) {
    help();
    return 0;
  }
  if (rest.includes("-v") || rest.includes("--version")) {
    console.log(VERSION);
    return 0;
  }
  let code;
  if (rest[0] === "-") {
    const chunks = [];
    for await (const ch of process.stdin) chunks.push(ch);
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
main().then((c2) => process.exit(c2), (e) => {
  console.error(e);
  process.exit(2);
});
export {
  CLIENT_ENV_OK,
  TEST_GLOBALS,
  TEST_RUNNERS,
  blankNonCode,
  findAiRouteLimits,
  findBrowserGlobals,
  findEnvDestructures,
  findParsedWebhookBodies,
  findPrismaClients,
  findRunnerImports,
  findServerEnvReads,
  findStripePriceIds,
  findTextStreamLoops,
  findUncoveredInstallScripts,
  findUndeclaredTestGlobals,
  isClientFile,
  isRunnerFile,
  isScriptFile,
  isSegmentFile,
  isTestFile,
  nextConfigEnvKeys,
  parseJsonc,
  stripCode,
  stripComments,
  tsBaseUrlProblem,
  tsconfigCovers,
  vitestGlobalsTyped
};
