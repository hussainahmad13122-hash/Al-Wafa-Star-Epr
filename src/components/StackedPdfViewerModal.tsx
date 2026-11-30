import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Printer,
  X,
  ChevronUp,
  ChevronDown,
  Download,
  Calendar,
  Search,
  Lock,
  Unlock,
  Check,
  Plus,
  Minus,
  Play,
  Pause,
  Trash2,
} from "lucide-react";
import { ReportItem } from "../types";
import {
  generateBrowserPrintReportHTML,
  generateBulkBrowserPrintReportsHTML,
  generateEngineeringHTML,
  generateReportHTML,
  getReportPdfFilename,
  printHTMLContent,
} from "./ClientDirectory";
import { exportSelectedReportsBatch } from "../utils/batchPdfExporter";
import { extractCleanSerial } from "../utils/serialManager";

interface StackedPdfViewerModalProps {
  title: string;
  reports: ReportItem[];
  language: "en" | "ar" | "bn";
  onClose: () => void;
  onSaveReport?: (updatedReport: ReportItem) => void;
  canEdit?: boolean;
}

const getFacilityDisplayName = (report: any): string => {
  const raw = report?.facilityName ?? report?.clientName;
  if (!raw) return "Service Report";
  if (typeof raw === "object") {
    return raw.name || raw.facilityName || raw.label || "Service Report";
  }
  return String(raw);
};

const getReportSerial = (report: any, fallbackIndex: number): string => {
  return extractCleanSerial(report, String(fallbackIndex + 1).padStart(4, "0"));
};

const getReportMonthAndYear = (dateStr?: string) => {
  if (!dateStr) return { month: -1, year: -1 };
  try {
    const trimmed = dateStr.trim();
    const match = trimmed.match(/^(\d{4})-(\d{2})-\d{2}/);
    if (match) {
      return {
        year: parseInt(match[1], 10),
        month: parseInt(match[2], 10),
      };
    }
    const parsedDate = new Date(trimmed);
    if (!isNaN(parsedDate.getTime())) {
      return {
        year: parsedDate.getFullYear(),
        month: parsedDate.getMonth() + 1,
      };
    }
  } catch (e) {}
  return { month: -1, year: -1 };
};

const parseTimeToMinutes = (timeStr: string): number => {
  if (!timeStr) return 0;
  const cleanStr = timeStr.trim().toUpperCase();
  const match = cleanStr.match(/^(\d+):(\d+)\s*(AM|PM)?/);
  if (!match) return 0;
  let hours = parseInt(match[1], 10);
  const minutes = parseInt(match[2], 10);
  const ampm = match[3];
  if (ampm === "PM" && hours < 12) {
    hours += 12;
  } else if (ampm === "AM" && hours === 12) {
    hours = 0;
  }
  return hours * 60 + minutes;
};

const getSortDateNumber = (dateStr?: string): number => {
  if (!dateStr) return 0;
  const trimmed = String(dateStr).trim();
  const ymd = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymd) {
    return parseInt(`${ymd[1]}${ymd[2]}${ymd[3]}`, 10) || 0;
  }
  const parsed = Date.parse(trimmed);
  if (!isNaN(parsed)) {
    const d = new Date(parsed);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return parseInt(`${y}${m}${day}`, 10) || 0;
  }
  return 0;
};

const STACKED_MONTH_OPTIONS = {
  en: [
    { value: "All", label: "All Months" },
    { value: "1", label: "January" },
    { value: "2", label: "February" },
    { value: "3", label: "March" },
    { value: "4", label: "April" },
    { value: "5", label: "May" },
    { value: "6", label: "June" },
    { value: "7", label: "July" },
    { value: "8", label: "August" },
    { value: "9", label: "September" },
    { value: "10", label: "October" },
    { value: "11", label: "November" },
    { value: "12", label: "December" },
  ],
  bn: [
    { value: "All", label: "সব মাস" },
    { value: "1", label: "জানুয়ারি" },
    { value: "2", label: "ফেব্রুয়ারি" },
    { value: "3", label: "মার্চ" },
    { value: "4", label: "এপ্রিল" },
    { value: "5", label: "মে" },
    { value: "6", label: "জুন" },
    { value: "7", label: "জুলাই" },
    { value: "8", label: "আগস্ট" },
    { value: "9", label: "সেপ্টেম্বর" },
    { value: "10", label: "অক্টোবর" },
    { value: "11", label: "নভেম্বর" },
    { value: "12", label: "ডিসেম্বর" },
  ],
  ar: [
    { value: "All", label: "جميع الأشهر" },
    { value: "1", label: "يناير" },
    { value: "2", label: "فبراير" },
    { value: "3", label: "مارس" },
    { value: "4", label: "أبريل" },
    { value: "5", label: "مايو" },
    { value: "6", label: "يونيو" },
    { value: "7", label: "يوليو" },
    { value: "8", label: "أغسطس" },
    { value: "9", label: "سبتمبر" },
    { value: "10", label: "أكتوبر" },
    { value: "11", label: "نوفمبر" },
    { value: "12", label: "ديسمبر" },
  ],
};

const STANDARD_EMIRATES = [
  "Ajman",
  "Dubai",
  "Sharjah",
  "Umm Al Quwain",
  "Ras Al Khaimah",
  "Fujairah",
  "Abu Dhabi",
];

const AUTO_SCROLL_SPEEDS = [
  { label: "0.5x", pxPerSec: 40 },
  { label: "1x", pxPerSec: 85 },
  { label: "1.5x", pxPerSec: 140 },
  { label: "2x", pxPerSec: 210 },
  { label: "3x", pxPerSec: 320 },
  { label: "4x", pxPerSec: 460 },
  { label: "5x", pxPerSec: 650 },
];

interface InfestationEditRow {
  pestName: string;
  level: string;
  location: string;
}

const parseInfestationRows = (infestation?: Record<string, string>): InfestationEditRow[] => {
  if (!infestation || typeof infestation !== "object") return [];
  return Object.entries(infestation).map(([key, level]) => {
    const match = key.match(/^([^(]+)(?:\s*\(([^)]+)\))?/);
    return {
      pestName: match ? match[1].trim() : key,
      level: String(level || "None").trim(),
      location: match && match[2] ? match[2].trim() : "",
    };
  });
};

interface LazyReportCardProps {
  report: ReportItem;
  reportKey: string;
  index: number;
  total: number;
  language: "en" | "ar" | "bn";
  scrollRootRef: React.RefObject<HTMLDivElement | null>;
  forceRender: boolean;
  canEdit: boolean;
  isUnlocked: boolean;
  onSetUnlocked: (key: string, unlocked: boolean) => void;
  onSaveReport?: (updatedReport: ReportItem) => void;
  onRegisterNode: (index: number, el: HTMLDivElement | null) => void;
  onPrintSingle: (report: ReportItem) => void;
}

