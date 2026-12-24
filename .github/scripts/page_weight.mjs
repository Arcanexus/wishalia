/**
 * The weight budgets of the pages (docs/development.md#page-weight), run by the CI after the build:
 * pnpm build && pnpm page-weight. The built API and the two built frontends run on an in-memory
 * database holding a family-sized list; each page is asked for as a browser does, then its HTML,
 * its scripts and styles, and the number of calls it made to the API are checked. A page that
 * grows with something it should not (a dialog per wish, a call per wish) fails here.
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { appendFileSync } from "node:fs";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

import { createTestApp, OWNER_EMAIL, signIn } from "../../apps/api/dist/test/app.js";
import { schema } from "../../packages/db/dist/index.js";

const KB = 1024;
const WISHES = 60;
const RECEIVED = 20;
const LISTS = 8;

/** Per page: HTML as rendered, HTML as sent, scripts and styles as sent (KB), calls to the API. */
const BUDGETS = {
  "App, my lists": { html: 50, sent: 10, code: 120, calls: 6 },
  "App, a list of 60 wishes": { html: 700, sent: 60, code: 145, calls: 8 },
  "Guests, home page": { html: 60, sent: 10, code: 80, calls: 2 },
  "Guests, a list of 60 wishes": { html: 300, sent: 45, code: 95, calls: 2 },
};

const hex = "ab".repeat(32);
const images = { storage: {}, imgproxy: { key: hex, salt: hex, source: "local:///" } };
const root = fileURLToPath(new URL("../..", import.meta.url));

async function freePort() {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  server.close();
  await once(server, "close");
  return port;
}

async function startFrontend(name, apiUrl) {
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [`${root}/apps/${name}/build`], {
    env: {
      ...process.env,
      NODE_ENV: "production",
      HOST: "127.0.0.1",
      PORT: String(port),
      ORIGIN: origin,
      API_URL: apiUrl,
    },
    stdio: ["ignore", "ignore", "inherit"],
  });
  for (let tries = 0; tries < 100; tries += 1) {
    if (child.exitCode !== null) break;
    if (
      await fetch(`${origin}/healthz`).then(
        (answer) => answer.ok,
        () => false,
      )
    )
      return { child, origin };
    await new Promise((done) => setTimeout(done, 100));
  }
  child.kill();
  throw new Error(`${name} did not start`);
}

const t = await createTestApp({}, undefined, images);
const children = [];
let calls = 0;
let failed = false;
try {
  t.app.server.on("request", () => (calls += 1));
  const cookie = await signIn(t, OWNER_EMAIL);
  const manage = async (method, path, payload) => {
    const answer = await t.app.inject({ method, url: `/manage${path}`, headers: { cookie }, payload });
    if (answer.statusCode >= 400) throw new Error(`${method} ${path}: ${answer.statusCode} ${answer.body}`);
    return answer.json();
  };
  const lists = [];
  for (let index = 0; index < LISTS; index += 1) {
    lists.push(await manage("POST", "/lists", { name: `Liste numéro ${index + 1}` }));
  }
  const [list] = lists;
  const wishes = await t.db
    .insert(schema.wishes)
    .values(
      Array.from({ length: WISHES + RECEIVED }, (_, index) => ({
        listId: list.id,
        title: `Une envie avec un nom de longueur ordinaire, ${index + 1}`,
        url: `https://www.example.com/produits/une-adresse-assez-longue/${index + 1}`,
        priceCents: 1000 + index * 37,
        position: index,
        status: index < WISHES ? "open" : "received",
      })),
    )
    .returning();
  const pictures = await t.db
    .insert(schema.wishImages)
    .values(
      wishes.flatMap((wish) =>
        [0, 1, 2].map((position) => ({
          wishId: wish.id,
          source: "page",
          key: `${wish.id}/${position}.jpg`,
          contentType: "image/jpeg",
          bytes: 1,
          position,
        })),
      ),
    )
    .returning();
  for (const { id, wishId, position } of pictures) {
    if (position === 0) await manage("PATCH", `/items/${wishId}/image`, { imageId: id });
  }
  const link = await manage("POST", "/share-links", { scope: "list", listId: list.id, audience: "Mamie" });
  const token = new URL(link.url).pathname.split("/").at(-1);

  const apiUrl = await t.app.listen({ host: "127.0.0.1", port: 0 });
  const [app, guests] = await Promise.all(
    [startFrontend("web-app", apiUrl), startFrontend("web-public", apiUrl)].map((start) =>
      start.then((one) => (children.push(one.child), one)),
    ),
  );

  const pages = {
    "App, my lists": [app.origin, "/", { cookie }],
    "App, a list of 60 wishes": [app.origin, `/listes/${list.id}`, { cookie }],
    "Guests, home page": [guests.origin, "/", {}],
    "Guests, a list of 60 wishes": [guests.origin, `/s/${token}`, {}],
  };
  const rows = [];
  for (const [name, [origin, path, headers]] of Object.entries(pages)) {
    calls = 0;
    const answer = await fetch(origin + path, {
      headers: { ...headers, "accept-encoding": "gzip" },
      redirect: "manual",
    });
    const html = await answer.text();
    if (answer.status !== 200) throw new Error(`${name}: ${answer.status}`);
    const made = calls;
    const isCompressed = answer.headers.get("content-encoding") === "gzip";
    const files = new Set(html.match(/(?<=["'/])_app\/immutable\/[\w./-]+\.(?:js|css)/g));
    if (files.size === 0) throw new Error(`${name}: no script found in the page`);
    let code = 0;
    for (const file of files) {
      const bytes = await fetch(`${origin}/${file}`).then((one) => one.arrayBuffer());
      code += gzipSync(Buffer.from(bytes)).length;
    }
    const bytes = Buffer.byteLength(html);
    const measured = {
      html: bytes / KB,
      sent: (isCompressed ? gzipSync(html).length : bytes) / KB,
      code: code / KB,
      calls: made,
    };
    const over = Object.entries(BUDGETS[name]).filter(([key, most]) => measured[key] > most);
    failed ||= over.length > 0;
    const cell = (key) => `${Math.ceil(measured[key])} / ${BUDGETS[name][key]}`;
    rows.push(
      `| ${name} | ${["html", "sent", "code", "calls"].map(cell).join(" | ")} | ${over.length ? `over: ${over.map(([key]) => key).join(", ")}` : "ok"} |`,
    );
  }
  const report = [
    "## Page weight (measured / budget)",
    "",
    "| Page | HTML, KB | HTML sent, KB | Scripts and styles sent, KB | API calls | |",
    "| --- | --- | --- | --- | --- | --- |",
    ...rows,
    "",
  ].join("\n");
  process.stdout.write(report);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
} finally {
  for (const child of children) child.kill();
  await t.close();
}
process.exit(failed ? 1 : 0);
