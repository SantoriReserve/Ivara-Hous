import { getSupabaseAdmin } from "@/lib/supabase/admin";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type PartnerAuditEventInput = {
  actorUserId?: string | null;
  actorEmail?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
};

/**
 * Best-effort audit write. Failures are logged and never thrown so an audit
 * outage cannot break checkout, webhook, or admin flows.
 */
export async function writeAuditEvent(input: PartnerAuditEventInput): Promise<void> {
  try {
    const actorUserId =
      input.actorUserId && UUID_REGEX.test(input.actorUserId) ? input.actorUserId : null;
    const metadata = { ...(input.metadata ?? {}) };
    if (input.actorUserId && !actorUserId) {
      metadata.actorLabel = input.actorUserId;
    }

    const { error } = await getSupabaseAdmin().from("partner_audit_events").insert({
      actor_user_id: actorUserId,
      actor_email: input.actorEmail ?? null,
      action: input.action,
      entity_type: input.entityType,
      entity_id: input.entityId ?? null,
      metadata,
    });

    if (error) {
      console.error("[partner-audit] Failed to write audit event:", error.message, input.action);
    }
  } catch (error) {
    console.error("[partner-audit] Unexpected audit failure:", error, input.action);
  }
}
