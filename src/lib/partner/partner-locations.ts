export type PartnerLocation = { code: string; name: string };

const EXCLUDED_REGION_CODES = new Set(["EU", "EZ", "UN", "XA", "XB", "QO", "ZZ"]);

function buildPartnerLocations(): PartnerLocation[] {
  const display = new Intl.DisplayNames(["en"], { type: "region" });
  const locations: PartnerLocation[] = [];
  for (let first = 65; first <= 90; first += 1) {
    for (let second = 65; second <= 90; second += 1) {
      const code = String.fromCharCode(first) + String.fromCharCode(second);
      if (EXCLUDED_REGION_CODES.has(code)) continue;
      let name = "";
      try {
        name = display.of(code) ?? "";
      } catch {
        continue;
      }
      if (!name || name.toUpperCase() === code) continue;
      locations.push({ code, name });
    }
  }
  locations.sort((left, right) => left.name.localeCompare(right.name, "en"));
  return locations;
}

const PARTNER_LOCATIONS = buildPartnerLocations();

/** Every named country and territory. This is not an eligibility or payout list. */
export function listPartnerLocations(): PartnerLocation[] {
  return PARTNER_LOCATIONS;
}

export function isRecognizedPartnerLocation(code: string): boolean {
  const normalized = code.trim().toUpperCase();
  return PARTNER_LOCATIONS.some((location) => location.code === normalized);
}

export function partnerLocationName(code: string): string | null {
  const normalized = code.trim().toUpperCase();
  return PARTNER_LOCATIONS.find((location) => location.code === normalized)?.name ?? null;
}
