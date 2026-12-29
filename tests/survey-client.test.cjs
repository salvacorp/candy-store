// Client tests for the survey page (js/survey.js): what counts as saved and
// what the person sees when the server refuses or fails. /api/survey is stubbed
// in the browser, so no backend or Pages Function is needed.
//
// Usage: node tests/survey-client.test.cjs   (needs the `playwright` package)

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "..");
const KEY = "cs-survey:2026-12-22";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png" };

function serve() {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (p.endsWith("/")) p += "index.html";
    const file = path.join(ROOT, p);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

// Plays the server: `reply(question, attempt)` returns the status for that send.
// `saved` holds the last answer per question that got a 204.
async function stub(page, reply) {
  const attempts = {};
  const saved = {};
  const versions = new Set();
  await page.route("**/api/survey", async (route) => {
    const body = JSON.parse(route.request().postData());
    const q = body.question;
    attempts[q] = (attempts[q] ?? 0) + 1;
    versions.add(body.surveyVersion);
    const status = reply(q, attempts[q]);
    if (status === 204) saved[q] = body.answer;
    await route.fulfill({ status, body: status === 204 ? "" : "{}", contentType: "application/json" });
  });
  return { attempts, saved, versions };
}

const opt = (page, name) => page.getByRole("button", { name, exact: true });
const draft = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || "null"), KEY);
const queueDrained = (page) =>
  page.waitForFunction((k) => (JSON.parse(localStorage.getItem(k))?.queue.length ?? 0) === 0, KEY);

// Answers q1..q11; stops on q12.
async function answerToLast(page) {
  await opt(page, "Empezar").click();
  await opt(page, "Soy recruiter freelance o independiente").click();
  await opt(page, "4 a 10").click();
  await opt(page, "2 o 3").click();
  await opt(page, "Excel o Google Sheets").click();
  await opt(page, "Seguir").click();
  await opt(page, "Leer y filtrar CVs").click();
  await opt(page, "Seguir").click();
  await page.getByRole("textbox").fill("Coordinar agendas.");
  await opt(page, "Seguir").click();
  await opt(page, "USD 50 a 150").click();
  await opt(page, "El cliente").click();
  await opt(page, "Sí, lo uso hoy").click();
  await opt(page, "Sí, pero no cambié").click();
  await opt(page, "Saltar").click();
  await opt(page, "No, gracias").waitFor();
}

const thanks = (page) => page.getByRole("heading", { name: "¡Gracias!" });
const alertText = async (page) => {
  const a = page.getByRole("alert");
  await a.waitFor();
  return a.textContent();
};

