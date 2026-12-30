import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isRecognizedPartnerLocation, listPartnerLocations } from "@/lib/partner/partner-locations";
import {
  agreementDraftDocuments,
  renderPartnerDocumentText,
  resourceDocument,
} from "@/lib/partner/partner-resource-documents";

describe("partner locations and resource documents", () => {
  it("accepts a real territory and rejects a code that is not a location", () => {
    const locations = listPartnerLocations();
    assert.equal(isRecognizedPartnerLocation("US"), true);
    assert.equal(isRecognizedPartnerLocation("pr"), true);
    assert.equal(isRecognizedPartnerLocation("zz"), false);
    assert.equal(isRecognizedPartnerLocation("XX"), false);
    assert.equal(locations.some((location) => location.code === "ZZ"), false);
    assert.ok(locations.length > 200);
    assert.ok(locations.some((location) => location.code === "US"));
  });

  it("marks compliance text as a draft and keeps the approved wording", () => {
    const disclosure = resourceDocument({
      id: "1",
      slug: "commission-disclosure-v1",
      title: "Required Commission Disclosure",
      category: "compliance",
      summary: "Plain-language disclosure partners must use when discussing earnings.",
      bodyMarkdown: "",
      assetUrl: null,
      version: "1.0",
    });
    const text = renderPartnerDocumentText(disclosure);
    assert.equal(disclosure.status, "draft");
    assert.match(text, /^DRAFT/);
    assert.match(text, /Earnings are not guaranteed/);
    assert.equal(agreementDraftDocuments().length, 3);
  });
});
