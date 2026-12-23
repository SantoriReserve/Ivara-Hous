import { apiError, apiSuccess } from "@/lib/api-response";
import {
  PartnerProgramStorageError,
  hashApplicationIp,
  parsePartnerProgramApplication,
  submitPartnerProgramApplication,
} from "@/lib/partner/partner-program-application";
import { deliverStoredApplicationNotifications } from "@/lib/partner/partner-program-application-mail";

export const runtime = "nodejs";

function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip") || "unknown";
}

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return apiError("Enter the application details and try again.");
  }

  try {
    const result = await submitPartnerProgramApplication(
      parsePartnerProgramApplication(body),
      hashApplicationIp(clientIp(request))
    );
    if (!result.ok) return apiError(result.error);
    try {
      await deliverStoredApplicationNotifications(result.application.id);
    } catch {
      console.error("[partner-program-application] notification job failed");
    }
    return apiSuccess({ status: result.status, reference: result.application.reference });
  } catch (error) {
    if (error instanceof PartnerProgramStorageError) {
      return apiError("Applications cannot be stored until secure storage is available.", 503);
    }
    console.error("[partner-program-application] submit failed");
    return apiError("We could not store your application. Please try again shortly.", 500);
  }
}
