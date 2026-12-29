// Niche survey (ATS-113): one question per screen.
//
// Progress lives in localStorage, so a reload resumes where it was. Each answer
// is also sent to /api/survey (the landing's Pages Function) as soon as the
// screen is left, so an abandoned survey still counts up to where it stopped.
// Only a 204 counts as saved. Sends that fail for a passing reason (network,
// timeout, 408/429, 5xx) stay queued in localStorage and go out on the next
// send or the next visit. Answers the server rejects (other 4xx) move aside to
// `rejected`, so they can't block the rest, and get another try on the last
// screen. The last screen shows the thanks only when nothing is left unsent;
// then the draft is cleared, so a second person on the same browser starts a
// fresh session. Every answer carries the SURVEY_VERSION this page was built
// with; if the server says that version no longer takes answers (409), the
// draft is dropped and the page asks to reload.

import { INTRO, LIMITS, QUESTIONS, SURVEY_VERSION, normalizeChannel } from "../survey/questions.js";
import { createSendPolicy } from "../survey/send-policy.js";

const STORAGE_KEY = `cs-survey:${SURVEY_VERSION}`;
const ENDPOINT = "/api/survey";
const TOTAL = QUESTIONS.length;

const root = document.getElementById("survey-root");
const progress = document.getElementById("survey-progress");
const count = document.getElementById("survey-count");
const honeypot = document.getElementById("survey-website");

// ─── Draft (localStorage) ────────────────────────────────────────────────────

const newSessionId = () =>
  crypto.randomUUID
    ? crypto.randomUUID()
    : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
        (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)
      );

function loadDraft() {
  try {
    const d = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (d && typeof d.sessionId === "string" && typeof d.answers === "object") return d;
  } catch {
    /* corrupt or blocked storage: start over */
  }
  return null;
}

// Set when the server no longer takes this page's version: nothing more is
// saved or sent, and every screen becomes the reload notice.
let outdated = false;

function saveDraft() {
  if (outdated) return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* private mode / quota: the survey still works, it just won't survive a reload */
  }
}

function clearDraft() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

const params = new URLSearchParams(location.search);
const existing = loadDraft();
const state = existing ?? {
  sessionId: newSessionId(),
  channel: normalizeChannel(params.get("c")),
  answers: {},
  // -1 = intro screen; 0..11 = QUESTIONS index
  index: -1,
  // question numbers whose latest answer has not reached the server yet
  queue: [],
  // question numbers whose answer the server refused (non-retryable 4xx)
  rejected: [],
};
// Drafts saved before `rejected` existed.
if (!Array.isArray(state.rejected)) state.rejected = [];

// ─── Sending ─────────────────────────────────────────────────────────────────

let flushing = null;
const sendPolicy = createSendPolicy();

const SEND_TIMEOUT_MS = 15000;

async function postAnswer(n) {
  if (!sendPolicy.canSend()) return "limited";
  // A half-open mobile connection never rejects: abort so the queue moves on.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
  const res = await fetch(ENDPOINT, {
    method: "POST",
    signal: controller.signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      sessionId: state.sessionId,
      surveyVersion: SURVEY_VERSION,
      channel: state.channel,
      question: n,
      answer: state.answers[n],
      website: honeypot?.value ?? "",
    }),
  }).finally(() => clearTimeout(timer));
  return sendPolicy.classify(res);
}

// Sends the queue in order, one at a time. Resolves "done" when every answer
// is saved, "retry" when a send failed for a passing reason (the rest stays
// queued), "limited" during the WAF cooldown, or "rejected" when the queue
// is empty but some answers were refused.
function flush() {
  if (outdated) return Promise.resolve("outdated");
  if (flushing) return flushing;
  flushing = (async () => {
    try {
      while (state.queue.length) {
        const n = state.queue[0];
        let outcome;
        try {
          outcome = await postAnswer(n);
        } catch {
          outcome = "retry";
        }
        if (outcome === "retry" || outcome === "limited") return outcome;
        if (outcome === "outdated") {
          markOutdated();
          return outcome;
        }
        // Only the head was in flight; a newer copy of the same answer queued
        // meanwhile sits further back and still goes out.
        state.queue.shift();
        if (outcome === "rejected" && !state.queue.includes(n)) {
          if (!state.rejected.includes(n)) state.rejected.push(n);
        } else {
          state.rejected = state.rejected.filter((r) => r !== n);
        }
        saveDraft();
      }
      return state.rejected.length ? "rejected" : "done";
    } finally {
      flushing = null;
    }
  })();
  return flushing;
}

