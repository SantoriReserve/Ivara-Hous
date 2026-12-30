import Link from "next/link";
import { SignOutButton } from "@/components/dashboard/SignOutButton";
import { PartnerMobileNav } from "@/components/partners/PartnerMobileNav";
import { PartnerNav } from "@/components/partners/PartnerNav";
import { ROUTES } from "@/lib/constants";
import {
  isPartnerPayoutsEnabled,
  isPartnerPublicEnrollmentEnabled,
} from "@/lib/partner/partner-config";
import type { PartnerRecord } from "@/lib/partner/partner-types";

type PartnerShellProps = {
  children: React.ReactNode;
  partner: Pick<PartnerRecord, "fullName" | "email" | "isTestAccount">;
  /** Hide section navigation (used during onboarding). */
  showNav?: boolean;
};

export function PartnerShell({ children, partner, showNav = true }: PartnerShellProps) {
  const displayName = partner.fullName?.trim() || partner.email;
  const enrollmentOff = !isPartnerPublicEnrollmentEnabled();
  const payoutsOff = !isPartnerPayoutsEnabled();
  const showTestBanner = partner.isTestAccount || enrollmentOff || payoutsOff;

  return (
    <div className="min-h-[calc(100vh-4.5rem)] overflow-x-hidden bg-[#fafafa] lg:min-h-[calc(100vh-6rem)]">
      <div className="border-b border-black/10 bg-black text-white">
        <div className="luxury-container flex flex-col gap-6 py-6 sm:py-8 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <p className="luxury-label mb-2 !text-white/70">Private</p>
            <p className="font-serif text-2xl font-normal tracking-tight sm:text-3xl">
              Partner Platform
            </p>
            <p className="mt-2 break-words font-sans text-sm text-white/75">
              Signed in as {displayName}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 sm:gap-4">
            <Link
              href={ROUTES.home}
              className="font-sans text-xs uppercase tracking-nav text-white/75 transition-colors hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              Website
            </Link>
            <Link
              href={ROUTES.dashboard}
              className="font-sans text-xs uppercase tracking-nav text-white/75 transition-colors hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              title="Creator Development customer dashboard (separate from Partner Platform)"
            >
              Creator dashboard
            </Link>
            <SignOutButton redirectTo={ROUTES.partnersLogin} />
          </div>
        </div>
      </div>

      {showTestBanner && (
        <div role="status" className="border-b border-black/10 bg-white">
          <div className="luxury-container py-3">
            <p className="font-sans text-xs leading-relaxed text-gray-mid sm:text-sm">
              <span className="font-medium uppercase tracking-nav text-black">
                Account notice
              </span>
              <span aria-hidden> — </span>
              {[
                partner.isTestAccount ? "This is a review account." : "",
                enrollmentOff ? "Enrollment is not open yet." : "",
                payoutsOff ? "Payouts are not available yet. A recorded commission is not a payment." : "",
              ]
                .filter(Boolean)
                .join(" ")}
            </p>
          </div>
        </div>
      )}

      <div className="luxury-container py-6 sm:py-8 lg:py-14">
        {showNav ? (
          <>
            <PartnerMobileNav />
            <div className="grid gap-8 sm:gap-10 lg:grid-cols-[15rem_1fr]">
              <PartnerNav />
              <div id="partner-main" className="min-w-0 w-full max-w-full">
                {children}
              </div>
            </div>
          </>
        ) : (
          <div id="partner-main" className="mx-auto w-full max-w-3xl">
            {children}
          </div>
        )}
      </div>
    </div>
  );
}
