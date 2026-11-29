import React, { useMemo, useRef, useState } from "react";
import {
  Upload,
  FileText,
  AlertTriangle,
  CheckCircle2,
  Trash2,
  Save,
  ChevronDown,
  ChevronUp,
  Search,
  Calendar,
  ArrowUpDown,
  Eye,
  Edit3,
  CopyCheck,
  X,
  Plus,
} from "lucide-react";
import {
  AppUser,
  LocationRegistryItem,
  ReportItem,
  getCurrentUserPermissions,
} from "../types";
import {
  ParsedPdfDraft,
  convertDraftToReportItem,
  findDuplicateReportMatch,
  parsePdfReportToDraft,
} from "../utils/pdfReportParser";

interface PdfReportImportHubProps {
  reports: ReportItem[];
  locations?: LocationRegistryItem[];
  language: "en" | "ar" | "bn";
  isDark: boolean;
  loggedInUser?: AppUser | null;
  onImportReports: (newReports: ReportItem[]) => Promise<void> | void;
  onViewReport: (report: ReportItem) => void;
  onEditReport?: (report: ReportItem) => void;
  onDeleteReport?: (id: string) => Promise<void> | void;
}

const ALL_EMIRATES = [
  "Dubai",
  "Ajman",
  "Sharjah",
  "Umm Al Quwain",
  "Ras Al Khaimah",
  "Fujairah",
  "Abu Dhabi",
];

const MONTHS_BY_LANG = {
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

const extractYearAndMonth = (dateStr?: string) => {
  if (!dateStr) return { year: -1, month: -1 };
  const m = String(dateStr).trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) {
    return { year: parseInt(m[1], 10), month: parseInt(m[2], 10) };
  }
  const d = new Date(dateStr);
  if (!isNaN(d.getTime())) {
    return { year: d.getFullYear(), month: d.getMonth() + 1 };
  }
  return { year: -1, month: -1 };
};

const extractNumericSerial = (report: ReportItem): number => {
  const raw = String(report.ticketNo || report.id || "");
  const repMatch = raw.match(/^REP-(\d+)/i);
  if (repMatch?.[1]) return parseInt(repMatch[1], 10);
  const digits = raw.replace(/\D/g, "");
  if (digits) return parseInt(digits.slice(0, 10), 10);
  return 0;
};

