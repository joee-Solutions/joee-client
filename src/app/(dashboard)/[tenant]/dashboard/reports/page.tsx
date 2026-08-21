"use client";

import { useEffect, useMemo, useState } from "react";
import { Download, RefreshCw } from "lucide-react";
import Cookies from "js-cookie";
import { toast } from "react-toastify";
import { Button } from "@/components/ui/button";
import { shouldSuppressUserFacingApiError } from "@/framework/api-errors";
import { processRequestOfflineAuth } from "@/framework/offline-https";
import { API_ENDPOINTS } from "@/framework/api-endpoints";
import { getRolesFromUser, isTenantAdmin } from "@/utils/permissions";
import { useRouter } from "next/navigation";

type ReportTabKey =
  | "patients"
  | "visits"
  | "prescriptions"
  | "diagnosis"
  | "allergies"
  | "users";

const EMPTY_CELL = "N/A";

type Meta = {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

const DEFAULT_META: Meta = { total: 0, page: 1, limit: 10, totalPages: 1 };

const TABS: { key: ReportTabKey; title: string; endpoint: string }[] = [
  { key: "patients", title: "Patients", endpoint: API_ENDPOINTS.REPORT_PATIENTS },
  { key: "visits", title: "Visits", endpoint: API_ENDPOINTS.REPORT_VISITS },
  { key: "prescriptions", title: "Prescriptions", endpoint: API_ENDPOINTS.REPORT_PRESCRIPTIONS },
  { key: "diagnosis", title: "Diagnosis", endpoint: API_ENDPOINTS.REPORT_DIAGNOSIS_ALLERGIES },
  { key: "allergies", title: "Allergies", endpoint: API_ENDPOINTS.REPORT_DIAGNOSIS_ALLERGIES },
  { key: "users", title: "Users", endpoint: API_ENDPOINTS.REPORT_USERS },
];

function nestedDatasetKeyForTab(tab: ReportTabKey): "diagnoses" | "allergies" | undefined {
  if (tab === "diagnosis") return "diagnoses";
  if (tab === "allergies") return "allergies";
  return undefined;
}

const PATIENT_HIDDEN_COLUMNS = new Set([
  "id",
  "_id",
  "deleted_at",
  "deletedAt",
  "version",
  "__v",
  "tenant",
  "tenant_id",
  "tenantId",
]);

/** Columns/keys that make Excel hard to read — omit or summarize in exports. */
const EXPORT_OMIT_KEYS = new Set([
  ...PATIENT_HIDDEN_COLUMNS,
  "image",
  "patient_image",
  "photo",
  "avatar",
  "profile_picture",
  "image_url",
  "patient_id",
  "user_id",
  "created_at",
  "updated_at",
  "createdAt",
  "updatedAt",
]);

const PATIENT_COMPLEX_FIELDS = new Set([
  "allergies",
  "diagnosis_history",
  "prescriptions",
  "visits",
  "vitals",
  "vital_signs",
  "immunizations",
  "immunization_history",
  "family_history",
  "surgery_history",
  "status",
]);

/** Preferred patient export columns (readable, left-to-right). */
const PATIENT_EXPORT_COLUMNS: { key: string; label: string }[] = [
  { key: "__sn", label: "S/N" },
  { key: "first_name", label: "First Name" },
  { key: "last_name", label: "Last Name" },
  { key: "sex", label: "Sex" },
  { key: "date_of_birth", label: "Date of Birth" },
  { key: "email", label: "Email" },
  { key: "phone", label: "Phone" },
  { key: "address", label: "Address" },
  { key: "city", label: "City" },
  { key: "state", label: "State" },
  { key: "marital_status", label: "Marital Status" },
  { key: "allergies_summary", label: "Allergies" },
  { key: "diagnosis_summary", label: "Diagnoses" },
  { key: "visits_summary", label: "Visits" },
  { key: "prescriptions_summary", label: "Prescriptions" },
];

function pickFirst(...values: unknown[]): string {
  for (const v of values) {
    if (v == null) continue;
    const s = String(v).trim();
    if (s) return s;
  }
  return "";
}

function summarizeListField(value: unknown, labelSingular: string): string {
  if (value == null || value === "") return EMPTY_CELL;
  if (Array.isArray(value)) {
    if (!value.length) return EMPTY_CELL;
    if (typeof value[0] !== "object") {
      return value.map((v) => String(v)).filter(Boolean).join(", ") || EMPTY_CELL;
    }
    // Prefer a short human label from common keys
    const labels = value
      .slice(0, 5)
      .map((item) => {
        if (!item || typeof item !== "object") return String(item ?? "");
        const o = item as Record<string, unknown>;
        return pickFirst(
          o.name,
          o.diagnosis,
          o.condition,
          o.allergy,
          o.medication,
          o.drug_name,
          o.title,
          o.type
        );
      })
      .filter(Boolean);
    const extra = value.length > 5 ? ` (+${value.length - 5} more)` : "";
    if (labels.length) return `${labels.join("; ")}${extra}`;
    return `${value.length} ${labelSingular}${value.length === 1 ? "" : "s"}`;
  }
  if (typeof value === "object") {
    const o = value as Record<string, unknown>;
    return pickFirst(o.name, o.status, o.label) || EMPTY_CELL;
  }
  return String(value);
}

function flattenPatientForExport(row: Record<string, any>, index: number): Record<string, string | number> {
  const contact = (row.contact_info ?? {}) as Record<string, unknown>;
  return {
    __sn: index + 1,
    first_name: pickFirst(row.first_name, row.firstname, row.firstName),
    last_name: pickFirst(row.last_name, row.lastname, row.lastName),
    sex: pickFirst(row.sex, row.gender),
    date_of_birth: formatCellValue(row.date_of_birth ?? row.dob ?? row.dateOfBirth),
    email: pickFirst(contact.email, row.email),
    phone: pickFirst(
      contact.phone_number_mobile,
      contact.phone_number_home,
      contact.phone_number,
      row.phone_number_mobile,
      row.phone
    ),
    address: pickFirst(contact.address, contact.current_address, row.address),
    city: pickFirst(contact.city, row.city),
    state: pickFirst(contact.state, contact.region, row.state),
    marital_status: pickFirst(row.marital_status, row.maritalStatus),
    allergies_summary: summarizeListField(row.allergies, "allergy"),
    diagnosis_summary: summarizeListField(
      row.diagnosis_history ?? row.diagnoses ?? row.diagnosis,
      "diagnosis"
    ),
    visits_summary: summarizeListField(row.visits, "visit"),
    prescriptions_summary: summarizeListField(row.prescriptions, "prescription"),
  };
}

function flattenGenericRowForExport(
  row: Record<string, any>,
  index: number
): Record<string, string | number> {
  const out: Record<string, string | number> = { "S/N": index + 1 };

  const patient = row.patient;
  if (patient && typeof patient === "object") {
    const p = patient as Record<string, unknown>;
    out["Patient"] = pickFirst(
      [p.first_name, p.last_name].filter(Boolean).join(" "),
      [p.firstname, p.lastname].filter(Boolean).join(" "),
      p.name,
      p.full_name
    ) || EMPTY_CELL;
  }

  const user = row.user ?? row.doctor;
  if (user && typeof user === "object") {
    const u = user as Record<string, unknown>;
    out["Doctor / User"] = pickFirst(
      [u.firstname, u.lastname].filter(Boolean).join(" "),
      [u.first_name, u.last_name].filter(Boolean).join(" "),
      u.name
    ) || EMPTY_CELL;
  }

  for (const [key, value] of Object.entries(row)) {
    if (EXPORT_OMIT_KEYS.has(key)) continue;
    if (key === "patient" || key === "user" || key === "doctor") continue;

    const label = humanize(key);
    if (value != null && typeof value === "object") {
      if (Array.isArray(value)) {
        out[label] = summarizeListField(value, "item");
      } else {
        // Skip deep nested objects that aren't patient/user (already handled)
        const summary = summarizeListField(value, "item");
        if (summary !== EMPTY_CELL) out[label] = summary;
      }
      continue;
    }
    out[label] = formatCellValue(value);
  }

  return out;
}

function flattenUsersSummaryForExport(row: Record<string, any>): Record<string, string | number> {
  return {
    "Total Users": row.totalUsers ?? EMPTY_CELL,
    "Male": row.maleCount ?? EMPTY_CELL,
    "Female": row.femaleCount ?? EMPTY_CELL,
    "Active": row.activeCount ?? EMPTY_CELL,
    "Inactive": row.inactiveCount ?? EMPTY_CELL,
    "Created This Month": row.usersCreatedThisMonth ?? EMPTY_CELL,
  };
}

function recordsToSheetMatrix(records: Record<string, string | number>[]): (string | number)[][] {
  if (!records.length) return [["Message"], ["No records available."]];
  // Stable column order from first row, then any extras from later rows
  const headers: string[] = [];
  const seen = new Set<string>();
  for (const rec of records) {
    for (const key of Object.keys(rec)) {
      if (!seen.has(key)) {
        seen.add(key);
        headers.push(key);
      }
    }
  }
  return [
    headers,
    ...records.map((rec) => headers.map((h) => (rec[h] == null || rec[h] === "" ? EMPTY_CELL : rec[h]))),
  ];
}

function autoColumnWidths(matrix: (string | number)[][]): { wch: number }[] {
  if (!matrix.length) return [];
  const colCount = matrix[0].length;
  const widths: number[] = Array.from({ length: colCount }, () => 10);
  for (const row of matrix.slice(0, 200)) {
    row.forEach((cell, i) => {
      const len = String(cell ?? "").length;
      widths[i] = Math.min(42, Math.max(widths[i], len + 2));
    });
  }
  return widths.map((wch) => ({ wch }));
}

function normalizeKeyForMatch(key: string): string {
  return key.toLowerCase().replace(/[\s_-]+/g, "");
}

function isComplexPatientsColumn(columnKey: string, value: unknown): boolean {
  const normalized = normalizeKeyForMatch(columnKey);
  const explicit = [...PATIENT_COMPLEX_FIELDS].some(
    (k) => normalizeKeyForMatch(k) === normalized
  );
  if (explicit) return true;

  // Cover API spelling variants / typos and display-label variants from backend.
  const fuzzyKeywords = [
    "emergencyinfo",
    "guardianinfo",
    "contactinfo",
    "socialhistory",
    "socailhistory",
    "reviewofsystem",
    "additionalreview",
    "medicalhistory",
    "medicalhistor",
    "familyhistory",
    "surgeries",
    "surgery",
    "diagnosishistory",
    "allergies",
    "diagnosis",
    "vitals",
    "immunizations",
    "status",
  ];
  if (fuzzyKeywords.some((kw) => normalized.includes(kw))) return true;

  // Last resort: objects or array-of-objects should render as complex details.
  if (Array.isArray(value)) {
    return value.some((v) => v && typeof v === "object");
  }
  return !!value && typeof value === "object";
}

function extractRowsAndMeta(
  payload: any,
  nestedKey?: "diagnoses" | "allergies"
): { rows: any[]; meta: Meta } {
  const d1 = payload?.data ?? payload;
  const d2 = d1?.data ?? d1;

  if (nestedKey) {
    const nestedRows =
      d2?.[nestedKey]?.data ??
      d2?.data?.[nestedKey]?.data ??
      d1?.data?.[nestedKey]?.data ??
      d1?.[nestedKey]?.data;
    const nestedMeta =
      d2?.[nestedKey]?.meta ??
      d2?.data?.[nestedKey]?.meta ??
      d1?.data?.[nestedKey]?.meta ??
      d1?.[nestedKey]?.meta;
    if (Array.isArray(nestedRows)) {
      return { rows: nestedRows, meta: { ...DEFAULT_META, ...(nestedMeta ?? {}) } };
    }
    return { rows: [], meta: DEFAULT_META };
  }

  if (Array.isArray(d2?.data)) {
    return { rows: d2.data, meta: { ...DEFAULT_META, ...(d2.meta ?? {}) } };
  }

  if (Array.isArray(d1?.data)) {
    return { rows: d1.data, meta: { ...DEFAULT_META, ...(d1.meta ?? {}) } };
  }

  if (Array.isArray(d2)) {
    return { rows: d2, meta: { ...DEFAULT_META, total: d2.length } };
  }

  return { rows: [], meta: DEFAULT_META };
}

function extractUsersSummary(payload: any): Record<string, unknown> | null {
  const candidates = [
    payload?.data,
    payload?.data?.data,
    payload?.data?.data?.data,
    payload,
  ].filter(Boolean);

  const hasMetrics = (obj: any) =>
    obj &&
    typeof obj === "object" &&
    !Array.isArray(obj) &&
    (
      obj.totalUsers != null ||
      obj.maleCount != null ||
      obj.femaleCount != null ||
      obj.activeCount != null ||
      obj.inactiveCount != null ||
      obj.usersCreatedThisMonth != null
    );

  for (const c of candidates) {
    if (hasMetrics(c)) return c as Record<string, unknown>;
  }
  return null;
}

function humanize(key: string): string {
  return key
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\b\w/g, (m) => m.toUpperCase());
}