function markOutdated() {
  if (outdated) return;
  clearDraft();
  outdated = true;
  progress.hidden = true;
  count.textContent = "";
  show(outdatedScreen());
}

// Gives refused answers one more try (a 4xx can be transient, e.g. right
// after a deploy), then sends everything.
function flushAll() {
  if (state.rejected.length) {
    const again = state.rejected.filter((n) => !state.queue.includes(n));
    state.queue = state.queue.concat(again);
    state.rejected = [];
    saveDraft();
  }
  return flush();
}

function record(n, answer) {
  state.answers[n] = answer;
  state.rejected = state.rejected.filter((r) => r !== n);
  // Keep the head untouched (it may be in flight); later copies of n are stale.
  state.queue = state.queue.filter((q, i) => i === 0 || q !== n).concat(n);
  saveDraft();
}

// ─── Rendering helpers ───────────────────────────────────────────────────────

const el = (tag, attrs = {}, ...children) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    if (k === "class") node.className = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (v === true) node.setAttribute(k, "");
    else node.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c != null) node.append(c);
  return node;
};

function setProgress(answeredUpTo) {
  progress.hidden = state.index < 0;
  progress.setAttribute("aria-valuenow", String(answeredUpTo));
  progress.style.setProperty("--p", String(answeredUpTo / TOTAL));
  count.textContent = state.index >= 0 && state.index < TOTAL ? `${state.index + 1} de ${TOTAL}` : "";
}

function show(screen) {
  root.replaceChildren(screen);
  root.classList.remove("is-entering");
  void root.offsetWidth; // restart the enter animation
  root.classList.add("is-entering");
  const heading = root.querySelector("h1");
  heading?.focus({ preventScroll: true });
  window.scrollTo({ top: 0 });
}

const backButton = () =>
  el(
    "button",
    { type: "button", class: "survey-back", onclick: () => go(state.index - 1) },
    el("span", { "aria-hidden": "true" }, "←"),
    " Atrás"
  );

const detailField = (q, opt, value, required) => {
  const id = `d-${q.n}-${opt.id}`;
  const max = q.n === 12 ? LIMITS.contact : LIMITS.detail;
  return el(
    "div",
    { class: "survey-detail" },
    el("label", { for: id }, opt.detail),
    el("input", {
      id,
      type: "text",
      maxlength: String(max),
      value: value ?? "",
      required,
      autocomplete: q.n === 12 ? "on" : "off",
    }),
    opt.note ? el("p", { class: "survey-note" }, opt.note) : null
  );
};

const errorBox = () => el("p", { class: "survey-error", role: "alert", hidden: true });

// ─── Screens ─────────────────────────────────────────────────────────────────

function introScreen() {
  const resuming = Object.keys(state.answers).length > 0;
  return el(
    "div",
    { class: "survey-card" },
    el("p", { class: "survey-eyebrow" }, "Encuesta · 5 minutos"),
    el("h1", { class: "survey-title", tabindex: "-1" }, "¿Cómo se trabaja hoy en selección?"),
    el("p", { class: "survey-lede" }, INTRO),
    el(
      "div",
      { class: "survey-actions" },
      el(
        "button",
        {
          type: "button",
          class: "btn btn--primary survey-cta",
          onclick: () => go(resuming ? firstUnanswered() : 0),
        },
        resuming ? "Seguir donde quedé" : "Empezar"
      )
    )
  );
}

