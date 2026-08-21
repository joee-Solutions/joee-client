/** localStorage key for patient stepper drafts (create vs edit). */
export function getPatientDraftKey(
  slug: string,
  patientId?: number | string | null
): string {
  if (patientId != null && String(patientId).trim() !== "") {
    return `patient-${slug}-${patientId}`;
  }
  return `patient-${slug}-new`;
}

/** Legacy key used before per-patient draft keys. */
export function getLegacyPatientDraftKey(slug: string): string {
  return `patient-${slug}`;
}

function hasAnyTruthy(obj: Record<string, unknown> | undefined | null): boolean {
  if (!obj || typeof obj !== "object") return false;
  return Object.values(obj).some((value) => {
    if (value === undefined || value === null || value === "" || value === false) return false;
    if (typeof value === "object" && !Array.isArray(value)) {
      return hasAnyTruthy(value as Record<string, unknown>);
    }
    if (Array.isArray(value)) return value.length > 0;
    return true;
  });
}

type DraftFormData = {
  demographic?: { firstName?: string; lastName?: string; dateOfBirth?: string };
  addDemographic?: Record<string, unknown>;
  children?: Record<string, unknown>;
  emergency?: Record<string, unknown>;
  allergies?: unknown[];
  medHistory?: unknown[];
  diagnosisHistory?: unknown[];
  surgeryHistory?: unknown[];
  immunizationHistory?: unknown[];
  famhistory?: unknown[];
  lifeStyle?: Record<string, unknown>;
  vitalSigns?: unknown[];
  reviewOfSystem?: Record<string, unknown>;
  additionalReview?: Record<string, unknown>;
  prescriptions?: unknown[];
  visits?: unknown[];
  patientStatus?: { dischargeEntries?: unknown[] };
};

/**
 * Infer which stepper steps already have data (for reload / edit hydration).
 * Indices match PatientStepper `steps` order.
 */
export function deriveCompletedStepsFromFormData(
  formData: DraftFormData | undefined | null
): number[] {
  if (!formData) return [];

  const completed: number[] = [];
  const mark = (index: number, yes: boolean) => {
    if (yes) completed.push(index);
  };

  const d = formData.demographic;
  mark(
    0,
    !!(d?.firstName?.trim() || d?.lastName?.trim() || d?.dateOfBirth?.trim())
  );

  mark(1, hasAnyTruthy(formData.addDemographic));
  mark(2, hasAnyTruthy(formData.children));
  mark(3, hasAnyTruthy(formData.emergency));
  mark(4, (formData.allergies?.length ?? 0) > 0);
  mark(5, (formData.medHistory?.length ?? 0) > 0);
  mark(6, (formData.diagnosisHistory?.length ?? 0) > 0);
  mark(7, (formData.surgeryHistory?.length ?? 0) > 0);
  mark(8, (formData.immunizationHistory?.length ?? 0) > 0);
  mark(9, (formData.famhistory?.length ?? 0) > 0);
  mark(10, hasAnyTruthy(formData.lifeStyle));
  mark(11, (formData.vitalSigns?.length ?? 0) > 0);
  mark(12, hasAnyTruthy(formData.reviewOfSystem));
  mark(13, hasAnyTruthy(formData.additionalReview));
  mark(14, (formData.prescriptions?.length ?? 0) > 0);
  mark(15, (formData.visits?.length ?? 0) > 0);
  mark(16, (formData.patientStatus?.dischargeEntries?.length ?? 0) > 0);

  return completed;
}

export function readPatientDraft(key: string): {
  currentStep?: number;
  completedSteps?: number[];
  data?: Record<string, unknown>;
  patientId?: number | string | null;
} | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function clearPatientDraft(slug: string, patientId?: number | string | null): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(getPatientDraftKey(slug, patientId));
  localStorage.removeItem(getLegacyPatientDraftKey(slug));
  if (patientId == null) {
    localStorage.removeItem(getPatientDraftKey(slug, null));
  }
}