const LazyReportSheetCard: React.FC<LazyReportCardProps> = React.memo(
  ({
    report,
    reportKey,
    index,
    total,
    language,
    scrollRootRef,
    forceRender,
    canEdit,
    isUnlocked,
    onSetUnlocked,
    onSaveReport,
    onRegisterNode,
    onPrintSingle,
  }) => {
    const cardRef = useRef<HTMLDivElement | null>(null);
    const sheetRef = useRef<HTMLDivElement | null>(null);
    const measuredHeightRef = useRef<number>(1120);
    const [isNearViewport, setIsNearViewport] = useState(
      total <= 12 || index < 4 || forceRender || isUnlocked,
    );

    const [draft, setDraft] = useState<ReportItem>(report);
    const [areasText, setAreasText] = useState("");
    const [recsText, setRecsText] = useState("");
    const [infestationRows, setInfestationRows] = useState<InfestationEditRow[]>([]);
    const [chemRows, setChemRows] = useState<ReportItem["chemicals"]>([]);
    const [saveToast, setSaveToast] = useState(false);

    useEffect(() => {
      if (isUnlocked) {
        const cloned: ReportItem = JSON.parse(JSON.stringify(report));
        setDraft(cloned);
        setAreasText(Array.isArray(cloned.areas) ? cloned.areas.join("\n") : "");
        setRecsText(
          Array.isArray(cloned.recommendations) ? cloned.recommendations.join("\n") : "",
        );
        setInfestationRows(parseInfestationRows(cloned.infestation));
        setChemRows(Array.isArray(cloned.chemicals) ? cloned.chemicals : []);
      } else {
        setDraft(report);
      }
    }, [isUnlocked, report]);

    useEffect(() => {
      if ((forceRender || isUnlocked) && !isNearViewport) {
        setIsNearViewport(true);
      }
    }, [forceRender, isUnlocked, isNearViewport]);

    useEffect(() => {
      if (isNearViewport && sheetRef.current) {
        const h = sheetRef.current.offsetHeight;
        if (h > 200) {
          measuredHeightRef.current = h;
        }
      }
    }, [isNearViewport, isUnlocked, report]);

    useEffect(() => {
      if (total <= 12 || isUnlocked) {
        setIsNearViewport(true);
        return;
      }
      const el = cardRef.current;
      const root = scrollRootRef.current;
      if (!el) return;

      const observer = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          if (entry) {
            if (!entry.isIntersecting && sheetRef.current) {
              const h = sheetRef.current.offsetHeight;
              if (h > 200) {
                measuredHeightRef.current = h;
              }
            }
            setIsNearViewport(entry.isIntersecting);
          }
        },
        {
          root: root || null,
          rootMargin: "2600px 0px",
          threshold: 0,
        },
      );

      observer.observe(el);
      return () => observer.disconnect();
    }, [total, scrollRootRef, isUnlocked]);

    const activeReport = isUnlocked ? draft : report;
    const facilityName = getFacilityDisplayName(activeReport);
    const slNo = getReportSerial(activeReport, index);
    const opDate = activeReport.dateOfOperation || (activeReport as any).date || "";
    const isEng = !!(activeReport as any).rawEngineeringData;

    const isFree =
      !activeReport.billing?.amount ||
      activeReport.billing?.amount === 0 ||
      String(activeReport.billing?.amount).toLowerCase().trim() === "no charge" ||
      String(activeReport.billing?.amount).trim() === "" ||
      String(activeReport.billing?.amount).trim() === "No";

    const serviceChecklists = [
      "Basic",
      "Follow Up",
      "Call Back",
      "One Time",
      "Replenishing",
      "Free",
      "Sample",
    ];
    const treatmentScopes = ["GPC", "FICP", "RCP", "TCP", "BCP", "SCP"];
    const appMethods = [
      "Spraying",
      "Trapping",
      "Dusting",
      "Baiting",
      "Repellents",
      "IGR's",
      "ULV",
      "Fogging",
    ];
    const treatMethods = [
      "Space Treatment",
      "Spot Treatment",
      "Cracks/Crevices",
      "Band Treatment",
    ];
    const efficacyRatings = ["Residual Treatment", "Knockdown Treatment"];

    const handleToggleServiceChecklist = (item: string) => {
      setDraft((prev) => {
        const lower = item.toLowerCase();
        const inCat = (prev.categories || []).some(
          (c) => typeof c === "string" && c.toLowerCase() === lower,
        );
        const inMeth = (prev.methods || []).some(
          (m) => typeof m === "string" && m.toLowerCase() === lower,
        );
        const currentlyChecked = inCat || inMeth;
        if (currentlyChecked) {
          return {
            ...prev,
            categories: (prev.categories || []).filter(
              (c) => typeof c !== "string" || c.toLowerCase() !== lower,
            ),
            methods: (prev.methods || []).filter(
              (m) => typeof m !== "string" || m.toLowerCase() !== lower,
            ),
          };
        }
        return {
          ...prev,
          categories: [...(prev.categories || []), item],
        };
      });
    };

    const handleToggleTreatmentScope = (item: string) => {
      setDraft((prev) => {
        const lower = item.toLowerCase();
        const matchesScope = (c: any) => {
          if (!c || typeof c !== "string") return false;
          const lc = c.toLowerCase();
          return lc === lower || lc === `${lower} treatment` || lc.startsWith(lower + " ");
        };
        const currentlyChecked = (prev.categories || []).some(matchesScope);
        if (currentlyChecked) {
          return {
            ...prev,
            categories: (prev.categories || []).filter((c) => !matchesScope(c)),
          };
        }
        return {
          ...prev,
          categories: [...(prev.categories || []), item],
        };
      });
    };

    const handleToggleMethodItem = (item: string) => {
      setDraft((prev) => {
        const lower = item.toLowerCase();
        const exists = (prev.methods || []).some(
          (m) => typeof m === "string" && m.toLowerCase() === lower,
        );
        if (exists) {
          return {
            ...prev,
            methods: (prev.methods || []).filter(
              (m) => typeof m !== "string" || m.toLowerCase() !== lower,
            ),
          };
        }
        return {
          ...prev,
          methods: [...(prev.methods || []), item],
        };
      });
    };

    const handleSaveEdits = () => {
      if (!onSaveReport) {
        onSetUnlocked(reportKey, false);
        return;
      }

      const parsedAreas = areasText
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);

      const parsedRecs = recsText
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);

      const nextInfestation: Record<string, string> = {};
      infestationRows.forEach((row) => {
        const cleanPest = row.pestName.trim();
        if (!cleanPest) return;
        const cleanLoc = row.location.trim();
        const key =
          cleanLoc && cleanLoc.toUpperCase() !== "N/A"
            ? `${cleanPest} (${cleanLoc})`
            : cleanPest;
        nextInfestation[key] = row.level || "None";
      });

      const nextChemicals = chemRows.filter(
        (c) => (c.name || "").trim() || (c.dilution || "").trim() || (c.used || "").trim(),
      );

      let updatedReport: ReportItem = {
        ...draft,
        areas: parsedAreas,
        recommendations: parsedRecs,
        infestation: nextInfestation,
        chemicals: nextChemicals,
        updatedAt: Date.now(),
      };

      if (isEng && (draft as any).rawEngineeringData) {
        const rawEng = (draft as any).rawEngineeringData;
        updatedReport = {
          ...updatedReport,
          rawEngineeringData: {
            ...rawEng,
            clientName: updatedReport.facilityName,
            emirate: updatedReport.emirate,
            date: updatedReport.dateOfOperation,
            reportNo: updatedReport.ticketNo || updatedReport.slNo || rawEng.reportNo,
            engineerName: updatedReport.contactPerson || rawEng.engineerName,
          },
        } as any;
      }

      onSaveReport(updatedReport);
      onSetUnlocked(reportKey, false);
      setSaveToast(true);
      window.setTimeout(() => setSaveToast(false), 2200);
    };

    const handleCancelEdits = () => {
      setDraft(report);
      onSetUnlocked(reportKey, false);
    };

    return (
      <div
        ref={(node) => {
          cardRef.current = node;
          onRegisterNode(index, node);
        }}
        data-stacked-index={index}
        className="w-full"
        style={{ contain: "layout style" }}
      >
        {/* Clean Report Header Strip with Lock/Unlock toggle after Facility & Emirate */}
        <div
          className={`mb-3 flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl text-white border shadow-sm transition-colors ${
            isUnlocked
              ? "bg-slate-900 border-amber-400 ring-2 ring-amber-400/30"
              : "bg-slate-900 border-slate-700"
          }`}
        >
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            <span className="px-2 py-0.5 rounded-md bg-emerald-500 text-slate-950 font-mono font-black text-[11px] shrink-0">
              #{index + 1} / {total}
            </span>
            <span className="font-black text-xs uppercase tracking-wide text-white truncate max-w-[200px] sm:max-w-[300px]">
              {facilityName}
            </span>
            {activeReport.emirate && (
              <span className="inline-block px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-[10px] font-mono font-bold text-slate-300 shrink-0">
                {activeReport.emirate}
              </span>
            )}

            {/* Lock / Unlock PDF Edit Button directly after Emirate */}
            {canEdit && onSaveReport && (
              <button
                type="button"
                onClick={() => {
                  if (isUnlocked) {
                    handleCancelEdits();
                  } else {
                    onSetUnlocked(reportKey, true);
                  }
                }}
                className={`inline-flex items-center justify-center gap-1 px-2 py-1 rounded-lg text-[10px] font-black transition cursor-pointer shrink-0 border ${
                  isUnlocked
                    ? "bg-amber-400 hover:bg-amber-300 text-slate-950 border-amber-300 shadow"
                    : "bg-slate-800 hover:bg-amber-500/20 text-amber-300 hover:text-amber-200 border-slate-600 hover:border-amber-400/70"
                }`}
                title={
                  isUnlocked
                    ? language === "bn"
                      ? "এডিট বাতিল করে লক করুন"
                      : "Cancel & Lock PDF"
                    : language === "bn"
                      ? "এই PDF এডিট করতে আনলক করুন"
                      : "Unlock to edit this PDF"
                }
              >
                {isUnlocked ? (
                  <>
                    <Unlock className="w-3.5 h-3.5" />
                    <span>{language === "bn" ? "আনলক" : "Unlocked"}</span>
                  </>
                ) : (
                  <Lock className="w-3.5 h-3.5" />
                )}
              </button>
            )}

            {saveToast && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-[10px] font-bold">
                <Check className="w-3 h-3" />
                {language === "bn" ? "সেভ হয়েছে" : "Saved"}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {isUnlocked && (
              <>
                <button
                  type="button"
                  onClick={handleSaveEdits}
                  className="px-2.5 py-1 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-lg text-[10px] font-black transition flex items-center gap-1 cursor-pointer shadow"
                >
                  <Check className="w-3 h-3" />
                  <span>{language === "bn" ? "সেভ করুন" : "Save"}</span>
                </button>
                <button
                  type="button"
                  onClick={handleCancelEdits}
                  className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-[10px] font-bold transition flex items-center gap-1 cursor-pointer border border-slate-600"
                >
                  <X className="w-3 h-3" />
                  <span>{language === "bn" ? "বাতিল" : "Cancel"}</span>
                </button>
              </>
            )}
            <span className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-[10px] font-mono font-bold text-rose-300">
              SL: {slNo}
            </span>
            {opDate && (
              <span className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-[10px] font-mono font-bold text-slate-300">
                {opDate}
              </span>
            )}
            <button
              type="button"
              onClick={() => onPrintSingle(activeReport)}
              className="px-2.5 py-1 bg-slate-800 hover:bg-emerald-500 hover:text-slate-950 text-slate-100 rounded-lg text-[10px] font-black transition flex items-center gap-1 cursor-pointer border border-slate-600"
              title={
                language === "bn"
                  ? "এই রিপোর্টটি আলাদা প্রিন্ট / PDF করুন"
                  : "Print / Save this single PDF"
              }
            >
              <Printer className="w-3 h-3" />
              <span>{language === "bn" ? "প্রিন্ট" : "Print"}</span>
            </button>
          </div>
        </div>

        {/* Physical Paper Sheet matching Dashboard Compliance Gateway */}
        {isNearViewport || forceRender || isUnlocked ? (
          isEng ? (
            <div
              ref={sheetRef}
              className={`bg-white border-2 rounded-xl p-5 shadow-md space-y-4 text-slate-900 ${
                isUnlocked ? "border-amber-500 ring-2 ring-amber-400/30" : "border-slate-800"
              }`}
              style={{ contain: "layout style paint" }}
            >
              {isUnlocked && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 text-[11px] font-bold">
                  <span>
                    🔓{" "}
                    {language === "bn"
                      ? "এডিট মোড চালু — পরিবর্তন করে Save বাটনে চাপ দিন"
                      : "Edit Mode Unlocked — modify fields below and click Save"}
                  </span>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300 pb-3">
                <div className="flex-1 min-w-[200px]">
                  <div className="text-xs font-black text-red-600 uppercase tracking-wider">
                    AL WAFA STAR — ENGINEERING SURVEY REPORT
                  </div>
                  {isUnlocked ? (
                    <input
                      type="text"
                      value={draft.facilityName || ""}
                      onChange={(e) =>
                        setDraft((p) => ({ ...p, facilityName: e.target.value }))
                      }
                      className="mt-1 w-full px-2 py-1 border border-amber-400 rounded bg-amber-50/40 text-sm font-black text-slate-950 uppercase outline-none focus:ring-1 focus:ring-amber-500"
                    />
                  ) : (
                    <div className="text-sm font-black text-slate-950 uppercase mt-0.5">
                      {facilityName}
                    </div>
                  )}
                </div>
                <div className="text-right font-mono text-[11px] font-bold text-slate-700 space-y-1">
                  {isUnlocked ? (
                    <>
                      <div className="flex items-center justify-end gap-1">
                        <span>Report No:</span>
                        <input
                          type="text"
                          value={draft.slNo ?? slNo}
                          onChange={(e) =>
                            setDraft((p) => ({
                              ...p,
                              slNo: e.target.value,
                              ticketNo: e.target.value,
                            }))
                          }
                          className="w-24 px-1.5 py-0.5 border border-amber-400 rounded bg-amber-50/40 text-right font-mono text-[11px]"
                        />
                      </div>
                      <div className="flex items-center justify-end gap-1">
                        <span>Date:</span>
                        <input
                          type="date"
                          value={opDate}
                          onChange={(e) =>
                            setDraft((p) => ({
                              ...p,
                              dateOfOperation: e.target.value,
                            }))
                          }
                          className="px-1.5 py-0.5 border border-amber-400 rounded bg-amber-50/40 font-mono text-[11px]"
                        />
                      </div>
                    </>
                  ) : (
                    <>
                      <div>Report No: {slNo}</div>
                      <div>Date: {opDate || "N/A"}</div>
                    </>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                  <div className="font-bold text-slate-500 uppercase text-[10px]">
                    Emirate / Region
                  </div>
                  {isUnlocked ? (
                    <select
                      value={draft.emirate || "Dubai"}
                      onChange={(e) =>
                        setDraft((p) => ({ ...p, emirate: e.target.value }))
                      }
                      className="mt-1 w-full px-2 py-1 border border-amber-400 rounded bg-white font-black text-slate-900 text-xs outline-none"
                    >
                      {STANDARD_EMIRATES.map((em) => (
                        <option key={em} value={em}>
                          {em}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="font-black text-slate-900 mt-0.5">
                      {activeReport.emirate || "Dubai"}
                    </div>
                  )}
                </div>
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                  <div className="font-bold text-slate-500 uppercase text-[10px]">
                    Engineer
                  </div>
                  {isUnlocked ? (
                    <input
                      type="text"
                      value={
                        draft.contactPerson ||
                        (draft as any).rawEngineeringData?.engineerName ||
                        ""
                      }
                      onChange={(e) =>
                        setDraft((p) => ({ ...p, contactPerson: e.target.value }))
                      }
                      className="mt-1 w-full px-2 py-1 border border-amber-400 rounded bg-white font-black text-slate-900 text-xs outline-none"
                    />
                  ) : (
                    <div className="font-black text-slate-900 mt-0.5">
                      {(activeReport as any).rawEngineeringData?.engineerName ||
                        activeReport.contactPerson ||
                        "AL WAFA Engineer"}
                    </div>
                  )}
                </div>
              </div>
              {isUnlocked ? (
                <div className="space-y-1">
                  <div className="text-[10px] font-bold uppercase text-slate-500">
                    Inspection Notes
                  </div>
                  <textarea
                    rows={3}
                    value={(draft as any).rawEngineeringData?.inspectionNotes || ""}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        rawEngineeringData: {
                          ...(p as any).rawEngineeringData,
                          inspectionNotes: e.target.value,
                        },
                      }))
                    }
                    className="w-full p-2.5 bg-[#FFFDF3] border border-amber-400 rounded-lg text-xs text-slate-800 outline-none"
                  />
                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={handleCancelEdits}
                      className="px-3 py-1.5 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-bold cursor-pointer"
                    >
                      {language === "bn" ? "বাতিল" : "Cancel"}
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveEdits}
                      className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black cursor-pointer flex items-center gap-1"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>{language === "bn" ? "সেভ করুন" : "Save Changes"}</span>
                    </button>
                  </div>
                </div>
              ) : (
                (activeReport as any).rawEngineeringData?.inspectionNotes && (
                  <div className="p-3 bg-[#FFFDF3] border border-slate-300 rounded-lg text-xs text-slate-800 leading-relaxed">
                    {(activeReport as any).rawEngineeringData.inspectionNotes}
                  </div>
                )
              )}
            </div>
          ) : (
            <div
              ref={sheetRef}
              className={`print-sheet-paper bg-[#FFFDF3] border-2 rounded-xl p-4 sm:p-6 shadow-md space-y-4 text-slate-950 relative overflow-hidden ${
                isUnlocked ? "border-amber-500 ring-2 ring-amber-400/35" : "border-slate-800"
              }`}
              style={{ contain: "layout style paint" }}
            >
              {/* Subtle Paper Watermark */}
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-[0.045] select-none z-0">
                <svg
                  viewBox="0 0 100 100"
                  className="w-[120mm] h-[120mm] object-contain"
                >
                  <polygon
                    points="50,5 64,36 98,36 71,57 81,91 50,70 19,91 29,57 2,36 36,36"
                    fill="#ED1C24"
                  />
                </svg>
              </div>

              {isUnlocked && (
                <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-amber-50 border border-amber-400 text-amber-950 text-[11px] font-bold">
                  <span className="flex items-center gap-1.5">
                    <Unlock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                    <span>
                      {language === "bn"
                        ? "PDF আনলক করা হয়েছে — নিচের যেকোনো তথ্য পরিবর্তন করে 'সেভ করুন' বাটনে চাপ দিন।"
                        : "PDF Unlocked for Editing — update any fields below and click Save."}
                    </span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleCancelEdits}
                      className="px-2.5 py-1 rounded-md bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-[10px] font-bold cursor-pointer"
                    >
                      {language === "bn" ? "বাতিল" : "Cancel"}
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveEdits}
                      className="px-3 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-black cursor-pointer flex items-center gap-1"
                    >
                      <Check className="w-3 h-3" />
                      <span>{language === "bn" ? "সেভ করুন" : "Save"}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* ================= PAPER HEADER BLOCK ================= */}
              <div className="border border-slate-800 p-3 bg-white relative z-10">
                <div className="flex flex-col min-[460px]:flex-row justify-between items-center gap-2 sm:gap-3 pb-2 border-b border-slate-300 text-center min-[460px]:text-left">
                  {/* Left Header info */}
                  <div className="space-y-1.5 w-full min-[460px]:w-auto shrink-0 text-left">
                    <div className="flex items-center gap-1.5 font-semibold text-xs">
                      <span className="text-slate-500 font-mono">SL. No</span>
                      {isUnlocked ? (
                        <input
                          type="text"
                          value={draft.slNo ?? slNo}
                          onChange={(e) =>
                            setDraft((p) => ({
                              ...p,
                              slNo: e.target.value,
                              ticketNo: e.target.value,
                            }))
                          }
                          className="w-[82px] px-2 py-0.5 bg-yellow-50 border border-amber-500 text-red-600 font-bold font-mono text-center rounded outline-none focus:ring-1 focus:ring-amber-500"
                        />
                      ) : (
                        <span className="min-w-[68px] px-2 py-0.5 bg-yellow-50/60 border border-red-300 text-red-600 font-bold font-mono text-center rounded">
                          {slNo}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-col gap-1 text-[10.5px]">
                      <div className="flex items-center gap-1.5">
                        <span className="text-slate-500 w-14 font-medium">
                          Date:
                        </span>
                        {isUnlocked ? (
                          <input
                            type="date"
                            value={draft.dateOfOperation || ""}
                            onChange={(e) => {
                              const val = e.target.value;
                              let nextEnd = draft.endDate;
                              try {
                                const d = new Date(val);
                                if (!isNaN(d.getTime())) {
                                  d.setDate(d.getDate() + 30);
                                  nextEnd = d.toISOString().split("T")[0];
                                }
                              } catch {}
                              setDraft((p) => ({
                                ...p,
                                dateOfOperation: val,
                                endDate: nextEnd,
                              }));
                            }}
                            className="px-1.5 py-0.5 border border-amber-400 rounded font-mono font-bold bg-amber-50/30 text-slate-900 min-w-[115px] outline-none"
                          />
                        ) : (
                          <span className="px-2 py-0.5 border border-slate-300 rounded font-mono font-bold bg-white text-slate-900 min-w-[105px] text-center">
                            {opDate || "—"}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-slate-500 w-14 font-medium">
                          Contract:
                        </span>
                        {isUnlocked ? (
                          <input
                            type="text"
                            value={draft.contractNo || ""}
                            onChange={(e) =>
                              setDraft((p) => ({ ...p, contractNo: e.target.value }))
                            }
                            placeholder="CON-PRE-2026"
                            className="px-2 py-0.5 border border-amber-400 rounded font-medium bg-amber-50/30 text-slate-900 w-[115px] text-center outline-none"
                          />
                        ) : (
                          <span className="px-2 py-0.5 border border-slate-300 rounded font-medium bg-white text-slate-900 min-w-[105px] text-center">
                            {activeReport.contractNo || "CON-PRE-2026"}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Central Star & Trademark block */}
                  <div className="flex-1 flex flex-col items-center justify-center min-w-0">
                    <div className="flex items-center gap-2.5 py-0.5">
                      <span className="text-3xl text-[#ED1C24] block leading-none shrink-0">
                        ★
                      </span>
                      <div className="text-left font-serif">
                        <span className="block text-[13px] font-extrabold tracking-wide text-slate-950 leading-tight">
                          نجمة الوفاء
                        </span>
                        <div className="flex items-center gap-1.5 leading-none mt-0.5">
                          <span className="text-[12px] font-black tracking-tight text-[#ED1C24] font-mono">
                            AL WAFA STAR
                          </span>
                          <span className="text-[10px] font-extrabold text-[#ED1C24] font-sans">
                            Pest Control Services
                          </span>
                        </div>
                        <div className="mt-1">
                          <span className="inline-block py-0.5 px-3 bg-slate-900 text-yellow-400 font-extrabold font-mono text-[8.5px] uppercase tracking-wider rounded-full border border-slate-700 leading-none">
                            Pest Control Division
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Right spacer */}
                  <div className="hidden sm:block sm:w-20 md:w-32 shrink-0" />
                </div>

                {/* TREATMENT REPORT title line */}
                <div className="bg-slate-900 text-white text-center font-serif font-black tracking-wider text-[12px] py-1 mt-1.5">
                  TREATMENT REPORT
                </div>
              </div>

              {/* CLIENT & DETAILS SECTION */}
              <div className="border border-slate-800 bg-white grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-800 text-[10.5px] relative z-10">
                <div className="p-3 space-y-2">
                  <div className="flex items-center gap-1">
                    <span className="font-extrabold text-slate-500 uppercase min-w-[120px] block shrink-0">
                      CLIENT NAME:
                    </span>
                    {isUnlocked ? (
                      <input
                        type="text"
                        value={draft.facilityName || ""}
                        onChange={(e) =>
                          setDraft((p) => ({ ...p, facilityName: e.target.value }))
                        }
                        className="flex-1 min-w-0 px-2 py-0.5 border border-amber-400 rounded bg-amber-50/30 font-black text-slate-900 uppercase outline-none"
                      />
                    ) : (
                      <span className="font-black text-slate-900 uppercase break-words">
                        {facilityName}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="font-extrabold text-slate-500 uppercase min-w-[120px] block shrink-0">
                      CONTACT NO. (OPT):
                    </span>
                    {isUnlocked ? (
                      <input
                        type="text"
                        value={draft.mobile || ""}
                        onChange={(e) =>
                          setDraft((p) => ({ ...p, mobile: e.target.value }))
                        }
                        placeholder="+971 50 0000000"
                        className="flex-1 min-w-0 px-2 py-0.5 border border-amber-400 rounded bg-amber-50/30 font-bold text-slate-800 outline-none"
                      />
                    ) : (
                      <span className="font-bold text-slate-800">
                        {activeReport.mobile || "+971 50 0000000"}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="font-extrabold text-slate-500 uppercase min-w-[120px] block shrink-0">
                      TIME START:
                    </span>
                    {isUnlocked ? (
                      <input
                        type="text"
                        value={draft.startTime || ""}
                        onChange={(e) =>
                          setDraft((p) => ({ ...p, startTime: e.target.value }))
                        }
                        placeholder="2:45 PM"
                        className="flex-1 min-w-0 px-2 py-0.5 border border-amber-400 rounded bg-amber-50/30 font-bold text-slate-800 uppercase outline-none"
                      />
                    ) : (
                      <span className="font-bold text-slate-800 uppercase">
                        {activeReport.startTime || "2:45 PM"}
                      </span>
                    )}
                  </div>
                </div>

                <div className="p-3 space-y-2">
                  <div className="flex items-center gap-1">
                    <span className="font-extrabold text-slate-500 uppercase min-w-[100px] block shrink-0">
                      ADDRESS:
                    </span>
                    {isUnlocked ? (
                      <div className="flex-1 min-w-0 flex items-center gap-1.5">
                        <input
                          type="text"
                          value={draft.address || ""}
                          onChange={(e) =>
                            setDraft((p) => ({ ...p, address: e.target.value }))
                          }
                          placeholder="Address"
                          className="flex-1 min-w-0 px-2 py-0.5 border border-amber-400 rounded bg-amber-50/30 font-bold text-slate-900 uppercase outline-none"
                        />
                        <select
                          value={draft.emirate || "Ajman"}
                          onChange={(e) =>
                            setDraft((p) => ({ ...p, emirate: e.target.value }))
                          }
                          className="px-1.5 py-0.5 border border-amber-400 rounded bg-amber-50/30 font-bold text-slate-900 text-[10px] outline-none shrink-0"
                        >
                          {STANDARD_EMIRATES.map((em) => (
                            <option key={em} value={em}>
                              {em}
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : (
                      <span className="font-bold text-slate-900 uppercase break-words">
                        {activeReport.address || activeReport.emirate || "DUBAI"}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="font-extrabold text-slate-500 uppercase min-w-[100px] block shrink-0">
                      EMAIL (OPT):
                    </span>
                    {isUnlocked ? (
                      <input
                        type="text"
                        value={draft.email || ""}
                        onChange={(e) =>
                          setDraft((p) => ({ ...p, email: e.target.value }))
                        }
                        placeholder="pestcontrol@alwafagroupuae.com"
                        className="flex-1 min-w-0 px-2 py-0.5 border border-amber-400 rounded bg-amber-50/30 font-bold text-slate-800 outline-none"
                      />
                    ) : (
                      <span className="font-bold text-slate-800 break-all">
                        {activeReport.email || "pestcontrol@alwafagroupuae.com"}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="font-extrabold text-slate-500 uppercase min-w-[100px] block shrink-0">
                      TIME END:
                    </span>
                    {isUnlocked ? (
                      <input
                        type="text"
                        value={draft.endTime || ""}
                        onChange={(e) =>
                          setDraft((p) => ({ ...p, endTime: e.target.value }))
                        }
                        placeholder="3:20 PM"
                        className="flex-1 min-w-0 px-2 py-0.5 border border-amber-400 rounded bg-amber-50/30 font-bold text-slate-900 uppercase outline-none"
                      />
                    ) : (
                      <span className="font-bold text-slate-900 uppercase">
                        {activeReport.endTime || "3:20 PM"}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* SERVICE CHECKLISTS & TREATMENT SCOPE */}
              <div className="border border-slate-800 bg-white grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-800 text-[10.5px] relative z-10">
                <div className="p-3">
                  <span className="block font-black uppercase tracking-wider text-slate-900 mb-2 border-b border-dashed border-slate-300 pb-1">
                    SERVICE CHECKLISTS:
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {serviceChecklists.map((item) => {
                      const isChecked =
                        activeReport.categories?.some(
                          (c: any) =>
                            c &&
                            typeof c === "string" &&
                            c.toLowerCase() === item.toLowerCase(),
                        ) ||
                        activeReport.methods?.some(
                          (m: any) =>
                            m &&
                            typeof m === "string" &&
                            m.toLowerCase() === item.toLowerCase(),
                        );
                      return (
                        <div
                          key={item}
                          onClick={
                            isUnlocked ? () => handleToggleServiceChecklist(item) : undefined
                          }
                          className={`flex items-center gap-1.5 font-bold ${
                            isUnlocked ? "cursor-pointer hover:opacity-80" : ""
                          }`}
                        >
                          <div
                            className={`w-4 h-4 border flex items-center justify-center rounded-sm shrink-0 ${
                              isChecked
                                ? "border-slate-800 bg-emerald-50 text-emerald-950 font-black"
                                : isUnlocked
                                  ? "border-amber-500 bg-amber-50/30"
                                  : "border-slate-300 bg-white"
                            }`}
                          >
                            {isChecked ? (
                              <span className="text-[10px] leading-none">✔</span>
                            ) : null}
                          </div>
                          <span className="text-[10px] text-slate-800 whitespace-nowrap">
                            {item}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="p-3">
                  <span className="block font-black uppercase tracking-wider text-slate-900 mb-2 border-b border-dashed border-slate-300 pb-1">
                    TREATMENT SCOPE (ABBR):
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {treatmentScopes.map((item) => {
                      const isChecked = activeReport.categories?.some((c: any) => {
                        if (!c || typeof c !== "string") return false;
                        const lc = c.toLowerCase();
                        return (
                          lc === item.toLowerCase() ||
                          lc === `${item.toLowerCase()} treatment` ||
                          lc.startsWith(item.toLowerCase() + " ")
                        );
                      });
                      return (
                        <div
                          key={item}
                          onClick={
                            isUnlocked ? () => handleToggleTreatmentScope(item) : undefined
                          }
                          className={`flex items-center gap-1.5 font-bold ${
                            isUnlocked ? "cursor-pointer hover:opacity-80" : ""
                          }`}
                        >
                          <div
                            className={`w-4 h-4 border flex items-center justify-center rounded-sm shrink-0 ${
                              isChecked
                                ? "border-slate-800 bg-indigo-50 text-indigo-900 font-black"
                                : isUnlocked
                                  ? "border-amber-500 bg-amber-50/30"
                                  : "border-slate-300 bg-white"
                            }`}
                          >
                            {isChecked ? (
                              <span className="text-[10px] leading-none">✔</span>
                            ) : null}
                          </div>
                          <span className="text-[10px] text-slate-800 whitespace-nowrap">
                            {item}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* COVERED AREA DETAILS & FINDINGS */}
              <div className="border border-slate-800 bg-white p-3 text-[10.5px] relative z-10">
                <span className="block font-black uppercase tracking-wider text-slate-900 mb-1.5 border-b border-dashed border-slate-300 pb-1">
                  COVERED AREA DETAILS & FINDINGS:
                </span>
                {isUnlocked ? (
                  <textarea
                    rows={4}
                    value={areasText}
                    onChange={(e) => setAreasText(e.target.value)}
                    placeholder={
                      language === "bn"
                        ? "প্রতিটি লাইনে এক একটি এরিয়া লিখুন..."
                        : "Enter covered areas or findings (one per line)..."
                    }
                    className="w-full mt-1.5 p-2.5 bg-[#FFFDF9] border border-amber-400 rounded font-mono text-[10px] font-bold text-slate-800 outline-none focus:ring-1 focus:ring-amber-500 leading-snug"
                  />
                ) : Array.isArray(activeReport.areas) && activeReport.areas.length > 0 ? (
                  <div className="mt-1.5 p-2.5 bg-[#FFFDF9] border border-slate-300 rounded font-mono text-[10px] font-bold text-slate-800 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-x-3 gap-y-1 leading-snug">
                    {activeReport.areas
                      .flatMap((a: any) => String(a || "").split(/\r?\n/))
                      .map((s: string) => s.trim())
                      .filter(Boolean)
                      .map((area: string, i: number) => (
                        <div
                          key={i}
                          className={
                            area.length > 34
                              ? "col-span-full break-words"
                              : "break-words"
                          }
                        >
                          • {area}
                        </div>
                      ))}
                  </div>
                ) : (
                  <div className="text-slate-400 italic text-[10px] py-1">
                    {language === "bn"
                      ? "কোন কাভারেজ এরিয়া বিবরণী যুক্ত করা নাই।"
                      : "No covered area details logged."}
                  </div>
                )}
              </div>

              {/* METHOD OF APPLICATION, TREATMENT & EFFICACY */}
              <div className="border border-slate-800 bg-white grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-800 text-[10.5px] relative z-10">
                <div className="p-3">
                  <span className="block font-black uppercase tracking-wider text-slate-900 mb-1.5 border-b border-dashed border-slate-300 pb-1 text-left">
                    {language === "bn"
                      ? "প্রয়োগ পদ্ধতি (Method of Application):"
                      : "METHOD OF APPLICATION:"}
                  </span>
                  <div className="grid grid-cols-2 gap-1.5 font-bold">
                    {appMethods.map((item) => {
                      const isChecked = activeReport.methods?.some(
                        (m: any) =>
                          m &&
                          typeof m === "string" &&
                          m.toLowerCase() === item.toLowerCase(),
                      );
                      return (
                        <div
                          key={item}
                          onClick={
                            isUnlocked ? () => handleToggleMethodItem(item) : undefined
                          }
                          className={`flex items-center gap-1.5 font-bold text-[9.5px] ${
                            isUnlocked ? "cursor-pointer hover:opacity-80" : ""
                          }`}
                        >
                          <div
                            className={`w-3.5 h-3.5 border flex items-center justify-center rounded-sm shrink-0 ${
                              isChecked
                                ? "border-slate-800 bg-emerald-50 text-emerald-900 font-extrabold"
                                : isUnlocked
                                  ? "border-amber-500 bg-amber-50/30"
                                  : "border-slate-300 bg-white"
                            }`}
                          >
                            {isChecked ? (
                              <span className="text-[9px] leading-none">✔</span>
                            ) : null}
                          </div>
                          <span className="text-[10px] text-slate-800 whitespace-nowrap">
                            {item}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="p-3">
                  <span className="block font-black uppercase tracking-wider text-slate-900 mb-1.5 border-b border-dashed border-slate-300 pb-1 text-left">
                    {language === "bn"
                      ? "ট্রিটমেন্ট পদ্ধতি (Method of Treatment):"
                      : "METHOD OF TREATMENT:"}
                  </span>
                  <div className="grid grid-cols-1 gap-1.5 font-bold">
                    {treatMethods.map((item) => {
                      const isChecked = activeReport.methods?.some(
                        (m: any) =>
                          m &&
                          typeof m === "string" &&
                          m.toLowerCase() === item.toLowerCase(),
                      );
                      return (
                        <div
                          key={item}
                          onClick={
                            isUnlocked ? () => handleToggleMethodItem(item) : undefined
                          }
                          className={`flex items-center gap-1.5 font-bold text-[9.5px] ${
                            isUnlocked ? "cursor-pointer hover:opacity-80" : ""
                          }`}
                        >
                          <div
                            className={`w-3.5 h-3.5 border flex items-center justify-center rounded-sm shrink-0 ${
                              isChecked
                                ? "border-slate-800 bg-indigo-50 text-indigo-900 font-extrabold"
                                : isUnlocked
                                  ? "border-amber-500 bg-amber-50/30"
                                  : "border-slate-300 bg-white"
                            }`}
                          >
                            {isChecked ? (
                              <span className="text-[9px] leading-none">✔</span>
                            ) : null}
                          </div>
                          <span className="text-[10px] text-slate-800 whitespace-nowrap">
                            {item}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="p-3 flex flex-col justify-between">
                  <div>
                    <span className="block font-black uppercase tracking-wider text-slate-900 mb-1.5 border-b border-dashed border-slate-300 pb-1 text-left">
                      {language === "bn"
                        ? "কার্যকারিতা (Effectiveness / Efficacy):"
                        : "EFFECTIVENESS / EFFICACY:"}
                    </span>
                    <div className="grid grid-cols-1 gap-1.5 font-bold">
                      {efficacyRatings.map((item) => {
                        const isChecked = activeReport.methods?.some(
                          (m: any) =>
                            m &&
                            typeof m === "string" &&
                            m.toLowerCase() === item.toLowerCase(),
                        );
                        return (
                          <div
                            key={item}
                            onClick={
                              isUnlocked ? () => handleToggleMethodItem(item) : undefined
                            }
                            className={`flex items-center gap-1.5 font-bold text-[9.5px] ${
                              isUnlocked ? "cursor-pointer hover:opacity-80" : ""
                            }`}
                          >
                            <div
                              className={`w-3.5 h-3.5 border flex items-center justify-center rounded-sm shrink-0 ${
                                isChecked
                                  ? "border-slate-800 bg-rose-50 text-rose-900 font-extrabold"
                                  : isUnlocked
                                    ? "border-amber-500 bg-amber-50/30"
                                    : "border-slate-300 bg-white"
                              }`}
                            >
                              {isChecked ? (
                                <span className="text-[9px] leading-none">✔</span>
                              ) : null}
                            </div>
                            <span className="text-[10px] text-slate-800 whitespace-nowrap">
                              {item}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  <div className="mt-2 flex items-center gap-1 text-[8.5px] text-slate-500 bg-slate-50 p-1 rounded border border-slate-200">
                    <span>
                      🎫{" "}
                      {language === "bn"
                        ? "যাচাইকৃত নিরাপদ ফর্মূলা মানসমূহ"
                        : "Verified safe formula values"}
                    </span>
                  </div>
                </div>
              </div>

              {/* SECTION 4: INFESTATION MONITORING TABLE */}
              <div className="border border-slate-800 bg-white p-3 space-y-2 relative z-10">
                <div className="flex items-center justify-between border-b border-dashed border-slate-300 pb-1">
                  <span className="block font-black uppercase tracking-wider text-slate-900 text-[10.5px]">
                    4. INFESTATION MONITORING TABLE / DETAILED INCIDENCE MATRIX:
                  </span>
                  {isUnlocked && (
                    <button
                      type="button"
                      onClick={() =>
                        setInfestationRows((prev) => [
                          ...prev,
                          { pestName: "", level: "None", location: "" },
                        ])
                      }
                      className="px-2 py-0.5 bg-amber-100 hover:bg-amber-200 text-amber-900 rounded text-[9.5px] font-black flex items-center gap-1 cursor-pointer border border-amber-300"
                    >
                      <Plus className="w-3 h-3" />
                      <span>{language === "bn" ? "যোগ করুন" : "Add Pest"}</span>
                    </button>
                  )}
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[11px] border-collapse min-w-[480px]">
                    <thead>
                      <tr className="bg-slate-900 text-white uppercase text-[8px] tracking-wider font-extrabold">
                        <th className="p-2 border border-slate-800 w-[180px]">
                          PEST TYPE / SPECIES
                        </th>
                        <th className="p-2 border border-slate-800 w-[55px] text-center">
                          NONE
                        </th>
                        <th className="p-2 border border-slate-800 w-[55px] text-center">
                          LOW
                        </th>
                        <th className="p-2 border border-slate-800 w-[55px] text-center">
                          MEDIUM
                        </th>
                        <th className="p-2 border border-slate-800 w-[55px] text-center">
                          HIGH
                        </th>
                        <th className="p-2 border border-slate-800">
                          FINDINGS LOCATION
                        </th>
                        {isUnlocked && (
                          <th className="p-2 border border-slate-800 w-[36px] text-center">
                            DEL
                          </th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {isUnlocked ? (
                        infestationRows.length > 0 ? (
                          infestationRows.map((row, idx) => (
                            <tr key={idx} className="bg-white">
                              <td className="p-1.5 border border-slate-200">
                                <input
                                  type="text"
                                  value={row.pestName}
                                  onChange={(e) =>
                                    setInfestationRows((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, pestName: e.target.value } : item,
                                      ),
                                    )
                                  }
                                  placeholder="Cockroaches..."
                                  className="w-full px-1.5 py-0.5 border border-amber-300 rounded font-sans font-bold text-slate-950 uppercase text-[10px] outline-none"
                                />
                              </td>
                              {["None", "Low", "Medium", "High"].map((levelOpt) => {
                                const isSelected =
                                  row.level.toLowerCase() === levelOpt.toLowerCase();
                                return (
                                  <td
                                    key={levelOpt}
                                    className="p-1.5 border border-slate-200 text-center"
                                  >
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setInfestationRows((prev) =>
                                          prev.map((item, i) =>
                                            i === idx ? { ...item, level: levelOpt } : item,
                                          ),
                                        )
                                      }
                                      className={`mx-auto w-5 h-5 border flex items-center justify-center rounded cursor-pointer ${
                                        isSelected
                                          ? "border-slate-800 bg-indigo-50 text-indigo-900 font-black"
                                          : "border-amber-400 bg-white"
                                      }`}
                                    >
                                      {isSelected ? (
                                        <span className="font-extrabold text-[11px] leading-none text-indigo-700">
                                          ✔
                                        </span>
                                      ) : null}
                                    </button>
                                  </td>
                                );
                              })}
                              <td className="p-1.5 border border-slate-200">
                                <input
                                  type="text"
                                  value={row.location}
                                  onChange={(e) =>
                                    setInfestationRows((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, location: e.target.value } : item,
                                      ),
                                    )
                                  }
                                  placeholder="N/A"
                                  className="w-full px-1.5 py-0.5 border border-amber-300 rounded text-slate-800 font-bold uppercase font-sans text-[10px] outline-none"
                                />
                              </td>
                              <td className="p-1.5 border border-slate-200 text-center">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setInfestationRows((prev) =>
                                      prev.filter((_, i) => i !== idx),
                                    )
                                  }
                                  className="p-1 text-red-500 hover:bg-red-50 rounded cursor-pointer"
                                  title="Remove"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          ))
                        ) : (
                          <tr className="bg-white">
                            <td
                              colSpan={7}
                              className="p-3 text-center text-slate-400 font-sans italic"
                            >
                              {language === "bn"
                                ? "কোনো পেস্ট রো নেই। '+ যোগ করুন' বাটনে চাপ দিন।"
                                : "No pest rows. Click '+ Add Pest' to insert."}
                            </td>
                          </tr>
                        )
                      ) : activeReport.infestation &&
                        Object.keys(activeReport.infestation).length > 0 ? (
                        Object.entries(activeReport.infestation).map(
                          ([key, level], idx) => {
                            const match = key.match(
                              /^([^(]+)(?:\s*\(([^)]+)\))?/,
                            );
                            const pestName = match ? match[1].trim() : key;
                            const findingsLocation =
                              match && match[2] ? match[2].trim() : "N/A";
                            const currentLevel = String(level || "None").trim();

                            return (
                              <tr key={idx} className="bg-white">
                                <td className="p-2 border border-slate-200 font-sans font-extrabold text-slate-950 uppercase text-[10px]">
                                  {pestName}
                                </td>
                                {["None", "Low", "Medium", "High"].map(
                                  (levelOpt) => {
                                    const isSelected =
                                      currentLevel.toLowerCase() ===
                                      levelOpt.toLowerCase();
                                    return (
                                      <td
                                        key={levelOpt}
                                        className="p-2 border border-slate-200 text-center"
                                      >
                                        <div className="flex justify-center items-center">
                                          <div
                                            className={`w-5 h-5 border flex items-center justify-center rounded ${
                                              isSelected
                                                ? "border-slate-800 bg-indigo-50 text-indigo-900 font-black"
                                                : "border-slate-300 bg-white"
                                            }`}
                                          >
                                            {isSelected ? (
                                              <span className="font-extrabold text-[11px] leading-none text-indigo-700">
                                                ✔
                                              </span>
                                            ) : null}
                                          </div>
                                        </div>
                                      </td>
                                    );
                                  },
                                )}
                                <td className="p-2 border border-slate-200 text-slate-800 font-bold uppercase font-sans text-[10px]">
                                  {findingsLocation}
                                </td>
                              </tr>
                            );
                          },
                        )
                      ) : (
                        <tr className="bg-white">
                          <td
                            colSpan={6}
                            className="p-3 text-center text-slate-400 font-sans italic"
                          >
                            {language === "bn"
                              ? "কোন প্রকার উপদ্রব সনাক্ত করা যায়নি।"
                              : "No pest infestation incidence parameters recorded."}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* SECTION 5: CHEMICAL DOSAGES & DILUTION */}
              <div className="bg-slate-50/60 border border-slate-800 rounded-xl p-3.5 space-y-2.5 relative z-10">
                <div className="border-b border-dashed border-slate-300 pb-1.5 flex items-center justify-between">
                  <span className="text-[10px] font-bold text-indigo-700 uppercase tracking-widest font-mono block">
                    {language === "bn"
                      ? "৫. ব্যবহৃত কেমিক্যাল ও ডোজ জাবদা"
                      : "5. CHEMICAL DOSAGES & DILUTION DOSES REGISTERED"}
                  </span>
                  {isUnlocked && (
                    <button
                      type="button"
                      onClick={() =>
                        setChemRows((prev) => [
                          ...prev,
                          {
                            name: "",
                            dilution: "",
                            used: "",
                            batch: "",
                            expiry: "",
                            remaining: "",
                          },
                        ])
                      }
                      className="px-2 py-0.5 bg-amber-100 hover:bg-amber-200 text-amber-900 rounded text-[9.5px] font-black flex items-center gap-1 cursor-pointer border border-amber-300"
                    >
                      <Plus className="w-3 h-3" />
                      <span>{language === "bn" ? "কেমিক্যাল যোগ" : "Add Chemical"}</span>
                    </button>
                  )}
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[11px] border-collapse min-w-[460px]">
                    <thead>
                      <tr className="bg-slate-900 text-white uppercase text-[8px] tracking-wider font-black">
                        <th className="p-2 border border-slate-800">
                          CHEMICAL NAME
                        </th>
                        <th className="p-2 border border-slate-800">
                          DILUTION RATE
                        </th>
                        <th className="p-2 border border-slate-800">QTY SPEC</th>
                        {isUnlocked && (
                          <th className="p-2 border border-slate-800 w-[36px] text-center">
                            DEL
                          </th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 font-mono">
                      {isUnlocked ? (
                        chemRows.length > 0 ? (
                          chemRows.map((chem, idx) => (
                            <tr key={idx} className="bg-white">
                              <td className="p-1.5 border border-slate-200">
                                <input
                                  type="text"
                                  value={chem.name || ""}
                                  onChange={(e) =>
                                    setChemRows((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, name: e.target.value } : item,
                                      ),
                                    )
                                  }
                                  placeholder="Chemical Name"
                                  className="w-full px-1.5 py-0.5 border border-amber-300 rounded font-sans font-bold text-slate-950 uppercase text-[10px] outline-none"
                                />
                              </td>
                              <td className="p-1.5 border border-slate-200">
                                <input
                                  type="text"
                                  value={chem.dilution || ""}
                                  onChange={(e) =>
                                    setChemRows((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, dilution: e.target.value } : item,
                                      ),
                                    )
                                  }
                                  placeholder="10ml / 1L"
                                  className="w-full px-1.5 py-0.5 border border-amber-300 rounded text-slate-700 text-[10px] outline-none"
                                />
                              </td>
                              <td className="p-1.5 border border-slate-200">
                                <input
                                  type="text"
                                  value={chem.used || ""}
                                  onChange={(e) =>
                                    setChemRows((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, used: e.target.value } : item,
                                      ),
                                    )
                                  }
                                  placeholder="500ml"
                                  className="w-full px-1.5 py-0.5 border border-amber-300 rounded text-slate-900 font-bold text-[10px] outline-none"
                                />
                              </td>
                              <td className="p-1.5 border border-slate-200 text-center">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setChemRows((prev) =>
                                      prev.filter((_, i) => i !== idx),
                                    )
                                  }
                                  className="p-1 text-red-500 hover:bg-red-50 rounded cursor-pointer"
                                  title="Remove"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          ))
                        ) : (
                          <tr className="bg-white">
                            <td
                              colSpan={4}
                              className="p-3 text-center text-slate-400 font-sans italic"
                            >
                              {language === "bn"
                                ? "কোনো কেমিক্যাল নেই। '+ কেমিক্যাল যোগ' বাটনে চাপ দিন।"
                                : "No chemicals recorded. Click '+ Add Chemical' to insert."}
                            </td>
                          </tr>
                        )
                      ) : activeReport.chemicals && activeReport.chemicals.length > 0 ? (
                        activeReport.chemicals.map((chem, idx) => (
                          <tr key={idx} className="bg-white">
                            <td className="p-2 border border-slate-200 font-sans font-extrabold text-slate-950 uppercase">
                              {chem.name}
                            </td>
                            <td className="p-2 border border-slate-200 text-slate-700">
                              {chem.dilution}
                            </td>
                            <td className="p-2 border border-slate-200 text-slate-900 font-extrabold">
                              {chem.used}
                            </td>
                          </tr>
                        ))
                      ) : (
                        <tr className="bg-white">
                          <td
                            colSpan={3}
                            className="p-3 text-center text-slate-400 font-sans italic"
                          >
                            {language === "bn"
                              ? "কোন প্রকার কেমিক্যাল উপাদান ব্যবহার করার প্রয়োজন হয়নি।"
                              : "No chemical material usage parameters recorded for this schedule service."}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* SANITATION & PROOFING RATINGS */}
              <div className="border border-slate-800 bg-white divide-y divide-slate-800 text-[10.5px] relative z-10">
                <div className="p-2.5 flex flex-col md:flex-row md:items-center justify-between gap-2.5 bg-[#FFFDF9]">
                  <div className="md:w-3/12 min-w-[130px] text-left">
                    <span className="text-[10.5px] font-extrabold text-slate-900 uppercase">
                      {language === "bn"
                        ? "স্যানিটেশন কন্ডিশন:"
                        : "Sanitation Condition:"}
                    </span>
                  </div>
                  <div className="md:w-4/12 flex items-center justify-start md:justify-center gap-4">
                    {(["Poor", "Satisfactory", "Good"] as const).map((lev) => {
                      const isChecked =
                        (activeReport.sanitation || "Good") === lev;
                      return (
                        <div
                          key={lev}
                          onClick={
                            isUnlocked
                              ? () => setDraft((p) => ({ ...p, sanitation: lev }))
                              : undefined
                          }
                          className={`flex items-center gap-1.5 font-bold select-none text-[10px] ${
                            isUnlocked ? "cursor-pointer hover:opacity-80" : ""
                          }`}
                        >
                          <div
                            className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center bg-white shrink-0 ${
                              isUnlocked ? "border-amber-500" : "border-slate-400"
                            }`}
                          >
                            {isChecked && (
                              <div className="w-2 h-2 rounded-full bg-emerald-600" />
                            )}
                          </div>
                          <span
                            className={
                              isChecked
                                ? "text-slate-900 font-extrabold"
                                : "text-slate-500"
                            }
                          >
                            {lev === "Good"
                              ? language === "bn"
                                ? "ভালো"
                                : "Good"
                              : lev === "Satisfactory"
                                ? language === "bn"
                                  ? "সন্তোষজনক"
                                  : "Satisfactory"
                                : language === "bn"
                                  ? "খারাপ"
                                  : "Poor"}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                  <div className="w-full md:flex-1 text-left">
                    {isUnlocked ? (
                      <input
                        type="text"
                        value={draft.sanitationRemarks || ""}
                        onChange={(e) =>
                          setDraft((p) => ({ ...p, sanitationRemarks: e.target.value }))
                        }
                        placeholder={
                          language === "bn" ? "মন্তব্য লিখুন..." : "Remarks..."
                        }
                        className="w-full bg-white border border-amber-400 text-slate-900 font-bold rounded px-2.5 py-1 text-[10.5px] font-mono outline-none"
                      />
                    ) : (
                      <div className="w-full bg-[#FFFDF3] border border-slate-300 text-slate-900 font-bold rounded px-2.5 py-1 text-[10.5px] min-h-[24px] flex items-center font-mono">
                        {activeReport.sanitationRemarks ||
                          (language === "bn"
                            ? "কোন রিমার্কস বা মন্তব্য নেই।"
                            : "No remarks.")}
                      </div>
                    )}
                  </div>
                </div>

                <div className="p-2.5 flex flex-col md:flex-row md:items-center justify-between gap-2.5 bg-[#FFFDF9]">
                  <div className="md:w-3/12 min-w-[130px] text-left">
                    <span className="text-[10.5px] font-extrabold text-slate-900 uppercase">
                      {language === "bn"
                        ? "প্রুফিং কন্ডিশন:"
                        : "Proofing Condition:"}
                    </span>
                  </div>
                  <div className="md:w-4/12 flex items-center justify-start md:justify-center gap-4">
                    {(["Poor", "Satisfactory", "Good"] as const).map((lev) => {
                      const isChecked = (activeReport.proofing || "Good") === lev;
                      return (
                        <div
                          key={lev}
                          onClick={
                            isUnlocked
                              ? () => setDraft((p) => ({ ...p, proofing: lev }))
                              : undefined
                          }
                          className={`flex items-center gap-1.5 font-bold select-none text-[10px] ${
                            isUnlocked ? "cursor-pointer hover:opacity-80" : ""
                          }`}
                        >
                          <div
                            className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center bg-white shrink-0 ${
                              isUnlocked ? "border-amber-500" : "border-slate-400"
                            }`}
                          >
                            {isChecked && (
                              <div className="w-2 h-2 rounded-full bg-indigo-600" />
                            )}
                          </div>
                          <span
                            className={
                              isChecked
                                ? "text-slate-900 font-extrabold"
                                : "text-slate-500"
                            }
                          >
                            {lev === "Good"
                              ? language === "bn"
                                ? "ভালো"
                                : "Good"
                              : lev === "Satisfactory"
                                ? language === "bn"
                                  ? "সন্তোষজনক"
                                  : "Satisfactory"
                                : language === "bn"
                                  ? "খারাপ"
                                  : "Poor"}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                  <div className="w-full md:flex-1 text-left">
                    {isUnlocked ? (
                      <input
                        type="text"
                        value={draft.proofingRemarks || ""}
                        onChange={(e) =>
                          setDraft((p) => ({ ...p, proofingRemarks: e.target.value }))
                        }
                        placeholder={
                          language === "bn" ? "মন্তব্য লিখুন..." : "Remarks..."
                        }
                        className="w-full bg-white border border-amber-400 text-slate-900 font-bold rounded px-2.5 py-1 text-[10.5px] font-mono outline-none"
                      />
                    ) : (
                      <div className="w-full bg-[#FFFDF3] border border-slate-300 text-slate-900 font-bold rounded px-2.5 py-1 text-[10.5px] min-h-[24px] flex items-center font-mono">
                        {activeReport.proofingRemarks ||
                          (language === "bn"
                            ? "কোন রিমার্কস বা মন্তব্য নেই।"
                            : "No remarks.")}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* SECTION 6: ADVISORIES / RECOMMENDATIONS */}
              <div className="bg-slate-50/60 border border-slate-800 rounded-xl p-3.5 space-y-2 relative z-10">
                <span className="text-[10px] font-bold text-indigo-700 uppercase tracking-widest font-mono block">
                  {language === "bn"
                    ? "৬. স্যানিটারি নির্দেশিকা ও প্রতিরোধক পরামর্শ"
                    : "6. OPERATIONAL COMPLIANCE ADVISORIES / RECOMMENDATIONS"}
                </span>
                {isUnlocked ? (
                  <textarea
                    rows={3}
                    value={recsText}
                    onChange={(e) => setRecsText(e.target.value)}
                    placeholder={
                      language === "bn"
                        ? "পরামর্শসমূহ লিখুন (প্রতি লাইনে একটি)..."
                        : "Enter advisories or recommendations (one per line)..."
                    }
                    className="w-full p-2.5 bg-white rounded-lg border border-amber-400 text-[11px] text-slate-800 font-sans font-medium leading-relaxed outline-none"
                  />
                ) : (
                  <div className="p-3 bg-white rounded-lg border border-slate-300 shadow-xs">
                    <ul className="space-y-1 text-[11px] text-slate-800 font-sans">
                      {Array.isArray(activeReport.recommendations) &&
                      activeReport.recommendations.length > 0 ? (
                        activeReport.recommendations.map((r, i) => (
                          <li key={i} className="font-sans font-medium leading-relaxed">
                            {r}
                          </li>
                        ))
                      ) : (
                        <li className="text-slate-400 italic font-sans font-medium leading-relaxed">
                          Keep environmental water inlets airtight and sanitization
                          channels active.
                        </li>
                      )}
                    </ul>
                  </div>
                )}
              </div>

              {/* SECTION 7: BILLING INVOICE SUMMARY (only if paid or unlocked) */}
              {(!isFree || isUnlocked) && (
                <div className="bg-slate-50/60 border border-slate-800 rounded-xl p-3.5 space-y-2.5 relative z-10">
                  <span className="text-[10px] font-bold text-slate-800 uppercase tracking-widest font-mono block">
                    💰{" "}
                    {language === "bn"
                      ? "৭. বিলিং তথ্য"
                      : "7. BILLING INVOICE REPORT SUMMARY"}
                  </span>
                  {isUnlocked ? (
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                      <div className="bg-white p-2 rounded-lg border border-amber-300">
                        <span className="text-slate-400 block text-[8px] font-bold uppercase">
                          INVOICE SERIAL NO
                        </span>
                        <input
                          type="text"
                          value={draft.billing?.invoiceNo || ""}
                          onChange={(e) =>
                            setDraft((p) => ({
                              ...p,
                              billing: { ...p.billing, invoiceNo: e.target.value },
                            }))
                          }
                          placeholder={`PC-${draft.id}`}
                          className="mt-0.5 w-full px-1.5 py-0.5 border border-amber-300 rounded font-mono font-bold text-slate-800 text-xs outline-none"
                        />
                      </div>
                      <div className="bg-white p-2 rounded-lg border border-amber-300">
                        <span className="text-slate-400 block text-[8px] font-bold uppercase">
                          SUBTOTAL AMOUNT (AED)
                        </span>
                        <input
                          type="text"
                          value={draft.billing?.amount ?? ""}
                          onChange={(e) => {
                            const raw = e.target.value;
                            const num = Number(raw);
                            const vat =
                              raw !== "" && !isNaN(num) && num > 0
                                ? Math.round(num * 0.05 * 100) / 100
                                : 0;
                            const totalAmt =
                              raw !== "" && !isNaN(num) && num > 0 ? num + vat : 0;
                            setDraft((p) => ({
                              ...p,
                              billing: {
                                ...p.billing,
                                amount: raw === "" ? "" : isNaN(num) ? raw : num,
                                vat,
                                total: totalAmt,
                              },
                            }));
                          }}
                          placeholder="0 or No"
                          className="mt-0.5 w-full px-1.5 py-0.5 border border-amber-300 rounded font-mono font-extrabold text-slate-800 text-xs outline-none"
                        />
                      </div>
                      <div className="bg-white p-2 rounded-lg border border-amber-300">
                        <span className="text-slate-400 block text-[8px] font-bold uppercase">
                          TAX (5.0% VAT)
                        </span>
                        <input
                          type="number"
                          value={draft.billing?.vat ?? 0}
                          onChange={(e) =>
                            setDraft((p) => ({
                              ...p,
                              billing: {
                                ...p.billing,
                                vat: Number(e.target.value) || 0,
                              },
                            }))
                          }
                          className="mt-0.5 w-full px-1.5 py-0.5 border border-amber-300 rounded font-mono font-bold text-slate-700 text-xs outline-none"
                        />
                      </div>
                      <div className="bg-emerald-50 border border-emerald-400 p-2 rounded-lg">
                        <span className="text-emerald-700 block text-[8px] font-black uppercase">
                          TOTAL SECURE CHARGE
                        </span>
                        <input
                          type="number"
                          value={draft.billing?.total ?? 0}
                          onChange={(e) =>
                            setDraft((p) => ({
                              ...p,
                              billing: {
                                ...p.billing,
                                total: Number(e.target.value) || 0,
                              },
                            }))
                          }
                          className="mt-0.5 w-full px-1.5 py-0.5 border border-emerald-400 rounded bg-white font-mono font-black text-emerald-800 text-xs outline-none"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                      <div className="bg-white p-2 rounded-lg border border-slate-300">
                        <span className="text-slate-400 block text-[8px] font-bold uppercase">
                          INVOICE SERIAL NO
                        </span>
                        <span className="font-mono font-bold text-slate-800 block mt-0.5">
                          {activeReport.billing?.invoiceNo || `PC-${activeReport.id}`}
                        </span>
                      </div>
                      <div className="bg-white p-2 rounded-lg border border-slate-300">
                        <span className="text-slate-400 block text-[8px] font-bold uppercase">
                          SUBTOTAL AMOUNT
                        </span>
                        <span className="font-mono font-extrabold text-slate-800 block mt-0.5">
                          {activeReport.billing?.amount || 0} AED
                        </span>
                      </div>
                      <div className="bg-white p-2 rounded-lg border border-slate-300">
                        <span className="text-slate-400 block text-[8px] font-bold uppercase">
                          TAX (5.0% GST)
                        </span>
                        <span className="font-mono text-slate-500 font-bold block mt-0.5">
                          {activeReport.billing?.vat || 0} AED
                        </span>
                      </div>
                      <div className="bg-emerald-50 border border-emerald-300 p-2 rounded-lg">
                        <span className="text-emerald-700 block text-[8px] font-black uppercase">
                          TOTAL SECURE CHARGE
                        </span>
                        <span className="font-mono font-black text-emerald-800 text-sm block mt-0.5 select-all">
                          {activeReport.billing?.total || 0} AED
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* SECTION 8: SIGNATURES */}
              <div className="pt-3 border-t border-slate-400 relative z-10">
                <span className="text-[10px] font-bold text-indigo-700 uppercase tracking-widest font-mono block mb-3 text-center">
                  {language === "bn"
                    ? "৮. স্বাক্ষর ও সীল ভ্যালিডেশন সনদ"
                    : "8. OFFICIAL STAMP & SEAL RECOGNITION"}
                </span>

                <div className="grid grid-cols-2 gap-4 text-center text-[10px] select-none">
                  <div className="space-y-1">
                    <span className="text-slate-500 block uppercase text-[8px] font-bold">
                      Client Seal / Signature
                    </span>
                    <div className="h-20 border border-dashed border-slate-300 rounded-lg flex items-center justify-center p-1 bg-white shadow-inner">
                      {activeReport.signatures?.client ? (
                        <img
                          src={activeReport.signatures.client}
                          alt="Client signature"
                          loading="lazy"
                          decoding="async"
                          className="max-h-16 object-contain"
                        />
                      ) : (
                        <span className="text-slate-400 text-[8px] font-mono">
                          [ Clinician Representative ]
                        </span>
                      )}
                    </div>
                    {isUnlocked ? (
                      <input
                        type="text"
                        value={draft.contactPerson || ""}
                        onChange={(e) =>
                          setDraft((p) => ({ ...p, contactPerson: e.target.value }))
                        }
                        placeholder="Authorized Officer"
                        className="w-full px-2 py-0.5 border border-amber-400 rounded bg-white text-center font-sans font-extrabold text-slate-800 text-[10px] outline-none"
                      />
                    ) : (
                      <span className="font-sans block font-extrabold text-slate-800 truncate">
                        {activeReport.contactPerson || "Authorized Officer"}
                      </span>
                    )}
                  </div>

                  <div className="space-y-1">
                    <span className="text-slate-500 block uppercase text-[8px] font-bold">
                      Engineer & Technician Signature
                    </span>
                    <div className="h-20 border border-dashed border-slate-300 rounded-lg flex items-center justify-center p-1 bg-white shadow-inner">
                      {activeReport.signatures?.technician ||
                      activeReport.signatures?.supervisor ? (
                        <img
                          src={
                            activeReport.signatures.technician ||
                            activeReport.signatures.supervisor
                          }
                          alt="Engineer & Technician signature"
                          loading="lazy"
                          decoding="async"
                          className="max-h-16 object-contain"
                        />
                      ) : (
                        <span className="bg-sky-50 text-sky-700 text-[8px] font-bold px-2 py-1 rounded border border-sky-100 select-none">
                          CERTIFIED OPERATOR
                        </span>
                      )}
                    </div>
                    <span className="font-sans block text-slate-800 font-semibold text-[9.5px]">
                      AL WAFA Specialist
                    </span>
                  </div>
                </div>
              </div>

              {isUnlocked && (
                <div className="relative z-10 flex items-center justify-end gap-2 pt-3 border-t border-amber-300">
                  <button
                    type="button"
                    onClick={handleCancelEdits}
                    className="px-3.5 py-1.5 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-bold cursor-pointer transition"
                  >
                    {language === "bn" ? "বাতিল ও লক" : "Cancel & Lock"}
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveEdits}
                    className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black cursor-pointer transition flex items-center gap-1.5 shadow"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>
                      {language === "bn" ? "সেভ করে লক করুন" : "Save & Lock PDF"}
                    </span>
                  </button>
                </div>
              )}

              {/* Letterhead Footer */}
              <div className="border-t border-slate-300 pt-2.5 text-center text-[8.5px] text-slate-500 font-serif leading-relaxed font-bold relative z-10">
                <p>
                  Tel: 04-2959731, Fax: 04-2959732, P.O Box: 181244, Deira, Dubai
                  - United Arab Emirates
                </p>
                <p className="text-[#ED1C24]">
                  E-mail: pestcontrol@alwafagroupuae.com, wafastaruae@yahoo.com
                  | Website: www.alwafagroupuae.com
                </p>
              </div>
            </div>
          )
        ) : (
          /* Lightweight off-screen placeholder locking measured pixel height for zero scroll-jump */
          <div
            className="bg-[#FFFDF3] border-2 border-slate-300 rounded-xl p-6 flex flex-col justify-between text-slate-400"
            style={{ height: `${measuredHeightRef.current}px`, contain: "strict" }}
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <span className="font-mono text-xs font-bold">
                #{index + 1} • {facilityName}
              </span>
              <span className="font-mono text-xs">SL: {slNo}</span>
            </div>
            <div className="text-center font-mono text-xs py-12">
              {language === "bn" ? "রিপোর্ট লোড হচ্ছে..." : "Loading report sheet..."}
            </div>
            <div className="border-t border-slate-200 pt-3 text-center text-[10px]">
              AL WAFA STAR Pest Control Services
            </div>
          </div>
        )}
      </div>
    );
  },
);

LazyReportSheetCard.displayName = "LazyReportSheetCard";

export default function StackedPdfViewerModal({
  title,
  reports,
  language,
  onClose,
  onSaveReport,
  canEdit = true,
}: StackedPdfViewerModalProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPrintingAll, setIsPrintingAll] = useState(false);

  const [monthFilter, setMonthFilter] = useState<string>("All");
  const [emirateFilter, setEmirateFilter] = useState<string>("All");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [unlockedKeys, setUnlockedKeys] = useState<string[]>([]);
  const [jumpTargetIndex, setJumpTargetIndex] = useState<number | null>(null);
  const [isAutoScrolling, setIsAutoScrolling] = useState(false);
  const [scrollSpeedIndex, setScrollSpeedIndex] = useState(1); // Default 1x (85 px/sec)
  const scrollSpeedRef = useRef(AUTO_SCROLL_SPEEDS[1].pxPerSec);

  useEffect(() => {
    scrollSpeedRef.current = AUTO_SCROLL_SPEEDS[scrollSpeedIndex].pxPerSec;
  }, [scrollSpeedIndex]);

  const handleSetUnlocked = useCallback((key: string, unlocked: boolean) => {
    if (unlocked) {
      setIsAutoScrolling(false);
    }
    setUnlockedKeys((prev) =>
      unlocked
        ? prev.includes(key)
          ? prev
          : [...prev, key]
        : prev.filter((k) => k !== key),
    );
  }, []);

  const handleRegisterNode = useCallback((i: number, node: HTMLDivElement | null) => {
    itemRefs.current[i] = node;
  }, []);

  const isMultiReportView = reports.length > 1;

  // Always order newest / last-created reports first at the top, descending to older reports
  const sortedReports = useMemo(() => {
    return [...reports].sort((a, b) => {
      const dateA = getSortDateNumber(a.dateOfOperation || (a as any).date);
      const dateB = getSortDateNumber(b.dateOfOperation || (b as any).date);
      if (dateA !== dateB) {
        return dateB - dateA;
      }

      const serialA = parseInt(extractCleanSerial(a, "0"), 10) || 0;
      const serialB = parseInt(extractCleanSerial(b, "0"), 10) || 0;
      if (serialA !== serialB) {
        return serialB - serialA;
      }

      const timeA = parseTimeToMinutes(a.startTime || "");
      const timeB = parseTimeToMinutes(b.startTime || "");
      if (timeA !== timeB) {
        return timeB - timeA;
      }

      const updA = typeof a.updatedAt === "number" ? a.updatedAt : 0;
      const updB = typeof b.updatedAt === "number" ? b.updatedAt : 0;
      if (updA !== updB) {
        return updB - updA;
      }

      return String(b.id || "").localeCompare(String(a.id || ""));
    });
  }, [reports]);

  const availableEmirates = useMemo(() => {
    const seen = new Set(STANDARD_EMIRATES.map((e) => e.toLowerCase()));
    const list = [...STANDARD_EMIRATES];
    sortedReports.forEach((r) => {
      const em = String(r.emirate || "").trim();
      if (em && !seen.has(em.toLowerCase())) {
        seen.add(em.toLowerCase());
        list.push(em);
      }
    });
    return list;
  }, [sortedReports]);

  const filteredReports = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const emTarget = emirateFilter.trim().toLowerCase();

    return sortedReports.filter((r) => {
      if (monthFilter !== "All") {
        const { month } = getReportMonthAndYear(r.dateOfOperation || (r as any).date);
        if (String(month) !== monthFilter) {
          return false;
        }
      }

      if (emirateFilter !== "All") {
        const rEm = String(r.emirate || "").trim().toLowerCase();
        if (rEm !== emTarget) {
          return false;
        }
      }

      if (q) {
        const facility = getFacilityDisplayName(r).toLowerCase();
        const serial = extractCleanSerial(r, "").toLowerCase();
        const ticket = String(r.ticketNo || "").toLowerCase();
        const idStr = String(r.id || "").toLowerCase();
        const contract = String(r.contractNo || "").toLowerCase();
        const emirate = String(r.emirate || "").toLowerCase();
        const opDate = String(r.dateOfOperation || (r as any).date || "").toLowerCase();
        const address = String(r.address || "").toLowerCase();

        if (
          !facility.includes(q) &&
          !serial.includes(q) &&
          !ticket.includes(q) &&
          !idStr.includes(q) &&
          !contract.includes(q) &&
          !emirate.includes(q) &&
          !opDate.includes(q) &&
          !address.includes(q)
        ) {
          return false;
        }
      }

      return true;
    });
  }, [sortedReports, monthFilter, emirateFilter, searchQuery]);

  const total = filteredReports.length;
  const hasActiveFilter =
    monthFilter !== "All" || emirateFilter !== "All" || searchQuery.trim() !== "";

  // Keep itemRefs length aligned without resetting scroll on inline saves
  useEffect(() => {
    itemRefs.current = itemRefs.current.slice(0, filteredReports.length);
  }, [filteredReports.length]);

  // Reset scroll & activeIndex only when filter criteria change
  useEffect(() => {
    setIsAutoScrolling(false);
    itemRefs.current = [];
    setActiveIndex(0);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [monthFilter, emirateFilter, searchQuery]);

  // Continuous sub-pixel 60/120fps Auto-Scroll loop (no integer stair-stepping, no main-thread stalls)
  useEffect(() => {
    if (!isAutoScrolling || total === 0) return;
    const container = scrollContainerRef.current;
    if (!container) return;

    // If already at the very bottom when pressing Play, restart smoothly from top
    if (container.scrollTop + container.clientHeight >= container.scrollHeight - 4) {
      container.scrollTop = 0;
    }

    let rafId: number | null = null;
    let lastTs = performance.now();
    let expectedTop = container.scrollTop;
    let lastReadTop = container.scrollTop;

    const step = (ts: number) => {
      const dt = Math.min(Math.max(ts - lastTs, 0), 50);
      lastTs = ts;

      // Sync seamlessly if the user manually wheeled/dragged the scrollbar
      const currentScrollTop = container.scrollTop;
      if (Math.abs(currentScrollTop - lastReadTop) > 1.5) {
        expectedTop = currentScrollTop;
      }

      expectedTop += (scrollSpeedRef.current * dt) / 1000;
      container.scrollTop = expectedTop;
      lastReadTop = container.scrollTop;

      if (lastReadTop + container.clientHeight >= container.scrollHeight - 2) {
        setIsAutoScrolling(false);
        return;
      }
      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [isAutoScrolling, total]);

  // O(log N) binary-search scroll tracker throttled so scrolling never causes main-thread reflow breaks
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container || total <= 1) return;

    let rafId: number | null = null;
    let lastUpdateTs = 0;

    const handleScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        const now = performance.now();
        if (now - lastUpdateTs < 180) return;
        lastUpdateTs = now;

        const nodes = itemRefs.current;
        const len = nodes.length;
        if (len === 0) return;

        const containerTop = container.getBoundingClientRect().top + 24;
        let lo = 0;
        let hi = len - 1;
        let bestIdx = 0;
        let bestDist = Infinity;

        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          const node = nodes[mid];
          if (!node) {
            lo = mid + 1;
            continue;
          }
          const delta = node.getBoundingClientRect().top - containerTop;
          const absDelta = Math.abs(delta);
          if (absDelta < bestDist) {
            bestDist = absDelta;
            bestIdx = mid;
          }
          if (delta < 0) {
            lo = mid + 1;
          } else if (delta > 0) {
            hi = mid - 1;
          } else {
            break;
          }
        }

        setActiveIndex((prev) => (prev === bestIdx ? prev : bestIdx));
      });
    };

    container.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      container.removeEventListener("scroll", handleScroll);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [total]);

  const jumpToReport = (targetIndex: number) => {
    const clamped = Math.max(0, Math.min(targetIndex, total - 1));
    setActiveIndex(clamped);
    setJumpTargetIndex(clamped);
    // Slight defer lets forced card render cleanly before scrolling
    window.requestAnimationFrame(() => {
      const targetNode = itemRefs.current[clamped];
      if (targetNode) {
        targetNode.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
  };

  const [isDownloadingBatch, setIsDownloadingBatch] = useState(false);

  const handleDownloadAllDirect = async () => {
    if (filteredReports.length === 0 || isDownloadingBatch || isPrintingAll) return;
    if (filteredReports.length === 1) {
      const single = filteredReports[0];
      const isEng = !!(single as any).rawEngineeringData;
      const html = isEng
        ? generateEngineeringHTML((single as any).rawEngineeringData, language)
        : generateReportHTML(single, language);
      await printHTMLContent(html, getReportPdfFilename(single));
      return;
    }
    setIsDownloadingBatch(true);
    try {
      await exportSelectedReportsBatch({
        reports: filteredReports,
        language,
        mode: "download",
      });
    } finally {
      setIsDownloadingBatch(false);
    }
  };

  const handlePrintAll = async () => {
    if (filteredReports.length === 0 || isPrintingAll || isDownloadingBatch) return;
    setIsPrintingAll(true);
    try {
      if (filteredReports.length === 1) {
        await handlePrintSingle(filteredReports[0]);
      } else {
        const bulkHtml = generateBulkBrowserPrintReportsHTML(filteredReports, language);
        await printHTMLContent(bulkHtml, title);
      }
    } finally {
      setIsPrintingAll(false);
    }
  };

  const handlePrintSingle = useCallback(async (report: ReportItem) => {
    const isEng = !!(report as any).rawEngineeringData;
    const html = isEng
      ? generateEngineeringHTML((report as any).rawEngineeringData, language)
      : generateBrowserPrintReportHTML(report, language);
    await printHTMLContent(html, getReportPdfFilename(report));
  }, [language]);

  const dropdownItems = useMemo(
    () =>
      filteredReports.map((r, idx) => ({
        id: r.id,
        label: `#${idx + 1} • ${getFacilityDisplayName(r)} (SL ${getReportSerial(r, idx)})`,
      })),
    [filteredReports],
  );

  const monthOptions = STACKED_MONTH_OPTIONS[language] || STACKED_MONTH_OPTIONS.en;

  return (
    <div className="fixed inset-0 z-[125] flex items-center justify-center p-2 sm:p-4 bg-slate-950/85 animate-fadeIn font-sans">
      <div className="bg-[#FFFDF3] border-2 border-slate-900 max-w-5xl w-full h-[92vh] flex flex-col rounded-2xl overflow-hidden shadow-2xl relative text-slate-900 font-sans border-t-8 border-t-indigo-600">
        {/* Header Tools matching Dashboard Compliance Gateway */}
        <div className="p-3 sm:p-4 bg-slate-900 text-white flex flex-wrap justify-between items-center gap-2 no-print shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-rose-500 text-xs shrink-0">●</span>
            <span className="text-xs font-black tracking-widest font-mono text-slate-200 truncate">
              {language === "bn"
                ? "অপারেশন প্রুফ ভিউয়ার"
                : "AL WAFA STAR PDF COMPLIANCE GATEWAY"}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-indigo-500/20 border border-indigo-400/30 text-indigo-200 text-[10px] font-mono font-bold shrink-0">
              {hasActiveFilter ? `${total} / ${reports.length}` : title}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full">
            {/* Quick Jump & Prev/Next */}
            {total > 1 && (
              <div className="flex items-center gap-1 bg-slate-800 border border-slate-700 rounded-xl px-1.5 py-1">
                <button
                  type="button"
                  disabled={activeIndex <= 0}
                  onClick={() => jumpToReport(activeIndex - 1)}
                  className="p-1 rounded-lg bg-slate-900 hover:bg-slate-700 disabled:opacity-40 text-slate-200 cursor-pointer disabled:cursor-not-allowed transition"
                  title={language === "bn" ? "আগের রিপোর্ট" : "Previous Report"}
                >
                  <ChevronUp className="w-3.5 h-3.5" />
                </button>
                <select
                  value={activeIndex}
                  onChange={(e) => jumpToReport(Number(e.target.value))}
                  className="bg-slate-900 text-slate-100 text-[11px] font-bold rounded-lg px-2 py-1 border border-slate-700 outline-none max-w-[165px] sm:max-w-[230px] cursor-pointer"
                >
                  {dropdownItems.map((item, idx) => (
                    <option key={`${item.id}-${idx}`} value={idx}>
                      {item.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={activeIndex >= total - 1}
                  onClick={() => jumpToReport(activeIndex + 1)}
                  className="p-1 rounded-lg bg-slate-900 hover:bg-slate-700 disabled:opacity-40 text-slate-200 cursor-pointer disabled:cursor-not-allowed transition"
                  title={language === "bn" ? "পরের রিপোর্ট" : "Next Report"}
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={handleDownloadAllDirect}
              disabled={total === 0 || isPrintingAll || isDownloadingBatch}
              className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-black rounded-xl text-xs flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed transition duration-150 shadow border border-emerald-500/40"
            >
              <Download className="w-3.5 h-3.5" />
              <span>
                {isDownloadingBatch
                  ? language === "bn"
                    ? "ডাউনলোড হচ্ছে..."
                    : "Downloading..."
                  : total === 1
                    ? language === "bn"
                      ? "PDF ডাউনলোড"
                      : "Download PDF"
                    : language === "bn"
                      ? `সব PDF ডাউনলোড (${total})`
                      : `Download All (${total})`}
              </span>
            </button>

            <button
              type="button"
              onClick={handlePrintAll}
              disabled={total === 0 || isPrintingAll || isDownloadingBatch}
              className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-white font-black rounded-xl text-xs flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed transition duration-150 shadow border border-slate-700"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>
                {isPrintingAll
                  ? language === "bn"
                    ? "প্রিন্ট হচ্ছে..."
                    : "Preparing..."
                  : total === 1
                    ? language === "bn"
                      ? "ব্রাউজার প্রিন্ট / PDF"
                      : "Browser Print"
                    : language === "bn"
                      ? "সব প্রিন্ট / PDF"
                      : "Browser Print All"}
              </span>
            </button>

            {/* Filter controls between Browser Print All and Close */}
            {isMultiReportView && (
              <>
                {/* All Months Filter */}
                <div className="relative text-xs">
                  <span className="absolute inset-y-0 left-0 flex items-center pl-2.5 pointer-events-none text-slate-400">
                    <Calendar className="w-3.5 h-3.5" />
                  </span>
                  <select
                    value={monthFilter}
                    onChange={(e) => setMonthFilter(e.target.value)}
                    aria-label="Filter by month"
                    className="bg-slate-800 border border-slate-700 text-slate-100 text-xs font-bold pl-8 pr-2.5 py-2 rounded-xl outline-none cursor-pointer focus:border-indigo-400 transition"
                  >
                    {monthOptions.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* All Emirates Filter */}
                <select
                  value={emirateFilter}
                  onChange={(e) => setEmirateFilter(e.target.value)}
                  aria-label="Filter by emirate"
                  className="bg-slate-800 border border-slate-700 text-slate-100 text-xs font-bold px-3 py-2 rounded-xl outline-none cursor-pointer focus:border-indigo-400 transition"
                >
                  <option value="All">
                    {language === "bn"
                      ? "সব এমিরেট"
                      : language === "ar"
                        ? "جميع الإمارات"
                        : "All Emirates"}
                  </option>
                  {availableEmirates.map((em) => (
                    <option key={em} value={em}>
                      {em}
                    </option>
                  ))}
                </select>

                {/* Search Input */}
                <div className="relative flex-1 min-w-[170px] sm:flex-initial sm:w-48 text-xs">
                  <span className="absolute inset-y-0 left-0 flex items-center pl-2.5 pointer-events-none text-slate-400">
                    <Search className="w-3.5 h-3.5" />
                  </span>
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={
                      language === "bn"
                        ? "ক্লিনিক বা সিরিয়াল খুঁজুন..."
                        : language === "ar"
                          ? "البحث عن العيادات..."
                          : "Search clinics, SL..."
                    }
                    className="w-full bg-slate-800 border border-slate-700 text-slate-100 placeholder-slate-400 text-xs font-semibold pl-8 pr-7 py-2 rounded-xl outline-none focus:border-indigo-400 transition"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      className="absolute inset-y-0 right-0 flex items-center pr-2 text-slate-400 hover:text-white cursor-pointer"
                      aria-label="Clear search"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </>
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 px-3 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl cursor-pointer flex items-center gap-1 text-xs font-bold border border-slate-700"
            >
              <X className="w-4 h-4" />
              <span>
                {language === "bn" ? "বন্ধ" : "Close"}
              </span>
            </button>

            {/* 3 Compact Auto-Scroll Controls on the right: Speed Down, Auto-Scroll Play/Pause, Speed Up */}
            {total > 0 && (
              <div className="ml-auto flex items-center gap-1 bg-slate-800 border border-slate-700 rounded-xl p-1 shrink-0">
                <button
                  type="button"
                  disabled={scrollSpeedIndex <= 0}
                  onClick={() => setScrollSpeedIndex((i) => Math.max(0, i - 1))}
                  className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-700 disabled:opacity-40 text-slate-200 cursor-pointer disabled:cursor-not-allowed transition"
                  title={
                    language === "bn"
                      ? "স্ক্রল স্পিড কমান"
                      : "Decrease scroll speed"
                  }
                  aria-label="Decrease scroll speed"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => setIsAutoScrolling((prev) => !prev)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-black flex items-center gap-1.5 cursor-pointer transition border ${
                    isAutoScrolling
                      ? "bg-emerald-500 hover:bg-emerald-400 text-slate-950 border-emerald-400 shadow"
                      : "bg-slate-900 hover:bg-indigo-600/30 text-slate-100 border-slate-700 hover:border-indigo-400/60"
                  }`}
                  title={
                    isAutoScrolling
                      ? language === "bn"
                        ? "অটো স্ক্রল থামান"
                        : "Pause auto-scroll"
                      : language === "bn"
                        ? "সব PDF স্মুথলি অটো স্ক্রল করুন"
                        : "Auto-scroll all PDFs smoothly"
                  }
                >
                  {isAutoScrolling ? (
                    <Pause className="w-3.5 h-3.5" />
                  ) : (
                    <Play className="w-3.5 h-3.5" />
                  )}
                  <span className="font-mono">
                    {AUTO_SCROLL_SPEEDS[scrollSpeedIndex].label}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={scrollSpeedIndex >= AUTO_SCROLL_SPEEDS.length - 1}
                  onClick={() =>
                    setScrollSpeedIndex((i) =>
                      Math.min(AUTO_SCROLL_SPEEDS.length - 1, i + 1),
                    )
                  }
                  className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-700 disabled:opacity-40 text-slate-200 cursor-pointer disabled:cursor-not-allowed transition"
                  title={
                    language === "bn"
                      ? "স্ক্রল স্পিড বাড়ান"
                      : "Increase scroll speed"
                  }
                  aria-label="Increase scroll speed"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Sandbox Print Tip matching Dashboard */}
        <div className="px-5 py-2.5 bg-indigo-50 border-b border-indigo-200 text-indigo-900 text-[11px] font-bold flex items-center justify-between gap-2 no-print shrink-0">
          <div className="flex items-center gap-2">
            <span className="text-sm">💡</span>
            <p className="leading-normal">
              {total === 1
                ? language === "bn"
                  ? "ইন্টারনেট ব্রাউজার থেকে সরাসরি PDF ডাউনলোড করতে উপরের প্রিন্ট বাটনে চাপ দিন। কোনো কারণে পপআপ বা উইন্ডো না খুললে, স্ক্রীনের উপরে ডানে থাকা 'Open in New Tab' বাটনে ক্লিক করে অ্যাপটি খুলুন।"
                  : "To download as PDF, click print and choose 'Save as PDF'. If the print layout is blocked, please click the native 'Open in New Tab' portal launcher on the top right."
                : language === "bn"
                  ? `নিচের দিকে স্ক্রল করে একসাথে ${total}টি রিপোর্ট একের পর এক দেখুন (সর্বশেষ রিপোর্ট সবার উপরে)। প্রিন্ট বা PDF সেভ করতে 'সব প্রিন্ট' অথবা প্রতিটি রিপোর্টের পাশে থাকা 'প্রিন্ট' বাটনে চাপ দিন।`
                  : `Scroll smoothly below to inspect all ${total} reports stacked newest-first. Use 'Browser Print All' or any card's 'Print' button to save as PDF.`}
            </p>
          </div>
        </div>

        {/* Smooth Native Scroll Viewport (Dashboard Cream Paper Style) */}
        <div
          ref={scrollContainerRef}
          className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 md:p-8 space-y-8 bg-[#FFFDF3]"
          style={{ WebkitOverflowScrolling: "touch", willChange: "scroll-position" }}
        >
          {filteredReports.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-slate-900/10 flex items-center justify-center text-slate-600">
                <Search className="w-6 h-6" />
              </div>
              <p className="text-sm font-black text-slate-700">
                {language === "bn"
                  ? "এই ফিল্টার অনুযায়ী কোনো রিপোর্ট পাওয়া যায়নি।"
                  : "No reports matched your selected filters."}
              </p>
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setMonthFilter("All");
                    setEmirateFilter("All");
                    setSearchQuery("");
                  }}
                  className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl cursor-pointer transition"
                >
                  {language === "bn" ? "সব ফিল্টার রিসেট করুন" : "Reset Filters"}
                </button>
              )}
            </div>
          ) : (
            filteredReports.map((report, idx) => {
              const rKey = `${report.id || idx}`;
              const isUnlocked = unlockedKeys.includes(rKey);
              return (
                <LazyReportSheetCard
                  key={`${rKey}-${idx}`}
                  report={report}
                  reportKey={rKey}
                  index={idx}
                  total={total}
                  language={language}
                  scrollRootRef={scrollContainerRef}
                  forceRender={idx === jumpTargetIndex || isUnlocked}
                  canEdit={canEdit}
                  isUnlocked={isUnlocked}
                  onSetUnlocked={handleSetUnlocked}
                  onSaveReport={onSaveReport}
                  onRegisterNode={handleRegisterNode}
                  onPrintSingle={handlePrintSingle}
                />
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
