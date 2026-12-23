import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  PIN_FAILURE_LIMIT,
  clearPinFailures,
  createPinSessionToken,
  evaluatePinAttempt,
  getAdminAccessCode,
  isAdminPinConfigured,
  resetPinRateLimiter,
  verifyAdminAccessCode,
  verifyPinSessionToken,
} from "@/lib/admin/admin-pin-auth";

const ENV_KEYS = ["ADMIN_ACCESS_CODE", "ADMIN_PIN_SECRET", "SUPABASE_SERVICE_ROLE_KEY"] as const;

describe("admin PIN authentication", () => {
  const previous: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of ENV_KEYS) {
      previous[key] = process.env[key];
      delete process.env[key];
    }
    resetPinRateLimiter();
  });

  afterEach(() => {
    for (const key of ENV_KEYS) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
    resetPinRateLimiter();
  });

  it("fails closed when ADMIN_ACCESS_CODE is missing", () => {
    assert.equal(getAdminAccessCode(), null);
    assert.equal(isAdminPinConfigured(), false);
    assert.equal(verifyAdminAccessCode("anything"), false);
    assert.equal(verifyAdminAccessCode(""), false);
    assert.equal(verifyAdminAccessCode("4488"), false);
    const decision = evaluatePinAttempt({ code: "anything", clientKey: "missing-config" });
    assert.equal(decision.ok, false);
    if (!decision.ok) assert.equal(decision.status, 503);
  });

  it("fails closed when ADMIN_ACCESS_CODE is blank", () => {
    process.env.ADMIN_ACCESS_CODE = "   ";
    assert.equal(isAdminPinConfigured(), false);
    assert.equal(verifyAdminAccessCode("   "), false);
    const decision = evaluatePinAttempt({ code: "   ", clientKey: "blank-config" });
    assert.equal(decision.ok, false);
    if (!decision.ok) assert.equal(decision.status, 503);
  });

  it("rejects an incorrect code and does not treat it as a session", () => {
    process.env.ADMIN_ACCESS_CODE = "correct-horse-battery";
    assert.equal(verifyAdminAccessCode("wrong-code"), false);
    assert.equal(verifyAdminAccessCode("correct-horse-battery "), true);
    const decision = evaluatePinAttempt({ code: "wrong-code", clientKey: "bad-code" });
    assert.equal(decision.ok, false);
    if (!decision.ok) assert.equal(decision.status, 401);
  });

  it("rate-limits repeated failed attempts from the same client", () => {
    process.env.ADMIN_ACCESS_CODE = "correct-horse-battery";
    const clientKey = "rate-limit-client";
    for (let attempt = 0; attempt < PIN_FAILURE_LIMIT - 1; attempt += 1) {
      const decision = evaluatePinAttempt({ code: "nope", clientKey });
      assert.equal(decision.ok, false);
      if (!decision.ok) assert.equal(decision.status, 401);
    }
    const locked = evaluatePinAttempt({ code: "nope", clientKey });
    assert.equal(locked.ok, false);
    if (!locked.ok) {
      assert.equal(locked.status, 429);
      assert.ok((locked.retryAfterSec ?? 0) > 0);
    }
    const stillLocked = evaluatePinAttempt({ code: "correct-horse-battery", clientKey });
    assert.equal(stillLocked.ok, false);
    if (!stillLocked.ok) assert.equal(stillLocked.status, 429);
  });

  it("clears the failure window after a correct code", () => {
    process.env.ADMIN_ACCESS_CODE = "correct-horse-battery";
    const clientKey = "clears-on-success";
    evaluatePinAttempt({ code: "nope", clientKey });
    const ok = evaluatePinAttempt({ code: "correct-horse-battery", clientKey });
    assert.equal(ok.ok, true);
    clearPinFailures(clientKey);
    const again = evaluatePinAttempt({ code: "nope", clientKey });
    assert.equal(again.ok, false);
    if (!again.ok) assert.equal(again.status, 401);
  });

  it("issues a verifiable session only when a signing secret exists", async () => {
    await assert.rejects(() => createPinSessionToken());
    process.env.ADMIN_PIN_SECRET = "unit-test-pin-secret";
    const token = await createPinSessionToken();
    assert.equal(await verifyPinSessionToken(token), true);
    assert.equal(await verifyPinSessionToken(`${token}ff`), false);
    assert.equal(await verifyPinSessionToken("not-a-token"), false);
    const expiredNow = Date.now() + 60 * 60 * 24 * 30 * 1000 + 1000;
    assert.equal(await verifyPinSessionToken(token, expiredNow), false);
  });

  it("does not accept a token signed with a different secret", async () => {
    process.env.ADMIN_PIN_SECRET = "first-secret";
    const token = await createPinSessionToken();
    process.env.ADMIN_PIN_SECRET = "second-secret";
    assert.equal(await verifyPinSessionToken(token), false);
  });

  it("does not sign sessions with the service-role key", async () => {
    process.env.SUPABASE_SERVICE_ROLE_KEY = "legacy-service-role";
    await assert.rejects(() => createPinSessionToken());
    process.env.ADMIN_PIN_SECRET = "legacy-service-role";
    const oldSession = await createPinSessionToken();
    process.env.ADMIN_PIN_SECRET = "dedicated-pin-secret";
    assert.equal(await verifyPinSessionToken(oldSession), false);
  });
});