function questionScreen(q) {
  const saved = state.answers[q.n];
  const error = errorBox();
  const fail = (msg) => {
    error.textContent = msg;
    error.hidden = false;
  };
  const isLast = q.n === TOTAL;

  // Leave the screen: record, send in the background, move on. The last screen
  // instead waits for every queued answer to arrive.
  const commit = async (answer, button) => {
    record(q.n, answer);
    if (!isLast) {
      flush();
      go(state.index + 1);
      return;
    }
    const controls = root.querySelectorAll("button");
    controls.forEach((b) => (b.disabled = true));
    error.hidden = true;
    status.hidden = false;
    // A send already in flight may finish first; flushAll then picks up the rest.
    await flushing;
    const outcome = await flushAll();
    status.hidden = true;
    if (outcome === "outdated") return; // markOutdated already replaced the screen
    if (outcome === "done") {
      clearDraft();
      show(thanksScreen());
      setProgress(TOTAL);
      return;
    }
    controls.forEach((b) => (b.disabled = false));
    const retry = el(
      "button",
      { type: "button", class: "survey-retry", onclick: () => commit(state.answers[q.n], button) },
      "Reintentar"
    );
    if (outcome === "rejected") {
      const list = state.rejected.slice().sort((a, b) => a - b);
      const which = list.length === 1 ? `la pregunta ${list[0]}` : `las preguntas ${list.join(", ")}`;
      error.replaceChildren(
        `No pudimos guardar tu respuesta a ${which}. La tenemos en este navegador: probá de nuevo o revisala. `,
        retry,
        " ",
        el(
          "button",
          { type: "button", class: "survey-retry", onclick: () => go(QUESTIONS.findIndex((x) => x.n === list[0])) },
          `Ir a la pregunta ${list[0]}`
        )
      );
    } else if (outcome === "limited") {
      error.replaceChildren(
        "Hay demasiados envíos por el momento. Esperá unos segundos y volvé a intentar: tus respuestas siguen guardadas en este navegador. ",
        retry
      );
    } else {
      error.replaceChildren(
        "No pudimos enviar tus respuestas. Revisá tu conexión y probá de nuevo: no se perdió nada. ",
        retry
      );
    }
    error.hidden = false;
  };
  const status = el("p", { class: "survey-status", role: "status", hidden: true }, "Enviando…");

  const header = [
    el("p", { class: "survey-eyebrow" }, `Pregunta ${q.n} de ${TOTAL}`),
    el("h1", { class: "survey-title", tabindex: "-1" }, q.title),
    q.hint ? el("p", { class: "survey-hint" }, q.hint) : null,
  ];

  let body;
  if (q.kind === "open") body = openBody(q, saved, commit);
  else if (q.kind === "single") body = singleBody(q, saved, commit, fail);
  else body = multiBody(q, saved, commit, fail);

  return el("div", { class: "survey-card" }, state.index > 0 ? backButton() : null, header, body, status, error);
}

function singleBody(q, saved, commit, fail) {
  let pendingDetail = null;
  const list = el("div", { class: "survey-options", role: "group", "aria-label": q.title });
  const detailSlot = el("div");
  const continueBtn = el("button", { type: "button", class: "btn btn--primary survey-cta", hidden: true }, "Seguir");

  const pick = (opt, button) => {
    list.querySelectorAll(".survey-option").forEach((b) => b.setAttribute("aria-pressed", "false"));
    button.setAttribute("aria-pressed", "true");
    if (!opt.detail) {
      commit({ choice: opt.id }, button);
      return;
    }
    // Options that ask for text ("Otro", "Sí") wait for the field and "Seguir".
    const prior = saved?.choice === opt.id ? saved.detail : "";
    pendingDetail = detailField(q, opt, prior, q.n === 12);
    detailSlot.replaceChildren(pendingDetail);
    continueBtn.hidden = false;
    continueBtn.textContent = q.n === TOTAL ? "Enviar" : "Seguir";
    continueBtn.onclick = () => {
      const text = pendingDetail.querySelector("input").value.trim();
      if (q.n === 12 && !text) {
        fail("Dejanos un nombre y un mail o WhatsApp, o elegí “No, gracias”.");
        pendingDetail.querySelector("input").focus();
        return;
      }
      commit(text ? { choice: opt.id, detail: text } : { choice: opt.id }, continueBtn);
    };
    pendingDetail.querySelector("input").focus();
  };

  for (const opt of q.options) {
    const b = el(
      "button",
      { type: "button", class: "survey-option", "aria-pressed": saved?.choice === opt.id ? "true" : "false" },
      opt.label
    );
    b.addEventListener("click", () => pick(opt, b));
    list.append(b);
  }

  // Coming back to a screen whose answer has text: reopen its field.
  const savedOpt = q.options.find((o) => o.id === saved?.choice && o.detail);
  if (savedOpt) queueMicrotask(() => pick(savedOpt, list.children[q.options.indexOf(savedOpt)]));

  return el("div", {}, list, detailSlot, el("div", { class: "survey-actions" }, continueBtn));
}

