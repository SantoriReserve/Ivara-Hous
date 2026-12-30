"use client";

import { useState } from "react";
import { PartnerMoney } from "@/components/partners/PartnerMoney";
import { PartnerStatusBadge } from "@/components/partners/PartnerStatusBadge";
import type { CommissionRole, CommissionStatus } from "@/lib/partner/partner-types";

export type CommissionRow = {
  id: string;
  createdAt: string;
  role: CommissionRole;
  roleLabel: string;
  baseAmountCents: number;
  bps: number;
  amountCents: number;
  currency: string;
  status: CommissionStatus;
  holdReason: string | null;
  next: string;
  source: string;
};

export function PartnerCommissionList({ rows }: { rows: CommissionRow[] }) {
  const [openId, setOpenId] = useState<string | null>(rows[0]?.id ?? null);

  return (
    <ul className="space-y-3">
      {rows.map((row) => {
        const open = openId === row.id;
        return (
          <li key={row.id} className="border border-black/10 bg-white">
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setOpenId(open ? null : row.id)}
              className="flex w-full flex-wrap items-center justify-between gap-3 px-5 py-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
            >
              <span className="font-sans text-sm text-black">
                {row.createdAt} · {row.roleLabel}
              </span>
              <span className="font-sans text-sm text-black">
                <PartnerMoney cents={row.amountCents} currency={row.currency} />
              </span>
            </button>
            {open && (
              <dl className="grid gap-4 border-t border-black/10 px-5 py-5 font-sans text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-gray-mid">What generated it</dt>
                  <dd className="mt-1 text-black">{row.source}</dd>
                </div>
                <div>
                  <dt className="text-gray-mid">Eligible commission base</dt>
                  <dd className="mt-1 text-black">
                    <PartnerMoney cents={row.baseAmountCents} currency={row.currency} />
                  </dd>
                </div>
                <div>
                  <dt className="text-gray-mid">Your rate and amount</dt>
                  <dd className="mt-1 text-black">
                    {row.bps / 100}% · <PartnerMoney cents={row.amountCents} currency={row.currency} />
                  </dd>
                </div>
                <div>
                  <dt className="text-gray-mid">Direct or sponsor</dt>
                  <dd className="mt-1 text-black">{row.roleLabel}</dd>
                </div>
                <div>
                  <dt className="text-gray-mid">Status</dt>
                  <dd className="mt-1">
                    <PartnerStatusBadge status={row.status} />
                  </dd>
                </div>
                <div>
                  <dt className="text-gray-mid">What happens next</dt>
                  <dd className="mt-1 text-black">
                    {row.holdReason ? `${row.holdReason} ` : ""}
                    {row.next}
                  </dd>
                </div>
              </dl>
            )}
          </li>
        );
      })}
    </ul>
  );
}