function formatCellValue(value: unknown): string {
  if (value == null || value === "") return EMPTY_CELL;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value)) {
    const dt = new Date(value);
    if (!Number.isNaN(dt.getTime())) return dt.toLocaleDateString();
  }
  return String(value);
}

function isLikelyImageUrl(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const v = value.trim().toLowerCase();
  if (!v) return false;
  return (
    v.startsWith("http://") ||
    v.startsWith("https://") ||
    v.startsWith("data:image/") ||
    /\.(png|jpg|jpeg|gif|webp|svg)(\?|$)/.test(v)
  );
}

function summarizeComplexField(value: unknown): string {
  if (value == null || value === "") return EMPTY_CELL;
  if (Array.isArray(value)) {
    if (value.length === 0) return EMPTY_CELL;
    if (typeof value[0] === "object") return `${value.length} item(s)`;
    return value.map((v) => formatCellValue(v)).join(", ");
  }
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const meaningful = Object.values(obj).filter((v) => v != null && String(v).trim() !== "");
    if (meaningful.length === 0) return EMPTY_CELL;
    if (obj.status != null) return String(obj.status);
    return `${meaningful.length} field(s)`;
  }
  return formatCellValue(value);
}

function renderComplexFieldDetails(value: unknown): string {
  const formatNested = (v: unknown): string => {
    if (v == null || v === "") return EMPTY_CELL;
    if (Array.isArray(v)) {
      if (!v.length) return EMPTY_CELL;
      return v.map((item) => formatNested(item)).join(", ");
    }
    if (typeof v === "object") {
      const obj = v as Record<string, unknown>;
      const entries = Object.entries(obj).filter(([, val]) => val != null && String(val).trim() !== "");
      if (!entries.length) return EMPTY_CELL;
      return entries
        .map(([k, val]) => `${humanize(k)}: ${formatNested(val)}`)
        .join("; ");
    }
    return formatCellValue(v);
  };

  if (value == null || value === "") return "No data available.";
  if (Array.isArray(value)) {
    if (!value.length) return "No data available.";
    return value
      .map((item, index) => {
        if (item && typeof item === "object") {
          const entries = Object.entries(item as Record<string, unknown>)
            .filter(([, v]) => v != null && String(v).trim() !== "")
            .map(([k, v]) => `- ${humanize(k)}: ${formatNested(v)}`)
            .join("\n");
          return `Item ${index + 1}\n${entries || "- No populated fields"}`;
        }
        return `Item ${index + 1}\n- Value: ${formatNested(item)}`;
      })
      .join("\n\n");
  }
  if (value && typeof value === "object") {
    const lines = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v != null && String(v).trim() !== "")
      .map(([k, v]) => `- ${humanize(k)}: ${formatNested(v)}`);
    return lines.length ? lines.join("\n") : "No data available.";
  }
  return formatNested(value);
}