const results = [];
function check(name, ok, extra = "") {
  results.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok || !extra ? "" : ` — ${extra}`}`);
}

const cases = {
  async "all 204: thanks, 12 answers saved"(page) {
    const srv = await stub(page, () => 204);
    await answerToLast(page);
    await opt(page, "No, gracias").click();
    await thanks(page).waitFor();
    check("12 answers saved", Object.keys(srv.saved).length === 12, JSON.stringify(Object.keys(srv.saved)));
    check("draft cleared", (await draft(page)) === null);
    check("every send carries the page's version", JSON.stringify([...srv.versions]) === '["2026-12-22"]', JSON.stringify([...srv.versions]));
  },

  async "409 mid-survey: draft dropped, the page asks to reload"(page) {
    const srv = await stub(page, (q) => (q >= 3 ? 409 : 204));
    await opt(page, "Empezar").click();
    await opt(page, "Soy recruiter freelance o independiente").click();
    await opt(page, "4 a 10").click();
    await opt(page, "2 o 3").click();
    const heading = page.getByRole("heading", { name: "La encuesta cambió" });
    await heading.waitFor();
    check("earlier answers were saved", srv.saved[1] != null && srv.saved[2] != null);
    check("draft cleared", (await draft(page)) === null);
    check("progress hidden", await page.locator("#survey-progress").isHidden());
    // Nothing more goes out, and the draft does not come back.
    await page.clock.fastForward(30000);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    check("no further sends", srv.attempts[3] === 1 && srv.attempts[4] === undefined, JSON.stringify(srv.attempts));
    check("draft still cleared", (await draft(page)) === null);
    await opt(page, "Recargar").click();
    await opt(page, "Empezar").waitFor();
    check("reload starts fresh", (await draft(page))?.index === -1);
  },

  async "409 on the last screen: reload notice instead of an error"(page) {
    await stub(page, (q) => (q === 12 ? 409 : 204));
    await answerToLast(page);
    await opt(page, "No, gracias").click();
    await page.getByRole("heading", { name: "La encuesta cambió" }).waitFor();
    check("thanks not shown", !(await thanks(page).isVisible()));
    check("draft cleared", (await draft(page)) === null);
  },

  async "transient 405 mid-survey: retried on the last screen, no error"(page) {
    const srv = await stub(page, (q, n) => (q === 2 && n === 1 ? 405 : 204));
    await answerToLast(page);
    await queueDrained(page);
    check("q2 set aside as rejected", JSON.stringify((await draft(page)).rejected) === "[2]");
    await opt(page, "No, gracias").click();
    await thanks(page).waitFor();
    check("q2 sent again and saved", srv.attempts[2] === 2 && srv.saved[2] != null);
    check("12 answers saved", Object.keys(srv.saved).length === 12);
  },

  async "permanent 400: no thanks, answer kept, person told which question"(page) {
    let accept = false;
    const srv = await stub(page, (q) => (q === 3 && !accept ? 400 : 204));
    await answerToLast(page);
    await opt(page, "No, gracias").click();
    const text = await alertText(page);
    check("error names question 3", /pregunta 3/.test(text), text);
    check("thanks not shown", !(await thanks(page).isVisible()));
    const d = await draft(page);
    check("answer kept in the draft", d.answers[3]?.choice === "2_3" && JSON.stringify(d.rejected) === "[3]", JSON.stringify(d));
    check("later answers not blocked", srv.saved[12] != null && srv.saved[4] != null);
    accept = true;
    await opt(page, "Reintentar").click();
    await thanks(page).waitFor();
    check("retry saves it", Object.keys(srv.saved).length === 12);
  },

  async "400 then the person edits the answer: the new one goes out"(page) {
    const srv = await stub(page, (q, n) => (q === 3 && n <= 2 ? 400 : 204));
    await answerToLast(page);
    await opt(page, "No, gracias").click();
    await alertText(page);
    await opt(page, "Ir a la pregunta 3").click();
    await opt(page, "Más de 10").click();
    check("edit clears the rejection", !(await draft(page)).rejected.includes(3));
    // A send still in flight saves the draft again and would undo the jump below.
    await queueDrained(page);
    await page.evaluate((k) => {
      const d = JSON.parse(localStorage.getItem(k));
      d.index = 11;
      localStorage.setItem(k, JSON.stringify(d));
    }, KEY);
    await page.reload();
    await opt(page, "No, gracias").click();
    await thanks(page).waitFor();
    check("edited answer saved", srv.saved[3]?.choice === "10_plus", JSON.stringify(srv.saved[3]));
  },

  async "429 on the last screen: cooldown preserves the queue, then retry works"(page) {
    let limited = true;
    const srv = await stub(page, (q) => (q === 12 && limited ? 429 : 204));
    await answerToLast(page);
    await opt(page, "No, gracias").click();
    const text = await alertText(page);
    check("rate limit message", /demasiados envíos/.test(text), text);
    check("q12 still queued", (await draft(page)).queue.includes(12));
    check("thanks not shown", !(await thanks(page).isVisible()));
    limited = false;
    const attempts = srv.attempts[12];
    await opt(page, "Reintentar").click();
    await alertText(page);
    check("no request during cooldown", srv.attempts[12] === attempts);
    await page.clock.fastForward(10000);
    await opt(page, "Reintentar").click();
    await thanks(page).waitFor();
    check("12 answers saved", Object.keys(srv.saved).length === 12);
  },

  async "5xx mid-survey: queue kept in order, sent at the end"(page) {
    let down = true;
    const srv = await stub(page, () => (down ? 503 : 204));
    await answerToLast(page);
    const d = await draft(page);
    check("all 11 answers queued", d.queue.length === 11, JSON.stringify(d.queue));
    check("nothing marked rejected", d.rejected.length === 0);
    await opt(page, "No, gracias").click();
    await alertText(page);
    check("thanks not shown", !(await thanks(page).isVisible()));
    down = false;
    await opt(page, "Reintentar").click();
    await thanks(page).waitFor();
    check("12 answers saved", Object.keys(srv.saved).length === 12);
  },

  async "200 is not a confirmed save"(page) {
    let ok200 = true;
    const srv = await stub(page, (q) => (q === 12 && ok200 ? 200 : 204));
    await answerToLast(page);
    await opt(page, "No, gracias").click();
    await alertText(page);
    check("thanks not shown on 200", !(await thanks(page).isVisible()));
    ok200 = false;
    await opt(page, "Reintentar").click();
    await thanks(page).waitFor();
    check("12 answers saved", Object.keys(srv.saved).length === 12);
  },

  async "draft from before this change (no `rejected`) still loads"(page) {
    await stub(page, () => 204);
    await page.evaluate((k) => {
      const d = { sessionId: crypto.randomUUID(), channel: "directo", answers: { 1: { choice: "agency" } }, index: 1, queue: [1] };
      localStorage.setItem(k, JSON.stringify(d));
    }, KEY);
    await page.reload();
    await queueDrained(page);
    check("old draft resumes and sends", Array.isArray((await draft(page)).rejected));
  },
};

(async () => {
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  for (const [name, run] of Object.entries(cases)) {
    console.log(`# ${name}`);
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    // Before load, so timers and Date read by module-level code are fake too.
    await page.clock.install();
    await page.goto(`${base}/encuesta/`);
    try {
      await run(page);
    } catch (e) {
      check("ran without throwing", false, e.message.split("\n")[0]);
    }
    check("no page errors", errors.length === 0, errors.join(" | "));
    await ctx.close();
  }
  await browser.close();
  server.close();
  const failed = results.filter((r) => !r).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
