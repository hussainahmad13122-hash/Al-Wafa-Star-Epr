import React, { useEffect, useMemo, useRef, useState } from "react";
import { Printer, X, ChevronUp, ChevronDown, Download } from "lucide-react";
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

interface StackedPdfViewerModalProps {
  title: string;
  reports: ReportItem[];
  language: "en" | "ar" | "bn";
  onClose: () => void;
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
  const candidates = [report?.ticketNo, report?.slNo];
  for (const raw of candidates) {
    if (!raw) continue;
    const stripped = String(raw)
      .trim()
      .replace(/^(?:PDF|SL|TKT|REP)-?/gi, "")
      .replace(/-AL$/i, "")
      .trim();
    const digitsOnly = stripped.replace(/\D/g, "");
    if (digitsOnly) return digitsOnly;
  }
  const parts = String(report?.id || "").split("-");
  if (parts.length > 1 && parts[1]) {
    const d = parts[1].replace(/\D/g, "");
    if (d) return d;
  }
  return String(fallbackIndex + 1).padStart(4, "0");
};

interface LazyReportCardProps {
  report: ReportItem;
  index: number;
  total: number;
  language: "en" | "ar" | "bn";
  scrollRootRef: React.RefObject<HTMLDivElement | null>;
  forceRender: boolean;
  onRegisterNode: (index: number, el: HTMLDivElement | null) => void;
  onPrintSingle: (report: ReportItem) => void;
}

