"use server";

import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/admin/admin-auth";
import { ROUTES } from "@/lib/constants";
import { accountById, providerForPlatform } from "@/lib/social/accounts";
import { sanitizeErrorMessage } from "@/lib/social/log";
import { importTikTokAccount, runSocialSync } from "@/lib/social/sync-run";
import { deleteBinding, listDiscoveredAccounts, saveBinding } from "@/lib/social/token-store";
import type { SyncMode } from "@/lib/social/types";

async function gate(): Promise<void> {
  const session = await getAdminSession();
  if (!session) redirect(`${ROUTES.adminGate}?next=${ROUTES.adminSocial}`);
}

function finish(notice: string, detail = ""): never {
  const query = new URLSearchParams({ notice });
  if (detail) query.set("detail", detail.slice(0, 240));
  redirect(`${ROUTES.adminSocial}?${query.toString()}`);
}

async function runMode(mode: SyncMode, notice: string): Promise<void> {
  await gate();
  let detail = "";
  let outcome = notice;
  try {
    await runSocialSync(mode);
  } catch (error) {
    outcome = "failed";
    detail = sanitizeErrorMessage(error);
  }
  finish(outcome, detail);
}

export async function previewSocialPlanAction(): Promise<void> {
  await runMode("plan", "plan");
}

export async function previewSocialLiveAction(): Promise<void> {
  await runMode("live-preview", "preview");
}

export async function runSocialSyncAction(): Promise<void> {
  await runMode("write", "synced");
}

export async function bindSocialAccountAction(formData: FormData): Promise<void> {
  await gate();
  let outcome = "bound";
  let detail = "";
  try {
    const mapId = String(formData.get("mapId") ?? "");
    const externalAccountId = String(formData.get("externalAccountId") ?? "");
    const entry = accountById(mapId);
    if (!entry || entry.posting === "on_hold") {
      outcome = "failed";
      detail = "That account cannot be bound.";
    } else {
      const provider = providerForPlatform(entry.platform);
      const discovered = await listDiscoveredAccounts();
      const match = discovered.some(
        (account) => account.provider === provider && account.externalAccountId === externalAccountId
      );
      if (!match) {
        outcome = "failed";
        detail = "Bind only an account discovered by OAuth.";
      } else {
        await saveBinding({ mapId, provider, externalAccountId });
      }
    }
  } catch (error) {
    outcome = "failed";
    detail = sanitizeErrorMessage(error);
  }
  finish(outcome, detail);
}

export async function unbindSocialAccountAction(formData: FormData): Promise<void> {
  await gate();
  let outcome = "unbound";
  let detail = "";
  try {
    const mapId = String(formData.get("mapId") ?? "");
    if (!accountById(mapId)) {
      outcome = "failed";
      detail = "Unknown account.";
    } else {
      await deleteBinding(mapId);
    }
  } catch (error) {
    outcome = "failed";
    detail = sanitizeErrorMessage(error);
  }
  finish(outcome, detail);
}

export async function importTikTokAction(formData: FormData): Promise<void> {
  await gate();
  const preview = formData.get("preview") === "1";
  let outcome = preview ? "import-preview" : "imported";
  let detail = "";
  try {
    await importTikTokAccount({
      mapId: String(formData.get("mapId") ?? ""),
      body: String(formData.get("export") ?? ""),
      mode: preview ? "live-preview" : "write",
    });
  } catch (error) {
    outcome = "failed";
    detail = sanitizeErrorMessage(error);
  }
  finish(outcome, detail);
}
