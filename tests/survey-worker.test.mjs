import assert from "node:assert/strict";
import { test } from "node:test";
import { onRequestPost } from "../functions/api/survey.js";

const ORIGIN = "https://candy-store.app";
const env = {
  SURVEY_API_URL: "https://api.example.test",
  SURVEY_WORKER_SECRET: "synthetic-secret",
  SURVEY_ALLOWED_ORIGIN: ORIGIN,
};
const answer = {
  sessionId: "7f1c2b8e-4d3a-4f6b-9c1e-2a3b4c5d6e7f",
  channel: "linkedin",
  question: 6,
  answer: { text: "Prueba" },
};
const request = (body, { url = ORIGIN + "/api/survey", origin = ORIGIN, length } = {}) => {
  const headers = { Origin: origin, "Content-Type": "application/json" };
  if (length !== undefined) headers["Content-Length"] = String(length);
  return new Request(url, { method: "POST", headers, body, duplex: "half" });
};

test("accepts the configured origin and forwards only the expected fields", async (t) => {
  const upstream = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 204 }));
  const response = await onRequestPost({ request: request(JSON.stringify({ ...answer, ip: "untrusted" })), env });
  assert.equal(response.status, 204);
  assert.equal(upstream.mock.callCount(), 1);
  const [url, options] = upstream.mock.calls[0].arguments;
  assert.equal(url, env.SURVEY_API_URL + "/survey/responses");
  assert.equal(options.headers["X-Survey-Secret"], env.SURVEY_WORKER_SECRET);
  // A page from before ATS-162 sends no version: it can only have shown the first one.
  assert.deepEqual(JSON.parse(options.body), { ...answer, surveyVersion: "2026-12-22" });
});

test("forwards the version the page sent, not its own", async (t) => {
  const upstream = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 204 }));
  for (const surveyVersion of ["2026-12-22", "2026-01-01", "2027-03-15.b"]) {
    const response = await onRequestPost({ request: request(JSON.stringify({ ...answer, surveyVersion })), env });
    assert.equal(response.status, 204);
    const [, options] = upstream.mock.calls.at(-1).arguments;
    assert.equal(JSON.parse(options.body).surveyVersion, surveyVersion);
  }
});

test("rejects malformed versions without calling the backend", async (t) => {
  const upstream = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 204 }));
  for (const surveyVersion of [12, "", " 2026", "../x", "x".repeat(41), null, {}]) {
    const response = await onRequestPost({ request: request(JSON.stringify({ ...answer, surveyVersion })), env });
    assert.equal(response.status, 400, JSON.stringify(surveyVersion));
  }
  assert.equal(upstream.mock.callCount(), 0);
});

test("passes on a 409 for a retired version so the page asks to reload", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    new Response(JSON.stringify({ message: "Survey version retired" }), { status: 409 })
  );
  const response = await onRequestPost({
    request: request(JSON.stringify({ ...answer, surveyVersion: "2025-01-01" })), env,
  });
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { message: "Survey changed" });
});

test("any other upstream 409 is not a version change", async (t) => {
  for (const body of [JSON.stringify({ message: "Conflict" }), "not json", ""]) {
    t.mock.method(globalThis, "fetch", async () => new Response(body, { status: 409 }));
    const response = await onRequestPost({ request: request(JSON.stringify(answer)), env });
    assert.equal(response.status, 502, body);
    t.mock.restoreAll();
  }
});

test("rejects direct Pages aliases, cross-origin requests and alternate paths", async (t) => {
  const upstream = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 204 }));
  const body = JSON.stringify(answer);
  for (const [url, origin, expected] of [
    ["https://candy-store-home.pages.dev/api/survey", "https://candy-store-home.pages.dev", 403],
    ["https://candy-store-home.pages.dev/api/survey", ORIGIN, 403],
    [ORIGIN + "/api/survey", "https://example.test", 403],
    [ORIGIN + "/api/survey/", ORIGIN, 404],
    [ORIGIN + "/api/%73urvey", ORIGIN, 404],
  ]) {
    assert.equal((await onRequestPost({ request: request(body, { url, origin }), env })).status, expected);
  }
  assert.equal((await onRequestPost({
    request: request(body), env: { ...env, SURVEY_ALLOWED_ORIGIN: undefined },
  })).status, 503);
  assert.equal(upstream.mock.callCount(), 0);
});

test("allows the explicitly configured preview origin", async (t) => {
  const upstream = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 204 }));
  const origin = "https://feature-ats-113-encuesta.candy-store-home.pages.dev";
  assert.equal((await onRequestPost({
    request: request(JSON.stringify(answer), { url: origin + "/api/survey", origin }),
    env: { ...env, SURVEY_ALLOWED_ORIGIN: origin },
  })).status, 204);
  assert.equal(upstream.mock.callCount(), 1);
});

test("rejects large declared and streamed bodies, even with an understated length", async (t) => {
  const upstream = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 204 }));
  assert.equal((await onRequestPost({ request: request("{}", { length: 16385 }), env })).status, 413);

  for (const length of [undefined, 2]) {
    let cancelled = false;
    let reads = 0;
    const stream = new ReadableStream({
      pull(controller) {
        reads += 1;
        controller.enqueue(new Uint8Array(8192));
        if (reads >= 50) controller.close();
      },
      cancel() { cancelled = true; },
    });
    assert.equal((await onRequestPost({ request: request(stream, { length }), env })).status, 413);
    assert.equal(cancelled, true);
    assert.ok(reads < 50, "does not buffer the entire stream");
  }
  assert.equal(upstream.mock.callCount(), 0);
});

test("accepts exactly 16 KiB (UTF-8 bytes), rejects one extra byte", async (t) => {
  const upstream = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 204 }));
  const base = JSON.stringify({ ...answer, padding: "" });
  const padding = "é" + "x".repeat(16384 - Buffer.byteLength(base) - Buffer.byteLength("é"));
  const exact = JSON.stringify({ ...answer, padding });
  assert.equal(Buffer.byteLength(exact), 16384);
  assert.equal((await onRequestPost({ request: request(exact), env })).status, 204);
  assert.equal((await onRequestPost({ request: request(exact + " "), env })).status, 413);
  assert.equal(upstream.mock.callCount(), 1);
});

test("forwards upstream 429 and Retry-After without exposing its body", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response("internal detail", {
    status: 429, headers: { "Retry-After": "15" },
  }));
  const response = await onRequestPost({ request: request(JSON.stringify(answer)), env });
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("Retry-After"), "15");
  assert.deepEqual(await response.json(), { message: "Too many requests" });
});
