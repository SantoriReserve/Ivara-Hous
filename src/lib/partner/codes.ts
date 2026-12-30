import { randomBytes } from "crypto";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generatePartnerCode(prefix: string, length = 10): string {
  const bytes = randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += ALPHABET[bytes[i]! % ALPHABET.length];
  }
  return `${prefix}${out}`;
}

export function generateReferralCode(): string {
  return generatePartnerCode("IH", 8);
}

export function generateInvitationCode(): string {
  return generatePartnerCode("INV-", 12);
}

export function generateLinkCode(): string {
  return generatePartnerCode("L", 12);
}
