import { useState, useEffect, useRef } from "react";
import { ReportItem, SupervisorRegistryItem } from "../types";
import AlWafaLogo from "./AlWafaLogo";
import { deleteDocument } from "../localDatabase";
import { 
  CheckCircle2, 
  Search, 
  X, 
  Printer, 
  DollarSign,
  Briefcase,
  MapPin,
  Clock,
  ExternalLink,
  Calendar,
  Download,
  FolderDown,
  FileUp
} from "lucide-react";
import { generateReportHTML, generateBrowserPrintReportHTML, generateEngineeringHTML, printHTMLContent, getReportPdfFilename } from "./ClientDirectory";
import PdfReportImportHub from "./PdfReportImportHub";
import {
  exportSelectedReportsBatch,
  BatchExportMode,
  BatchExportProgress,
} from "../utils/batchPdfExporter";
import { extractCleanSerial } from "../utils/serialManager";

const formatFacilityType = (type: string, lang: "en" | "ar" | "bn") => {
  if (!type) return "";
  if (type === "Completed") {
    return lang === "bn" ? "কমপ্লিট" : "Completed";
  }
  if (type === "Partially Completed" || type === "In Progress") {
    return lang === "bn" ? "অর্ধেক করা হয়েছে" : "Partially Completed";
  }
  if (type === "Incomplete" || type === "Not Started") {
    return lang === "bn" ? "কমপ্লিট হয়নি" : "Incomplete";
  }
  return type;
};

const getReportMonthAndYear = (dateStr?: string) => {
  if (!dateStr) return { month: -1, year: -1 };
  try {
    const trimmed = dateStr.trim();
    const match = trimmed.match(/^(\d{4})-(\d{2})-\d{2}/);
    if (match) {
      return {
        year: parseInt(match[1], 10),
        month: parseInt(match[2], 10) // 1-12
      };
    }
    const parsedDate = new Date(trimmed);
    if (!isNaN(parsedDate.getTime())) {
      return {
        year: parsedDate.getFullYear(),
        month: parsedDate.getMonth() + 1 // 1-12
      };
    }
  } catch (e) {}
  return { month: -1, year: -1 };
};

const monthsList = {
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
    { value: "12", label: "December" }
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
    { value: "12", label: "ডিসেম্বর" }
  ],
  ar: [
    { value: "All", label: "جميع الأشهر" },
    { value: "1", label: "يناير (كانون الثاني)" },
    { value: "2", label: "فبراير (شباط)" },
    { value: "3", label: "مارس (آذار)" },
    { value: "4", label: "أبريل (نيسان)" },
    { value: "5", label: "مايو (أيار)" },
    { value: "6", label: "يونيو (حزيران)" },
    { value: "7", label: "يوليو (تموز)" },
    { value: "8", label: "أغسطس (آب)" },
    { value: "9", label: "سبتمبر (أيلول)" },
    { value: "10", label: "أكتوبر (تشرين الأول)" },
    { value: "11", label: "نوفمبر (تشرين الثاني)" },
    { value: "12", label: "ديسمبر (كانون الأول)" }
  ]
};

const parseAreaString = (str: string) => {
  const qtyMarker = " (Qty: ";
  const markerIdx = str.lastIndexOf(qtyMarker);
  if (markerIdx === -1) {
    // Support free-form separators like " - " or ":"
    const dashParts = str.split(/\s+-\s+/);
    if (dashParts.length >= 3) {
      return { 
        areaName: dashParts[0].trim(), 
        qty: dashParts[1].trim(), 
        details: dashParts.slice(2).join(" - ").trim() 
      };
    } else if (dashParts.length === 2) {
      const rest = dashParts[1].trim();
      if (/^\d+$/.test(rest)) {
        return { areaName: dashParts[0].trim(), qty: rest, details: "" };
      }
      return { areaName: dashParts[0].trim(), qty: "1", details: rest };
    }

    const colonParts = str.split(/\s*:\s*/);
    if (colonParts.length >= 2) {
      return { 
        areaName: colonParts[0].trim(), 
        qty: "1", 
        details: colonParts.slice(1).join(": ").trim() 
      };
    }

    return { areaName: str, qty: "1", details: "" };
  }
  const areaName = str.substring(0, markerIdx).trim();
  let remaining = str.substring(markerIdx + qtyMarker.length);
  if (remaining.endsWith(")")) {
    remaining = remaining.substring(0, remaining.length - 1);
  }
  const splitIdx = remaining.indexOf(" - ");
  if (splitIdx === -1) {
    return { areaName, qty: remaining.trim(), details: "" };
  } else {
    return {
      areaName,
      qty: remaining.substring(0, splitIdx).trim(),
      details: remaining.substring(splitIdx + 3).trim()
    };
  }
};

interface CompletedRegistryProps {
  reports: ReportItem[];
  language: "en" | "ar" | "bn";
  setTab: (tab: string) => void;
  onSelectReport: (report: ReportItem) => void;
  onUpdateReports?: (reports: ReportItem[]) => void;
  onBulkImportReports?: (newReports: ReportItem[]) => Promise<void> | void;
  onDeleteReport?: (id: string) => Promise<void> | void;
  onEditReport?: (report: ReportItem) => void;
  supervisors?: SupervisorRegistryItem[];
  loggedInUser?: any;
  isDark?: boolean;
  locations?: any[];
}