function multiBody(q, saved, commit, fail) {
  const chosen = new Set(saved?.choices ?? []);
  const details = { ...(saved?.details ?? {}) };
  const list = el("div", { class: "survey-options", role: "group", "aria-label": q.title });
  const buttons = new Map();

  const sync = () => {
    for (const opt of q.options) {
      const b = buttons.get(opt.id);
      const on = chosen.has(opt.id);
      b.setAttribute("aria-pressed", on ? "true" : "false");
      b.disabled = !on && q.max != null && chosen.size >= q.max;
      const slot = b.nextElementSibling;
      if (opt.detail) {
        if (on && !slot?.classList.contains("survey-detail")) b.after(detailField(q, opt, details[opt.id], false));
        if (!on && slot?.classList.contains("survey-detail")) slot.remove();
      }
    }
    continueBtn.disabled = chosen.size === 0;
  };

  for (const opt of q.options) {
    const b = el("button", { type: "button", class: "survey-option survey-option--check" }, opt.label);
    b.addEventListener("click", () => {
      if (chosen.has(opt.id)) chosen.delete(opt.id);
      else chosen.add(opt.id);
      sync();
    });
    buttons.set(opt.id, b);
    list.append(b);
  }

  const continueBtn = el("button", { type: "button", class: "btn btn--primary survey-cta" }, "Seguir");
  continueBtn.addEventListener("click", () => {
    if (!chosen.size) {
      fail("Elegí al menos una opción.");
      return;
    }
    const order = q.options.map((o) => o.id).filter((id) => chosen.has(id));
    const answer = { choices: order };
    const filled = {};
    list.querySelectorAll(".survey-detail input").forEach((input) => {
      const id = input.id.split("-").slice(2).join("-");
      if (input.value.trim()) filled[id] = input.value.trim();
    });
    if (Object.keys(filled).length) answer.details = filled;
    commit(answer, continueBtn);
  });

  sync();
  return el("div", {}, list, el("div", { class: "survey-actions" }, continueBtn));
}

function openBody(q, saved, commit) {
  const id = `t-${q.n}`;
  const area = el("textarea", {
    id,
    class: "survey-textarea",
    rows: "5",
    maxlength: String(LIMITS.open),
    "aria-label": q.title,
    placeholder: "Contanos con tus palabras",
  });
  area.value = saved?.text ?? "";
  const continueBtn = el("button", { type: "button", class: "btn btn--primary survey-cta" }, "Seguir");
  const skipBtn = el("button", { type: "button", class: "btn btn--ghost survey-skip" }, "Saltar");
  continueBtn.addEventListener("click", () => commit({ text: area.value.trim() }, continueBtn));
  skipBtn.addEventListener("click", () => commit({ text: "" }, skipBtn));
  return el("div", {}, area, el("div", { class: "survey-actions" }, continueBtn, skipBtn));
}

function thanksScreen() {
  return el(
    "div",
    { class: "survey-card survey-card--done" },
    el("span", { class: "survey-done-mark", "aria-hidden": "true" }),
    el("h1", { class: "survey-title", tabindex: "-1" }, "¡Gracias!"),
    el(
      "p",
      { class: "survey-lede" },
      "Tus respuestas nos ayudan a entender cómo se trabaja hoy en selección. Si dejaste un contacto, te vamos a escribir solo por esta charla."
    ),
    el("div", { class: "survey-actions" }, el("a", { class: "btn btn--ghost", href: "../" }, "Ir a Candy Store"))
  );
}

function outdatedScreen() {
  return el(
    "div",
    { class: "survey-card" },
    el("h1", { class: "survey-title", tabindex: "-1" }, "La encuesta cambió"),
    el(
      "p",
      { class: "survey-lede" },
      "Actualizamos las preguntas mientras respondías y esta versión ya no se puede enviar. Recargá la página para seguir con la nueva: lo que ya mandaste quedó guardado."
    ),
    el(
      "div",
      { class: "survey-actions" },
      el("button", { type: "button", class: "btn btn--primary survey-cta", onclick: () => location.reload() }, "Recargar")
    )
  );
}

// ─── Navigation ──────────────────────────────────────────────────────────────

function go(index) {
  if (outdated) return;
  state.index = Math.max(-1, Math.min(index, TOTAL - 1));
  saveDraft();
  const answered = Object.keys(state.answers).length;
  setProgress(answered);
  show(state.index < 0 ? introScreen() : questionScreen(QUESTIONS[state.index]));
}

// Pending sends from an earlier visit go out now, in the background; refused
// ones get one more try per visit.
if (state.queue.length || state.rejected.length) flushAll();
window.addEventListener("online", () => state.queue.length && flush());

function firstUnanswered() {
  const i = QUESTIONS.findIndex((q) => !(q.n in state.answers));
  return i < 0 ? TOTAL - 1 : i;
}

// A reload resumes on the screen it was on.
go(state.index);
