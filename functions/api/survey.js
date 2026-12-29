// POST /api/survey — the landing's Worker for the niche survey (ATS-113).
//
// The browser never talks to the backend or the database: it posts here, this
// Function screens the request (same origin, size, honeypot) and forwards one
// answer at a time to administration-service (POST /survey/responses) with a
// shared secret. The backend validates the answer against its own contract and
// upserts it. Nothing here can read stored answers.
//
// Env (Cloudflare Pages, per environment):
//   SURVEY_API_URL        base URL of administration-service, no trailing slash
//   SURVEY_WORKER_SECRET  shared secret, same value as the backend's SSM param
//   SURVEY_ALLOWED_ORIGIN exact origin for this deployment (no trailing slash)

import { QUESTIONS, normalizeChannel } from "../../survey/questions.js";

// One answer at most: an open text of 2000 characters can take ~8 KB in UTF-8.
const MAX_BODY_BYTES = 16384;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KNOWN = new Set(QUESTIONS.map((q) => q.n));
// The page sends the version it was built with, and that is what gets stored
// (ATS-162): a tab left open across a deploy keeps its own version. The backend
// decides which versions it accepts. Pages from before ATS-162 send none; the
// only version they could have shown is the first one.
const LEGACY_SURVEY_VERSION = "2026-12-22";
const VERSION_RE = /^[0-9A-Za-z][0-9A-Za-z.-]{0,39}$/;

const reply = (status, message, extraHeaders = {}) =>
  new Response(message ? JSON.stringify({ message }) : null, {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...extraHeaders },
  });

// Content-Length is only an early check: streamed requests can omit or
// misstate it. Read into a fixed-size buffer and cancel oversized bodies.
async function readLimitedBody(request) {
  const length = Number(request.headers.get("Content-Length") ?? 0);
  if (length > MAX_BODY_BYTES) return null;
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const bytes = new Uint8Array(MAX_BODY_BYTES);
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return bytes.subarray(0, total);
      if (value.byteLength > MAX_BODY_BYTES - total) {
        void reader.cancel().catch(() => {});
        return null;
      }
      bytes.set(value, total);
      total += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
}

async function isRetiredVersion(upstream) {
  try {
    return (await upstream.json())?.message === "Survey version retired";
  } catch {
    return false;
  }
}

export async function onRequestPost({ request, env }) {
  const url = new URL(request.url);
  if (url.pathname !== "/api/survey") return reply(404, "Not found");

  if (!env.SURVEY_API_URL || !env.SURVEY_WORKER_SECRET || !env.SURVEY_ALLOWED_ORIGIN) {
    return reply(503, "Survey is not configured");
  }

  // A spoofed Origin alone cannot bypass the WAF on candy-store.app: the
  // actual request URL must also be the explicitly configured origin.
  // Preview/local deployments have their own allowed origin and backend.
  const origin = request.headers.get("Origin");
  if (url.origin !== env.SURVEY_ALLOWED_ORIGIN || origin !== url.origin) {
    return reply(403, "Forbidden");
  }

  let body;
  try {
    const bytes = await readLimitedBody(request);
    if (bytes === null) return reply(413, "Too large");
    body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return reply(400, "Malformed JSON");
  }
  if (!body || typeof body !== "object") return reply(400, "Invalid payload");

  // Honeypot: a hidden field people never see. Pretend success so bots move on.
  if (body.website) return reply(204);

  const surveyVersion = body.surveyVersion === undefined ? LEGACY_SURVEY_VERSION : body.surveyVersion;
  if (
    !UUID_RE.test(String(body.sessionId)) ||
    !KNOWN.has(body.question) ||
    typeof surveyVersion !== "string" ||
    !VERSION_RE.test(surveyVersion)
  ) {
    return reply(400, "Invalid payload");
  }

  // Forward only the known fields; the backend rejects anything it doesn't expect.
  const forward = {
    sessionId: body.sessionId,
    surveyVersion,
    channel: normalizeChannel(body.channel),
    question: body.question,
    answer: body.answer,
  };

  let upstream;
  try {
    upstream = await fetch(`${env.SURVEY_API_URL}/survey/responses`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Survey-Secret": env.SURVEY_WORKER_SECRET },
      body: JSON.stringify(forward),
    });
  } catch {
    return reply(502, "Upstream unavailable");
  }

  // The backend body never reaches the browser; only the outcome does.
  if (upstream.status === 204) return reply(204);
  if (upstream.status === 400) return reply(400, "Invalid answer");
  // The page's version no longer takes answers: the page drops its draft and
  // asks to reload, so only the backend's explicit retired-version 409 counts.
  if (upstream.status === 409 && (await isRetiredVersion(upstream))) {
    return reply(409, "Survey changed");
  }
  if (upstream.status === 429) {
    const retryAfter = upstream.headers.get("Retry-After");
    return reply(429, "Too many requests", retryAfter ? { "Retry-After": retryAfter } : {});
  }
  return reply(502, "Could not save");
}

export function onRequest() {
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}