function isEmptyDisplayValue(value: string): boolean {
  return value.trim().toUpperCase() === EMPTY_CELL;
}

const REPORT_CELL_BTN_BASE =
  "inline-flex items-center justify-center whitespace-nowrap rounded-md border px-3 py-1.5 text-xs font-semibold leading-none shadow-sm transition focus:outline-none focus:ring-2 focus:ring-[#003465]/25";

const REPORT_CELL_BTN_EMPTY = `${REPORT_CELL_BTN_BASE} border-slate-300 bg-white text-slate-700 hover:border-[#003465] hover:bg-[#E8F2FB] hover:text-[#003465]`;

const REPORT_CELL_BTN_DETAIL = `${REPORT_CELL_BTN_BASE} border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100`;

const REPORT_CELL_BTN_IMAGE = `${REPORT_CELL_BTN_BASE} border-[#003465]/30 bg-[#E8F2FB] text-[#003465] hover:bg-[#d9edff]`;

function openDetailModal(
  setDetailModal: (v: { title: string; value: unknown } | null) => void,
  title: string,
  value: unknown
) {
  setDetailModal({ title, value });
}

export default function ReportsPage() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<ReportTabKey>("patients");
  const [rows, setRows] = useState<any[]>([]);
  const [meta, setMeta] = useState<Meta>(DEFAULT_META);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [detailModal, setDetailModal] = useState<{ title: string; value: unknown } | null>(null);

  useEffect(() => {
    const userJson = Cookies.get("user");
    let user: { roles?: string[]; role?: string } | null = null;
    try {
      user = userJson ? JSON.parse(userJson) : null;
    } catch {
      user = null;
    }
    const roles = getRolesFromUser(user);
    if (!isTenantAdmin(roles)) {
      toast.error("Access denied: Reports are available to Tenant Admin only.", {
        toastId: "reports-admin-only",
      });
      router.replace("/dashboard");
    }
  }, [router]);

  const activeTabConfig = useMemo(
    () => TABS.find((t) => t.key === activeTab) ?? TABS[0],
    [activeTab]
  );

  const columns = useMemo(() => {
    if (!rows.length) return [];
    const keys = Object.keys(rows[0]).filter((key) =>
      activeTab === "patients" ? !PATIENT_HIDDEN_COLUMNS.has(key) : true
    );
    if (activeTab === "patients") return ["__sn", ...keys];
    if (
      activeTab === "visits" ||
      activeTab === "prescriptions" ||
      activeTab === "diagnosis" ||
      activeTab === "allergies"
    ) {
      const filteredKeys = keys.filter((k) => k !== "patient_id");
      return ["__sn", ...filteredKeys];
    }
    return keys;
  }, [rows, activeTab]);

  const imageColumnKey = useMemo(() => {
    if (activeTab !== "patients" || !rows.length) return null;
    const candidates = ["image", "patient_image", "photo", "avatar", "profile_picture", "image_url"];
    for (const key of candidates) {
      if (rows.some((r) => isLikelyImageUrl(r?.[key]))) return key;
    }
    for (const key of Object.keys(rows[0] ?? {})) {
      if (rows.some((r) => isLikelyImageUrl(r?.[key]))) return key;
    }
    return null;
  }, [rows, activeTab]);

  const fetchReport = async (tab: ReportTabKey, page = 1) => {
    const cfg = TABS.find((t) => t.key === tab);
    if (!cfg) return;

    setLoading(true);
    try {
      const endpoint =
        tab === "users"
          ? cfg.endpoint
          : `${cfg.endpoint}?page=${page}&limit=${meta.limit || 10}`;
      const response = await processRequestOfflineAuth("get", endpoint);
      if (tab === "users") {
        const summary = extractUsersSummary(response);
        if (summary) {
          setRows([summary]);
          const total = Number(summary.totalUsers ?? 1);
          setMeta({ ...DEFAULT_META, total: Number.isFinite(total) ? total : 1 });
          return;
        }
      }
      const parsed = extractRowsAndMeta(response, nestedDatasetKeyForTab(tab));
      setRows(parsed.rows);
      setMeta(parsed.meta);
    } catch (error: any) {
      if (!shouldSuppressUserFacingApiError(error)) {
        toast.error(
          error?.response?.data?.message || `Failed to load ${cfg.title.toLowerCase()} report`,
          { toastId: `report-load-${tab}` }
        );
      } else {
        console.warn(`Reports (${tab}): backend unreachable, showing empty/cached data`);
      }
      setRows([]);
      setMeta(DEFAULT_META);
    } finally {
      setLoading(false);
    }
  };

  const onExportAllReports = async () => {
    try {
      setExporting(true);

      const XLSX = await import("xlsx");
      const pageLimit = 100;

      const sanitizeSheetName = (name: string): string => {
        const cleaned = name.replace(/[\\/*?:\[\]]/g, " ").trim() || "Sheet";
        return cleaned.slice(0, 31);
      };

      const toExportMatrix = (
        tab: ReportTabKey,
        exportRows: any[]
      ): (string | number)[][] => {
        if (!exportRows.length) {
          return [["Message"], ["No records available."]];
        }

        if (tab === "patients") {
          const records = exportRows.map((row, idx) =>
            flattenPatientForExport(row as Record<string, any>, idx)
          );
          return [
            PATIENT_EXPORT_COLUMNS.map((c) => c.label),
            ...records.map((rec) =>
              PATIENT_EXPORT_COLUMNS.map((c) => {
                const v = rec[c.key];
                return v == null || v === "" ? EMPTY_CELL : v;
              })
            ),
          ];
        }

        if (tab === "users") {
          return recordsToSheetMatrix(
            exportRows.map((row) => flattenUsersSummaryForExport(row as Record<string, any>))
          );
        }

        return recordsToSheetMatrix(
          exportRows.map((row, idx) =>
            flattenGenericRowForExport(row as Record<string, any>, idx)
          )
        );
      };

      /** Fetch every page for one report tab. */
      const fetchAllRowsForTab = async (tab: ReportTabKey): Promise<any[]> => {
        const cfg = TABS.find((t) => t.key === tab);
        if (!cfg) return [];

        if (tab === "users") {
          const response = await processRequestOfflineAuth("get", cfg.endpoint);
          const summary = extractUsersSummary(response);
          return summary ? [summary] : [];
        }

        const nestedKey = nestedDatasetKeyForTab(tab);
        const allRows: any[] = [];
        let page = 1;
        let totalPages = 1;

        do {
          const endpoint = `${cfg.endpoint}?page=${page}&limit=${pageLimit}`;
          const response = await processRequestOfflineAuth("get", endpoint);
          const parsed = extractRowsAndMeta(response, nestedKey);
          if (parsed.rows?.length) allRows.push(...parsed.rows);
          totalPages = Math.max(1, Number(parsed.meta?.totalPages) || 1);
          page += 1;
        } while (page <= totalPages);

        return allRows;
      };

      // diagnosis + allergies share one endpoint — fetch once and split.
      const diagnosisAllergiesCache = new Map<"diagnoses" | "allergies", any[]>();
      const fetchDiagnosisAllergiesOnce = async () => {
        if (diagnosisAllergiesCache.size > 0) return;
        const endpoint = API_ENDPOINTS.REPORT_DIAGNOSIS_ALLERGIES;
        const allDiagnosis: any[] = [];
        const allAllergies: any[] = [];
        let page = 1;
        let totalPages = 1;

        do {
          const response = await processRequestOfflineAuth(
            "get",
            `${endpoint}?page=${page}&limit=${pageLimit}`
          );
          const diagnosisParsed = extractRowsAndMeta(response, "diagnoses");
          const allergiesParsed = extractRowsAndMeta(response, "allergies");
          if (diagnosisParsed.rows?.length) allDiagnosis.push(...diagnosisParsed.rows);
          if (allergiesParsed.rows?.length) allAllergies.push(...allergiesParsed.rows);
          totalPages = Math.max(
            1,
            Number(diagnosisParsed.meta?.totalPages) || 1,
            Number(allergiesParsed.meta?.totalPages) || 1
          );
          page += 1;
        } while (page <= totalPages);

        diagnosisAllergiesCache.set("diagnoses", allDiagnosis);
        diagnosisAllergiesCache.set("allergies", allAllergies);
      };

      const workbook = XLSX.utils.book_new();
      let totalExported = 0;

      for (const tab of TABS) {
        let exportRows: any[] = [];

        if (tab.key === "diagnosis" || tab.key === "allergies") {
          await fetchDiagnosisAllergiesOnce();
          exportRows =
            diagnosisAllergiesCache.get(
              tab.key === "diagnosis" ? "diagnoses" : "allergies"
            ) ?? [];
        } else {
          exportRows = await fetchAllRowsForTab(tab.key);
        }

        const sheetRows = toExportMatrix(tab.key, exportRows);
        const worksheet = XLSX.utils.aoa_to_sheet(sheetRows);
        worksheet["!cols"] = autoColumnWidths(sheetRows);
        worksheet["!views"] = [{ state: "frozen", ySplit: 1, topLeftCell: "A2" }];
        XLSX.utils.book_append_sheet(
          workbook,
          worksheet,
          sanitizeSheetName(tab.title)
        );
        totalExported += exportRows.length;
      }

      if (totalExported === 0) {
        toast.error("No report data available to export.", {
          toastId: "report-export-empty",
        });
        return;
      }

      XLSX.writeFile(
        workbook,
        `all-reports-${new Date().toISOString().slice(0, 10)}.xlsx`
      );

      toast.success("All reports exported to Excel", {
        toastId: "report-export-success",
      });
    } catch (error: any) {
      toast.error(error?.message || "Failed to export report", {
        toastId: "report-export-error",
      });
    } finally {
      setExporting(false);
    }
  };

  useEffect(() => {
    fetchReport(activeTab, 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, refreshKey]);

  return (
    <section className="p-6 md:p-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#003465]">Reports Analysis</h1>
          <p className="text-sm text-gray-600">
            View patient analytics datasets and export patient reports.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            className="border-[#003465] text-[#003465]"
            onClick={() => setRefreshKey((k) => k + 1)}
            disabled={loading}
          >
            <RefreshCw className="mr-2 h-4 w-4" />
            Refresh
          </Button>
          <Button
            type="button"
            className="bg-[#003465] hover:bg-[#003465]/90"
            onClick={onExportAllReports}
            disabled={loading || exporting}
          >
            <Download className="mr-2 h-4 w-4 text-white" />
            <span className="text-white">
              {exporting ? "Exporting..." : "Export All Reports"}
            </span>
          </Button>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        {TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveTab(tab.key)}
            className={`rounded-full border px-4 py-2 text-sm transition ${
              activeTab === tab.key
                ? "border-[#003465] bg-[#003465] text-white"
                : "border-gray-300 bg-white text-gray-700 hover:border-[#003465] hover:text-[#003465]"
            }`}
          >
            {tab.title}
          </button>
        ))}
      </div>

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-lg border bg-white p-4">
          <p className="text-xs uppercase text-gray-500">Dataset</p>
          <p className="text-sm font-semibold text-gray-900">{activeTabConfig.title}</p>
        </div>
        <div className="rounded-lg border bg-white p-4">
          <p className="text-xs uppercase text-gray-500">Total Records</p>
          <p className="text-lg font-semibold text-gray-900">{meta.total}</p>
        </div>
        <div className="rounded-lg border bg-white p-4">
          <p className="text-xs uppercase text-gray-500">Page</p>
          <p className="text-sm font-semibold text-gray-900">
            {meta.page} / {Math.max(1, meta.totalPages)}
          </p>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="min-w-full border-separate border-spacing-0">
            <thead>
              <tr className="bg-gradient-to-r from-[#f5f8fc] to-[#eef5fb]">
                {columns.length ? (
                  columns.map((c) => (
                    <th
                      key={c}
                      className="whitespace-nowrap border-b border-slate-200 px-4 py-3.5 text-left text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-600 first:pl-5 last:pr-5"
                    >
                      {c === "__sn" ? "S/N" : humanize(c)}
                    </th>
                  ))
                ) : (
                  <th className="border-b border-slate-200 px-4 py-3.5 text-left text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-600">
                    Data
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td className="px-4 py-12 text-center text-sm text-gray-500" colSpan={Math.max(columns.length, 1)}>
                    <div className="mx-auto flex max-w-md flex-col items-center gap-2">
                      <div className="h-9 w-9 animate-pulse rounded-full bg-[#D9EDFF]" />
                      <p className="font-medium text-slate-600">Loading report data...</p>
                    </div>
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td className="px-4 py-12 text-center text-sm text-gray-500" colSpan={Math.max(columns.length, 1)}>
                    <div className="mx-auto max-w-md">
                      <p className="font-medium text-slate-700">No records available.</p>
                      <p className="mt-1 text-xs text-slate-500">
                        Try another report tab or refresh to load the latest data.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                rows.map((row, idx) => (
                  <tr
                    key={idx}
                    className={`transition-colors hover:bg-[#f8fbff] ${
                      idx % 2 === 0 ? "bg-white" : "bg-slate-50/55"
                    }`}
                  >
                    {columns.map((col) => (
                      <td
                        key={`${idx}-${col}`}
                        className="border-b border-slate-100 px-4 py-3.5 align-top text-sm first:pl-5 last:pr-5"
                      >
                        {col === "__sn" ? (
                          <span className="inline-flex min-w-[2rem] items-center justify-center rounded-full bg-[#E8F2FB] px-2.5 py-1 text-xs font-semibold text-[#003465]">
                            {meta.page > 1 ? (meta.page - 1) * meta.limit + idx + 1 : idx + 1}
                          </span>
                        ) : activeTab === "patients" && imageColumnKey && col === imageColumnKey && isLikelyImageUrl(row[col]) ? (
                          <button
                            type="button"
                            className={REPORT_CELL_BTN_IMAGE}
                            onClick={() => setImagePreview(String(row[col]))}
                          >
                            View Image
                          </button>
                        ) : activeTab === "patients" && isComplexPatientsColumn(col, row[col]) ? (
                          (() => {
                            const summary = summarizeComplexField(row[col]);
                            const isEmpty = isEmptyDisplayValue(summary);
                            return (
                              <button
                                type="button"
                                className={isEmpty ? REPORT_CELL_BTN_EMPTY : REPORT_CELL_BTN_DETAIL}
                                onClick={() =>
                                  openDetailModal(
                                    setDetailModal,
                                    humanize(col),
                                    isEmpty ? null : row[col]
                                  )
                                }
                              >
                                {summary}
                              </button>
                            );
                          })()
                        ) : (() => {
                          const formatted = formatCellValue(row[col]);
                          if (isEmptyDisplayValue(formatted)) {
                            return (
                              <button
                                type="button"
                                className={REPORT_CELL_BTN_EMPTY}
                                onClick={() =>
                                  openDetailModal(setDetailModal, humanize(col), null)
                                }
                              >
                                {EMPTY_CELL}
                              </button>
                            );
                          }
                          return (
                            <span className="block max-w-[260px] whitespace-normal break-words leading-6 text-gray-800">
                              {formatted}
                            </span>
                          );
                        })()}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between">
        <p className="text-xs text-gray-500">
          Showing page {meta.page} of {Math.max(1, meta.totalPages)}
        </p>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={loading || meta.page <= 1}
            onClick={() => fetchReport(activeTab, Math.max(1, meta.page - 1))}
          >
            Previous
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={loading || meta.page >= Math.max(1, meta.totalPages)}
            onClick={() => fetchReport(activeTab, Math.min(meta.totalPages, meta.page + 1))}
          >
            Next
          </Button>
        </div>
      </div>

      {imagePreview && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-4"
          onClick={() => setImagePreview(null)}
        >
          <div
            className="max-h-[90vh] max-w-[90vw] overflow-hidden rounded-lg bg-white p-3"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={imagePreview}
              alt="Patient"
              className="max-h-[80vh] max-w-[80vw] object-contain"
            />
            <div className="mt-3 flex justify-end">
              <Button type="button" variant="outline" onClick={() => setImagePreview(null)}>
                Close
              </Button>
            </div>
          </div>
        </div>
      )}
      {detailModal && (
        <div
          className="fixed inset-0 z-[121] flex items-center justify-center bg-black/70 p-4"
          onClick={() => setDetailModal(null)}
        >
          <div
            className="max-h-[90vh] w-full max-w-2xl overflow-hidden rounded-lg bg-white p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="mb-3 text-lg font-semibold text-[#003465]">{detailModal.title}</h3>
            <div className="max-h-[70vh] overflow-y-auto rounded border bg-gray-50 p-3">
              <pre className="whitespace-pre-wrap break-words text-sm text-gray-800">
                {renderComplexFieldDetails(detailModal.value)}
              </pre>
            </div>
            <div className="mt-4 flex justify-end">
              <Button type="button" variant="outline" onClick={() => setDetailModal(null)}>
                Close
              </Button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