const LazyReportSheetCard: React.FC<LazyReportCardProps> = React.memo(
  ({
    report,
    index,
    total,
    language,
    scrollRootRef,
    forceRender,
    onRegisterNode,
    onPrintSingle,
  }) => {
    const cardRef = useRef<HTMLDivElement | null>(null);
    const [isNearViewport, setIsNearViewport] = useState(
      total <= 12 || index < 4 || forceRender,
    );

    useEffect(() => {
      if (forceRender && !isNearViewport) {
        setIsNearViewport(true);
      }
    }, [forceRender, isNearViewport]);

    useEffect(() => {
      if (total <= 12) {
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
            setIsNearViewport(entry.isIntersecting);
          }
        },
        {
          root: root || null,
          rootMargin: "1600px 0px",
          threshold: 0,
        },
      );

      observer.observe(el);
      return () => observer.disconnect();
    }, [total, scrollRootRef]);

    const facilityName = getFacilityDisplayName(report);
    const slNo = getReportSerial(report, index);
    const opDate = report.dateOfOperation || (report as any).date || "";
    const isEng = !!(report as any).rawEngineeringData;

    const isFree =
      !report.billing?.amount ||
      report.billing?.amount === 0 ||
      String(report.billing?.amount).toLowerCase().trim() === "no charge" ||
      String(report.billing?.amount).trim() === "" ||
      String(report.billing?.amount).trim() === "No";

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
        {/* Clean Static Report Divider Strip (shown in multi-report stacked mode, never sticky for 60fps scroll) */}
        {total > 1 && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-slate-900 text-white border border-slate-700 shadow-sm">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="px-2 py-0.5 rounded-md bg-emerald-500 text-slate-950 font-mono font-black text-[11px] shrink-0">
                #{index + 1} / {total}
              </span>
              <span className="font-black text-xs uppercase tracking-wide text-white truncate">
                {facilityName}
              </span>
              {report.emirate && (
                <span className="hidden sm:inline-block px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-[10px] font-mono font-bold text-slate-300 shrink-0">
                  {report.emirate}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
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
                onClick={() => onPrintSingle(report)}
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
        )}

        {/* Physical Paper Sheet matching Dashboard Compliance Gateway */}
        {isNearViewport || forceRender ? (
          isEng ? (
            <div className="bg-white border-2 border-slate-800 rounded-xl p-5 shadow-md space-y-4 text-slate-900">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300 pb-3">
                <div>
                  <div className="text-xs font-black text-red-600 uppercase tracking-wider">
                    AL WAFA STAR — ENGINEERING SURVEY REPORT
                  </div>
                  <div className="text-sm font-black text-slate-950 uppercase mt-0.5">
                    {facilityName}
                  </div>
                </div>
                <div className="text-right font-mono text-[11px] font-bold text-slate-700">
                  <div>Report No: {slNo}</div>
                  <div>Date: {opDate || "N/A"}</div>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                  <div className="font-bold text-slate-500 uppercase text-[10px]">
                    Emirate / Region
                  </div>
                  <div className="font-black text-slate-900 mt-0.5">
                    {report.emirate || "Dubai"}
                  </div>
                </div>
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                  <div className="font-bold text-slate-500 uppercase text-[10px]">
                    Engineer
                  </div>
                  <div className="font-black text-slate-900 mt-0.5">
                    {(report as any).rawEngineeringData?.engineerName ||
                      report.contactPerson ||
                      "AL WAFA Engineer"}
                  </div>
                </div>
              </div>
              {(report as any).rawEngineeringData?.inspectionNotes && (
                <div className="p-3 bg-[#FFFDF3] border border-slate-300 rounded-lg text-xs text-slate-800 leading-relaxed">
                  {(report as any).rawEngineeringData.inspectionNotes}
                </div>
              )}
            </div>
          ) : (
            <div className="print-sheet-paper bg-[#FFFDF3] border-2 border-slate-800 rounded-xl p-4 sm:p-6 shadow-md space-y-4 text-slate-950 relative overflow-hidden">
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

              {/* ================= PAPER HEADER BLOCK ================= */}
              <div className="border border-slate-800 p-3 bg-white relative z-10">
                <div className="flex flex-col md:flex-row justify-between items-center gap-3 pb-2 border-b border-slate-300 text-center md:text-left">
                  {/* Left Header info */}
                  <div className="space-y-1.5 w-full md:w-auto text-left">
                    <div className="flex items-center gap-1.5 font-semibold text-xs">
                      <span className="text-slate-500 font-mono">SL. No</span>
                      <span className="min-w-[68px] px-2 py-0.5 bg-yellow-50/60 border border-red-300 text-red-600 font-bold font-mono text-center rounded">
                        {slNo}
                      </span>
                    </div>

                    <div className="flex flex-col gap-1 text-[10.5px]">
                      <div className="flex items-center gap-1.5">
                        <span className="text-slate-500 w-14 font-medium">
                          Date:
                        </span>
                        <span className="px-2 py-0.5 border border-slate-300 rounded font-mono font-bold bg-white text-slate-900 min-w-[105px] text-center">
                          {opDate || "—"}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-slate-500 w-14 font-medium">
                          Contract:
                        </span>
                        <span className="px-2 py-0.5 border border-slate-300 rounded font-medium bg-white text-slate-900 min-w-[105px] text-center">
                          {report.contractNo || "CON-PRE-2026"}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Central Star & Trademark block */}
                  <div className="flex flex-col items-center">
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
                  <div className="hidden md:block w-32" />
                </div>

                {/* TREATMENT REPORT title line */}
                <div className="bg-slate-900 text-white text-center font-serif font-black tracking-wider text-[12px] py-1 mt-1.5">
                  TREATMENT REPORT
                </div>
              </div>

              {/* CLIENT & DETAILS SECTION */}
              <div className="border border-slate-800 bg-white grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-800 text-[10.5px] relative z-10">
                <div className="p-3 space-y-2">
                  <div className="flex items-start gap-1">
                    <span className="font-extrabold text-slate-500 uppercase min-w-[120px] block shrink-0">
                      CLIENT NAME:
                    </span>
                    <span className="font-black text-slate-900 uppercase break-words">
                      {facilityName}
                    </span>
                  </div>
                  <div className="flex items-start gap-1">
                    <span className="font-extrabold text-slate-500 uppercase min-w-[120px] block shrink-0">
                      CONTACT NO. (OPT):
                    </span>
                    <span className="font-bold text-slate-800">
                      {report.mobile || "+971 50 0000000"}
                    </span>
                  </div>
                  <div className="flex items-start gap-1">
                    <span className="font-extrabold text-slate-500 uppercase min-w-[120px] block shrink-0">
                      TIME START:
                    </span>
                    <span className="font-bold text-slate-800 uppercase">
                      {report.startTime || "2:45 PM"}
                    </span>
                  </div>
                </div>

                <div className="p-3 space-y-2">
                  <div className="flex items-start gap-1">
                    <span className="font-extrabold text-slate-500 uppercase min-w-[100px] block shrink-0">
                      ADDRESS:
                    </span>
                    <span className="font-bold text-slate-900 uppercase break-words">
                      {report.address || report.emirate || "DUBAI"}
                    </span>
                  </div>
                  <div className="flex items-start gap-1">
                    <span className="font-extrabold text-slate-500 uppercase min-w-[100px] block shrink-0">
                      EMAIL (OPT):
                    </span>
                    <span className="font-bold text-slate-800 break-all">
                      {report.email || "pestcontrol@alwafagroupuae.com"}
                    </span>
                  </div>
                  <div className="flex items-start gap-1">
                    <span className="font-extrabold text-slate-500 uppercase min-w-[100px] block shrink-0">
                      TIME END:
                    </span>
                    <span className="font-bold text-slate-900 uppercase">
                      {report.endTime || "3:20 PM"}
                    </span>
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
                        report.categories?.some(
                          (c: any) =>
                            c &&
                            typeof c === "string" &&
                            c.toLowerCase() === item.toLowerCase(),
                        ) ||
                        report.methods?.some(
                          (m: any) =>
                            m &&
                            typeof m === "string" &&
                            m.toLowerCase() === item.toLowerCase(),
                        );
                      return (
                        <div
                          key={item}
                          className="flex items-center gap-1.5 font-bold"
                        >
                          <div
                            className={`w-4 h-4 border flex items-center justify-center rounded-sm shrink-0 ${
                              isChecked
                                ? "border-slate-800 bg-emerald-50 text-emerald-950 font-black"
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
                      const isChecked = report.categories?.some((c: any) => {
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
                          className="flex items-center gap-1.5 font-bold"
                        >
                          <div
                            className={`w-4 h-4 border flex items-center justify-center rounded-sm shrink-0 ${
                              isChecked
                                ? "border-slate-800 bg-indigo-50 text-indigo-900 font-black"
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
                {Array.isArray(report.areas) && report.areas.length > 0 ? (
                  <div className="mt-1.5 p-2.5 bg-[#FFFDF9] border border-slate-300 rounded font-mono text-[10px] font-bold text-slate-800 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-x-3 gap-y-1 leading-snug">
                    {report.areas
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
                      const isChecked = report.methods?.some(
                        (m: any) =>
                          m &&
                          typeof m === "string" &&
                          m.toLowerCase() === item.toLowerCase(),
                      );
                      return (
                        <div
                          key={item}
                          className="flex items-center gap-1.5 font-bold text-[9.5px]"
                        >
                          <div
                            className={`w-3.5 h-3.5 border flex items-center justify-center rounded-sm shrink-0 ${
                              isChecked
                                ? "border-slate-800 bg-emerald-50 text-emerald-900 font-extrabold"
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
                      const isChecked = report.methods?.some(
                        (m: any) =>
                          m &&
                          typeof m === "string" &&
                          m.toLowerCase() === item.toLowerCase(),
                      );
                      return (
                        <div
                          key={item}
                          className="flex items-center gap-1.5 font-bold text-[9.5px]"
                        >
                          <div
                            className={`w-3.5 h-3.5 border flex items-center justify-center rounded-sm shrink-0 ${
                              isChecked
                                ? "border-slate-800 bg-indigo-50 text-indigo-900 font-extrabold"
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
                        const isChecked = report.methods?.some(
                          (m: any) =>
                            m &&
                            typeof m === "string" &&
                            m.toLowerCase() === item.toLowerCase(),
                        );
                        return (
                          <div
                            key={item}
                            className="flex items-center gap-1.5 font-bold text-[9.5px]"
                          >
                            <div
                              className={`w-3.5 h-3.5 border flex items-center justify-center rounded-sm shrink-0 ${
                                isChecked
                                  ? "border-slate-800 bg-rose-50 text-rose-900 font-extrabold"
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
                <span className="block font-black uppercase tracking-wider text-slate-900 border-b border-dashed border-slate-300 pb-1 text-[10.5px]">
                  4. INFESTATION MONITORING TABLE / DETAILED INCIDENCE MATRIX:
                </span>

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
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {report.infestation &&
                      Object.keys(report.infestation).length > 0 ? (
                        Object.entries(report.infestation).map(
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
                <div className="border-b border-dashed border-slate-300 pb-1.5">
                  <span className="text-[10px] font-bold text-indigo-700 uppercase tracking-widest font-mono block">
                    {language === "bn"
                      ? "৫. ব্যবহৃত কেমিক্যাল ও ডোজ জাবদা"
                      : "5. CHEMICAL DOSAGES & DILUTION DOSES REGISTERED"}
                  </span>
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
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 font-mono">
                      {report.chemicals && report.chemicals.length > 0 ? (
                        report.chemicals.map((chem, idx) => (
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
                        (report.sanitation || "Good") === lev;
                      return (
                        <div
                          key={lev}
                          className="flex items-center gap-1.5 font-bold select-none text-[10px]"
                        >
                          <div className="w-3.5 h-3.5 rounded-full border border-slate-400 flex items-center justify-center bg-white shrink-0">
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
                    <div className="w-full bg-[#FFFDF3] border border-slate-300 text-slate-900 font-bold rounded px-2.5 py-1 text-[10.5px] min-h-[24px] flex items-center font-mono">
                      {report.sanitationRemarks ||
                        (language === "bn"
                          ? "কোন রিমার্কস বা মন্তব্য নেই।"
                          : "No remarks.")}
                    </div>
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
                      const isChecked = (report.proofing || "Good") === lev;
                      return (
                        <div
                          key={lev}
                          className="flex items-center gap-1.5 font-bold select-none text-[10px]"
                        >
                          <div className="w-3.5 h-3.5 rounded-full border border-slate-400 flex items-center justify-center bg-white shrink-0">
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
                    <div className="w-full bg-[#FFFDF3] border border-slate-300 text-slate-900 font-bold rounded px-2.5 py-1 text-[10.5px] min-h-[24px] flex items-center font-mono">
                      {report.proofingRemarks ||
                        (language === "bn"
                          ? "কোন রিমার্কস বা মন্তব্য নেই।"
                          : "No remarks.")}
                    </div>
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
                <div className="p-3 bg-white rounded-lg border border-slate-300 shadow-xs">
                  <ul className="space-y-1 text-[11px] text-slate-800 font-sans">
                    {Array.isArray(report.recommendations) &&
                    report.recommendations.length > 0 ? (
                      report.recommendations.map((r, i) => (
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
              </div>

              {/* SECTION 7: BILLING INVOICE SUMMARY (only if paid) */}
              {!isFree && (
                <div className="bg-slate-50/60 border border-slate-800 rounded-xl p-3.5 space-y-2.5 relative z-10">
                  <span className="text-[10px] font-bold text-slate-800 uppercase tracking-widest font-mono block">
                    💰{" "}
                    {language === "bn"
                      ? "৭. বিলিং তথ্য"
                      : "7. BILLING INVOICE REPORT SUMMARY"}
                  </span>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                    <div className="bg-white p-2 rounded-lg border border-slate-300">
                      <span className="text-slate-400 block text-[8px] font-bold uppercase">
                        INVOICE SERIAL NO
                      </span>
                      <span className="font-mono font-bold text-slate-800 block mt-0.5">
                        {report.billing?.invoiceNo || `PC-${report.id}`}
                      </span>
                    </div>
                    <div className="bg-white p-2 rounded-lg border border-slate-300">
                      <span className="text-slate-400 block text-[8px] font-bold uppercase">
                        SUBTOTAL AMOUNT
                      </span>
                      <span className="font-mono font-extrabold text-slate-800 block mt-0.5">
                        {report.billing?.amount || 0} AED
                      </span>
                    </div>
                    <div className="bg-white p-2 rounded-lg border border-slate-300">
                      <span className="text-slate-400 block text-[8px] font-bold uppercase">
                        TAX (5.0% GST)
                      </span>
                      <span className="font-mono text-slate-500 font-bold block mt-0.5">
                        {report.billing?.vat || 0} AED
                      </span>
                    </div>
                    <div className="bg-emerald-50 border border-emerald-300 p-2 rounded-lg">
                      <span className="text-emerald-700 block text-[8px] font-black uppercase">
                        TOTAL SECURE CHARGE
                      </span>
                      <span className="font-mono font-black text-emerald-800 text-sm block mt-0.5 select-all">
                        {report.billing?.total || 0} AED
                      </span>
                    </div>
                  </div>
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
                      {report.signatures?.client ? (
                        <img
                          src={report.signatures.client}
                          alt="Client signature"
                          loading="lazy"
                          className="max-h-16 object-contain"
                        />
                      ) : (
                        <span className="text-slate-400 text-[8px] font-mono">
                          [ Clinician Representative ]
                        </span>
                      )}
                    </div>
                    <span className="font-sans block font-extrabold text-slate-800 truncate">
                      {report.contactPerson || "Authorized Officer"}
                    </span>
                  </div>

                  <div className="space-y-1">
                    <span className="text-slate-500 block uppercase text-[8px] font-bold">
                      Engineer & Technician Signature
                    </span>
                    <div className="h-20 border border-dashed border-slate-300 rounded-lg flex items-center justify-center p-1 bg-white shadow-inner">
                      {report.signatures?.technician ||
                      report.signatures?.supervisor ? (
                        <img
                          src={
                            report.signatures.technician ||
                            report.signatures.supervisor
                          }
                          alt="Engineer & Technician signature"
                          loading="lazy"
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
          /* Lightweight off-screen placeholder preserving smooth scroll height */
          <div className="bg-[#FFFDF3] border-2 border-slate-300 rounded-xl p-6 min-h-[820px] flex flex-col justify-between text-slate-400">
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
}: StackedPdfViewerModalProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPrintingAll, setIsPrintingAll] = useState(false);

  const total = reports.length;

  // Keep activeIndex in bounds
  useEffect(() => {
    setActiveIndex(0);
  }, [reports]);

  // Passive rAF-throttled scroll tracker so dropdown reflects visible report smoothly
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container || total <= 1) return;

    let rafId: number | null = null;
    const handleScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        const containerTop = container.getBoundingClientRect().top;
        let closestIdx = 0;
        let smallestDist = Infinity;

        for (let i = 0; i < itemRefs.current.length; i++) {
          const node = itemRefs.current[i];
          if (!node) continue;
          const dist = Math.abs(node.getBoundingClientRect().top - containerTop - 24);
          if (dist < smallestDist) {
            smallestDist = dist;
            closestIdx = i;
          }
        }
        setActiveIndex((prev) => (prev === closestIdx ? prev : closestIdx));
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
    if (reports.length === 0 || isDownloadingBatch || isPrintingAll) return;
    if (reports.length === 1) {
      const single = reports[0];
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
        reports,
        language,
        mode: "download",
      });
    } finally {
      setIsDownloadingBatch(false);
    }
  };

  const handlePrintAll = async () => {
    if (reports.length === 0 || isPrintingAll || isDownloadingBatch) return;
    setIsPrintingAll(true);
    try {
      if (reports.length === 1) {
        await handlePrintSingle(reports[0]);
      } else {
        const bulkHtml = generateBulkBrowserPrintReportsHTML(reports, language);
        await printHTMLContent(bulkHtml, title);
      }
    } finally {
      setIsPrintingAll(false);
    }
  };

  const handlePrintSingle = async (report: ReportItem) => {
    const isEng = !!(report as any).rawEngineeringData;
    const html = isEng
      ? generateEngineeringHTML((report as any).rawEngineeringData, language)
      : generateBrowserPrintReportHTML(report, language);
    await printHTMLContent(html, getReportPdfFilename(report));
  };

  const dropdownItems = useMemo(
    () =>
      reports.map((r, idx) => ({
        id: r.id,
        label: `#${idx + 1} • ${getFacilityDisplayName(r)} (SL ${getReportSerial(r, idx)})`,
      })),
    [reports],
  );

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
              {title}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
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
              disabled={isPrintingAll || isDownloadingBatch}
              className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-black rounded-xl text-xs flex items-center gap-1.5 cursor-pointer transition duration-150 shadow border border-emerald-500/40"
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
              disabled={isPrintingAll || isDownloadingBatch}
              className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-white font-black rounded-xl text-xs flex items-center gap-1.5 cursor-pointer transition duration-150 shadow border border-slate-700"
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

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 px-3 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl cursor-pointer flex items-center gap-1 text-xs font-bold border border-slate-700"
            >
              <X className="w-4 h-4" />
              <span className="hidden sm:inline">
                {language === "bn" ? "বন্ধ" : "Close"}
              </span>
            </button>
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
                  ? `নিচের দিকে স্ক্রল করে একসাথে ${total}টি রিপোর্ট একের পর এক দেখুন। প্রিন্ট বা PDF সেভ করতে 'সব প্রিন্ট' অথবা প্রতিটি রিপোর্টের পাশে থাকা 'প্রিন্ট' বাটনে চাপ দিন।`
                  : `Scroll smoothly below to inspect all ${total} reports stacked one after another. Use 'Browser Print All' or any card's 'Print' button to save as PDF.`}
            </p>
          </div>
        </div>

        {/* Smooth Native Scroll Viewport (Dashboard Cream Paper Style) */}
        <div
          ref={scrollContainerRef}
          className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 md:p-8 space-y-8 bg-[#FFFDF3]"
          style={{ WebkitOverflowScrolling: "touch", willChange: "scroll-position" }}
        >
          {reports.map((report, idx) => (
            <LazyReportSheetCard
              key={`${report.id}-${idx}`}
              report={report}
              index={idx}
              total={total}
              language={language}
              scrollRootRef={scrollContainerRef}
              forceRender={Math.abs(idx - activeIndex) <= 2}
              onRegisterNode={(i, node) => {
                itemRefs.current[i] = node;
              }}
              onPrintSingle={handlePrintSingle}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
