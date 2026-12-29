import assert from "node:assert/strict";
import { test } from "node:test";
import { createSendPolicy } from "../survey/send-policy.js";

test("429 preserves retry classification and prevents sends for 10 seconds", () => {
  let now = 100000;
  const policy = createSendPolicy(() => now);
  assert.equal(policy.canSend(), true);
  assert.equal(policy.classify(new Response(null, { status: 429 })), "limited");
  assert.equal(policy.canSend(), false);
  now += 9999;
  assert.equal(policy.canSend(), false);
  now += 1;
  assert.equal(policy.canSend(), true);
  assert.equal(policy.classify(new Response(null, { status: 204 })), "saved");
});

test("honors Retry-After seconds and HTTP-date, with a minimum 10 seconds", () => {
  for (const [header, delay] of [
    ["15", 15000],
    ["2", 10000],
    ["invalid", 10000],
    ["Thu, 01 Jan 1970 00:02:00 GMT", 20000],
  ]) {
    let now = 100000;
    const policy = createSendPolicy(() => now);
    assert.equal(policy.classify(new Response(null, {
      status: 429, headers: { "Retry-After": header },
    })), "limited");
    now += delay - 1;
    assert.equal(policy.canSend(), false);
    now += 1;
    assert.equal(policy.canSend(), true);
  }
});

test("only 204 is saved; permanent 4xx are rejected and transient failures retry", () => {
  const policy = createSendPolicy();
  for (const [status, outcome] of [
    [204, "saved"], [200, "retry"], [400, "rejected"],
    [403, "rejected"], [413, "rejected"], [408, "retry"], [502, "retry"],
  ]) {
    assert.equal(policy.classify(new Response(null, { status })), outcome);
  }
});

test("409 means the page's survey version is retired", () => {
  const policy = createSendPolicy();
  assert.equal(policy.classify(new Response(null, { status: 409 })), "outdated");
  assert.equal(policy.canSend(), true);
});
