import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createApplicationReference,
  normalizeSponsorReference,
  submitPartnerProgramApplication,
  type PartnerApplicationStore,
  type StoredPartnerApplication,
} from "@/lib/partner/partner-program-application";
import {
  buildStaffNotification,
  notificationCanBeClaimed,
  providerConfirmed,
} from "@/lib/partner/partner-program-application-mail";
import { isPartnerApplicationStatus } from "@/lib/partner/partner-program-application-admin";

const NOW = Date.now();

function application() {
  return {
    fullName: "Release Check",
    email: "owner@ivarahous.test",
    countryCode: "FJ",
    channels: ["personal_network"],
    activities: ["share_creator_plan"],
    privacyConsent: true,
    marketingOptIn: false,
    companyWebsite: "",
    startedAt: NOW - 10_000,
    idempotencyKey: "11111111-1111-4111-8111-111111111111",
    sponsorReference: "invite-1234",
  };
}

function memoryStore(): PartnerApplicationStore & { rows: StoredPartnerApplication[]; inserts: number; sponsors: Map<string, { kind: "invitation"; value: string; partnerId: string | null }> } {
  const rows: Array<StoredPartnerApplication & { idempotencyKey: string }> = [];
  return {
    rows,
    inserts: 0,
    sponsors: new Map([["INVITE-1234", { kind: "invitation", value: "INVITE-1234", partnerId: "partner-1" }]]),
    async findByEmail(email) {
      return rows.find((row) => row.email === email) ?? null;
    },
    async findByIdempotencyKey(key) {
      return rows.find((row) => row.idempotencyKey === key) ?? null;
    },
    async countRecentByIp() {
      return 0;
    },
    async insert(row) {
      if (rows.some((existing) => existing.email === row.email)) return { ok: false, conflict: "email" };
      if (rows.some((existing) => existing.idempotencyKey === row.idempotency_key)) return { ok: false, conflict: "idempotency" };
      const stored = { id: `id-${rows.length + 1}`, reference: row.reference, email: row.email, status: "new" as const, idempotencyKey: row.idempotency_key };
      rows.push(stored);
      this.inserts += 1;
      return { ok: true, application: stored };
    },
    async resolveSponsor(reference) {
      return this.sponsors.get(reference) ?? null;
    },
    async recordSubmitted() {},
  };
}

describe("partner program application workflow", () => {
  it("stores one application and returns the same reference for a retry", async () => {
    const store = memoryStore();
    const first = await submitPartnerProgramApplication(application(), "ip", store);
    const second = await submitPartnerProgramApplication(
      { ...application(), idempotencyKey: "22222222-2222-4222-8222-222222222222" },
      "ip",
      store
    );
    assert.equal(first.ok, true);
    assert.equal(second.ok, true);
    if (!first.ok || !second.ok) return;
    assert.equal(first.status, "received");
    assert.equal(second.status, "duplicate");
    assert.equal(second.application.reference, first.application.reference);
    assert.equal(store.inserts, 1);
    assert.match(first.application.reference, /^IPA-[A-Z2-9]{8}$/);
  });

  it("keeps a valid invitation reference without treating it as a sale", async () => {
    const store = memoryStore();
    let captured: { sponsor_kind: string | null; sponsor_partner_id: string | null; status: string } | null = null;
    const original = store.insert.bind(store);
    store.insert = async (row) => {
      captured = { sponsor_kind: row.sponsor_kind, sponsor_partner_id: row.sponsor_partner_id, status: row.status };
      return original(row);
    };
    const result = await submitPartnerProgramApplication(application(), null, store);
    assert.equal(result.ok, true);
    assert.equal(captured?.sponsor_kind, "invitation");
    assert.equal(captured?.sponsor_partner_id, "partner-1");
    assert.equal(captured?.status, "new");
    assert.equal(normalizeSponsorReference("not a sponsor"), null);
  });

  it("does not claim a sent notification twice and requires provider confirmation", () => {
    assert.equal(notificationCanBeClaimed("sent", 1, true), false);
    assert.equal(notificationCanBeClaimed("sending", 1, true), false);
    assert.equal(notificationCanBeClaimed("failed", 5, false), false);
    assert.equal(notificationCanBeClaimed("failed", 5, true), true);
    assert.equal(providerConfirmed({ sent: true, providerId: null }), false);
    assert.equal(providerConfirmed({ sent: true, providerId: "re_123" }), true);
    assert.equal(isPartnerApplicationStatus("accepted"), true);
    assert.equal(isPartnerApplicationStatus("closed"), false);
  });

  it("puts the admin link in the path and keeps the applicant email out of the query string", () => {
    const message = buildStaffNotification({
      id: "app-1",
      reference: "IPA-TEST1234",
      fullName: "Release Check",
      email: "owner@ivarahous.test",
      countryName: "Fiji",
      activities: ["share_creator_plan"],
      channels: ["personal_network"],
      submittedAt: "2026-11-05T12:00:00.000Z",
      staffNotificationStatus: "pending",
      staffNotificationAttempts: 0,
      applicantReceiptStatus: "pending",
      applicantReceiptAttempts: 0,
      updatedAt: "2026-11-05T12:00:00.000Z",
    });
    assert.match(message.html, /\/admin\/partner-program-applications\/app-1/);
    assert.doesNotMatch(message.html, /[?&]email=/);
    assert.match(message.subject, /IPA-TEST1234/);
    assert.match(createApplicationReference(Buffer.from([1, 2, 3, 4, 5, 6, 7, 8])), /^IPA-/);
  });
});