export default function CompletedRegistry({
  reports,
  language,
  setTab,
  onSelectReport,
  onUpdateReports,
  onBulkImportReports,
  onDeleteReport,
  onEditReport,
  supervisors = [],
  loggedInUser: propLoggedInUser,
  isDark = false,
  locations = []
}: CompletedRegistryProps) {
  const loggedInUserStrRaw = localStorage.getItem("ALW_STAR_LOGGED_IN_USER") || sessionStorage.getItem("ALW_STAR_LOGGED_IN_USER") || localStorage.getItem("ALW_LOGGED_IN_USER_V2");
  let localLoggedInUser = null;
  if (loggedInUserStrRaw) {
    try {
      localLoggedInUser = JSON.parse(loggedInUserStrRaw);
    } catch(err) {}
  }
  const loggedInUser = propLoggedInUser || localLoggedInUser;
  const userAllowedEmirates = loggedInUser?.allowedEmirates || [];
  const hasRegionalRestriction = loggedInUser?.role !== "Admin" && userAllowedEmirates.length > 0;

  const [completedSearch, setCompletedSearch] = useState("");
  const [emirateFilter, setEmirateFilter] = useState("All");
  const [monthFilter, setMonthFilter] = useState<string>(String(new Date().getMonth() + 1));
  const [selectedReportIds, setSelectedReportIds] = useState<Set<string>>(new Set());
  const [downloadProgress, setDownloadProgress] = useState<string | null>(null);
  const [batchStatus, setBatchStatus] = useState<BatchExportProgress | null>(null);
  const batchCancelRef = useRef(false);

  useEffect(() => {
    if (hasRegionalRestriction && userAllowedEmirates.length > 0) {
      if (emirateFilter !== "All" && !userAllowedEmirates.some((e) => e.toLowerCase() === emirateFilter.toLowerCase())) {
        setEmirateFilter("All");
      }
    }
  }, [loggedInUser, emirateFilter, hasRegionalRestriction, userAllowedEmirates]);
  const [activeReportDetails, setActiveReportDetails] = useState<ReportItem | null>(null);
  const [deleteConfirmReport, setDeleteConfirmReport] = useState<ReportItem | null>(null);
  const [simulatedPrint, setSimulatedPrint] = useState(false);
  const [activeRegistryTab, setActiveRegistryTab] = useState<"ledger" | "pdf_import">("ledger");

  useEffect(() => {
    if (!activeReportDetails) return;
    const originalTitle = document.title;
    document.title = getReportPdfFilename(activeReportDetails);
    return () => {
      document.title = originalTitle;
    };
  }, [activeReportDetails]);

  const handleDeleteConfirm = async () => {
    if (!deleteConfirmReport) return;
    const targetId = deleteConfirmReport.id;

    // 1. Instantly update local state and storage for immediate feedback
    const remaining = reports.filter(r => r.id !== targetId);
    if (onUpdateReports) {
      onUpdateReports(remaining);
    }
    setDeleteConfirmReport(null);

    // 2. Perform background delete Firestore call
    try {
      if (targetId) {
        await deleteDocument("serviceReports", targetId);
      }
    } catch (e: any) {
      console.error("Error during Firestore delete in background:", e);
    }
  };

  const t = {
    en: {
      title: "Completed Services",
      subtitle: "Review and access live logs of successfully completed health safety operations across U.A.E.",
      logId: "LOG ID",
      facility: "MEDICAL FACILITY",
      dateTime: "DATE & TIME",
      technician: "TECHNICIAN",
      paymentStatus: "BILLING CASH STATUS",
      action: "ACTIONS",
      allEmirates: "All Emirates",
      searchPlaceholder: "Search completed services...",
      noMatched: "No completed services matching the filters.",
      viewPdf: "View & PDF",
      edit: "Edit",
      delete: "Delete",
      complimentary: "Complimentary Service",
      invoiceNo: "INVOICE SERIAL NO:",
      subtotal: "SUBTOTAL AMOUNT:",
      tax: "TAX (5.0% UAE VAT):",
      total: "TOTAL CASH CHARGED:",
      notes: "FIELD TREATMENT CLINICAL PROTOCOL NOTES:",
      advisories: "OPERATIONAL COMPLIANCE ADVISORIES TO PREVENT INFESTATION:"
    },
    bn: {
      title: "কমপ্লিট সার্ভিস",
      subtitle: "সরাসরি সিস্টেম ডাটাবেসে সফলভাবে রেজিস্টার হওয়া সমস্ত সম্পন্ন চিকিৎসা ও পেস্ট কন্ট্রোল কাজের খতিয়ান রিপোর্ট ভিউয়ার পরিধি।",
      logId: "লগ আইডি",
      facility: "সেন্টার / হসপিটাল",
      dateTime: "তারিখ ও সময়",
      technician: "টেকনিশিয়ান",
      paymentStatus: "পেমেন্ট অবস্থা",
      action: "অ্যাকশন",
      allEmirates: "সব এমিরেট",
      searchPlaceholder: "সেন্টার বা টিকিট নম্বর...",
      noMatched: "কোন মেলানো সম্পন্ন রিপোর্ট পাওয়া যায়নি",
      viewPdf: "দেখুন ও প্রিন্ট",
      edit: "এডিট",
      delete: "ডিলিট",
      complimentary: "বিনামূল্যে সার্ভিস",
      invoiceNo: "ইনভয়েস নম্বর:",
      subtotal: "সাবটোটাল পরিমাণ:",
      tax: "কর (৫% ইউএই ভ্যাট):",
      total: "সর্বমোট টাকা:",
      notes: "কাজের বিবরণী ও ট্রিটমেন্ট রিপোর্ট সম্বলিত খসড়া:",
      advisories: "পোকামাকড় ও ব্যাকটেরিয়া মুক্ত রাখতে উপদেশসমূহ:"
    },
    ar: {
      title: "الخدمات المنجزة",
      subtitle: "استعراض والوصول إلى سجل الكشوف والتقارير الطبية المسجلة للعمليات المنتهية بنجاح في الإمارة والدولة.",
      logId: "معرف السجل",
      facility: "المرفق الطبي",
      dateTime: "التاريخ والوقت",
      technician: "الفني المختص",
      paymentStatus: "حالة الفاتورة والتحصيل",
      action: "إجراءات",
      allEmirates: "جميع الإمارات",
      searchPlaceholder: "البحث في الخدمات المكتملة...",
      noMatched: "لا توجد خدمات مكتملة تطابق معايير التصفية.",
      viewPdf: "عرض وتحميل PDF",
      edit: "تعديل",
      delete: "حذف",
      complimentary: "خدمة مجانية",
      invoiceNo: "رقم الفاتورة:",
      subtotal: "المبلغ الفرعي:",
      tax: "الضريبة المضافة (5.0٪):",
      total: "المجموع الكلي المعتمد:",
      notes: "ملاحظات وتفاصيل المعالجة الميدانية للمرفق المعتمد:",
      advisories: "التوصيات التشغيلية والوقائية لمنع انتشار الآفات:"
    }
  }[language];

  // Helper filter completed items by selected month
  const completedReports = reports.filter(r => {
    const isCompleted = r.workStatus === "Completed" || !r.workStatus;
    if (!isCompleted) return false;

    if (!r.dateOfOperation) return true;

    if (monthFilter !== "All") {
      const { month } = getReportMonthAndYear(r.dateOfOperation);
      return String(month) === monthFilter;
    }
    return true;
  });

  const cleanStr = (s: string) => {
    return (s || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
  };
  
  const filteredCompletedReports = completedReports.filter(r => {
    const fNameStr = typeof r.facilityName === "object" ? String((r.facilityName as any)?.name || "") : String(r.facilityName || "");
    const matchesSearch = fNameStr.toLowerCase().includes(completedSearch.toLowerCase()) || 
                          String(r.ticketNo || "").toLowerCase().includes(completedSearch.toLowerCase()) ||
                          String(r.id || "").toLowerCase().includes(completedSearch.toLowerCase());
    let rEmirateClean = (r.emirate || "").trim().toLowerCase();
    // Robust fallback: resolve emirate from registered locations database if the report's emirate is empty or missing
    if (!rEmirateClean && r.facilityName) {
      const matchedLoc = (locations || []).find(
        l => l.name && cleanStr(l.name) === cleanStr(r.facilityName)
      );
      if (matchedLoc) {
        rEmirateClean = (matchedLoc.emirate || "").trim().toLowerCase();
      }
    }

    const fEmirateClean = (emirateFilter || "").trim().toLowerCase();
    const matchesEmirate = emirateFilter === "All" || rEmirateClean === fEmirateClean;
    return matchesSearch && matchesEmirate;
  });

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

  const sortedCompletedReports = [...filteredCompletedReports].sort((a, b) => {
    const dateA = a.dateOfOperation || "";
    const dateB = b.dateOfOperation || "";
    if (dateA !== dateB) {
      return dateB.localeCompare(dateA); // Descending: newer date first, older at bottom
    }
    
    const timeA = parseTimeToMinutes(a.startTime || "");
    const timeB = parseTimeToMinutes(b.startTime || "");
    if (timeA !== timeB) {
      return timeB - timeA; // Descending: later time first, earlier time at bottom
    }
    
    const numA = parseInt(String(a.ticketNo || a.id || "").replace(/\D/g, ""), 10);
    const numB = parseInt(String(b.ticketNo || b.id || "").replace(/\D/g, ""), 10);
    if (!isNaN(numA) && !isNaN(numB) && numA !== numB) {
      return numB - numA; // Descending: higher number first
    }
    
    const ticketA = String(a.ticketNo || a.id || "");
    const ticketB = String(b.ticketNo || b.id || "");
    return ticketB.localeCompare(ticketA); // Descending
  });

  const [isGeneratingPDF, setIsGeneratingPDF] = useState(false);

  const handleCancelBatchExport = () => {
    batchCancelRef.current = true;
  };

  const runBatchExport = async (mode: BatchExportMode) => {
    const selectedReports = sortedCompletedReports.filter((r) => selectedReportIds.has(r.id));
    if (selectedReports.length === 0 || isGeneratingPDF) return;

    batchCancelRef.current = false;
    setIsGeneratingPDF(true);
    setBatchStatus(null);
    setDownloadProgress(null);

    try {
      const result = await exportSelectedReportsBatch({
        reports: selectedReports,
        language,
        mode,
        onProgress: (progress) => {
          setBatchStatus(progress);
        },
        shouldCancel: () => batchCancelRef.current,
      });

      if (result.cancelledPicker) {
        setDownloadProgress(
          language === "bn" ? "ফোল্ডার নির্বাচন বাতিল করা হয়েছে।" : "Folder selection cancelled.",
        );
      } else if (result.cancelled) {
        setDownloadProgress(
          language === "bn"
            ? `বাতিল করা হয়েছে (${result.completed} / ${result.total} টি সম্পন্ন)।`
            : `Export cancelled (${result.completed} of ${result.total} completed).`,
        );
      } else if (result.savedToFolder) {
        setSelectedReportIds(new Set());
        setDownloadProgress(
          language === "bn"
            ? `${result.completed} টি PDF ফাইল নির্বাচিত ফোল্ডারে সেভ হয়েছে!`
            : `Saved ${result.completed} separate PDF files to chosen folder!`,
        );
      } else {
        setSelectedReportIds(new Set());
        setDownloadProgress(
          result.fellBackToDownload
            ? language === "bn"
              ? `ব্রাউজার সীমাবদ্ধতার কারণে ${result.completed} টি আলাদা PDF ডাউনলোড করা হয়েছে।`
              : `Folder picker unavailable here; downloaded ${result.completed} separate PDFs directly.`
            : language === "bn"
              ? `${result.completed} টি আলাদা PDF সফলভাবে ডাউনলোড হয়েছে!`
              : `Downloaded ${result.completed} separate PDF files successfully!`,
        );
      }
      setTimeout(() => setDownloadProgress(null), 4000);
    } catch (err) {
      console.error("Batch PDF export error:", err);
      setDownloadProgress(language === "bn" ? "ডাউনলোডে ত্রুটি হয়েছে!" : "Error during batch PDF export!");
      setTimeout(() => setDownloadProgress(null), 4000);
    } finally {
      setBatchStatus(null);
      setIsGeneratingPDF(false);
    }
  };

  const handleDownloadPDF = async () => {
    if (!activeReportDetails) return;

    setIsGeneratingPDF(true);
    
    try {
      let contentHtml = "";
      const isEngineering = !!activeReportDetails.rawEngineeringData;

      if (isEngineering) {
        contentHtml = generateEngineeringHTML(activeReportDetails.rawEngineeringData, language);
      } else {
        contentHtml = generateReportHTML(activeReportDetails, language);
      }

      const filename = getReportPdfFilename(activeReportDetails);

      await printHTMLContent(contentHtml, filename);
      setIsGeneratingPDF(false);
    } catch (e) {
      console.error(e);
      setIsGeneratingPDF(false);
    }
  };

  const triggerPrintDoc = async () => {
    if (!activeReportDetails) return;

    setSimulatedPrint(true);
    try {
      const isEngineering = !!activeReportDetails.rawEngineeringData;
      const contentHtml = isEngineering
        ? generateEngineeringHTML(activeReportDetails.rawEngineeringData, language)
        : generateBrowserPrintReportHTML(activeReportDetails, language);
      const filename = getReportPdfFilename(activeReportDetails);
      await printHTMLContent(contentHtml, filename);
    } catch (e) {
      console.error(e);
    } finally {
      setSimulatedPrint(false);
    }
  };

  return (
    <div id="erp-completed-services-view" className={`space-y-6 pb-16 font-sans ${isDark ? "text-slate-200" : "text-slate-800"}`}>
      <div className="no-print space-y-6">
      
      {/* Visual Title Banner Row */}
      <div className={`p-6 md:p-8 rounded-3xl shadow-sm flex flex-col md:flex-row justify-between items-start md:items-center gap-4 animate-fadeIn border ${
        isDark ? "bg-slate-900 border-slate-800 text-slate-100" : "bg-white border-slate-200 text-slate-900"
      }`}>
        <div className="space-y-1">
          <h1 className={`text-2xl font-black tracking-tight flex items-center gap-2 ${isDark ? "text-slate-100" : "text-slate-900"}`}>
            <CheckCircle2 className="w-7 h-7 text-emerald-500 animate-pulse" />
            <span>{t.title}</span>
          </h1>
          <p className={`text-xs max-w-2xl font-medium ${isDark ? "text-slate-400" : "text-slate-500"}`}>
            {t.subtitle}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div className={`flex p-1 rounded-xl border ${isDark ? "bg-slate-950 border-slate-800" : "bg-slate-100 border-slate-200"}`}>
            <button
              type="button"
              onClick={() => setActiveRegistryTab("ledger")}
              className={`px-3.5 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                activeRegistryTab === "ledger"
                  ? isDark
                    ? "bg-slate-800 text-white"
                    : "bg-white text-slate-900 shadow-xs"
                  : isDark
                    ? "text-slate-400 hover:text-slate-200"
                    : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {language === "bn" ? "কমপ্লিট রিপোর্টস" : "Completed Reports"}
            </button>
            <button
              type="button"
              onClick={() => setActiveRegistryTab("pdf_import")}
              className={`px-3.5 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
                activeRegistryTab === "pdf_import"
                  ? "bg-emerald-600 text-white"
                  : isDark
                    ? "text-slate-400 hover:text-slate-200"
                    : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <FileUp className="w-3.5 h-3.5" />
              <span>{language === "bn" ? "PDF ইম্পোর্ট হাব" : "PDF Import Hub"}</span>
            </button>
          </div>

          <span className="text-xs font-mono tabular-nums text-emerald-500 font-bold">
            {completedReports.length} {language === "bn" ? "টি সম্পন্ন" : "Completed"}
          </span>
        </div>
      </div>

      {activeRegistryTab === "pdf_import" ? (
        <PdfReportImportHub
          reports={reports}
          locations={locations}
          language={language}
          isDark={isDark}
          loggedInUser={loggedInUser}
          onImportReports={async (newReports) => {
            if (onBulkImportReports) {
              await onBulkImportReports(newReports);
            } else if (onUpdateReports) {
              onUpdateReports([...newReports, ...reports]);
            }
          }}
          onViewReport={(rep) => setActiveReportDetails(rep)}
          onEditReport={onEditReport}
          onDeleteReport={async (id) => {
            if (onDeleteReport) {
              await onDeleteReport(id);
            } else if (onUpdateReports) {
              onUpdateReports(reports.filter((r) => r.id !== id));
              await deleteDocument("serviceReports", id).catch(console.warn);
            }
          }}
        />
      ) : (
      <div className={`border rounded-2xl shadow-sm overflow-hidden animate-fadeIn ${
        isDark ? "bg-slate-800 border-slate-700/80" : "bg-white border-slate-200/95"
      }`}>
        <div className={`p-5 md:p-6 border-b flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 ${
          isDark ? "bg-slate-900/40 border-slate-700" : "bg-gradient-to-r from-slate-50 to-slate-100 border-slate-200"
        }`}>
          <div>
            <h2 className={`text-base font-black flex items-center gap-2 ${isDark ? "text-slate-100" : "text-slate-900"}`}>
              <CheckCircle2 className="w-5 h-5 text-emerald-500" />
              <span>{language === "bn" ? "সম্পন্ন হওয়া সার্ভিসসমূহের তালিকা" : "Completed Services Ledger"}</span>
            </h2>
            <p className={`text-[11px] font-medium ${isDark ? "text-slate-400" : "text-slate-500"}`}>
              {language === "bn" ? "সিস্টেম ডাটাবেসে সফলভাবে সাবমিট ও রেজিস্টার হওয়া চিকিৎসার রেকর্ড।" : "Live list of processed operations saved securely inside central medical logbook."}
            </p>
          </div>
          
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            {/* Month Filter Dropdown */}
            <div className="relative text-xs">
              <span className={`absolute inset-y-0 left-0 flex items-center pl-2.5 pointer-events-none ${isDark ? "text-slate-500" : "text-slate-400"}`}>
                <Calendar className="w-3.5 h-3.5" />
              </span>
              <select
                value={monthFilter}
                onChange={(e) => setMonthFilter(e.target.value)}
                className={`border text-[11px] font-bold pl-8 pr-2 py-1.5 rounded-lg outline-none cursor-pointer focus:border-indigo-500 ${
                  isDark ? "bg-slate-900 border-slate-600 text-slate-200" : "bg-white border-slate-350 text-slate-800"
                }`}
              >
                {(monthsList[language] || monthsList.en).map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Emirate filter */}
            <select
              value={emirateFilter}
              onChange={(e) => setEmirateFilter(e.target.value)}
              className={`border text-[11px] font-bold px-2 py-1.5 rounded-lg outline-none cursor-pointer focus:border-indigo-500 ${
                isDark ? "bg-slate-900 border-slate-600 text-slate-200" : "bg-white border-slate-350 text-slate-800"
              }`}
            >
              <option value="All">{t.allEmirates}</option>
              {(() => {
                const allEm = ["Ajman", "Dubai", "Sharjah", "Umm Al Quwain", "Ras Al Khaimah", "Fujairah", "Abu Dhabi"];
                return hasRegionalRestriction
                  ? allEm.filter((em) => userAllowedEmirates.some((e) => e.toLowerCase() === em.toLowerCase()))
                  : allEm;
              })().map((em) => (
                <option key={em} value={em}>{em}</option>
              ))}
            </select>

            {/* Keyword Search */}
            <div className="relative w-full sm:w-48 text-xs">
              <span className={`absolute inset-y-0 left-0 flex items-center pl-2.5 pointer-events-none ${isDark ? "text-slate-500" : "text-slate-400"}`}>
                <Search className="w-3.5 h-3.5" />
              </span>
              <input
                type="text"
                value={completedSearch}
                onChange={(e) => setCompletedSearch(e.target.value)}
                placeholder={t.searchPlaceholder}
                className={`w-full text-[11px] pl-8 pr-2 py-1.5 border rounded-lg outline-none focus:border-indigo-500 ${
                  isDark ? "bg-slate-900 border-slate-600 text-slate-200 placeholder-slate-500" : "bg-white border-slate-350 text-slate-800 placeholder-slate-400"
                }`}
              />
            </div>
          </div>
        </div>

        {/* Batch Actions Bar */}
        {selectedReportIds.size > 0 && (
          <div className={`p-4 border-b flex flex-col sm:flex-row justify-between items-center gap-3 animate-fadeIn ${
            isDark ? "bg-indigo-950/40 border-indigo-500/20 text-slate-100" : "bg-indigo-50/70 border-indigo-100 text-indigo-950"
          }`}>
            <div className="flex items-center gap-2">
              <span className="text-sm">🗂️</span>
              <p className="text-xs font-bold">
                {language === "bn" 
                  ? `${selectedReportIds.size} টি ফাইল নির্বাচিত করা হয়েছে` 
                  : `${selectedReportIds.size} report(s) selected`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-end">
              <button
                onClick={() => setSelectedReportIds(new Set())}
                disabled={isGeneratingPDF}
                className={`px-3 py-1.5 text-[10.5px] rounded-lg font-bold transition active:scale-95 cursor-pointer border disabled:opacity-50 ${
                  isDark ? "bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700" : "bg-white hover:bg-slate-100 text-slate-700 border-slate-200"
                }`}
              >
                {language === "bn" ? "নির্বাচন মুছুন" : "Clear Selection"}
              </button>
              <button
                onClick={() => runBatchExport("folder")}
                disabled={isGeneratingPDF}
                className={`px-3.5 py-1.5 text-[10.5px] rounded-lg font-black text-white transition active:scale-95 cursor-pointer bg-indigo-600 hover:bg-indigo-500 shadow-md inline-flex items-center gap-1.5 ${
                  isGeneratingPDF ? "opacity-50 cursor-not-allowed" : ""
                }`}
              >
                <FolderDown className="w-3.5 h-3.5" />
                <span>{language === "bn" ? "ফোল্ডারে সেভ করুন" : "Save to Folder"}</span>
              </button>
              <button
                onClick={() => runBatchExport("download")}
                disabled={isGeneratingPDF}
                className={`px-4 py-1.5 text-[10.5px] rounded-lg font-black text-white transition active:scale-95 cursor-pointer bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 shadow-md inline-flex items-center gap-1.5 ${
                  isGeneratingPDF ? "opacity-50 cursor-not-allowed" : ""
                }`}
              >
                <Download className="w-3.5 h-3.5" />
                <span>{language === "bn" ? "নির্বাচিত PDF ডাউনলোড" : "Download Selected PDFs"}</span>
              </button>
            </div>
          </div>
        )}

        {/* Live Progress Indicator with Cancel */}
        {isGeneratingPDF && batchStatus && (
          <div className={`p-4 border-b flex flex-col gap-2.5 animate-fadeIn ${
            isDark ? "bg-emerald-950/30 border-emerald-500/30 text-emerald-200" : "bg-emerald-50 border-emerald-200 text-emerald-950"
          }`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold min-w-0">
                <span className="w-2.5 h-2.5 bg-emerald-500 rounded-full animate-ping shrink-0" />
                <span className="truncate">
                  {batchStatus.mode === "folder"
                    ? language === "bn"
                      ? `সেভ হচ্ছে ${batchStatus.current} / ${batchStatus.total}: ${batchStatus.filename}`
                      : `Saving ${batchStatus.current} of ${batchStatus.total}: ${batchStatus.filename}`
                    : language === "bn"
                      ? `ডাউনলোড হচ্ছে ${batchStatus.current} / ${batchStatus.total}: ${batchStatus.filename}`
                      : `Downloading ${batchStatus.current} of ${batchStatus.total}: ${batchStatus.filename}`}
                </span>
              </div>
              <button
                type="button"
                onClick={handleCancelBatchExport}
                className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[10.5px] font-black cursor-pointer transition active:scale-95 shrink-0"
              >
                {language === "bn" ? "বাতিল করুন" : "Cancel"}
              </button>
            </div>
            <div className={`w-full h-2 rounded-full overflow-hidden ${isDark ? "bg-slate-800" : "bg-emerald-100"}`}>
              <div
                className="h-full bg-emerald-500 transition-all duration-300"
                style={{ width: `${Math.round((batchStatus.current / Math.max(1, batchStatus.total)) * 100)}%` }}
              />
            </div>
          </div>
        )}

        {/* Progress Completion Notice */}
        {downloadProgress && !isGeneratingPDF && (
          <div className="p-3.5 bg-emerald-500/10 border-b border-emerald-500/20 text-emerald-400 text-xs font-bold flex items-center gap-2 animate-fadeIn">
            <span className="w-2 h-2 bg-emerald-500 rounded-full" />
            <span>{downloadProgress}</span>
          </div>
        )}

        {/* Completed Table */}
        <div className={`overflow-x-auto ${isDark ? "bg-slate-800" : "bg-white"}`}>
          {(() => {
            if (sortedCompletedReports.length === 0) {
              return (
                <div className="p-12 text-center text-slate-400 space-y-2">
                  <span className="text-3xl block">📁</span>
                  <p className="text-[11px] font-bold">
                    {t.noMatched}
                  </p>
                </div>
              );
            }

            return (
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className={`border-b uppercase font-mono tracking-wider text-[9px] select-none ${
                    isDark ? "bg-slate-900/60 text-slate-400 border-slate-700" : "bg-slate-50 text-slate-500 border-slate-200"
                  }`}>
                    <th className="py-3 px-4 font-black text-center w-10">
                      <input
                        type="checkbox"
                        checked={sortedCompletedReports.length > 0 && sortedCompletedReports.every(r => selectedReportIds.has(r.id))}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedReportIds(new Set(sortedCompletedReports.map(r => r.id)));
                          } else {
                            setSelectedReportIds(new Set());
                          }
                        }}
                        className="rounded border-slate-300 text-indigo-650 focus:ring-indigo-500 w-3.5 h-3.5 cursor-pointer accent-indigo-600"
                      />
                    </th>
                    <th className="py-3 px-4 font-black">{t.logId}</th>
                    <th className="py-3 px-4 font-black">{t.facility}</th>
                    <th className="py-3 px-4 font-black">{t.dateTime}</th>
                    <th className="py-3 px-4 font-black">{t.paymentStatus}</th>
                    <th className="py-3 px-4 font-black text-center">{t.action}</th>
                  </tr>
                </thead>
                <tbody className={`font-medium ${isDark ? "divide-y divide-slate-700" : "divide-y divide-slate-100"}`}>
                  {sortedCompletedReports.map((report, idx) => {
                    const isFree = !report.billing?.amount || 
                                   report.billing?.amount === 0 || 
                                   String(report.billing?.amount).toLowerCase().trim() === "no charge" ||
                                   String(report.billing?.amount).trim() === "" ||
                                   String(report.billing?.amount).trim() === "No";

                  return (
                    <tr key={`${report.id}-${idx}`} className={`border-b transition-colors ${
                      isDark ? "hover:bg-slate-700/40 border-slate-700/60" : "hover:bg-slate-50/50 border-slate-100"
                    }`}>
                      <td className="py-3 px-4 text-center">
                        <input
                          type="checkbox"
                          checked={selectedReportIds.has(report.id)}
                          onChange={(e) => {
                            const newSet = new Set(selectedReportIds);
                            if (e.target.checked) {
                              newSet.add(report.id);
                            } else {
                              newSet.delete(report.id);
                            }
                            setSelectedReportIds(newSet);
                          }}
                          className="rounded border-slate-300 text-indigo-650 focus:ring-indigo-500 w-3.5 h-3.5 cursor-pointer accent-indigo-600"
                        />
                      </td>
                      <td className="py-3 px-4">
                        <span className={`block font-mono text-[10.5px] font-bold ${isDark ? "text-slate-300" : "text-slate-550"}`}>{report.id}</span>
                        {(() => {
                          const getCreatorDisplayName = (rep: typeof report) => {
                            if (rep.createdBy && rep.createdBy.username) {
                              const rawUser = rep.createdBy.username;
                              if (rawUser === "hussainahmad13122@gmail.com" || rawUser === "admin") {
                                  return "Admin";
                              }
                              let clean = rawUser.split("@")[0];
                              clean = clean.replace(/[\._-]/g, " ");
                              return clean
                                .split(/\s+/)
                                .map((w: string) => w.charAt(0).toUpperCase() + w.slice(1))
                                .join(" ");
                            }
                            return "Admin";
                          };

                          const creatorName = getCreatorDisplayName(report);
                          const initials = creatorName
                            .split(/\s+/)
                            .map((word) => word[0])
                            .join("")
                            .substring(0, 2)
                            .toUpperCase() || "A";
                          
                          const getAvatarBg = (name: string) => {
                            let hash = 0;
                            for (let i = 0; i < name.length; i++) {
                              hash = name.charCodeAt(i) + ((hash << 5) - hash);
                            }
                            const bgColors = [
                              "bg-rose-500",
                              "bg-amber-500",
                              "bg-emerald-500",
                              "bg-indigo-500",
                              "bg-cyan-500",
                              "bg-teal-500",
                              "bg-violet-500",
                              "bg-sky-500",
                              "bg-purple-500"
                            ];
                            const idxColor = Math.abs(hash) % bgColors.length;
                            return bgColors[idxColor];
                          };

                          // Try to find the matching user and get their profilePic
                          const usersStr = localStorage.getItem("ALW_STAR_USERS") || localStorage.getItem("ALW_STANDALONE_DB_users");
                          let creatorProfilePic = "";
                          if (usersStr) {
                            try {
                              const usersList = JSON.parse(usersStr);
                              const matchedUser = usersList.find((u: any) => 
                                u.username && report.createdBy?.username && u.username.toLowerCase() === report.createdBy.username.toLowerCase()
                              );
                              if (matchedUser && matchedUser.profilePic) {
                                creatorProfilePic = matchedUser.profilePic;
                              }
                            } catch (e) {}
                          }

                          return (
                            <div className="flex items-center gap-1.5 mt-1">
                              {creatorProfilePic ? (
                                <img
                                  src={creatorProfilePic}
                                  alt={creatorName}
                                  className="w-5 h-5 rounded-full object-cover shrink-0 shadow-xs border border-slate-700/50"
                                  referrerPolicy="no-referrer"
                                />
                              ) : (
                                <div className={`w-5 h-5 rounded-full flex items-center justify-center text-[9px] font-black text-white ${getAvatarBg(creatorName)} shrink-0 shadow-xs uppercase select-none`}>
                                  {initials}
                                </div>
                              )}
                              <span className={`text-[10px] font-bold max-w-[120px] truncate ${isDark ? "text-slate-400" : "text-slate-500"}`} title={creatorName}>
                                {creatorName}
                              </span>
                            </div>
                          );
                        })()}
                      </td>
                      <td className={`py-3 px-4 ${isDark ? "text-slate-100" : "text-slate-900"}`}>
                        <span className="font-extrabold text-[12px] block">{report.facilityName}</span>
                        <span className="text-[10px] text-slate-400 block">{report.emirate} • {formatFacilityType(report.facilityType, language)}</span>
                      </td>
                      <td className="py-3 px-4">
                        <span className={`block font-bold ${isDark ? "text-slate-200" : "text-slate-700"}`}>{report.dateOfOperation}</span>
                        <span className="text-[10px] text-slate-400 block font-mono">{report.startTime} - {report.endTime}</span>
                      </td>
                      <td className="py-3 px-4">
                        {isFree ? (
                          <span className={`text-[9.5px] border px-2 py-0.5 rounded font-bold uppercase ${
                            isDark ? "bg-slate-900 text-slate-400 border-slate-700" : "bg-slate-100 text-slate-500 border-slate-200"
                          }`}>
                            {t.complimentary}
                          </span>
                        ) : (
                          <div className="space-y-0.5">
                            <span className={`font-extrabold text-[11px] px-2 py-0.5 rounded border inline-block font-mono ${
                              isDark ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20" : "bg-emerald-50 text-emerald-700 border-emerald-100"
                            }`}>
                              {report.billing?.amount} AED
                            </span>
                            <span className={`text-[9px] block font-bold uppercase pl-1 ${
                              isDark ? "text-slate-500" : "text-slate-400"
                            }`}>
                              • Paid ({report.billing?.method || "Cash"})
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <div className="flex justify-center items-center gap-1.5 whitespace-nowrap">
                          {/* EDIT BUTTON - LEFT */}
                          <button
                            onClick={() => {
                              if (onEditReport) {
                                onEditReport(report);
                              }
                            }}
                            className={`px-2.5 py-1.5 rounded-lg text-[10.5px] inline-flex items-center gap-1 cursor-pointer transition active:scale-95 shadow-xs font-extrabold border ${
                              isDark
                                ? "bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border-amber-500/20"
                                : "bg-amber-50 hover:bg-amber-100 text-amber-700 border-amber-200"
                            }`}
                            title={t.edit}
                          >
                            📝 <span>{t.edit}</span>
                          </button>

                          {/* VIEW BUTTON - MIDDLE */}
                          <button
                            onClick={() => setActiveReportDetails(report)}
                            className={`px-2.5 py-1.5 rounded-lg text-[10.5px] inline-flex items-center gap-1 cursor-pointer transition active:scale-95 shadow-xs font-extrabold border ${
                              isDark
                                ? "bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-400 border-indigo-500/20"
                                : "bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-200"
                            }`}
                            title={t.viewPdf}
                          >
                            👁️ <span>{t.viewPdf}</span>
                          </button>

                          {/* DELETE BUTTON - RIGHT */}
                          <button
                            onClick={() => setDeleteConfirmReport(report)}
                            className={`px-2.5 py-1.5 rounded-lg text-[10.5px] inline-flex items-center gap-1 cursor-pointer transition active:scale-95 shadow-xs font-extrabold border ${
                              isDark
                                ? "bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border-rose-500/20"
                                : "bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200"
                            }`}
                            title={t.delete}
                          >
                            🗑️ <span>{t.delete}</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            );
          })()}
        </div>
      </div>
      )}

      {/* DELETE CONFIRMATION MODAL OVERLAY */}
      {deleteConfirmReport && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-xs transition-all animate-fadeIn">
          <div className="bg-slate-900 border border-slate-700 max-w-sm w-full p-6 rounded-2xl shadow-2xl space-y-4 text-slate-100">
            <div className="flex items-center gap-3 text-rose-500">
              <span className="text-2xl">⚠️</span>
              <h3 className="text-md font-bold uppercase tracking-wide">
                {language === "bn" ? "রিপোর্ট ডিলিট নিশ্চিতকরণ" : language === "ar" ? "تأكيد حذف التقرير" : "Confirm Delete Action"}
              </h3>
            </div>
            
            <p className="text-xs leading-relaxed text-slate-300">
              {language === "bn" 
                ? "আপনি কি নিশ্চিতভাবে এই চিকিৎসা রিপোর্টটি ডিলিট করতে চান? এই কাজ করার পর ডাটাবেস থেকে এটি স্থায়ীভাবে মুছে যাবে এবং পুনরুদ্ধার করা সম্ভব হবে না।" 
                : language === "ar"
                ? "هل أنت متأكد تمامًا من رغبتك في حذف هذا الملف العلاجي الهام نهائيًا؟ لن يكون بمقدورك استعادة السجل لاحقًا."
                : "Are you absolutely sure you want to permanently delete this operational report? Once deleted, this dataset cannot be recovered."}
            </p>

            <div className="bg-slate-955 bg-black/40 p-3 rounded-xl border border-slate-800 text-[11px] font-medium space-y-1">
              <div>
                <span className="text-slate-500 uppercase tracking-wider font-mono">ID:</span>{" "}
                <b className="text-slate-200 font-mono font-bold">{deleteConfirmReport.id}</b>
              </div>
              <div className="truncate">
                <span className="text-slate-500 uppercase tracking-wider font-mono">FACILITY:</span>{" "}
                <b className="text-slate-200 font-bold">{deleteConfirmReport.facilityName}</b>
              </div>
              <div>
                <span className="text-slate-500 uppercase tracking-wider font-mono">DATE:</span>{" "}
                <b className="text-slate-200 font-bold">{deleteConfirmReport.dateOfOperation}</b>
              </div>
            </div>

            <div className="pt-2 flex justify-end gap-2 text-xs font-bold">
              <button
                type="button"
                onClick={() => setDeleteConfirmReport(null)}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl transition cursor-pointer"
              >
                {language === "bn" ? "বাতিল" : language === "ar" ? "إلغاء الأمر" : "Cancel"}
              </button>
              <button
                type="button"
                onClick={handleDeleteConfirm}
                className="px-4 py-2 bg-rose-650 hover:bg-rose-700 text-white rounded-xl transition cursor-pointer shadow-lg shadow-rose-500/10 font-bold"
              >
                {language === "bn" ? "ডিলিট করুন" : language === "ar" ? "تأكيد الحذف الكلي" : "Yes, Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
      </div>

      {/* COMPREHENSIVE VIEW & PRINT MODAL OVERLAY */}
      {activeReportDetails && (
        <div id="erp-completed-details-overlay" className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-xs transition-all animate-fadeIn">
          
          <div className="bg-[#FFFDF3] border-2 border-slate-900 max-w-4xl w-full h-[90vh] flex flex-col rounded-2xl overflow-hidden shadow-2xl relative text-slate-900 font-sans border-t-8 border-t-indigo-650">
            
            {/* Header Tools (Hidden in Print) */}
            <div className="p-4 bg-slate-900 text-white flex justify-between items-center no-print shrink-0">
              <div className="flex items-center gap-1">
                <span className="text-rose-550 text-xs">●</span>
                <span className="text-xs font-black tracking-widest font-mono text-slate-300">
                  {language === "bn" ? "অপারেশন প্রুফ ভিউয়ার" : "AL WAFA STAR PDF COMPLIANCE GATEWAY"}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleDownloadPDF}
                  disabled={isGeneratingPDF || simulatedPrint}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-black rounded-xl text-xs flex items-center gap-1.5 cursor-pointer transition duration-150 shadow border border-emerald-500/40"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{isGeneratingPDF ? (language === "bn" ? "ডাউনলোড হচ্ছে..." : "Generating PDF...") : (language === "bn" ? "PDF ডাউনলোড" : "Download PDF")}</span>
                </button>
                <button
                  onClick={triggerPrintDoc}
                  disabled={simulatedPrint || isGeneratingPDF}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-white font-black rounded-xl text-xs flex items-center gap-1.5 cursor-pointer transition duration-150 shadow border border-slate-700"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{simulatedPrint ? (language === "bn" ? "প্রিন্ট হচ্ছে..." : "Printing...") : (language === "bn" ? "ব্রাউজার প্রিন্ট / PDF" : "Browser Print")}</span>
                </button>
              </div>
            </div>

            {/* Print Friendly Sandbox Tip (Hidden in print) */}
            <div className="px-5 py-2.5 bg-indigo-50 border-b border-indigo-200 text-indigo-900 text-[11px] font-bold flex items-center gap-2 no-print shrink-0">
              <span className="animate-pulse">💡</span>
              <p className="leading-normal">
                {language === "bn"
                  ? "ইন্টারনেট ব্রাউজার থেকে সরাসরি PDF ডাউনলোড করতে উপরের প্রিন্ট বাটনে চাপ দিন। কোনো কারণে পপআপ বা উইন্ডো না খুললে, স্ক্রীনের উপরে ডানে থাকা 'Open in New Tab' বাটনে ক্লিক করে অ্যাপটি খুলুন।"
                  : "To download as PDF, click print and choose 'Save as PDF'. If the print layout is blocked, please click the native 'Open in New Tab' portal launcher on the top right."}
              </p>
            </div>

            {/* Main scroll viewport of physical document */}
            <div className="flex-1 overflow-y-auto p-6 md:p-8 space-y-6">
              
              {/* Printable sheet mirroring physical format precisely */}
              <div id="printable-service-report" className="print-sheet-paper space-y-6 text-slate-950 font-sans">
                
                {/* ================= PAPER HEADER BLOCK ================= */}
                <div className="border border-slate-800 p-3 mb-3 bg-white">
                  <div className="flex flex-col min-[460px]:flex-row justify-between items-center gap-2 sm:gap-3 pb-2 border-b border-slate-300 text-center min-[460px]:text-left">
                    
                    {/* Left Header info */}
                    <div className="space-y-1.5 w-full min-[460px]:w-auto shrink-0 text-left">
                      <div className="flex items-center gap-1 font-semibold text-xs">
                        <span className="text-slate-500 font-mono">SL. No</span>
                        <input
                          type="text"
                          readOnly
                          value={extractCleanSerial(activeReportDetails, "0429")}
                          className="w-16 px-1.5 py-0.5 bg-yellow-50/50 border border-red-300 text-red-600 font-bold font-mono text-center rounded outline-none"
                        />
                      </div>

                      <div className="flex flex-col gap-1 text-[10.5px]">
                        <div className="flex items-center gap-1">
                          <span className="text-slate-500 w-12 font-medium">Date:</span>
                          <input
                            type="text"
                            readOnly
                            value={activeReportDetails.dateOfOperation}
                            className="px-1.5 py-0.5 border border-slate-300 rounded font-mono font-bold bg-white text-slate-900 w-28 text-center"
                          />
                        </div>
                        <div className="flex items-center gap-1 mt-0.5">
                          <span className="text-slate-500 w-12 font-medium">Contract:</span>
                          <input
                            type="text"
                            readOnly
                            value={activeReportDetails.contractNo || "Optional"}
                            className="px-1.5 py-0.5 border border-slate-300 rounded font-medium bg-white text-slate-900 w-28 text-center"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Central Star & Trademark block */}
                    <div className="flex-1 flex flex-col items-center justify-center min-w-0">
                      <div className="flex items-center gap-2.5 py-0.5">
                        <span className="text-3xl text-[#ED1C24] block leading-none shrink-0" style={{ filter: "drop-shadow(0 0 2px rgba(237,28,36,0.3))" }}>★</span>
                        <div className="text-left font-serif">
                          <span className="block text-[13px] font-extrabold tracking-wide text-slate-950 leading-tight">نجمة الوفاء</span>
                          <div className="flex items-center gap-1.5 leading-none mt-0.5">
                            <span className="text-[12px] font-black tracking-tight text-[#ED1C24] font-mono">AL WAFA STAR</span>
                            <span className="text-[10px] font-extrabold text-[#ED1C24] font-sans">Pest Control Services</span>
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
                    <div className="hidden sm:block sm:w-20 md:w-32 shrink-0"></div>

                  </div>

                  {/* TREATMENT REPORT title line */}
                  <div className="bg-slate-900 text-white text-center font-serif font-black tracking-wider text-[12px] py-1 mt-1">
                    TREATMENT REPORT
                  </div>
                </div>

                {/* CLIENT & DETAILS SECTION */}
                <div className="border border-slate-800 bg-white grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-800 text-[10.5px]">
                  {/* Left Column */}
                  <div className="p-3 space-y-2">
                    <div className="flex items-start gap-1">
                      <span className="font-extrabold text-slate-500 uppercase min-w-[120px] block shrink-0">CLIENT NAME:</span>
                      <span className="font-black text-slate-900 uppercase">{typeof activeReportDetails.facilityName === "object" ? (activeReportDetails.facilityName as any)?.name || "" : activeReportDetails.facilityName}</span>
                    </div>
                    <div className="flex items-start gap-1">
                      <span className="font-extrabold text-slate-500 uppercase min-w-[120px] block shrink-0">CONTACT NO. (OPT):</span>
                      <span className="font-bold text-slate-800">{activeReportDetails.mobile || "Optional"}</span>
                    </div>
                    <div className="flex items-start gap-1">
                      <span className="font-extrabold text-slate-500 uppercase min-w-[120px] block shrink-0">TIME START:</span>
                      <span className="font-bold text-slate-800 uppercase">{activeReportDetails.startTime}</span>
                    </div>
                  </div>

                  {/* Right Column */}
                  <div className="p-3 space-y-2">
                    <div className="flex items-start gap-1">
                      <span className="font-extrabold text-slate-500 uppercase min-w-[100px] block shrink-0">ADDRESS:</span>
                      <span className="font-bold text-slate-900 uppercase">{activeReportDetails.address || activeReportDetails.emirate}</span>
                    </div>
                    <div className="flex items-start gap-1">
                      <span className="font-extrabold text-slate-500 uppercase min-w-[100px] block shrink-0">EMAIL (OPT):</span>
                      <span className="font-bold text-slate-800 select-all">{activeReportDetails.email || "Optional"}</span>
                    </div>
                    <div className="flex items-start gap-1">
                      <span className="font-extrabold text-slate-500 uppercase min-w-[100px] block shrink-0">TIME END:</span>
                      <span className="font-bold text-slate-900 uppercase">{activeReportDetails.endTime}</span>
                    </div>
                  </div>
                </div>

                {/* SERVICE CHECKLISTS & TREATMENT SCOPE */}
                <div className="border border-slate-800 bg-white grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-800 text-[10.5px]">
                  
                  {/* Service Checklists */}
                  <div className="p-3">
                    <span className="block font-black uppercase tracking-wider text-slate-900 mb-2 border-b border-dashed border-slate-300 pb-1">
                      SERVICE CHECKLISTS:
                    </span>
                    <div className="grid grid-cols-4 gap-2">
                      {["Basic", "Follow Up", "Call Back", "One Time", "Replenishing", "Free", "Sample"].map((item) => {
                        const isChecked = activeReportDetails.categories?.some(c => c && typeof c === "string" && c.toLowerCase() === item.toLowerCase()) || 
                                          activeReportDetails.methods?.some(m => m && typeof m === "string" && m.toLowerCase() === item.toLowerCase());
                        return (
                          <div key={item} className="flex items-center gap-1.5 font-bold">
                            <div className={`w-4 h-4 border flex items-center justify-center rounded-sm transition ${
                              isChecked ? "border-slate-800 bg-emerald-50 text-emerald-900 font-black" : "border-slate-300 bg-white"
                            }`}>
                              {isChecked ? <span className="text-[10px] leading-none">✔</span> : null}
                            </div>
                            <span className="text-[10px] text-slate-800 whitespace-nowrap">{item}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Treatment Scope (Abbr) */}
                  <div className="p-3">
                    <span className="block font-black uppercase tracking-wider text-slate-905 mb-2 border-b border-dashed border-slate-300 pb-1">
                      TREATMENT SCOPE (ABBR):
                    </span>
                    <div className="grid grid-cols-3 gap-2">
                      {["GPC", "FICP", "RCP", "TCP", "BCP", "SCP"].map((item) => {
                        const isChecked = activeReportDetails.categories?.some(c => {
                          if (!c || typeof c !== "string") return false;
                          const lc = c.toLowerCase();
                          return lc === item.toLowerCase() || lc === `${item.toLowerCase()} treatment` || lc.startsWith(item.toLowerCase() + " ");
                        });
                        return (
                          <div key={item} className="flex items-center gap-1.5 font-bold">
                            <div className={`w-4 h-4 border flex items-center justify-center rounded-sm transition ${
                              isChecked ? "border-slate-800 bg-indigo-50 text-indigo-900 font-black" : "border-slate-300 bg-white"
                            }`}>
                              {isChecked ? <span className="text-[10px] leading-none">✔</span> : null}
                            </div>
                            <span className="text-[10px] text-slate-800 whitespace-nowrap">{item}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                </div>

                {/* COVERED AREA DETAILS & FINDINGS */}
                <div className="border border-slate-800 bg-white p-3 text-[10.5px]">
                  <span className="block font-black uppercase tracking-wider text-slate-900 mb-1.5 border-b border-dashed border-slate-300 pb-1">
                    COVERED AREA DETAILS & FINDINGS:
                  </span>
                  {Array.isArray(activeReportDetails.areas) && activeReportDetails.areas.length > 0 ? (
                    <div className="mt-1.5 p-2.5 bg-[#FFFDF9] border border-slate-300 rounded font-mono text-[10px] font-bold text-slate-850 grid grid-cols-2 md:grid-cols-3 gap-x-3 gap-y-0.5 leading-snug">
                      {activeReportDetails.areas
                        .flatMap((a: any) => String(a || "").split(/\r?\n/))
                        .map((s: string) => s.trim())
                        .filter(Boolean)
                        .map((area: string, i: number) => (
                          <div key={i} className={area.length > 34 ? "col-span-full break-words" : "break-words"}>
                            • {area}
                          </div>
                        ))}
                    </div>
                  ) : (
                    <div className="text-slate-400 italic text-[10px] py-1">
                      {language === "bn" ? "কোন কাভারেজ এরিয়া বিবরণী যুক্ত করা নাই।" : "No covered area details logged."}
                    </div>
                  )}
                </div>
 
                {/* ================= METHOD OF APPLICATION, TREATMENT & EFFICACY SUB-REPORT SECTION ================= */}
                <div className="border border-slate-800 bg-white grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-800 text-[10.5px]">
                  {/* Method of Application Column */}
                  <div className="p-3">
                    <span className="block font-black uppercase tracking-wider text-slate-900 mb-1.5 border-b border-dashed border-slate-300 pb-1 text-left">
                      {language === "bn" ? "প্রয়োগ পদ্ধতি (Method of Application):" : "METHOD OF APPLICATION:"}
                    </span>
                    <div className="grid grid-cols-2 gap-1.5 font-bold">
                      {["Spraying", "Trapping", "Dusting", "Baiting", "Repellents", "IGR's", "ULV", "Fogging"].map((item) => {
                        const isChecked = activeReportDetails.methods?.some(m => m && typeof m === "string" && m.toLowerCase() === item.toLowerCase());
                        return (
                          <div key={item} className="flex items-center gap-1.5 font-bold text-[9.5px]">
                            <div className={`w-3.5 h-3.5 border flex items-center justify-center rounded-sm transition shrink-0 ${
                              isChecked ? "border-slate-800 bg-emerald-50 text-emerald-900 font-extrabold" : "border-slate-300 bg-white"
                            }`}>
                              {isChecked ? <span className="text-[9px] leading-none">✔</span> : null}
                            </div>
                            <span className="text-[10px] text-slate-800 whitespace-nowrap">{item}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Method of Treatment Column */}
                  <div className="p-3">
                    <span className="block font-black uppercase tracking-wider text-slate-900 mb-1.5 border-b border-dashed border-slate-300 pb-1 text-left">
                      {language === "bn" ? "ট্রিটমেন্ট পদ্ধতি (Method of Treatment):" : "METHOD OF TREATMENT:"}
                    </span>
                    <div className="grid grid-cols-1 gap-1.5 font-bold">
                      {["Space Treatment", "Spot Treatment", "Cracks/Crevices", "Band Treatment"].map((item) => {
                        const isChecked = activeReportDetails.methods?.some(m => m && typeof m === "string" && m.toLowerCase() === item.toLowerCase());
                        return (
                          <div key={item} className="flex items-center gap-1.5 font-bold text-[9.5px]">
                            <div className={`w-3.5 h-3.5 border flex items-center justify-center rounded-sm transition shrink-0 ${
                              isChecked ? "border-slate-800 bg-indigo-50 text-indigo-900 font-extrabold" : "border-slate-300 bg-white"
                            }`}>
                              {isChecked ? <span className="text-[9px] leading-none">✔</span> : null}
                            </div>
                            <span className="text-[10px] text-slate-800 whitespace-nowrap">{item}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Effectiveness / Efficacy Column */}
                  <div className="p-3 flex flex-col justify-between">
                    <div>
                      <span className="block font-black uppercase tracking-wider text-slate-900 mb-1.5 border-b border-dashed border-slate-300 pb-1 text-left">
                        {language === "bn" ? "কার্যকারিতা (Effectiveness / Efficacy):" : "EFFECTIVENESS / EFFICACY:"}
                      </span>
                      <div className="grid grid-cols-1 gap-1.5 font-bold">
                        {["Residual Treatment", "Knockdown Treatment"].map((item) => {
                          const isChecked = activeReportDetails.methods?.some(m => m && typeof m === "string" && m.toLowerCase() === item.toLowerCase());
                          return (
                            <div key={item} className="flex items-center gap-1.5 font-bold text-[9.5px]">
                              <div className={`w-3.5 h-3.5 border flex items-center justify-center rounded-sm transition shrink-0 ${
                                isChecked ? "border-slate-800 bg-rose-50 text-rose-900 font-extrabold" : "border-slate-300 bg-white"
                              }`}>
                                {isChecked ? <span className="text-[9px] leading-none">✔</span> : null}
                              </div>
                              <span className="text-[10px] text-slate-800 whitespace-nowrap">{item}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                    <div className="mt-2 flex items-center gap-1 text-[8.5px] text-slate-500 bg-slate-50 p-1 rounded border border-slate-200">
                      <span>🎫 {language === "bn" ? "যাচাইকৃত নিরাপদ ফর্মূলা মানসমূহ" : "Verified safe formula values"}</span>
                    </div>
                  </div>
                </div>

                {/* ================= SECTION 4: INFESTATION MONITORING TABLE ================= */}
                <div className="border border-slate-800 bg-white p-3 space-y-2">
                  <span className="block font-black uppercase tracking-wider text-slate-900 border-b border-dashed border-slate-300 pb-1 text-[10.5px]">
                    4. INFESTATION MONITORING TABLE / DETAILED INCIDENCE MATRIX:
                  </span>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[11px] border-collapse min-w-[500px]">
                      <thead>
                        <tr className="bg-slate-900 text-white uppercase text-[8px] tracking-wider font-extrabold">
                          <th className="p-2 border border-slate-800 w-[180px]">PEST TYPE / SPECIES</th>
                          <th className="p-2 border border-slate-800 w-[60px] text-center">NONE</th>
                          <th className="p-2 border border-slate-800 w-[60px] text-center">LOW</th>
                          <th className="p-2 border border-slate-800 w-[60px] text-center">MEDIUM</th>
                          <th className="p-2 border border-slate-800 w-[60px] text-center">HIGH</th>
                          <th className="p-2 border border-slate-800">FINDINGS LOCATION</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {activeReportDetails.infestation && Object.keys(activeReportDetails.infestation).length > 0 ? (
                          Object.entries(activeReportDetails.infestation).map(([key, level], idx) => {
                            const match = key.match(/^([^(]+)(?:\s*\(([^)]+)\))?/);
                            const pestName = match ? match[1].trim() : key;
                            const findingsLocation = (match && match[2]) ? match[2].trim() : "N/A";
                            const currentLevel = (String(level || "None")).trim();

                            return (
                              <tr key={idx} className="bg-white">
                                <td className="p-2 border border-slate-200 font-sans font-extrabold text-slate-950 uppercase text-[10px]">
                                  {pestName}
                                </td>
                                {["None", "Low", "Medium", "High"].map((levelOpt) => {
                                  const isSelected = currentLevel.toLowerCase() === levelOpt.toLowerCase();
                                  return (
                                    <td key={levelOpt} className="p-2 border border-slate-200 text-center">
                                      <div className="flex justify-center items-center">
                                        <div className={`w-5 h-5 border flex items-center justify-center rounded transition ${
                                          isSelected 
                                            ? "border-slate-850 bg-indigo-50 text-indigo-900 font-black" 
                                            : "border-slate-300 bg-white"
                                        }`}>
                                          {isSelected ? (
                                            <span className="font-extrabold text-[12px] leading-none text-indigo-650">✔</span>
                                          ) : null}
                                        </div>
                                      </div>
                                    </td>
                                  );
                                })}
                                <td className="p-2 border border-slate-205 text-slate-800 font-bold uppercase font-sans text-[10px]">
                                  {findingsLocation}
                                </td>
                              </tr>
                            );
                          })
                        ) : (
                          <tr className="bg-white">
                            <td colSpan={6} className="p-3 text-center text-slate-400 font-sans italic">
                              {language === "bn" ? "কোন প্রকার উপদ্রব সনাক্ত করা যায়নি।" : "No pest infestation incidence parameters recorded."}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* ================= LINE-BY-LINE SECTOR 5: CHEMICAL DOSAGES & DILUTION DOSES REGISTERED ================= */}
                <div className="print-page-break-before bg-slate-50/50 border border-slate-800 rounded-xl p-4 space-y-3">
                  <div className="border-b border-dashed border-slate-300 pb-2">
                    <span className="text-[10px] font-bold text-indigo-700 uppercase tracking-widest font-mono block">
                      {language === "bn" ? "৫. ব্যবহৃত কেমিক্যাল ও ডোজ জাবদা" : "5. CHEMICAL DOSAGES & DILUTION DOSES REGISTERED"}
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[11px] border-collapse min-w-[500px]">
                      <thead>
                        <tr className="bg-slate-900 text-white uppercase text-[8px] tracking-wider font-black">
                          <th className="p-2 border border-slate-800">CHEMICAL NAME</th>
                          <th className="p-2 border border-slate-800">DILUTION RATE</th>
                          <th className="p-2 border border-slate-800">QTY SPEC</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 font-mono">
                        {activeReportDetails.chemicals && activeReportDetails.chemicals.length > 0 ? (
                          activeReportDetails.chemicals.map((chem, idx) => (
                             <tr key={idx} className="bg-white">
                               <td className="p-2 border border-slate-200 font-sans font-extrabold text-slate-950 uppercase">{chem.name}</td>
                               <td className="p-2 border border-slate-200 text-slate-700">{chem.dilution}</td>
                               <td className="p-2 border border-slate-200 text-slate-900 font-extrabold">{chem.used}</td>
                             </tr>
                          ))
                        ) : (
                          <tr className="bg-white">
                            <td colSpan={3} className="p-3 text-center text-slate-400 font-sans italic">
                              {language === "bn" ? "কোন প্রকার কেমিক্যাল উপাদান ব্যবহার করার প্রয়োজন হয়নি।" : "No chemical material usage parameters recorded for this schedule service."}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* SANITARY RATINGS & CREW */}
                <div className="border border-slate-800 bg-white divide-y divide-slate-800 text-[10.5px]">
                  
                  {/* Sanitation block */}
                  <div className="p-2.5 flex flex-col md:flex-row md:items-center justify-between gap-3 flex-wrap bg-[#FFFDF9]">
                    <div className="md:w-3/12 min-w-[130px] text-left">
                      <span className="text-[10.5px] font-extrabold text-slate-900 uppercase">
                        {language === "bn" ? "স্যানিটেশন কন্ডিশন:" : "Sanitation Condition:"}
                      </span>
                    </div>
                    <div className="md:w-4/12 flex items-center justify-start md:justify-center gap-4">
                      {(["Poor", "Satisfactory", "Good"] as const).map(lev => {
                        const isChecked = (activeReportDetails.sanitation || "Good") === lev;
                        return (
                          <div key={lev} className="flex items-center gap-1.5 font-bold select-none text-[10px]">
                            <div className="w-3.5 h-3.5 rounded-full border border-slate-400 flex items-center justify-center bg-white shrink-0">
                              {isChecked && (
                                <div className="w-2 h-2 rounded-full bg-emerald-600" />
                              )}
                            </div>
                            <span className={isChecked ? "text-slate-900 font-extrabold" : "text-slate-500"}>
                              {lev === "Good" ? (language === "bn" ? "ভালো" : "Good") : lev === "Satisfactory" ? (language === "bn" ? "সন্তোষজনক" : "Satisfactory") : (language === "bn" ? "খারাপ" : "Poor")}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                    <div className="w-full md:flex-1 text-left">
                      <div className="w-full bg-[#FFFDF3] border border-slate-300 text-slate-900 font-bold rounded px-2.5 py-1 text-[10.5px] min-h-[22px] flex items-center font-mono">
                        {activeReportDetails.sanitationRemarks || (language === "bn" ? "কোন রিমার্কস বা মন্তব্য নেই।" : "No remarks.")}
                      </div>
                    </div>
                  </div>

                  {/* Proofing block */}
                  <div className="p-2.5 flex flex-col md:flex-row md:items-center justify-between gap-3 flex-wrap bg-[#FFFDF9]">
                    <div className="md:w-3/12 min-w-[130px] text-left">
                      <span className="text-[10.5px] font-extrabold text-slate-900 uppercase">
                        {language === "bn" ? "প্রুফিং কন্ডিশন:" : "Proofing Condition:"}
                      </span>
                    </div>
                    <div className="md:w-4/12 flex items-center justify-start md:justify-center gap-4">
                      {(["Poor", "Satisfactory", "Good"] as const).map(lev => {
                        const isChecked = (activeReportDetails.proofing || "Good") === lev;
                        return (
                          <div key={lev} className="flex items-center gap-1.5 font-bold select-none text-[10px]">
                            <div className="w-3.5 h-3.5 rounded-full border border-slate-400 flex items-center justify-center bg-white shrink-0">
                              {isChecked && (
                                <div className="w-2 h-2 rounded-full bg-indigo-600" />
                              )}
                            </div>
                            <span className={isChecked ? "text-slate-900 font-extrabold" : "text-slate-500"}>
                              {lev === "Good" ? (language === "bn" ? "ভালো" : "Good") : lev === "Satisfactory" ? (language === "bn" ? "সন্তোষজনক" : "Satisfactory") : (language === "bn" ? "খারাপ" : "Poor")}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                    <div className="w-full md:flex-1 text-left">
                      <div className="w-full bg-[#FFFDF3] border border-slate-300 text-slate-900 font-bold rounded px-2.5 py-1 text-[10.5px] min-h-[22px] flex items-center font-mono">
                        {activeReportDetails.proofingRemarks || (language === "bn" ? "কোন রিমার্কস বা মন্তব্য নেই।" : "No remarks.")}
                      </div>
                    </div>
                  </div>



                </div>

                {/* ================= LINE-BY-LINE SECTOR 6: ADVISORIES / RECOMMENDATIONS ================= */}
                <div className="bg-slate-50/50 border border-slate-800 rounded-xl p-4 space-y-2">
                  <span className="text-[10px] font-bold text-indigo-700 uppercase tracking-widest font-mono block">
                    {language === "bn" ? "৬. স্যানিটারি নির্দেশিকা ও প্রতিরোধক পরামর্শ" : "6. OPERATIONAL COMPLIANCE ADVISORIES / RECOMMENDATIONS"}
                  </span>
                  <div className="p-3 bg-white rounded-lg border border-slate-350 shadow-sm">
                    <ul className="space-y-1.5 text-[11px] text-slate-850 font-sans">
                      {Array.isArray(activeReportDetails.recommendations) && activeReportDetails.recommendations.length > 0 ? (
                        activeReportDetails.recommendations.map((r, i) => (
                          <li key={i} className="font-sans font-medium leading-relaxed">
                            {r}
                          </li>
                        ))
                      ) : (
                        <li className="text-slate-400 italic font-sans font-medium leading-relaxed">
                          Keep environmental water inlets airtight and sanitization channels active.
                        </li>
                      )}
                    </ul>
                  </div>
                </div>

                {/* ================= LINE-BY-LINE SECTOR 7: BILLING INVOICE STRUCTURE ================= */}
                {(() => {
                  const isFree = !activeReportDetails.billing?.amount || 
                                 activeReportDetails.billing?.amount === 0 || 
                                 String(activeReportDetails.billing?.amount).toLowerCase().trim() === "no charge" ||
                                 String(activeReportDetails.billing?.amount).trim() === "" ||
                                 String(activeReportDetails.billing?.amount).trim() === "No";

                  if (isFree) return null;

                  return (
                    <div className="bg-slate-50/50 border border-slate-800 rounded-xl p-4 space-y-3">
                      <span className="text-[10px] font-bold text-slate-800 uppercase tracking-widest font-mono block">
                        💰 {language === "bn" ? "৭. বিলিং তথ্য" : "7. BILLING INVOICE REPORT SUMMARY"}
                      </span>
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                        <div className="bg-white p-2 rounded-lg border border-slate-300">
                          <span className="text-slate-400 block text-[8px] font-bold uppercase">INVOICE SERIAL NO</span>
                          <span className="font-mono font-bold text-slate-850 block mt-0.5">{activeReportDetails.billing?.invoiceNo || `PC-${activeReportDetails.id}`}</span>
                        </div>
                        <div className="bg-white p-2 rounded-lg border border-slate-300">
                          <span className="text-slate-400 block text-[8px] font-bold uppercase">SUBTOTAL AMOUNT</span>
                          <span className="font-mono font-extrabold text-slate-850 block mt-0.5">{activeReportDetails.billing?.amount || 0} AED</span>
                        </div>
                        <div className="bg-white p-2 rounded-lg border border-slate-300">
                          <span className="text-slate-400 block text-[8px] font-bold uppercase">TAX (5.0% GST)</span>
                          <span className="font-mono text-slate-500 font-bold block mt-0.5">{activeReportDetails.billing?.vat || 0} AED</span>
                        </div>
                        <div className="bg-emerald-50 border border-emerald-300 p-2 rounded-lg">
                          <span className="text-emerald-700 block text-[8px] font-black uppercase">TOTAL SECURE CHARGE</span>
                          <span className="font-mono font-black text-emerald-800 text-sm block mt-0.5 select-all">{activeReportDetails.billing?.total || 0} AED</span>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* ================= LINE-BY-LINE SECTOR 9: OFFICIAL VALIDATION SIGNATURE BLOCK ================= */}
                <div className="pt-4 border-t border-slate-400">
                  <span className="text-[10px] font-bold text-indigo-700 uppercase tracking-widest font-mono block mb-3 text-center">
                    {language === "bn" ? "৮. স্বাক্ষর ও সীল ভ্যালিডেশন সনদ" : "8. OFFICIAL STAMP & SEAL RECOGNITION"}
                  </span>
                  
                  <div className="grid grid-cols-2 gap-4 text-center text-[10px] select-none">
                    <div className="space-y-1">
                      <span className="text-slate-500 block uppercase text-[8px] font-bold">Client Seal / Signature</span>
                      <div className="h-20 border border-dashed border-slate-300 rounded-lg flex items-center justify-center p-1 bg-white shadow-inner">
                        {activeReportDetails.signatures?.client ? (
                          <img src={activeReportDetails.signatures.client} alt="Client signature" className="max-h-16 object-contain" />
                        ) : (
                          <span className="text-slate-300 text-[8px] font-mono">[ Clinician Representative ]</span>
                        )}
                      </div>
                      <span className="font-sans block font-extrabold text-slate-800 truncate">{activeReportDetails.contactPerson || "Attendant Guest"}</span>
                    </div>

                    <div className="space-y-1">
                      <span className="text-slate-500 block uppercase text-[8px] font-bold">Engineer & Technician Signature</span>
                      <div className="h-20 border border-dashed border-slate-300 rounded-lg flex items-center justify-center p-1 bg-white shadow-inner">
                        {activeReportDetails.signatures?.technician || activeReportDetails.signatures?.supervisor ? (
                          <img src={activeReportDetails.signatures.technician || activeReportDetails.signatures.supervisor} alt="Engineer & Technician signature" className="max-h-16 object-contain" />
                        ) : (
                          <span className="bg-sky-50 text-sky-700 text-[8px] font-bold px-2 py-1 rounded border border-sky-100 select-none">CERTIFIED OPERATOR</span>
                        )}
                      </div>
                      <span className="font-sans block text-slate-800 font-semibold text-[9.5px]">AL WAFA Specialist</span>
                    </div>
                  </div>
                </div>

                {/* Letterhead Footer */}
                <div className="border-t border-slate-300 pt-3 text-center text-[8.5px] text-slate-400 font-serif leading-relaxed font-bold">
                  <p>Tel: 04-2959731, Fax: 04-2959732, P.O Box: 181244, Deira, Dubai - United Arab Emirates</p>
                  <p>E-mail: pestcontrol@alwafagroupuae.com, wafastaruae@yahoo.com | Website: www.alwafagroupuae.com</p>
                </div>

              </div>

            </div>

            <div className="no-print bg-[#F8FAFC] border-t border-slate-200 p-4 shrink-0 flex flex-wrap gap-2.5 justify-end items-center font-sans">
              <button
                onClick={() => {
                  onSelectReport(activeReportDetails);
                  setActiveReportDetails(null);
                  setTab("master_form");
                }}
                className="px-4 py-2 bg-slate-900 hover:bg-slate-850 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <span>📝 Auto-Fill/Copy to form</span>
              </button>
              <button
                onClick={() => setActiveReportDetails(null)}
                className="px-4 py-2 bg-[#2563EB] hover:bg-blue-700 text-white font-bold rounded-xl text-xs cursor-pointer"
              >
                Close View
              </button>
            </div>

          </div>
        </div>
      )}

    </div>
  );
}
