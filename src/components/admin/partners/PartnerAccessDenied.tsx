import { AdminEmptyState } from "@/components/admin/AdminEmptyState";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";

const NEEDS: Record<string, string> = {
  partners: "founder or operations",
  finance: "founder or finance",
  travel: "founder or operations",
  campaigns: "founder, operations, or content",
  audit: "founder, operations, or finance",
  exceptions: "founder, operations, or finance",
};

/** Rendered inside the admin shell when a signed-in admin lacks the partner staff role. */
export function PartnerAccessDenied({
  area,
  need,
}: {
  area: string;
  need: keyof typeof NEEDS;
}) {
  return (
    <div className="space-y-8">
      <AdminPageHeader eyebrow="Partner Platform" title={area} />
      <AdminEmptyState
        title="Staff role required"
        description={`This page needs ${NEEDS[need]} access. Ask a founder to add your email to the matching PARTNER_*_EMAILS setting.`}
      />
    </div>
  );
}
