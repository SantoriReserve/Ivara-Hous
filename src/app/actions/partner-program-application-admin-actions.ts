"use server";

import { revalidatePath } from "next/cache";
import { requireAdminUser } from "@/lib/admin/admin-auth";
import { ROUTES } from "@/lib/constants";
import {
  addPartnerProgramApplicationNote,
  isPartnerApplicationStatus,
  updatePartnerProgramApplicationStatus,
} from "@/lib/partner/partner-program-application-admin";
import { deliverStoredApplicationNotifications } from "@/lib/partner/partner-program-application-mail";

export async function updatePartnerApplicationStatusAction(formData: FormData): Promise<void> {
  const session = await requireAdminUser();
  const id = String(formData.get("id") ?? "");
  const status = String(formData.get("status") ?? "");
  if (!id || !isPartnerApplicationStatus(status)) return;
  await updatePartnerProgramApplicationStatus({ id, status, actorEmail: session.email });
  revalidatePath(ROUTES.adminPartnerProgramApplications);
  revalidatePath(`${ROUTES.adminPartnerProgramApplications}/${id}`);
}

export async function addPartnerApplicationNoteAction(formData: FormData): Promise<void> {
  const session = await requireAdminUser();
  const id = String(formData.get("id") ?? "");
  const note = String(formData.get("note") ?? "");
  if (!id) return;
  await addPartnerProgramApplicationNote({ id, note, actorEmail: session.email });
  revalidatePath(`${ROUTES.adminPartnerProgramApplications}/${id}`);
}

/** Retries pending or failed application email only. It does not send an acceptance. */
export async function retryPartnerApplicationNotificationsAction(formData: FormData): Promise<void> {
  await requireAdminUser();
  const id = String(formData.get("id") ?? "");
  if (!id) return;
  await deliverStoredApplicationNotifications(id, true);
  revalidatePath(`${ROUTES.adminPartnerProgramApplications}/${id}`);
}
