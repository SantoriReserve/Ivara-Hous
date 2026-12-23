import { redirect } from "next/navigation";
import { ROUTES } from "@/lib/constants";
import { sanitizePartnerInvitationCode } from "@/lib/partner/partner-program";

type ApplyRedirectProps = {
  searchParams: Promise<{ sponsor?: string; code?: string; invite?: string }>;
};

/** Legacy apply URL — self-service registration replaced the review/apply model. */
export default async function PartnerProgramApplyRedirect({ searchParams }: ApplyRedirectProps) {
  const params = await searchParams;
  const query = new URLSearchParams();
  const code = sanitizePartnerInvitationCode(params.code ?? params.invite);
  if (code) query.set("code", code);
  if (params.sponsor?.trim()) query.set("sponsor", params.sponsor.trim().slice(0, 64));
  const suffix = query.toString() ? `?${query.toString()}` : "";
  redirect(`${ROUTES.partnersRegister}${suffix}`);
}
