export const CREATOR_DEV_ASSESSMENT_STORAGE_KEY = "creatorDevAssessment";
export const CREATOR_DEV_ASSESSMENT_PROGRESS_KEY = "creatorDevAssessmentProgress";

export type CreatorDevAssessmentSession = {
  assessmentId: string;
  customerEmail: string;
  fullName: string;
};

export function saveCreatorDevAssessmentSession(
  data: CreatorDevAssessmentSession
): void {
  if (typeof window === "undefined") {
    return;
  }

  sessionStorage.setItem(CREATOR_DEV_ASSESSMENT_STORAGE_KEY, JSON.stringify(data));
}

export type CreatorDevAssessmentProgress = {
  step: number;
  answers: Record<string, string>;
};

export function saveCreatorDevAssessmentProgress(progress: CreatorDevAssessmentProgress): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(CREATOR_DEV_ASSESSMENT_PROGRESS_KEY, JSON.stringify(progress));
}

export function readCreatorDevAssessmentProgress(): CreatorDevAssessmentProgress | null {
  if (typeof window === "undefined") return null;
  const raw = localStorage.getItem(CREATOR_DEV_ASSESSMENT_PROGRESS_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<CreatorDevAssessmentProgress>;
    if (typeof parsed.step === "number" && parsed.answers && typeof parsed.answers === "object") {
      return { step: parsed.step, answers: parsed.answers as Record<string, string> };
    }
  } catch {
    return null;
  }
  return null;
}

export function clearCreatorDevAssessmentProgress(): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(CREATOR_DEV_ASSESSMENT_PROGRESS_KEY);
}

export function readCreatorDevAssessmentSession(): CreatorDevAssessmentSession | null {
  if (typeof window === "undefined") {
    return null;
  }

  const raw = sessionStorage.getItem(CREATOR_DEV_ASSESSMENT_STORAGE_KEY);
  if (!raw) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw) as Partial<CreatorDevAssessmentSession>;
    if (
      typeof parsed.assessmentId === "string" &&
      typeof parsed.customerEmail === "string" &&
      typeof parsed.fullName === "string"
    ) {
      return {
        assessmentId: parsed.assessmentId,
        customerEmail: parsed.customerEmail,
        fullName: parsed.fullName,
      };
    }
  } catch {
    return null;
  }

  return null;
}
