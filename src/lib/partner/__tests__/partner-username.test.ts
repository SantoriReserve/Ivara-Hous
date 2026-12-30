import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";
import {
  USERNAME_CHANGE_LIMIT,
  assertUsernameChangeAllowed,
  recordUsernameAttempt,
  resetUsernameRateLimiter,
  validateUsername,
} from "@/lib/partner/partner-username";

describe("partner usernames", () => {
  beforeEach(() => resetUsernameRateLimiter());

  it("accepts a normal lowercase handle and ignores case", () => {
    assert.deepEqual(validateUsername("Ada-Lane"), { ok: true, username: "ada-lane" });
  });

  it("rejects reserved, brand, route, and offensive names", () => {
    for (const name of ["admin", "ivara", "partners", "join", "IvaraHous", "staff-desk"]) {
      const result = validateUsername(name);
      assert.equal(result.ok, false, name);
    }
  });

  it("rejects formatting that could be confused with a path", () => {
    assert.equal(validateUsername("ab").ok, false);
    assert.equal(validateUsername("-ada").ok, false);
    assert.equal(validateUsername("ada--lane").ok, false);
    assert.equal(validateUsername("ada lane").ok, false);
  });

  it("rate-limits rapid claiming attempts for one partner", () => {
    const partnerId = "partner-1";
    for (let attempt = 0; attempt < USERNAME_CHANGE_LIMIT; attempt += 1) {
      assert.equal(assertUsernameChangeAllowed(partnerId), null);
      recordUsernameAttempt(partnerId);
    }
    assert.match(assertUsernameChangeAllowed(partnerId) ?? "", /Too many username attempts/);
  });
});
