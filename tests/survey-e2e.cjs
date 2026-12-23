// E2E of the survey page against a running site (wrangler pages dev or a Pages
// preview) and its real backend: full runs, abandon, reload-resume, network
// failure. With SURVEY_DATABASE_URL it also checks that every answer reached
// survey_responses, then deletes the rows it created.
//
// Usage: node tests/survey-e2e.cjs <baseUrl> <evidenceDir> <label>
//   SURVEY_DATABASE_URL  optional; a role that bypasses RLS on the STAGING
//                        database (SSM /candy/staging/database_admin_url).
//   Needs the `playwright` package, plus `postgres` for the database check.
const { chromium } = require('playwright');
const fs = require('fs');

const DB_URL = process.env.SURVEY_DATABASE_URL;
if (DB_URL && DB_URL.includes('xoxybwgdlpptcmdviwdr')) {
  console.error('SURVEY_DATABASE_URL points to production: refusing to write test rows there.');
  process.exit(2);
}

const [base, outDir, label] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const results = [];
const check = (name, ok, extra = '') => {
  results.push({ name, ok, extra });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${extra}`);
};

const opt = (page, text) => page.getByRole('button', { name: text, exact: true });
const sessionOf = (page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('cs-survey:2026-12-22') || 'null'));

async function answerAll(page, shoot) {
  await opt(page, 'Empezar').click();
  await shoot('q01');
  check(`${label} single question hides Seguir`, !(await opt(page, 'Seguir').isVisible()));
  await opt(page, 'Otro').click();
  await page.getByLabel('¿Cuál?').fill('Consultora de RRHH');
  await shoot('q01-detail');
  await opt(page, 'Seguir').click();
  await opt(page, '4 a 10').click();
  await opt(page, '2 o 3').click();
  await opt(page, 'Excel o Google Sheets').click();
  await opt(page, 'Un ATS o software de selección').click();
  await page.getByLabel('¿Cuál?').fill('Greenhouse');
  await shoot('q04-multi');
  await opt(page, 'Seguir').click();
  await opt(page, 'Leer y filtrar CVs').click();
  await opt(page, 'Coordinar entrevistas').click();
  const third = opt(page, 'Publicar la búsqueda en varios portales');
  check(`${label} q5 caps at 2`, await third.isDisabled());
  await shoot('q05-max');
  await opt(page, 'Seguir').click();
  await page.getByRole('textbox').fill('Coordinar agendas con el cliente.');
  await shoot('q06-open');
  await opt(page, 'Seguir').click();
  await opt(page, 'USD 50 a 150').click();
  await opt(page, 'El cliente').click();
  await opt(page, 'Nunca usé uno').click();
  await opt(page, 'Sí, pero no cambié').click();
  await opt(page, 'Saltar').click();
  await opt(page, 'Sí').click();
  await page.getByLabel('Tu nombre y mail o WhatsApp').fill('Ana, ana@example.com');
  await shoot('q12-contact');
  await opt(page, 'Enviar').click();
  await page.getByRole('heading', { name: '¡Gracias!' }).waitFor();
  await shoot('done');
}

// What each session must have left in survey_responses.
const EXPECTED = {
  'full-mobile': { keys: 12, last: 12, done: true, contact: true, channel: 'linkedin' },
  'full-desktop': { keys: 12, last: 12, done: true, contact: true, channel: 'linkedin' },
  abandon: { keys: 4, last: 4, done: false, contact: false, channel: 'comunidad-rrhh' },
  // q1-q3 answered, then a jump to q12 through the draft.
  offline: { keys: 4, last: 12, done: true, contact: false, channel: 'directo' },
};

async function checkDatabase(sessions) {
  const postgres = require('postgres');
  const sql = postgres(DB_URL, { max: 1, prepare: false, onnotice: () => {} });
  const ids = Object.values(sessions).filter(Boolean);
  try {
    // The last sends of an abandoned run may still be landing.
    await new Promise((r) => setTimeout(r, 1500));
    const rows = await sql`
      select session_id, channel, last_question, completed_at is not null as done,
             contact is not null as has_contact,
             (select count(*)::int from jsonb_object_keys(answers)) as keys,
             (select array_agg(k order by substr(k, 2)::int) from jsonb_object_keys(answers) k) as questions
      from survey_responses where session_id = any(${ids}::uuid[])`;
    const byId = Object.fromEntries(rows.map((r) => [r.session_id, r]));
    for (const [name, want] of Object.entries(EXPECTED)) {
      const row = byId[sessions[name]];
      if (!row) {
        check(`${label} db ${name} row exists`, false, sessions[name]);
        continue;
      }
      const got = { keys: row.keys, last: row.last_question, done: row.done, contact: row.has_contact, channel: row.channel };
      check(
        `${label} db ${name} has ${want.keys} answers`,
        JSON.stringify(got) === JSON.stringify(want),
        `${JSON.stringify(got)} answered=${row.questions}`
      );
    }
  } finally {
    await sql`delete from survey_responses where session_id = any(${ids}::uuid[])`;
    await sql.end();
  }
}

(async () => {
  const browser = await chromium.launch();
  const viewports = [
    { name: 'mobile', viewport: { width: 390, height: 844 } },
    { name: 'desktop', viewport: { width: 1280, height: 860 } },
  ];
  const sessions = {};

  for (const vp of viewports) {
    const ctx = await browser.newContext({ viewport: vp.viewport, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('response', async (r) => {
      if (!r.url().includes('/api/survey')) return;
      const q = JSON.parse(r.request().postData() || '{}').question;
      if (r.status() !== 204) console.log(`NET ${vp.name} q${q} -> ${r.status()} ${(await r.text().catch(() => '')).slice(0, 120)}`);
      else console.log(`NET ${vp.name} q${q} -> 204`);
    });
    const shoot = async (name) => {
      await page.waitForTimeout(450); // let the screen-enter animation finish
      return page.screenshot({ path: `${outDir}/${stamp}-encuesta-${name}-${vp.name}.png` });
    };

    await page.goto(`${base}/encuesta/?c=linkedin`);
    await shoot('intro');
    const s = await sessionOf(page);
    await answerAll(page, shoot);
    check(`${label} ${vp.name} full run reaches thanks`, true);
    check(`${label} ${vp.name} draft cleared`, (await sessionOf(page)) === null);
    check(`${label} ${vp.name} no page errors`, errors.length === 0, errors.join(' | '));
    sessions[`full-${vp.name}`] = s?.sessionId;
    await ctx.close();
  }

  // Abandon at question 5, reload in the middle, then leave.
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await page.goto(`${base}/encuesta/?c=comunidad-rrhh`);
    await opt(page, 'Empezar').click();
    await opt(page, 'Soy recruiter freelance o independiente').click();
    await opt(page, '1 a 3').click();
    await page.reload();
    const heading = await page.getByRole('heading', { level: 1 }).textContent();
    check(`${label} reload resumes on q3`, /personas participan/.test(heading), heading);
    await opt(page, 'Solo yo').click();
    await opt(page, 'Mail y carpetas').click();
    await opt(page, 'Seguir').click();
    // On q5 now; wait for the background sends, then abandon.
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('cs-survey:2026-12-22')).queue.length === 0);
    sessions.abandon = (await sessionOf(page)).sessionId;
    await ctx.close();
  }

  // Network down for the last screens: retry keeps everything.
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await page.goto(`${base}/encuesta/`);
    sessions.offline = (await sessionOf(page)).sessionId;
    await opt(page, 'Empezar').click();
    await opt(page, 'Hago selección en una empresa grande').click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('cs-survey:2026-12-22')).queue.length === 0);
    await page.route('**/api/survey', (r) => r.abort('internetdisconnected'));
    await opt(page, 'Más de 25').click();
    await opt(page, 'Más de 10').click();
    const queued = (await sessionOf(page)).queue;
    check(`${label} offline answers stay queued`, queued.length === 2, JSON.stringify(queued));
    // Jump to q12 through the stored draft to keep the test short.
    await page.evaluate(() => {
      const k = 'cs-survey:2026-12-22';
      const d = JSON.parse(localStorage.getItem(k));
      d.index = 11;
      localStorage.setItem(k, JSON.stringify(d));
    });
    await page.reload();
    await opt(page, 'No, gracias').click();
    await page.getByRole('alert').waitFor();
    await page.screenshot({ path: `${outDir}/${stamp}-encuesta-q12-error-mobile.png` });
    check(`${label} error shown, answers kept`, (await sessionOf(page)).queue.length === 3);
    await page.unroute('**/api/survey');
    await page.getByRole('button', { name: 'Reintentar' }).click();
    await page.getByRole('heading', { name: '¡Gracias!' }).waitFor();
    check(`${label} retry sends everything`, (await sessionOf(page)) === null);
    await ctx.close();
  }

  await browser.close();
  if (DB_URL) await checkDatabase(sessions);
  fs.writeFileSync(`${outDir}/${stamp}-sessions-${label}.json`, JSON.stringify(sessions, null, 2));
  console.log(JSON.stringify(sessions));
  process.exit(results.every((r) => r.ok) ? 0 : 1);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