export default function PdfReportImportHub({
  reports,
  locations = [],
  language,
  isDark,
  loggedInUser: propUser,
  onImportReports,
  onViewReport,
  onEditReport,
  onDeleteReport,
}: PdfReportImportHubProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loggedInUser = useMemo(() => {
    if (propUser) return propUser;
    try {
      const raw =
        localStorage.getItem("ALW_STAR_LOGGED_IN_USER") ||
        sessionStorage.getItem("ALW_STAR_LOGGED_IN_USER");
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }, [propUser]);

  const perms = getCurrentUserPermissions();
  const canSaveImports = perms.canCreateReport || perms.canEditReport;

  const userAllowedEmirates: string[] = Array.isArray(loggedInUser?.allowedEmirates)
    ? loggedInUser.allowedEmirates
    : [];
  const hasRegionalRestriction =
    loggedInUser?.role !== "Admin" && userAllowedEmirates.length > 0;

  const permittedEmirates = useMemo(() => {
    if (!hasRegionalRestriction) return ALL_EMIRATES;
    return ALL_EMIRATES.filter((em) =>
      userAllowedEmirates.some((allowed) => allowed.toLowerCase() === em.toLowerCase()),
    );
  }, [hasRegionalRestriction, userAllowedEmirates]);

  const [isDragOver, setIsDragOver] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [parseProgress, setParseProgress] = useState<{
    current: number;
    total: number;
    filename: string;
  } | null>(null);
  const [drafts, setDrafts] = useState<ParsedPdfDraft[]>([]);
  const [selectedDraftIds, setSelectedDraftIds] = useState<Set<string>>(new Set());
  const [expandedRawIds, setExpandedRawIds] = useState<Set<string>>(new Set());
  const [expandedExtraIds, setExpandedExtraIds] = useState<Set<string>>(new Set());
  const [isSavingDrafts, setIsSavingDrafts] = useState(false);
  const [hubNotice, setHubNotice] = useState<{
    type: "success" | "warning" | "error";
    text: string;
  } | null>(null);

  // Archive filters
  const [archiveSearch, setArchiveSearch] = useState("");
  const [archiveMonth, setArchiveMonth] = useState<string>("All");
  const [archiveYear, setArchiveYear] = useState<string>("All");
  const [archiveEmirate, setArchiveEmirate] = useState<string>("All");
  const [archiveSort, setArchiveSort] = useState<"serial_desc" | "serial_asc" | "date_desc">(
    "serial_desc",
  );
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [pendingDuplicatePrompts, setPendingDuplicatePrompts] = useState<ParsedPdfDraft[]>([]);
  const [pendingSaveOnAllow, setPendingSaveOnAllow] = useState<boolean>(false);
  const [dupDecisionStats, setDupDecisionStats] = useState<{ allowed: number; skipped: number }>({
    allowed: 0,
    skipped: 0,
  });

  const showNotice = (type: "success" | "warning" | "error", text: string) => {
    setHubNotice({ type, text });
    setTimeout(() => {
      setHubNotice((curr) => (curr?.text === text ? null : curr));
    }, 5000);
  };

  const constrainEmirateForUser = (detectedEmirate: string): string => {
    if (!hasRegionalRestriction || permittedEmirates.length === 0) {
      return detectedEmirate;
    }
    const match = permittedEmirates.find(
      (p) => p.toLowerCase() === String(detectedEmirate || "").toLowerCase(),
    );
    return match || permittedEmirates[0];
  };

  const processPdfFiles = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList || []);
    const pdfFiles = incoming.filter(
      (f) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"),
    );

    if (pdfFiles.length === 0) {
      showNotice(
        "warning",
        language === "bn"
          ? "দয়া করে শুধুমাত্র .pdf ফাইল নির্বাচন করুন।"
          : "Please select or drop valid .pdf files.",
      );
      return;
    }

    if (pdfFiles.length < incoming.length) {
      showNotice(
        "warning",
        language === "bn"
          ? `${incoming.length - pdfFiles.length} টি নন-PDF ফাইল বাদ দেওয়া হয়েছে।`
          : `Skipped ${incoming.length - pdfFiles.length} non-PDF file(s).`,
      );
    }

    setIsParsing(true);
    const nonDuplicateBatch: ParsedPdfDraft[] = [];
    const duplicateBatch: ParsedPdfDraft[] = [];

    const existingQueueAsReports: ReportItem[] = drafts.map((d) => ({
      id: `QUEUE-${d.draftId}`,
      ticketNo: d.slNo,
      facilityName: d.facilityName,
      dateOfOperation: d.dateOfOperation,
      emirate: d.emirate,
      contractNo: d.contractNo,
      __isDraftQueue: true,
    } as any));

    try {
      for (let i = 0; i < pdfFiles.length; i++) {
        const file = pdfFiles[i];
        setParseProgress({
          current: i + 1,
          total: pdfFiles.length,
          filename: file.name,
        });

        try {
          const parsed = await parsePdfReportToDraft(
            file,
            [...reports, ...existingQueueAsReports],
            locations,
          );
          const adjustedEmirate = constrainEmirateForUser(parsed.emirate);
          const draftItem: ParsedPdfDraft = {
            ...parsed,
            emirate: adjustedEmirate,
          };

          // Track within the same upload batch so identical files dropped together are also caught
          existingQueueAsReports.push({
            id: `QUEUE-${draftItem.draftId}`,
            ticketNo: draftItem.slNo,
            facilityName: draftItem.facilityName,
            dateOfOperation: draftItem.dateOfOperation,
            emirate: draftItem.emirate,
            contractNo: draftItem.contractNo,
            __isDraftQueue: true,
          } as any);

          if (draftItem.duplicateMatch) {
            duplicateBatch.push(draftItem);
          } else {
            nonDuplicateBatch.push(draftItem);
          }
        } catch (err) {
          console.error(`Failed to parse PDF ${file.name}:`, err);
          const fallbackFacility = file.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ").trim();
          const fallbackDate = new Date().toISOString().split("T")[0];
          const fallbackDup = findDuplicateReportMatch(
            { slNo: "", dateOfOperation: fallbackDate, facilityName: fallbackFacility },
            [...reports, ...existingQueueAsReports],
          );
          const fallbackDraft: ParsedPdfDraft = {
            draftId: `DRAFT-${Date.now()}-${i}`,
            fileName: file.name,
            fileSizeBytes: file.size,
            pageCount: 0,
            rawText: "Unable to read PDF structure automatically. Fill fields manually.",
            isScannedOrImageOnly: true,
            confidence: "low",
            confidenceReasons: ["PDF read error - manual entry required"],
            duplicateMatch: fallbackDup,
            slNo: "",
            dateOfOperation: fallbackDate,
            startTime: "09:00 AM",
            endTime: "10:00 AM",
            contractNo: "CON-PRE-2026",
            facilityName: fallbackFacility,
            mobile: "+971 50 0000000",
            email: "pestcontrol@alwafagroupuae.com",
            address: permittedEmirates[0] || "Dubai",
            emirate: permittedEmirates[0] || "Dubai",
            workStatus: "Completed",
            categories: ["GPC"],
            areas: [],
            methods: ["Spraying"],
            chemicals: [],
            technicianName: "AL WAFA Specialist",
            sanitation: "Good",
            proofing: "Good",
            sanitationRemarks: "No remarks.",
            proofingRemarks: "No remarks.",
            recommendations: ["Keep environmental water inlets airtight and sanitization channels active."],
            billingAmount: 0,
            isFreeService: true,
            reportText: `Manual entry for ${file.name}`,
          };
          if (fallbackDraft.duplicateMatch) {
            duplicateBatch.push(fallbackDraft);
          } else {
            nonDuplicateBatch.push(fallbackDraft);
          }
        }
      }

      if (nonDuplicateBatch.length > 0) {
        setDrafts((prev) => [...nonDuplicateBatch, ...prev]);
        setSelectedDraftIds((prev) => {
          const next = new Set(prev);
          nonDuplicateBatch.forEach((d) => next.add(d.draftId));
          return next;
        });
      }

      if (duplicateBatch.length > 0) {
        setPendingSaveOnAllow(false);
        setDupDecisionStats({ allowed: 0, skipped: 0 });
        setPendingDuplicatePrompts((prev) => [...prev, ...duplicateBatch]);
      } else if (nonDuplicateBatch.length > 0) {
        showNotice(
          "success",
          language === "bn"
            ? `${nonDuplicateBatch.length} টি PDF ফাইল খসড়া কিউতে লোড হয়েছে। যাচাই করে সেভ করুন।`
            : `Parsed ${nonDuplicateBatch.length} PDF report(s) into the review queue.`,
        );
      }
    } finally {
      setIsParsing(false);
      setParseProgress(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      processPdfFiles(e.dataTransfer.files);
    }
  };

  const updateDraftField = <K extends keyof ParsedPdfDraft>(
    draftId: string,
    field: K,
    value: ParsedPdfDraft[K],
  ) => {
    setDrafts((prev) =>
      prev.map((d) => {
        if (d.draftId !== draftId) return d;
        const updated = { ...d, [field]: value };
        if (field === "slNo" || field === "dateOfOperation" || field === "facilityName") {
          updated.duplicateMatch = findDuplicateReportMatch(
            {
              slNo: updated.slNo,
              dateOfOperation: updated.dateOfOperation,
              facilityName: updated.facilityName,
            },
            reports,
          );
          updated.userAllowedDuplicate = false;
        }
        return updated;
      }),
    );
  };

  const removeDraft = (draftId: string) => {
    setDrafts((prev) => prev.filter((d) => d.draftId !== draftId));
    setSelectedDraftIds((prev) => {
      const next = new Set(prev);
      next.delete(draftId);
      return next;
    });
  };

  const toggleRawViewer = (draftId: string) => {
    setExpandedRawIds((prev) => {
      const next = new Set(prev);
      if (next.has(draftId)) next.delete(draftId);
      else next.add(draftId);
      return next;
    });
  };

  const toggleExtraFields = (draftId: string) => {
    setExpandedExtraIds((prev) => {
      const next = new Set(prev);
      if (next.has(draftId)) next.delete(draftId);
      else next.add(draftId);
      return next;
    });
  };

  const commitDraftsDirectly = async (targetDrafts: ParsedPdfDraft[]) => {
    if (targetDrafts.length === 0) return;
    setIsSavingDrafts(true);
    try {
      const converted: ReportItem[] = targetDrafts.map((d, idx) =>
        convertDraftToReportItem(d, loggedInUser, idx),
      );
      await onImportReports(converted);

      const savedIds = new Set(targetDrafts.map((d) => d.draftId));
      setDrafts((prev) => prev.filter((d) => !savedIds.has(d.draftId)));
      setSelectedDraftIds((prev) => {
        const next = new Set(prev);
        savedIds.forEach((id) => next.delete(id));
        return next;
      });

      showNotice(
        "success",
        language === "bn"
          ? `${converted.length} টি রিপোর্ট সফলভাবে ডাটাবেসে সেভ হয়েছে!`
          : `Imported ${converted.length} report(s) into the main registry.`,
      );
    } catch (err) {
      console.error("Error importing drafts:", err);
      showNotice(
        "error",
        language === "bn"
          ? "রিপোর্ট সংরক্ষণ করতে সমস্যা হয়েছে।"
          : "Failed to save imported drafts.",
      );
    } finally {
      setIsSavingDrafts(false);
    }
  };

  const saveDraftsToRegistry = async (targetDrafts: ParsedPdfDraft[]) => {
    if (!canSaveImports) {
      showNotice(
        "error",
        language === "bn"
          ? "আপনার অ্যাকাউন্টে রিপোর্ট সেভ করার অনুমতি নেই।"
          : "Your role does not have permission to save reports.",
      );
      return;
    }
    if (targetDrafts.length === 0 || isSavingDrafts) return;

    const unapprovedDuplicates = targetDrafts.filter(
      (d) => !!d.duplicateMatch && !d.userAllowedDuplicate,
    );
    const readyToSave = targetDrafts.filter(
      (d) => !d.duplicateMatch || !!d.userAllowedDuplicate,
    );

    if (readyToSave.length > 0) {
      await commitDraftsDirectly(readyToSave);
    }

    if (unapprovedDuplicates.length > 0) {
      setPendingSaveOnAllow(true);
      setDupDecisionStats({ allowed: 0, skipped: 0 });
      setPendingDuplicatePrompts(unapprovedDuplicates);
    }
  };

  const finalizeDupSummaryNotice = (allowed: number, skipped: number) => {
    if (allowed === 0 && skipped === 0) return;
    if (language === "bn") {
      showNotice(
        allowed > 0 ? "success" : "warning",
        `ডুপ্লিকেট যাচাই সম্পন্ন: ${allowed} টি এলাও করা হয়েছে এবং ${skipped} টি স্কিপ করে বাদ দেওয়া হয়েছে।`,
      );
    } else {
      showNotice(
        allowed > 0 ? "success" : "warning",
        `Duplicate check complete: ${allowed} allowed, ${skipped} skipped.`,
      );
    }
  };

  const handleAllowDuplicates = async (toAllow: ParsedPdfDraft[]) => {
    if (toAllow.length === 0) return;
    const allowIds = new Set(toAllow.map((d) => d.draftId));
    const marked = toAllow.map((d) => ({ ...d, userAllowedDuplicate: true }));

    if (pendingSaveOnAllow) {
      await commitDraftsDirectly(marked);
    } else {
      setDrafts((prev) => {
        const existingMap = new Map(prev.map((d) => [d.draftId, d]));
        const nextList = [...prev];
        marked.forEach((m) => {
          if (existingMap.has(m.draftId)) {
            const idx = nextList.findIndex((x) => x.draftId === m.draftId);
            if (idx >= 0) nextList[idx] = m;
          } else {
            nextList.unshift(m);
          }
        });
        return nextList;
      });
      setSelectedDraftIds((prev) => {
        const next = new Set(prev);
        marked.forEach((m) => next.add(m.draftId));
        return next;
      });
    }

    const nextAllowed = dupDecisionStats.allowed + marked.length;
    const nextSkipped = dupDecisionStats.skipped;
    setDupDecisionStats({ allowed: nextAllowed, skipped: nextSkipped });

    const remaining = pendingDuplicatePrompts.filter((d) => !allowIds.has(d.draftId));
    setPendingDuplicatePrompts(remaining);
    if (remaining.length === 0) {
      setPendingSaveOnAllow(false);
      finalizeDupSummaryNotice(nextAllowed, nextSkipped);
    }
  };

  const handleSkipDuplicates = (toSkip: ParsedPdfDraft[]) => {
    if (toSkip.length === 0) return;
    const skipIds = new Set(toSkip.map((d) => d.draftId));

    // Remove from drafts queue if present (e.g. triggered from Save)
    setDrafts((prev) => prev.filter((d) => !skipIds.has(d.draftId)));
    setSelectedDraftIds((prev) => {
      const next = new Set(prev);
      skipIds.forEach((id) => next.delete(id));
      return next;
    });

    const nextAllowed = dupDecisionStats.allowed;
    const nextSkipped = dupDecisionStats.skipped + toSkip.length;
    setDupDecisionStats({ allowed: nextAllowed, skipped: nextSkipped });

    const remaining = pendingDuplicatePrompts.filter((d) => !skipIds.has(d.draftId));
    setPendingDuplicatePrompts(remaining);
    if (remaining.length === 0) {
      setPendingSaveOnAllow(false);
      finalizeDupSummaryNotice(nextAllowed, nextSkipped);
    }
  };

  // ==================== ARCHIVE FILTERING & SORTING ====================
  const serviceOnlyReports = useMemo(
    () => reports.filter((r) => !r.rawEngineeringData),
    [reports],
  );

  const availableYears = useMemo(() => {
    const years = new Set<string>([String(new Date().getFullYear())]);
    serviceOnlyReports.forEach((r) => {
      const { year } = extractYearAndMonth(r.dateOfOperation);
      if (year > 2000) years.add(String(year));
    });
    return Array.from(years).sort((a, b) => Number(b) - Number(a));
  }, [serviceOnlyReports]);

  const filteredArchiveReports = useMemo(() => {
    const q = archiveSearch.trim().toLowerCase();
    const list = serviceOnlyReports.filter((r) => {
      if (hasRegionalRestriction && permittedEmirates.length > 0) {
        const rEm = String(r.emirate || "").trim().toLowerCase();
        if (rEm && !permittedEmirates.some((e) => e.toLowerCase() === rEm)) {
          return false;
        }
      }

      if (archiveEmirate !== "All") {
        const rEm = String(r.emirate || "").trim().toLowerCase();
        if (rEm !== archiveEmirate.toLowerCase()) return false;
      }

      const { year, month } = extractYearAndMonth(r.dateOfOperation);
      if (archiveYear !== "All" && String(year) !== archiveYear) return false;
      if (archiveMonth !== "All" && String(month) !== archiveMonth) return false;

      if (q) {
        const fac = String(r.facilityName || "").toLowerCase();
        const ticket = String(r.ticketNo || "").toLowerCase();
        const id = String(r.id || "").toLowerCase();
        const contract = String(r.contractNo || "").toLowerCase();
        if (!fac.includes(q) && !ticket.includes(q) && !id.includes(q) && !contract.includes(q)) {
          return false;
        }
      }

      return true;
    });

    return [...list].sort((a, b) => {
      if (archiveSort === "serial_asc") {
        const sa = extractNumericSerial(a);
        const sb = extractNumericSerial(b);
        if (sa !== sb) return sa - sb;
        return String(a.ticketNo || a.id).localeCompare(String(b.ticketNo || b.id));
      }
      if (archiveSort === "serial_desc") {
        const sa = extractNumericSerial(a);
        const sb = extractNumericSerial(b);
        if (sa !== sb) return sb - sa;
        return String(b.ticketNo || b.id).localeCompare(String(a.ticketNo || a.id));
      }
      const dateA = String(a.dateOfOperation || "");
      const dateB = String(b.dateOfOperation || "");
      if (dateA !== dateB) return dateB.localeCompare(dateA);
      return extractNumericSerial(b) - extractNumericSerial(a);
    });
  }, [
    serviceOnlyReports,
    hasRegionalRestriction,
    permittedEmirates,
    archiveEmirate,
    archiveYear,
    archiveMonth,
    archiveSearch,
    archiveSort,
  ]);

  const cardSurface = isDark
    ? "bg-slate-900/80 border-slate-700/80 text-slate-100"
    : "bg-white border-slate-200 text-slate-900";
  const subSurface = isDark
    ? "bg-slate-950/70 border-slate-700/80 text-slate-200"
    : "bg-slate-50 border-slate-200 text-slate-800";
  const inputCls = isDark
    ? "bg-slate-950 border-slate-700 text-slate-100 placeholder-slate-500 focus:border-emerald-500"
    : "bg-white border-slate-300 text-slate-900 placeholder-slate-400 focus:border-emerald-600";

  const duplicateCount = drafts.filter((d) => !!d.duplicateMatch).length;
  const scannedCount = drafts.filter((d) => d.isScannedOrImageOnly).length;
  const selectedDraftsList = drafts.filter((d) => selectedDraftIds.has(d.draftId));

  return (
    <div className="space-y-6 select-none font-sans">
      {/* Notice Banner */}
      {hubNotice && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs font-semibold flex items-center justify-between gap-3 ${
            hubNotice.type === "success"
              ? isDark
                ? "bg-emerald-950/40 border-emerald-500/40 text-emerald-300"
                : "bg-emerald-50 border-emerald-200 text-emerald-800"
              : hubNotice.type === "warning"
                ? isDark
                  ? "bg-amber-950/40 border-amber-500/40 text-amber-300"
                  : "bg-amber-50 border-amber-200 text-amber-800"
                : isDark
                  ? "bg-rose-950/40 border-rose-500/40 text-rose-300"
                  : "bg-rose-50 border-rose-200 text-rose-800"
          }`}
        >
          <span>{hubNotice.text}</span>
          <button
            type="button"
            onClick={() => setHubNotice(null)}
            className="p-1 rounded hover:opacity-75 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ==================== 1. DRAG & DROP MULTI-PDF UPLOAD ZONE ==================== */}
      <section className={`border rounded-xl p-5 md:p-6 ${cardSurface}`}>
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4">
          <div>
            <h3 className="text-base font-bold tracking-tight">
              {language === "bn"
                ? "PDF রিপোর্ট ইম্পোর্ট হাব"
                : language === "ar"
                  ? "مركز استيراد تقارير PDF"
                  : "PDF Report Import Hub"}
            </h3>
            <p className={`text-xs mt-1 ${isDark ? "text-slate-400" : "text-slate-600"}`}>
              {language === "bn"
                ? "এক বা একাধিক সার্ভিস রিপোর্ট PDF ড্র্যাগ-এন্ড-ড্রপ বা আপলোড করুন — অফলাইনে স্বয়ংক্রিয়ভাবে ফিল্ড রিড করে ডাটাবেসে যুক্ত হবে।"
                : "Drop one or multiple PDF service reports to extract fields offline, review drafts, and commit them directly to the registry."}
            </p>
          </div>
          <div className={`text-xs font-mono tabular-nums ${isDark ? "text-slate-400" : "text-slate-500"}`}>
            <span>Offline PDF Engine</span>
            <span className="mx-2" aria-hidden="true">·</span>
            <span>{drafts.length} Drafts</span>
            <span className="mx-2" aria-hidden="true">·</span>
            <span>{serviceOnlyReports.length} Archived</span>
          </div>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDragOver(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDragOver(false);
          }}
          onDrop={handleDrop}
          onClick={() => !isParsing && fileInputRef.current?.click()}
          className={`border-2 border-dashed rounded-xl p-7 text-center transition-colors cursor-pointer ${
            isDragOver
              ? "border-emerald-500 bg-emerald-500/10"
              : isDark
                ? "border-slate-700 hover:border-slate-500 bg-slate-950/50"
                : "border-slate-300 hover:border-slate-400 bg-slate-50"
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,application/pdf"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                processPdfFiles(e.target.files);
              }
            }}
          />
          <Upload
            className={`w-8 h-8 mx-auto mb-2.5 ${
              isDragOver ? "text-emerald-500" : isDark ? "text-slate-400" : "text-slate-500"
            }`}
          />
          <p className="text-sm font-semibold">
            {language === "bn"
              ? "এখানে PDF ফাইলগুলো ড্র্যাগ করে ছেড়ে দিন অথবা ক্লিক করে সিলেক্ট করুন"
              : "Drag and drop .pdf reports here, or click to browse multiple files"}
          </p>
          <p className={`text-xs mt-1 ${isDark ? "text-slate-400" : "text-slate-500"}`}>
            {language === "bn"
              ? "সব পেজ অফলাইনে পার্স হবে · স্ক্যানড PDF-ও ম্যানুয়ালি এডিটযোগ্য খসড়া হিসেবে খুলবে"
              : "Multi-page extraction · Auto-detects serial, dates, facility, Emirate, chemicals & methods"}
          </p>
        </div>

        {isParsing && parseProgress && (
          <div className={`mt-4 border rounded-lg p-3.5 space-y-2 ${subSurface}`}>
            <div className="flex items-center justify-between text-xs font-semibold tabular-nums">
              <span className="truncate">
                {language === "bn"
                  ? `পার্স হচ্ছে ${parseProgress.current} / ${parseProgress.total}: ${parseProgress.filename}`
                  : `Parsing ${parseProgress.current} of ${parseProgress.total}: ${parseProgress.filename}`}
              </span>
              <span>
                {Math.round((parseProgress.current / Math.max(1, parseProgress.total)) * 100)}%
              </span>
            </div>
            <div className={`w-full h-1.5 rounded-full overflow-hidden ${isDark ? "bg-slate-800" : "bg-slate-200"}`}>
              <div
                className="h-full bg-emerald-500 transition-all duration-200"
                style={{
                  width: `${Math.round((parseProgress.current / Math.max(1, parseProgress.total)) * 100)}%`,
                }}
              />
            </div>
          </div>
        )}
      </section>

      {/* ==================== 2. INTERACTIVE DRAFT REVIEW & CORRECTION QUEUE ==================== */}
      {drafts.length > 0 && (
        <section className={`border rounded-xl p-5 md:p-6 space-y-4 ${cardSurface}`}>
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-slate-700/40">
            <div>
              <h4 className="text-sm font-bold">
                {language === "bn"
                  ? "খসড়া যাচাই ও সংশোধন কিউ"
                  : "Draft Review & Correction Queue"}
              </h4>
              <div className={`text-xs mt-1 font-mono tabular-nums ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                <span>{drafts.length} Pending</span>
                <span className="mx-2" aria-hidden="true">·</span>
                <span>{selectedDraftsList.length} Selected</span>
                {duplicateCount > 0 && (
                  <>
                    <span className="mx-2" aria-hidden="true">·</span>
                    <span className="text-amber-500 font-semibold">
                      {duplicateCount} Possible Duplicate{duplicateCount > 1 ? "s" : ""}
                    </span>
                  </>
                )}
                {scannedCount > 0 && (
                  <>
                    <span className="mx-2" aria-hidden="true">·</span>
                    <span className="text-rose-400 font-semibold">
                      {scannedCount} Scanned/Manual
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setDrafts([]);
                  setSelectedDraftIds(new Set());
                }}
                disabled={isSavingDrafts}
                className={`px-3 py-2 rounded-lg border text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                  isDark
                    ? "bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700"
                    : "bg-white border-slate-300 text-slate-700 hover:bg-slate-100"
                }`}
              >
                {language === "bn" ? "সব খসড়া মুছুন" : "Clear Queue"}
              </button>

              {selectedDraftsList.length > 0 && selectedDraftsList.length < drafts.length && (
                <button
                  type="button"
                  onClick={() => saveDraftsToRegistry(selectedDraftsList)}
                  disabled={isSavingDrafts || !canSaveImports}
                  className="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>
                    {language === "bn"
                      ? `নির্বাচিত (${selectedDraftsList.length}) সেভ করুন`
                      : `Save Selected (${selectedDraftsList.length})`}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => saveDraftsToRegistry(drafts)}
                disabled={isSavingDrafts || !canSaveImports}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>
                  {isSavingDrafts
                    ? language === "bn"
                      ? "সংরক্ষণ হচ্ছে..."
                      : "Importing..."
                    : language === "bn"
                      ? `সবগুলো ইম্পোর্ট করুন (${drafts.length})`
                      : `Import All Drafts (${drafts.length})`}
                </span>
              </button>
            </div>
          </div>

          <div className="space-y-4">
            {drafts.map((draft) => {
              const isSelected = selectedDraftIds.has(draft.draftId);
              const isRawOpen = expandedRawIds.has(draft.draftId);
              const isExtraOpen = expandedExtraIds.has(draft.draftId);
              const confColor =
                draft.confidence === "high"
                  ? "text-emerald-500"
                  : draft.confidence === "medium"
                    ? "text-amber-500"
                    : "text-rose-500";

              return (
                <div
                  key={draft.draftId}
                  className={`border rounded-xl p-4 space-y-3.5 ${subSurface}`}
                >
                  {/* Draft Card Top Row */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={(e) => {
                          setSelectedDraftIds((prev) => {
                            const next = new Set(prev);
                            if (e.target.checked) next.add(draft.draftId);
                            else next.delete(draft.draftId);
                            return next;
                          });
                        }}
                        className="w-4 h-4 mt-0.5 sm:mt-0 rounded border-slate-500 text-emerald-600 cursor-pointer shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-bold truncate flex items-center gap-1.5">
                          <FileText className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                          <span className="truncate">{draft.fileName}</span>
                        </div>
                        <div className={`text-[11px] font-mono tabular-nums mt-0.5 flex flex-wrap items-center gap-x-2 ${isDark ? "text-slate-400" : "text-slate-500"}`}>
                          <span>{draft.pageCount} page{draft.pageCount !== 1 ? "s" : ""}</span>
                          <span aria-hidden="true">·</span>
                          <span className={`font-semibold uppercase ${confColor}`}>
                            Confidence: {draft.confidence}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>ID Preview: REP-{draft.slNo ? draft.slNo.replace(/[^a-zA-Z0-9]/g, "") || "IMP" : "IMP"}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => toggleExtraFields(draft.draftId)}
                        className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                          isDark
                            ? "bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800"
                            : "bg-white border-slate-300 text-slate-700 hover:bg-slate-100"
                        }`}
                      >
                        {isExtraOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        <span>{language === "bn" ? "বিস্তারিত" : "Details"}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => toggleRawViewer(draft.draftId)}
                        className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                          isDark
                            ? "bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800"
                            : "bg-white border-slate-300 text-slate-700 hover:bg-slate-100"
                        }`}
                      >
                        {isRawOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        <span>{language === "bn" ? "র টেক্সট" : "Raw Extracted Text"}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => saveDraftsToRegistry([draft])}
                        disabled={isSavingDrafts || !canSaveImports}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>{language === "bn" ? "সেভ করুন" : "Save Draft"}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => removeDraft(draft.draftId)}
                        title={language === "bn" ? "সরান" : "Remove draft"}
                        className={`p-1.5 rounded-lg border cursor-pointer ${
                          isDark
                            ? "bg-slate-900 border-slate-700 text-rose-400 hover:bg-rose-950/40"
                            : "bg-white border-slate-300 text-rose-600 hover:bg-rose-50"
                        }`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Warning Banners for Scanned / Duplicate */}
                  {draft.isScannedOrImageOnly && (
                    <div
                      className={`px-3 py-2 rounded-lg border text-xs font-medium flex items-center gap-2 ${
                        isDark
                          ? "bg-rose-950/30 border-rose-500/40 text-rose-300"
                          : "bg-rose-50 border-rose-200 text-rose-800"
                      }`}
                    >
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>
                        {language === "bn"
                          ? "সতর্কতা: এটি স্ক্যান করা বা ইমেজ-ভিত্তিক PDF (কোনো সিলেক্টযোগ্য টেক্সট নেই)। সেভ করার আগে অনুগ্রহ করে ফিল্ডগুলো ম্যানুয়ালি পূরণ বা যাচাই করুন।"
                          : "Scanned / Image-Only PDF detected with no selectable text. Please verify and complete the fields manually before saving."}
                      </span>
                    </div>
                  )}

                  {draft.duplicateMatch && (
                    <div
                      className={`px-3 py-2 rounded-lg border text-xs font-medium flex items-center justify-between gap-2 ${
                        draft.userAllowedDuplicate
                          ? isDark
                            ? "bg-emerald-950/30 border-emerald-500/40 text-emerald-300"
                            : "bg-emerald-50 border-emerald-200 text-emerald-800"
                          : isDark
                            ? "bg-amber-950/30 border-amber-500/40 text-amber-300"
                            : "bg-amber-50 border-amber-200 text-amber-800"
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <CopyCheck className="w-4 h-4 shrink-0" />
                        <span>
                          {draft.userAllowedDuplicate
                            ? language === "bn"
                              ? "অনুমোদিত ডুপ্লিকেট (এলাও করা হয়েছে): "
                              : "Allowed Duplicate: "
                            : "Duplicate Warning "}
                          ({draft.duplicateMatch.reason}): Matches{" "}
                          <strong className="font-mono">{draft.duplicateMatch.matchedReportId}</strong>{" "}
                          ({draft.duplicateMatch.matchedFacility} · {draft.duplicateMatch.matchedDate}).
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Editable Core Fields Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
                    <div>
                      <label className={`block text-[11px] font-semibold mb-1 ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                        SL. No
                      </label>
                      <input
                        type="text"
                        value={draft.slNo}
                        onChange={(e) => updateDraftField(draft.draftId, "slNo", e.target.value)}
                        placeholder="e.g. 0308"
                        className={`w-full px-2.5 py-1.5 border rounded-lg text-xs font-mono tabular-nums outline-none ${inputCls}`}
                      />
                    </div>

                    <div>
                      <label className={`block text-[11px] font-semibold mb-1 ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                        Operation Date
                      </label>
                      <input
                        type="date"
                        value={draft.dateOfOperation}
                        onChange={(e) => updateDraftField(draft.draftId, "dateOfOperation", e.target.value)}
                        className={`w-full px-2.5 py-1.5 border rounded-lg text-xs font-mono tabular-nums outline-none ${inputCls}`}
                      />
                    </div>

                    <div className="lg:col-span-2">
                      <label className={`block text-[11px] font-semibold mb-1 ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                        Facility / Clinic Name
                      </label>
                      <input
                        type="text"
                        value={draft.facilityName}
                        onChange={(e) => updateDraftField(draft.draftId, "facilityName", e.target.value)}
                        placeholder="Clinic or Facility Name"
                        className={`w-full px-2.5 py-1.5 border rounded-lg text-xs font-semibold outline-none ${inputCls}`}
                      />
                    </div>

                    <div>
                      <label className={`block text-[11px] font-semibold mb-1 ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                        Emirate {hasRegionalRestriction ? "(Restricted)" : ""}
                      </label>
                      <select
                        value={draft.emirate}
                        onChange={(e) => updateDraftField(draft.draftId, "emirate", e.target.value)}
                        className={`w-full px-2.5 py-1.5 border rounded-lg text-xs font-semibold outline-none cursor-pointer ${inputCls}`}
                      >
                        {permittedEmirates.map((em) => (
                          <option key={em} value={em}>
                            {em}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className={`block text-[11px] font-semibold mb-1 ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                        Work Status
                      </label>
                      <select
                        value={draft.workStatus}
                        onChange={(e) =>
                          updateDraftField(
                            draft.draftId,
                            "workStatus",
                            e.target.value as "Completed" | "Partially Completed",
                          )
                        }
                        className={`w-full px-2.5 py-1.5 border rounded-lg text-xs font-semibold outline-none cursor-pointer ${inputCls}`}
                      >
                        <option value="Completed">Completed</option>
                        <option value="Partially Completed">Partially Completed</option>
                      </select>
                    </div>

                    <div className="sm:col-span-2 lg:col-span-6">
                      <label className={`block text-[11px] font-semibold mb-1 ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                        Address
                      </label>
                      <input
                        type="text"
                        value={draft.address}
                        onChange={(e) => updateDraftField(draft.draftId, "address", e.target.value)}
                        placeholder="Address / Location"
                        className={`w-full px-2.5 py-1.5 border rounded-lg text-xs outline-none ${inputCls}`}
                      />
                    </div>
                  </div>

                  {/* Compact Extracted Metadata Summary Line */}
                  <div className={`text-[11px] flex flex-wrap items-center gap-x-3 gap-y-1 ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                    <span>Contract: <strong className="font-mono">{draft.contractNo}</strong></span>
                    <span aria-hidden="true">·</span>
                    <span>Time: <strong className="font-mono tabular-nums">{draft.startTime} - {draft.endTime}</strong></span>
                    <span aria-hidden="true">·</span>
                    <span>Scope: <strong>{draft.categories.join(", ") || "GPC"}</strong></span>
                    <span aria-hidden="true">·</span>
                    <span>Chemicals: <strong className="tabular-nums">{draft.chemicals.length}</strong></span>
                    <span aria-hidden="true">·</span>
                    <span>Technician: <strong>{draft.technicianName}</strong></span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Billing:{" "}
                      <strong className="font-mono tabular-nums">
                        {draft.isFreeService ? "No Charge" : `${draft.billingAmount} AED`}
                      </strong>
                    </span>
                  </div>

                  {/* Expandable Additional Extracted Fields */}
                  {isExtraOpen && (
                    <div className={`pt-3 border-t grid grid-cols-1 md:grid-cols-3 gap-3 ${isDark ? "border-slate-800" : "border-slate-200"}`}>
                      <div>
                        <label className={`block text-[11px] font-semibold mb-1 ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                          Contract No
                        </label>
                        <input
                          type="text"
                          value={draft.contractNo}
                          onChange={(e) => updateDraftField(draft.draftId, "contractNo", e.target.value)}
                          className={`w-full px-2.5 py-1.5 border rounded-lg text-xs font-mono outline-none ${inputCls}`}
                        />
                      </div>
                      <div>
                        <label className={`block text-[11px] font-semibold mb-1 ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                          Start / End Time
                        </label>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={draft.startTime}
                            onChange={(e) => updateDraftField(draft.draftId, "startTime", e.target.value)}
                            className={`w-1/2 px-2 py-1.5 border rounded-lg text-xs font-mono outline-none ${inputCls}`}
                          />
                          <input
                            type="text"
                            value={draft.endTime}
                            onChange={(e) => updateDraftField(draft.draftId, "endTime", e.target.value)}
                            className={`w-1/2 px-2 py-1.5 border rounded-lg text-xs font-mono outline-none ${inputCls}`}
                          />
                        </div>
                      </div>
                      <div>
                        <label className={`block text-[11px] font-semibold mb-1 ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                          Technician Name
                        </label>
                        <input
                          type="text"
                          value={draft.technicianName}
                          onChange={(e) => updateDraftField(draft.draftId, "technicianName", e.target.value)}
                          className={`w-full px-2.5 py-1.5 border rounded-lg text-xs outline-none ${inputCls}`}
                        />
                      </div>
                      <div>
                        <label className={`block text-[11px] font-semibold mb-1 ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                          Phone / Mobile
                        </label>
                        <input
                          type="text"
                          value={draft.mobile}
                          onChange={(e) => updateDraftField(draft.draftId, "mobile", e.target.value)}
                          className={`w-full px-2.5 py-1.5 border rounded-lg text-xs font-mono outline-none ${inputCls}`}
                        />
                      </div>
                      <div>
                        <label className={`block text-[11px] font-semibold mb-1 ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                          Email
                        </label>
                        <input
                          type="email"
                          value={draft.email}
                          onChange={(e) => updateDraftField(draft.draftId, "email", e.target.value)}
                          className={`w-full px-2.5 py-1.5 border rounded-lg text-xs outline-none ${inputCls}`}
                        />
                      </div>
                      <div>
                        <label className={`block text-[11px] font-semibold mb-1 ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                          Categories / Scope (comma separated)
                        </label>
                        <input
                          type="text"
                          value={draft.categories.join(", ")}
                          onChange={(e) =>
                            updateDraftField(
                              draft.draftId,
                              "categories",
                              e.target.value
                                .split(",")
                                .map((s) => s.trim())
                                .filter(Boolean),
                            )
                          }
                          className={`w-full px-2.5 py-1.5 border rounded-lg text-xs outline-none ${inputCls}`}
                        />
                      </div>
                      <div className="md:col-span-3">
                        <label className={`block text-[11px] font-semibold mb-1 ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                          Covered Areas / Findings
                        </label>
                        <textarea
                          rows={2}
                          value={draft.areas.join("\n")}
                          onChange={(e) => {
                            const lines = e.target.value
                              .split("\n")
                              .map((s) => s.trim())
                              .filter(Boolean);
                            updateDraftField(draft.draftId, "areas", lines);
                            updateDraftField(draft.draftId, "reportText", e.target.value);
                          }}
                          className={`w-full px-2.5 py-1.5 border rounded-lg text-xs outline-none ${inputCls}`}
                        />
                      </div>
                    </div>
                  )}

                  {/* Raw Extracted Text Viewer */}
                  {isRawOpen && (
                    <div className={`pt-2 border-t ${isDark ? "border-slate-800" : "border-slate-200"}`}>
                      <div className={`text-[11px] font-semibold mb-1.5 ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                        Raw Extracted Text ({draft.fileName})
                      </div>
                      <pre
                        className={`max-h-56 overflow-y-auto p-3 rounded-lg border text-[11px] font-mono whitespace-pre-wrap break-words ${
                          isDark
                            ? "bg-slate-950 border-slate-800 text-slate-300"
                            : "bg-white border-slate-200 text-slate-700"
                        }`}
                      >
                        {draft.rawText}
                      </pre>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* ==================== 3. IMPORTED & COMPLETED REPORTS ARCHIVE ==================== */}
      <section className={`border rounded-xl overflow-hidden ${cardSurface}`}>
        <div className={`p-5 border-b space-y-4 ${isDark ? "border-slate-800" : "border-slate-200"}`}>
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                <span>
                  {language === "bn"
                    ? "ইম্পোর্টকৃত ও সম্পন্ন রিপোর্ট আর্কাইভ"
                    : "Imported & Completed Reports Archive"}
                </span>
              </h4>
              <p className={`text-xs mt-0.5 tabular-nums ${isDark ? "text-slate-400" : "text-slate-500"}`}>
                Showing {filteredArchiveReports.length} of {serviceOnlyReports.length} service reports
                {hasRegionalRestriction && ` · Permitted: ${permittedEmirates.join(", ")}`}
              </p>
            </div>
          </div>

          {/* Filter Toolbar: Search, Month, Year, Emirate, Serial Sort */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            <div className="relative lg:col-span-2">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <input
                type="text"
                value={archiveSearch}
                onChange={(e) => setArchiveSearch(e.target.value)}
                placeholder={
                  language === "bn"
                    ? "ক্লিনিক, সিরিয়াল বা কন্ট্রাক্ট খুঁজুন..."
                    : "Search clinic, serial no, or contract..."
                }
                className={`w-full pl-8 pr-3 py-2 border rounded-lg text-xs outline-none ${inputCls}`}
              />
            </div>

            <div className="relative">
              <Calendar className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <select
                value={archiveMonth}
                onChange={(e) => setArchiveMonth(e.target.value)}
                className={`w-full pl-8 pr-2 py-2 border rounded-lg text-xs font-semibold outline-none cursor-pointer ${inputCls}`}
              >
                {(MONTHS_BY_LANG[language] || MONTHS_BY_LANG.en).map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <select
                value={archiveYear}
                onChange={(e) => setArchiveYear(e.target.value)}
                className={`w-full px-2.5 py-2 border rounded-lg text-xs font-semibold font-mono tabular-nums outline-none cursor-pointer ${inputCls}`}
              >
                <option value="All">{language === "bn" ? "সব বছর" : "All Years"}</option>
                {availableYears.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>

              <select
                value={archiveEmirate}
                onChange={(e) => setArchiveEmirate(e.target.value)}
                className={`w-full px-2.5 py-2 border rounded-lg text-xs font-semibold outline-none cursor-pointer ${inputCls}`}
              >
                <option value="All">{language === "bn" ? "সব এমিরেট" : "All Emirates"}</option>
                {permittedEmirates.map((em) => (
                  <option key={em} value={em}>
                    {em}
                  </option>
                ))}
              </select>
            </div>

            <div className="relative">
              <ArrowUpDown className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <select
                value={archiveSort}
                onChange={(e) =>
                  setArchiveSort(e.target.value as "serial_desc" | "serial_asc" | "date_desc")
                }
                className={`w-full pl-8 pr-2 py-2 border rounded-lg text-xs font-semibold outline-none cursor-pointer ${inputCls}`}
              >
                <option value="serial_desc">
                  {language === "bn" ? "সিরিয়াল বড় থেকে ছোট" : "Serial: High → Low"}
                </option>
                <option value="serial_asc">
                  {language === "bn" ? "সিরিয়াল ছোট থেকে বড়" : "Serial: Low → High"}
                </option>
                <option value="date_desc">
                  {language === "bn" ? "নতুন তারিখ অনুযায়ী" : "Date: Newest First"}
                </option>
              </select>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          {filteredArchiveReports.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <p className={`text-xs font-semibold ${isDark ? "text-slate-400" : "text-slate-500"}`}>
                {language === "bn"
                  ? "বর্তমান ফিল্টারের সাথে মিলছে এমন কোনো রিপোর্ট পাওয়া যায়নি।"
                  : "No archived or imported reports match the current filters."}
              </p>
            </div>
          ) : (
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr
                  className={`border-b text-[11px] uppercase tracking-wider font-mono ${
                    isDark
                      ? "bg-slate-950/60 border-slate-800 text-slate-400"
                      : "bg-slate-50 border-slate-200 text-slate-500"
                  }`}
                >
                  <th className="py-2.5 px-4 font-semibold">SL. No / ID</th>
                  <th className="py-2.5 px-4 font-semibold">Facility & Contract</th>
                  <th className="py-2.5 px-4 font-semibold">Emirate & Status</th>
                  <th className="py-2.5 px-4 font-semibold">Operation Date</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${isDark ? "divide-slate-800" : "divide-slate-200"}`}>
                {filteredArchiveReports.map((rep) => {
                  const billingAmt = Number(rep.billing?.amount || 0);
                  const isPendingDelete = confirmDeleteId === rep.id;
                  return (
                    <tr
                      key={rep.id}
                      className={`transition-colors ${
                        isDark ? "hover:bg-slate-800/50" : "hover:bg-slate-50"
                      }`}
                    >
                      <td className="py-2.5 px-4 font-mono tabular-nums align-middle">
                        <div className="font-bold text-xs">
                          #{rep.ticketNo || extractNumericSerial(rep)}
                        </div>
                        <div className={`text-[11px] ${isDark ? "text-slate-400" : "text-slate-500"}`}>
                          {rep.id}
                        </div>
                      </td>

                      <td className="py-2.5 px-4 align-middle">
                        <div className="font-semibold text-xs">{rep.facilityName}</div>
                        <div className={`text-[11px] font-mono ${isDark ? "text-slate-400" : "text-slate-500"}`}>
                          {rep.contractNo || "CON-PRE-2026"}
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span>{billingAmt > 0 ? `${billingAmt} AED` : "No Charge"}</span>
                        </div>
                      </td>

                      <td className="py-2.5 px-4 align-middle">
                        <div className="text-xs font-medium">{rep.emirate}</div>
                        <div className={`text-[11px] ${isDark ? "text-slate-400" : "text-slate-500"}`}>
                          {rep.workStatus || rep.facilityType || "Completed"}
                        </div>
                      </td>

                      <td className="py-2.5 px-4 font-mono tabular-nums align-middle">
                        <div className="text-xs font-semibold">{rep.dateOfOperation || "N/A"}</div>
                        <div className={`text-[11px] ${isDark ? "text-slate-400" : "text-slate-500"}`}>
                          {rep.startTime || "N/A"} - {rep.endTime || "N/A"}
                        </div>
                      </td>

                      <td className="py-2.5 px-4 align-middle">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => onViewReport(rep)}
                            className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 ${
                              isDark
                                ? "bg-indigo-950/40 border-indigo-500/30 text-indigo-300 hover:bg-indigo-900/50"
                                : "bg-indigo-50 border-indigo-200 text-indigo-700 hover:bg-indigo-100"
                            }`}
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>{language === "bn" ? "দেখুন ও প্রিন্ট" : "View & Print PDF"}</span>
                          </button>

                          {onEditReport && (
                            <button
                              type="button"
                              onClick={() => onEditReport(rep)}
                              title={language === "bn" ? "মাস্টার ফর্মে এডিট" : "Edit in Master Form"}
                              className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 ${
                                isDark
                                  ? "bg-amber-950/30 border-amber-500/30 text-amber-300 hover:bg-amber-900/40"
                                  : "bg-amber-50 border-amber-200 text-amber-700 hover:bg-amber-100"
                              }`}
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>{language === "bn" ? "এডিট" : "Edit in Master Form"}</span>
                            </button>
                          )}

                          {onDeleteReport && perms.canDeleteReport && (
                            isPendingDelete ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await onDeleteReport(rep.id);
                                    setConfirmDeleteId(null);
                                  }}
                                  className="px-2 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold cursor-pointer whitespace-nowrap"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className={`px-2 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                                    isDark
                                      ? "bg-slate-800 border-slate-700 text-slate-300"
                                      : "bg-white border-slate-300 text-slate-700"
                                  }`}
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(rep.id)}
                                title={language === "bn" ? "ডিলিট" : "Delete"}
                                className={`p-1.5 rounded-lg border cursor-pointer shrink-0 ${
                                  isDark
                                    ? "bg-rose-950/30 border-rose-500/30 text-rose-400 hover:bg-rose-900/40"
                                    : "bg-rose-50 border-rose-200 text-rose-600 hover:bg-rose-100"
                                }`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* ==================== 4. DUPLICATE REPORT CONFIRMATION MODAL (ALLOW / SKIP) ==================== */}
      {pendingDuplicatePrompts.length > 0 && (() => {
        const currentDup = pendingDuplicatePrompts[0];
        const remainingCount = pendingDuplicatePrompts.length;
        const match = currentDup.duplicateMatch;
        return (
          <div className="fixed inset-0 z-[9990] bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4">
            <div
              className={`w-full max-w-lg rounded-2xl border shadow-2xl overflow-hidden ${
                isDark
                  ? "bg-slate-900 border-amber-500/40 text-slate-100"
                  : "bg-white border-amber-300 text-slate-900"
              }`}
            >
              {/* Modal Header */}
              <div
                className={`px-5 py-4 border-b flex items-center justify-between gap-3 ${
                  isDark
                    ? "bg-amber-950/40 border-amber-500/30"
                    : "bg-amber-50 border-amber-200"
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-5 h-5 text-amber-500" />
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-sm font-black tracking-tight">
                      {language === "bn"
                        ? "এই ডেট ও লোকেশনের রিপোর্ট ইতিমধ্যেই আছে!"
                        : language === "ar"
                          ? "يوجد تقرير مسجل مسبقاً لهذا التاريخ والموقع!"
                          : "Report Already Exists for This Date & Location"}
                    </h4>
                    <p className={`text-[11px] font-medium mt-0.5 ${isDark ? "text-amber-300/90" : "text-amber-800"}`}>
                      {language === "bn"
                        ? "আপনি চাইলে এটি এলাও করতে পারেন, অথবা স্কিপ করলে এটি কেটে যাবে।"
                        : "Allow to keep and proceed, or Skip to discard this duplicate PDF."}
                    </p>
                  </div>
                </div>
                {remainingCount > 1 && (
                  <span className="px-2.5 py-1 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-400 text-[11px] font-mono font-bold shrink-0">
                    1 / {remainingCount}
                  </span>
                )}
              </div>

              {/* Modal Body */}
              <div className="p-5 space-y-4 text-xs">
                {/* Uploaded PDF Details */}
                <div className={`rounded-xl border p-3.5 space-y-2 ${subSurface}`}>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-500 flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5" />
                    <span>
                      {language === "bn" ? "আপলোডকৃত PDF ফাইল" : "Uploaded PDF File"}
                    </span>
                  </div>
                  <div className="font-bold text-xs truncate">{currentDup.fileName}</div>
                  <div className="grid grid-cols-2 gap-2 pt-1 text-[11px]">
                    <div>
                      <span className="text-slate-400 block">
                        {language === "bn" ? "লোকেশন / ফ্যাসিলিটি:" : "Location / Facility:"}
                      </span>
                      <span className="font-bold break-words">{currentDup.facilityName}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">
                        {language === "bn" ? "তারিখ (Operation Date):" : "Operation Date:"}
                      </span>
                      <span className="font-mono font-bold">{currentDup.dateOfOperation}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Emirate:</span>
                      <span className="font-semibold">{currentDup.emirate}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">SL. No:</span>
                      <span className="font-mono font-bold">{currentDup.slNo || "N/A"}</span>
                    </div>
                  </div>
                </div>

                {/* Matched Existing Record */}
                {match && (
                  <div
                    className={`rounded-xl border p-3.5 space-y-1.5 ${
                      isDark
                        ? "bg-amber-950/20 border-amber-500/30"
                        : "bg-amber-50/70 border-amber-200"
                    }`}
                  >
                    <div className="text-[11px] font-bold uppercase tracking-wider text-amber-500 flex items-center gap-1.5">
                      <CopyCheck className="w-3.5 h-3.5" />
                      <span>
                        {match.source === "queue"
                          ? language === "bn"
                            ? "বর্তমান খসড়া কিউতে ইতিমধ্যেই আছে"
                            : "Already in Current Draft Queue"
                          : language === "bn"
                            ? "ডাটাবেসে ইতিমধ্যেই সংরক্ষিত আছে"
                            : "Already Saved in Database"}
                      </span>
                    </div>
                    <div className="text-[11px] font-semibold">
                      {match.matchedFacility} · <span className="font-mono">{match.matchedDate}</span>
                    </div>
                    <div className={`text-[11px] font-mono ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                      ID: {match.matchedReportId} · SL: #{match.matchedTicketNo || "N/A"} ({match.reason})
                    </div>
                  </div>
                )}

                {/* Primary Actions */}
                <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => handleSkipDuplicates([currentDup])}
                    className={`px-4 py-2.5 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      isDark
                        ? "bg-rose-950/50 border-rose-500/40 text-rose-300 hover:bg-rose-900/60"
                        : "bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-100"
                    }`}
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>
                      {language === "bn" ? "স্কিপ করুন (কেটে যাবে)" : "Skip (Discard)"}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleAllowDuplicates([currentDup])}
                    className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-lg shadow-emerald-600/20 transition-colors"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      {language === "bn" ? "এলাও করুন (যাবে)" : "Allow & Proceed"}
                    </span>
                  </button>
                </div>

                {/* Batch Actions when multiple duplicates queued */}
                {remainingCount > 1 && (
                  <div
                    className={`pt-3 border-t flex flex-wrap items-center justify-between gap-2 text-[11px] ${
                      isDark ? "border-slate-800" : "border-slate-200"
                    }`}
                  >
                    <span className={isDark ? "text-slate-400" : "text-slate-500"}>
                      {language === "bn"
                        ? `বাকি আরও ${remainingCount} টি ডুপ্লিকেট আছে:`
                        : `${remainingCount} duplicate(s) remaining:`}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleSkipDuplicates(pendingDuplicatePrompts)}
                        className={`px-2.5 py-1.5 rounded-lg border font-semibold cursor-pointer ${
                          isDark
                            ? "bg-slate-800 border-slate-700 text-rose-300 hover:bg-slate-700"
                            : "bg-slate-100 border-slate-300 text-rose-700 hover:bg-slate-200"
                        }`}
                      >
                        {language === "bn"
                          ? `সব স্কিপ করুন (${remainingCount})`
                          : `Skip All (${remainingCount})`}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAllowDuplicates(pendingDuplicatePrompts)}
                        className={`px-2.5 py-1.5 rounded-lg border font-semibold cursor-pointer ${
                          isDark
                            ? "bg-emerald-950/40 border-emerald-500/40 text-emerald-300 hover:bg-emerald-900/50"
                            : "bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100"
                        }`}
                      >
                        {language === "bn"
                          ? `সব এলাও করুন (${remainingCount})`
                          : `Allow All (${remainingCount})`}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
