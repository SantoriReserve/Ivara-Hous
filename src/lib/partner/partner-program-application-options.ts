export const PARTNER_APPLICATION_ACTIVITIES = [
  { value: "share_creator_plan", label: "Share the 40-Day Creator Development Plan with creators I know" },
  { value: "introduce_travelers", label: "Introduce travelers who want help planning luxury trips" },
  { value: "introduce_hospitality", label: "Introduce hotels or hospitality brands that may need creator campaigns" },
  { value: "educate_community", label: "Write or speak about creator development to my community" },
] as const;

export const PARTNER_APPLICATION_CHANNELS = [
  { value: "instagram", label: "Instagram" },
  { value: "tiktok", label: "TikTok" },
  { value: "youtube", label: "YouTube" },
  { value: "newsletter", label: "Email newsletter" },
  { value: "website", label: "Website or blog" },
  { value: "community", label: "Community or events" },
  { value: "personal_network", label: "Personal network" },
  { value: "other", label: "Other" },
] as const;

export function partnerApplicationActivityLabel(value: string): string {
  return PARTNER_APPLICATION_ACTIVITIES.find((item) => item.value === value)?.label ?? value;
}

export function partnerApplicationChannelLabel(value: string): string {
  return PARTNER_APPLICATION_CHANNELS.find((item) => item.value === value)?.label ?? value;
}
