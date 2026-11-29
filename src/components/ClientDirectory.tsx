import { useState, useEffect, useRef } from "react";
import StackedPdfViewerModal from "./StackedPdfViewerModal";
import {
  Search,
  MapPin,
  ClipboardCopy,
  Check,
  AlertCircle,
  FileSpreadsheet,
  Maximize2,
  Trash2,
  PlusSquare,
  Sparkles,
  Info,
  Calendar,
  Layers,
  CheckCircle,
  HelpCircle,
  X,
  PlusCircle,
  Eye,
  Activity,
  User,
  FlaskConical,
  CreditCard,
  Download,
  FolderDown,
  FileCheck,
  Printer,
} from "lucide-react";
import {
  exportSelectedReportsBatch,
  BatchExportMode,
  BatchExportProgress,
} from "../utils/batchPdfExporter";
import {
  ReportItem,
  STANDARD_FACILITIES,
  EMIRATE_MAPPING_FACILITIES,
  getCurrentUserPermissions
} from "../types";
import {
  getStoreValue,
  saveStoreValue,
  deleteDocument,
  subscribeStoreValue,
} from "../localDatabase";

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

interface ClientDirectoryProps {
  onSelectClientToPrefill: (client: any) => void;
  language: "en" | "ar" | "bn";
  reports: ReportItem[];
  onUpdateReports: (newReports: ReportItem[]) => void;
  loggedInUser?: any;
}

const extractNumericSerialForBadge = (report: any): string => {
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
  const idStr = String(report?.id || "");
  const repMatch = idStr.match(/^(?:REP|PDF|SL|TKT)-(\d+)/i);
  if (repMatch?.[1]) return repMatch[1];
  const anyDigits = idStr.replace(/\D/g, "");
  if (anyDigits) return anyDigits.slice(0, 8);
  return "0230";
};

export const generateReportHTML = (report: any, language: string) => {
  const slNo = extractNumericSerialForBadge(report);

  const serviceCategories = [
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

  const rawBillAmt = Number(report.billing?.amount || 0);
  const isFreeBilling =
    !report.billing?.amount ||
    rawBillAmt <= 0 ||
    String(report.billing?.amount).toLowerCase().trim() === "no charge" ||
    String(report.billing?.amount).trim() === "" ||
    String(report.billing?.amount).trim() === "No";

  let facilityNameStr = "Service Report";
  const fRaw = report.facilityName ?? report.clientName;
  if (fRaw) {
    if (typeof fRaw === "object") {
      facilityNameStr =
        fRaw.name || fRaw.facilityName || fRaw.label || "Service Report";
    } else {
      facilityNameStr = String(fRaw);
    }
  }

  const escapeHtml = (val: any) =>
    String(val ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const safeFacility = escapeHtml(facilityNameStr);
  const safeSl = escapeHtml(slNo);
  const safeDate = escapeHtml(report.dateOfOperation || report.date || "");
  const contractVal = String(report.contractNo || "").trim();
  const safeContract = escapeHtml(contractVal || "Optional");
  const safeAddress = escapeHtml(report.address || report.emirate || "DUBAI");
  const safeMobile = escapeHtml(report.mobile || "+971 50 0000000");
  const safeEmail = escapeHtml(report.email || "pestcontrol@alwafagroupuae.com");
  const safeStart = escapeHtml(report.startTime || "2:45 PM");
  const safeEnd = escapeHtml(report.endTime || "3:20 PM");
  const safeSanitation = (report.sanitation || "Good").toLowerCase();
  const safeProofing = (report.proofing || "Good").toLowerCase();
  const safeSanRemarks = escapeHtml(
    report.sanitationRemarks || "No remarks.",
  );
  const safeProRemarks = escapeHtml(
    report.proofingRemarks || "No remarks.",
  );

  const areaItems = Array.isArray(report.areas)
    ? report.areas
        .flatMap((a: any) => String(a || "").split(/\r?\n/))
        .map((s: string) => s.trim())
        .filter(Boolean)
    : typeof report.areas === "string" && report.areas.trim()
      ? report.areas
          .split(/\r?\n/)
          .map((s: string) => s.trim())
          .filter(Boolean)
      : [];

  const starWatermarkHtml = `
        <div class="watermark-star" aria-hidden="true">
            <svg viewBox="0 0 100 100" width="420" height="420">
                <polygon points="50,5 64,36 98,36 71,57 81,91 50,70 19,91 29,57 2,36 36,36" fill="#ED1C24" />
            </svg>
        </div>`;

  const htmlContent = `<!DOCTYPE html>
<html lang="${language}">
<head>
    <meta charset="UTF-8">
    <title>${safeFacility}</title>
    <style>
        * {
            box-sizing: border-box;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
            color-adjust: exact !important;
        }
        html, body {
            margin: 0;
            padding: 12px;
            background-color: #ffffff;
            font-family: Arial, Helvetica, sans-serif;
            color: #0f172a;
            -webkit-text-size-adjust: 100%;
            text-size-adjust: 100%;
        }

        .report-wrapper {
            width: 766px;
            min-height: 1110px;
            margin: 0 auto 14px auto;
            padding: 14px 16px;
            background-color: #FFFDF3;
            border: 2px solid #0f172a;
            border-radius: 12px;
            position: relative;
            box-sizing: border-box;
            overflow: hidden;
        }
        .report-wrapper:last-of-type {
            margin-bottom: 0;
        }

        .watermark-star {
            position: absolute;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            width: 420px;
            height: 420px;
            opacity: 0.06;
            pointer-events: none;
            z-index: 0;
        }
        .watermark-star svg {
            width: 100%;
            height: 100%;
            display: block;
        }

        .z-content {
            position: relative;
            z-index: 10;
        }

        .header-box {
            background-color: #ffffff;
            border: 1px solid #1e293b;
            padding: 12px;
            margin-bottom: 14px;
            position: relative;
            z-index: 10;
        }
        .header-top-row {
            display: flex;
            justify-content: space-between;
            align-items: center;
            border-bottom: 1px solid #cbd5e1;
            padding-bottom: 8px;
        }
        .meta-col {
            display: flex;
            flex-direction: column;
            gap: 4px;
        }
        .meta-row {
            display: flex;
            align-items: center;
            gap: 6px;
        }
        .meta-label {
            width: 54px;
            flex-shrink: 0;
            font-size: 10.5px;
            color: #64748b;
            font-weight: 600;
        }
        .meta-value-sl {
            width: 112px;
            min-width: 112px;
            border-radius: 4px;
            font-family: "Courier New", monospace;
            text-align: center;
            font-size: 10.5px;
            padding: 2px 6px;
            color: #dc2626;
            font-weight: 700;
            border: 1px solid #fca5a5;
            background-color: #fefce8;
        }
        .meta-value-box {
            width: 112px;
            min-width: 112px;
            border-radius: 4px;
            font-family: "Courier New", monospace;
            text-align: center;
            font-size: 10.5px;
            padding: 2px 6px;
            color: #0f172a;
            font-weight: 700;
            border: 1px solid #cbd5e1;
            background-color: #ffffff;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
        .brand-block {
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 10px;
        }
        .brand-ar {
            font-family: Georgia, serif;
            font-size: 13px;
            font-weight: 700;
            color: #020617;
            line-height: 1.15;
        }
        .brand-en-line {
            display: flex;
            align-items: baseline;
            gap: 5px;
            margin-top: 1px;
        }
        .brand-main {
            font-family: "Courier New", monospace;
            font-size: 12px;
            font-weight: 900;
            color: #ED1C24;
        }
        .brand-sub {
            font-family: Arial, Helvetica, sans-serif;
            font-size: 10px;
            font-weight: 700;
            color: #ED1C24;
        }
        .division-pill {
            display: inline-block;
            margin-top: 3px;
            background-color: #0f172a;
            color: #facc15;
            font-family: "Courier New", monospace;
            font-size: 8.5px;
            font-weight: 800;
            text-transform: uppercase;
            letter-spacing: 0.06em;
            border-radius: 9999px;
            padding: 2px 10px;
        }
        .title-strip {
            width: 100%;
            background-color: #0f172a;
            color: #ffffff;
            font-family: Georgia, serif;
            font-weight: 700;
            font-size: 12px;
            text-transform: uppercase;
            letter-spacing: 0.08em;
            padding: 5px 0;
            margin-top: 6px;
            text-align: center;
        }

        .card-box {
            background-color: #ffffff;
            border: 1px solid #1e293b;
            margin-bottom: 14px;
            position: relative;
            z-index: 10;
        }
        .card-box-last {
            margin-bottom: 0;
        }

        .split-table {
            width: 100%;
            border-collapse: collapse;
            table-layout: fixed;
        }
        .split-table td {
            vertical-align: top;
            padding: 10px 12px;
        }
        .split-table td + td {
            border-left: 1px solid #1e293b;
        }

        .kv-row {
            display: flex;
            align-items: flex-start;
            gap: 6px;
            font-size: 10px;
            line-height: 1.35;
            margin-bottom: 4px;
        }
        .kv-row:last-child {
            margin-bottom: 0;
        }
        .kv-label {
            min-width: 104px;
            flex-shrink: 0;
            font-weight: 800;
            color: #64748b;
            text-transform: uppercase;
            font-size: 9px;
        }
        .kv-val {
            font-weight: 800;
            color: #0f172a;
            word-break: break-word;
        }

        .dashed-heading {
            font-size: 9.5px;
            font-weight: 800;
            color: #0f172a;
            text-transform: uppercase;
            letter-spacing: 0.04em;
            border-bottom: 1px dashed #cbd5e1;
            padding-bottom: 4px;
            margin-bottom: 8px;
        }

        .chk-item {
            display: flex;
            align-items: center;
            gap: 5px;
            font-size: 9.5px;
            font-weight: 700;
            color: #1e293b;
        }
        .chk-square {
            width: 15px;
            height: 15px;
            border: 1px solid #cbd5e1;
            border-radius: 3px;
            background-color: #ffffff;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            font-size: 10px;
            font-weight: 900;
            line-height: 1;
            flex-shrink: 0;
        }
        .chk-em {
            background-color: #ecfdf5;
            border-color: #1e293b;
            color: #064e3b;
        }
        .chk-in {
            background-color: #eef2ff;
            border-color: #1e293b;
            color: #312e81;
        }
        .chk-rs {
            background-color: #fff1f2;
            border-color: #1e293b;
            color: #881337;
        }

        .covered-mono-box {
            background-color: #FFFDF9;
            border: 1px solid #cbd5e1;
            border-radius: 4px;
            padding: 12px 14px;
            font-family: "Courier New", monospace;
            font-size: 9.5px;
            font-weight: 700;
            color: #1e293b;
            line-height: 1.55;
        }

        .safe-pill {
            margin-top: 8px;
            padding: 4px 8px;
            background-color: #f8fafc;
            border: 1px solid #e2e8f0;
            border-radius: 4px;
            font-size: 8.5px;
            font-weight: 700;
            color: #64748b;
            display: flex;
            align-items: center;
            gap: 5px;
        }

        .infest-table,
        .chem-table {
            width: 100%;
            border-collapse: collapse;
        }
        .infest-table thead th,
        .chem-table thead th {
            background-color: #0f172a;
            color: #ffffff;
            text-transform: uppercase;
            font-size: 8px;
            font-weight: 800;
            letter-spacing: 0.05em;
            padding: 6px 8px;
            border: 1px solid #1e293b;
        }
        .infest-table tbody td,
        .chem-table tbody td {
            background-color: #ffffff;
            color: #0f172a;
            border: 1px solid #cbd5e1;
            padding: 6px 8px;
            font-size: 9.5px;
            vertical-align: middle;
        }
        .infest-check {
            width: 19px;
            height: 19px;
            border: 1px solid #cbd5e1;
            border-radius: 4px;
            background-color: #ffffff;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            font-size: 11px;
            font-weight: 900;
            margin: 0 auto;
        }
        .infest-check.checked {
            background-color: #eef2ff;
            border-color: #1e293b;
            color: #312e81;
        }

        /* Page 2 exact cards */
        .slate-section-card {
            background-color: #f8fafc;
            border: 1px solid #1e293b;
            border-radius: 12px;
            padding: 16px;
            margin-bottom: 16px;
            position: relative;
            z-index: 10;
        }
        .indigo-dashed-heading {
            color: #4338ca;
            font-family: "Courier New", monospace;
            font-size: 10px;
            font-weight: 800;
            text-transform: uppercase;
            letter-spacing: 0.05em;
            border-bottom: 1px dashed #cbd5e1;
            padding-bottom: 5px;
            margin-bottom: 10px;
        }

        .cond-panel {
            background-color: #FFFDF9;
            padding: 10px 12px;
        }
        .cond-panel-top {
            border-bottom: 1px solid #1e293b;
        }
        .cond-header-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
            margin-bottom: 6px;
        }
        .cond-title {
            font-size: 9.5px;
            font-weight: 800;
            color: #0f172a;
            text-transform: uppercase;
        }
        .cond-radios {
            display: flex;
            align-items: center;
            gap: 14px;
            font-size: 9.5px;
            font-weight: 700;
        }
        .radio-circle {
            width: 12px;
            height: 12px;
            border-radius: 9999px;
            border: 1px solid #94a3b8;
            background-color: #ffffff;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            flex-shrink: 0;
        }
        .radio-dot-em {
            width: 7px;
            height: 7px;
            border-radius: 9999px;
            background-color: #059669;
        }
        .radio-dot-in {
            width: 7px;
            height: 7px;
            border-radius: 9999px;
            background-color: #4f46e5;
        }
        .cond-remarks-box {
            background-color: #FFFDF3;
            border: 1px solid #cbd5e1;
            border-radius: 4px;
            padding: 5px 8px;
            font-family: "Courier New", monospace;
            font-size: 9.5px;
            font-weight: 700;
            color: #0f172a;
        }

        .advisories-inner-card {
            background-color: #ffffff;
            border: 1px solid #cbd5e1;
            border-radius: 8px;
            padding: 12px;
            font-size: 10px;
            line-height: 1.5;
            color: #1e293b;
            font-weight: 500;
        }

        .sig-block {
            border-top: 1px solid #94a3b8;
            padding-top: 14px;
            position: relative;
            z-index: 10;
        }
        .sig-heading {
            text-align: center;
            color: #4338ca;
            font-family: "Courier New", monospace;
            font-size: 10px;
            font-weight: 800;
            text-transform: uppercase;
            letter-spacing: 0.05em;
            margin-bottom: 10px;
        }
        .sig-grid {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 16px;
            text-align: center;
        }
        .sig-box {
            height: 80px;
            background-color: #ffffff;
            border: 1px dashed #cbd5e1;
            border-radius: 8px;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 6px;
        }
        .sig-box img {
            max-height: 64px;
            max-width: 100%;
            object-fit: contain;
        }

        .footer-letterhead {
            border-top: 1px solid #cbd5e1;
            padding-top: 12px;
            margin-top: 16px;
            text-align: center;
            font-family: Georgia, serif;
            font-size: 8.5px;
            font-weight: 700;
            color: #94a3b8;
            line-height: 1.45;
            position: relative;
            z-index: 10;
        }

        @media print {
            @page {
                size: A4 portrait;
                margin: 6mm 8mm;
            }
            html, body {
                margin: 0 !important;
                padding: 0 !important;
                background-color: #ffffff !important;
            }
            .report-wrapper {
                width: 100% !important;
                min-height: 254mm !important;
                margin: 0 !important;
                padding: 12px 14px !important;
                background-color: #FFFDF3 !important;
                border: 2px solid #0f172a !important;
                border-radius: 12px !important;
                page-break-after: always !important;
                break-after: page !important;
            }
            .report-wrapper:last-of-type {
                page-break-after: avoid !important;
                break-after: avoid !important;
            }
            .header-box,
            .card-box {
                margin-bottom: 10px !important;
            }
            .card-box-last {
                margin-bottom: 0 !important;
            }
            .covered-mono-box {
                padding: 9px 12px !important;
                line-height: 1.42 !important;
            }
        }
    </style>
</head>
<body>
    <!-- ==================== PAGE 1 ==================== -->
    <div class="report-wrapper">
        ${starWatermarkHtml}

        <!-- Header Box -->
        <div class="header-box">
            <div class="header-top-row">
                <div class="meta-col">
                    <div class="meta-row">
                        <span class="meta-label">SL. No</span>
                        <span class="meta-value-sl">${safeSl}</span>
                    </div>
                    <div class="meta-row">
                        <span class="meta-label">Date:</span>
                        <span class="meta-value-box">${safeDate || "—"}</span>
                    </div>
                    <div class="meta-row">
                        <span class="meta-label">Contract:</span>
                        <span class="meta-value-box">${safeContract}</span>
                    </div>
                </div>

                <div class="brand-block">
                    <svg viewBox="0 0 100 100" style="width: 26px; height: 26px; flex-shrink: 0;">
                        <polygon points="50,5 64,36 98,36 71,57 81,91 50,70 19,91 29,57 2,36 36,36" fill="#ED1C24" />
                    </svg>
                    <div>
                        <div class="brand-ar">نجمة الوفاء</div>
                        <div class="brand-en-line">
                            <span class="brand-main">AL WAFA STAR</span>
                            <span class="brand-sub">Pest Control Services</span>
                        </div>
                        <div>
                            <span class="division-pill">PEST CONTROL DIVISION</span>
                        </div>
                    </div>
                </div>

                <div style="width: 120px; flex-shrink: 0;"></div>
            </div>

            <div class="title-strip">TREATMENT REPORT</div>
        </div>

        <!-- Client & Time Box -->
        <div class="card-box">
            <table class="split-table">
                <tr>
                    <td style="width: 50%;">
                        <div class="kv-row">
                            <span class="kv-label">CLIENT NAME:</span>
                            <span class="kv-val" style="text-transform: uppercase;">${safeFacility}</span>
                        </div>
                        <div class="kv-row">
                            <span class="kv-label">CONTACT NO. (OPT):</span>
                            <span class="kv-val">${safeMobile}</span>
                        </div>
                        <div class="kv-row">
                            <span class="kv-label">TIME START:</span>
                            <span class="kv-val" style="text-transform: uppercase;">${safeStart}</span>
                        </div>
                    </td>
                    <td style="width: 50%;">
                        <div class="kv-row">
                            <span class="kv-label" style="min-width: 82px;">ADDRESS:</span>
                            <span class="kv-val" style="text-transform: uppercase;">${safeAddress}</span>
                        </div>
                        <div class="kv-row">
                            <span class="kv-label" style="min-width: 82px;">EMAIL (OPT):</span>
                            <span class="kv-val" style="word-break: break-all;">${safeEmail}</span>
                        </div>
                        <div class="kv-row">
                            <span class="kv-label" style="min-width: 82px;">TIME END:</span>
                            <span class="kv-val" style="text-transform: uppercase;">${safeEnd}</span>
                        </div>
                    </td>
                </tr>
            </table>
        </div>

        <!-- Service Checklists & Treatment Scope Box -->
        <div class="card-box">
            <table class="split-table">
                <tr>
                    <td style="width: 50%;">
                        <div class="dashed-heading">SERVICE CHECKLISTS:</div>
                        <div style="display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px 4px;">
                            ${serviceCategories
                              .map((item) => {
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
                                return `<div class="chk-item">
                                    <span class="chk-square ${isChecked ? "chk-em" : ""}">${isChecked ? "✔" : ""}</span>
                                    <span style="white-space: nowrap;">${item}</span>
                                </div>`;
                              })
                              .join("")}
                        </div>
                    </td>
                    <td style="width: 50%;">
                        <div class="dashed-heading">TREATMENT SCOPE (ABBR):</div>
                        <div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px 6px;">
                            ${treatmentScopes
                              .map((item) => {
                                const isChecked = report.categories?.some((c: any) => {
                                  if (!c || typeof c !== "string") return false;
                                  const lc = c.toLowerCase();
                                  return (
                                    lc === item.toLowerCase() ||
                                    lc === `${item.toLowerCase()} treatment` ||
                                    lc.startsWith(item.toLowerCase() + " ")
                                  );
                                });
                                return `<div class="chk-item">
                                    <span class="chk-square ${isChecked ? "chk-in" : ""}">${isChecked ? "✔" : ""}</span>
                                    <span style="white-space: nowrap;">${item}</span>
                                </div>`;
                              })
                              .join("")}
                        </div>
                    </td>
                </tr>
            </table>
        </div>

        <!-- Covered Area Details & Findings Box -->
        <div class="card-box" style="padding: 12px;">
            <div class="dashed-heading">COVERED AREA DETAILS &amp; FINDINGS:</div>
            ${
              areaItems.length > 0
                ? `<div class="covered-mono-box">
                    ${areaItems
                      .map((line: string) => `<div>• ${escapeHtml(line)}</div>`)
                      .join("")}
                </div>`
                : `<div class="covered-mono-box" style="color: #94a3b8; font-style: italic;">
                    ${language === "bn" ? "কোন কাভারেজ এরিয়া বিবরণী যুক্ত করা নাই।" : "No covered area details logged."}
                </div>`
            }
        </div>

        <!-- Methods & Efficacy Box -->
        <div class="card-box">
            <table class="split-table">
                <tr>
                    <td style="width: 33.33%;">
                        <div class="dashed-heading">METHOD OF APPLICATION:</div>
                        <div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 5px 6px;">
                            ${appMethods
                              .map((item) => {
                                const isChecked = report.methods?.some(
                                  (m: any) =>
                                    m &&
                                    typeof m === "string" &&
                                    m.toLowerCase() === item.toLowerCase(),
                                );
                                return `<div class="chk-item" style="font-size: 9px;">
                                    <span class="chk-square ${isChecked ? "chk-em" : ""}">${isChecked ? "✔" : ""}</span>
                                    <span style="white-space: nowrap;">${item}</span>
                                </div>`;
                              })
                              .join("")}
                        </div>
                    </td>
                    <td style="width: 33.33%;">
                        <div class="dashed-heading">METHOD OF TREATMENT:</div>
                        <div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 5px 6px;">
                            ${treatMethods
                              .map((item) => {
                                const isChecked = report.methods?.some(
                                  (m: any) =>
                                    m &&
                                    typeof m === "string" &&
                                    m.toLowerCase() === item.toLowerCase(),
                                );
                                return `<div class="chk-item" style="font-size: 9px;">
                                    <span class="chk-square ${isChecked ? "chk-in" : ""}">${isChecked ? "✔" : ""}</span>
                                    <span style="white-space: nowrap;">${item}</span>
                                </div>`;
                              })
                              .join("")}
                        </div>
                    </td>
                    <td style="width: 33.34%;">
                        <div style="display: flex; flex-direction: column; justify-content: space-between; min-height: 82px;">
                            <div>
                                <div class="dashed-heading">EFFECTIVENESS / EFFICACY:</div>
                                <div style="display: flex; flex-direction: column; gap: 5px;">
                                    ${efficacyRatings
                                      .map((item) => {
                                        const isChecked = report.methods?.some(
                                          (m: any) =>
                                            m &&
                                            typeof m === "string" &&
                                            m.toLowerCase() === item.toLowerCase(),
                                        );
                                        return `<div class="chk-item" style="font-size: 9px;">
                                            <span class="chk-square ${isChecked ? "chk-rs" : ""}">${isChecked ? "✔" : ""}</span>
                                            <span style="white-space: nowrap;">${item}</span>
                                        </div>`;
                                      })
                                      .join("")}
                                </div>
                            </div>
                            <div class="safe-pill">
                                <span>🎫</span>
                                <span>Verified safe formula values</span>
                            </div>
                        </div>
                    </td>
                </tr>
            </table>
        </div>

        <!-- Section 4 Card (Last block on Page 1) -->
        <div class="card-box card-box-last" style="padding: 12px;">
            <div class="dashed-heading">4. INFESTATION MONITORING TABLE / DETAILED INCIDENCE MATRIX:</div>
            <table class="infest-table">
                <thead>
                    <tr>
                        <th style="width: 34%; text-align: left;">PEST TYPE / SPECIES</th>
                        <th style="width: 9%; text-align: center;">NONE</th>
                        <th style="width: 9%; text-align: center;">LOW</th>
                        <th style="width: 9%; text-align: center;">MEDIUM</th>
                        <th style="width: 9%; text-align: center;">HIGH</th>
                        <th style="width: 30%; text-align: left;">FINDINGS LOCATION</th>
                    </tr>
                </thead>
                <tbody>
                    ${
                      Object.keys(report.infestation || {}).length > 0
                        ? Object.entries(report.infestation)
                            .map(([key, level]: any) => {
                              const match = key.match(/^([^(]+)(?:\s*\(([^)]+)\))?/);
                              const pestName = escapeHtml(match ? match[1].trim() : key);
                              const findingsLocation = escapeHtml(
                                match && match[2] ? match[2].trim() : "N/A",
                              );
                              const currentLevel = String(level || "None")
                                .trim()
                                .toLowerCase();
                              return `<tr>
                                <td style="font-weight: 800; text-transform: uppercase;">${pestName}</td>
                                ${["none", "low", "medium", "high"]
                                  .map((lvl) => {
                                    const isSel = currentLevel === lvl;
                                    return `<td style="text-align: center;">
                                      <span class="infest-check ${isSel ? "checked" : ""}">${isSel ? "✔" : ""}</span>
                                    </td>`;
                                  })
                                  .join("")}
                                <td style="font-weight: 700; text-transform: uppercase; color: #1e293b;">${findingsLocation}</td>
                              </tr>`;
                            })
                            .join("")
                        : `<tr>
                            <td colspan="6" style="text-align: center; font-style: italic; color: #94a3b8; padding: 8px;">
                                ${language === "bn" ? "কোন প্রকার উপদ্রব সনাক্ত করা যায়নি।" : "No pest infestation incidence parameters recorded."}
                            </td>
                          </tr>`
                    }
                </tbody>
            </table>
        </div>
    </div>

    <!-- ==================== PAGE 2 ==================== -->
    <div class="report-wrapper">
        ${starWatermarkHtml}

        <!-- Section 5 Card -->
        <div class="slate-section-card">
            <div class="indigo-dashed-heading">
                5. CHEMICAL DOSAGES &amp; DILUTION DOSES REGISTERED
            </div>
            <table class="chem-table" style="font-family: 'Courier New', monospace;">
                <thead>
                    <tr>
                        <th style="width: 45%; text-align: left;">CHEMICAL NAME</th>
                        <th style="width: 30%; text-align: left;">DILUTION RATE</th>
                        <th style="width: 25%; text-align: left;">QTY SPEC</th>
                    </tr>
                </thead>
                <tbody>
                    ${
                      report.chemicals && report.chemicals.length > 0
                        ? report.chemicals
                            .map(
                              (chem: any) => `<tr>
                                <td style="font-weight: 800; text-transform: uppercase;">${escapeHtml(chem.name)}</td>
                                <td style="color: #334155; font-weight: 700;">${escapeHtml(chem.dilution || "10ml / 1 L")}</td>
                                <td style="font-weight: 800; color: #0f172a;">${escapeHtml(chem.used || "100 ML")}</td>
                              </tr>`,
                            )
                            .join("")
                        : `<tr>
                            <td colspan="3" style="text-align: center; font-style: italic; color: #94a3b8; padding: 8px;">
                                ${language === "bn" ? "কোন প্রকার কেমিক্যাল উপাদান ব্যবহার করার প্রয়োজন হয়নি।" : "No chemical material usage parameters recorded for this schedule service."}
                            </td>
                          </tr>`
                    }
                </tbody>
            </table>
        </div>

        <!-- Sanitation & Proofing Card -->
        <div class="card-box" style="background-color: #FFFDF9; margin-bottom: 16px;">
            <div class="cond-panel cond-panel-top">
                <div class="cond-header-row">
                    <span class="cond-title">SANITATION CONDITION:</span>
                    <div class="cond-radios">
                        ${(["poor", "satisfactory", "good"] as const)
                          .map((opt) => {
                            const isSel = safeSanitation === opt;
                            const label = opt.charAt(0).toUpperCase() + opt.slice(1);
                            return `<div style="display: flex; align-items: center; gap: 5px; color: ${isSel ? "#0f172a" : "#64748b"};">
                                <span class="radio-circle">${isSel ? '<span class="radio-dot-em"></span>' : ""}</span>
                                <span>${label}</span>
                            </div>`;
                          })
                          .join("")}
                    </div>
                </div>
                <div class="cond-remarks-box">${safeSanRemarks}</div>
            </div>

            <div class="cond-panel">
                <div class="cond-header-row">
                    <span class="cond-title">PROOFING CONDITION:</span>
                    <div class="cond-radios">
                        ${(["poor", "satisfactory", "good"] as const)
                          .map((opt) => {
                            const isSel = safeProofing === opt;
                            const label = opt.charAt(0).toUpperCase() + opt.slice(1);
                            return `<div style="display: flex; align-items: center; gap: 5px; color: ${isSel ? "#0f172a" : "#64748b"};">
                                <span class="radio-circle">${isSel ? '<span class="radio-dot-in"></span>' : ""}</span>
                                <span>${label}</span>
                            </div>`;
                          })
                          .join("")}
                    </div>
                </div>
                <div class="cond-remarks-box">${safeProRemarks}</div>
            </div>
        </div>

        <!-- Section 6 Card -->
        <div class="slate-section-card">
            <div class="indigo-dashed-heading">
                6. OPERATIONAL COMPLIANCE ADVISORIES / RECOMMENDATIONS
            </div>
            <div class="advisories-inner-card">
                ${
                  Array.isArray(report.recommendations) && report.recommendations.length > 0
                    ? report.recommendations
                        .map((rec: string) => `<div style="margin-bottom: 4px;">${escapeHtml(rec)}</div>`)
                        .join("")
                    : typeof report.recommendations === "string" && report.recommendations.trim()
                      ? `<div>${escapeHtml(report.recommendations)}</div>`
                      : `<div style="color: #64748b; font-style: italic;">Keep environmental water inlets airtight and sanitization channels active.</div>`
                }
            </div>
        </div>

        <!-- Section 7 (Optional Billing Card, rendered only if billing amount > 0) -->
        ${
          !isFreeBilling
            ? `<div class="slate-section-card">
                <div class="indigo-dashed-heading" style="color: #1e293b;">
                    7. BILLING INVOICE REPORT SUMMARY
                </div>
                <div style="display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; font-size: 9.5px;">
                    <div style="background: #ffffff; padding: 7px 9px; border-radius: 6px; border: 1px solid #cbd5e1;">
                        <div style="font-size: 7.5px; font-weight: 700; color: #94a3b8; text-transform: uppercase;">INVOICE SERIAL NO</div>
                        <div style="font-family: 'Courier New', monospace; font-weight: 800; color: #1e293b; margin-top: 3px;">${escapeHtml(report.billing?.invoiceNo || `PC-${report.id}`)}</div>
                    </div>
                    <div style="background: #ffffff; padding: 7px 9px; border-radius: 6px; border: 1px solid #cbd5e1;">
                        <div style="font-size: 7.5px; font-weight: 700; color: #94a3b8; text-transform: uppercase;">SUBTOTAL AMOUNT</div>
                        <div style="font-family: 'Courier New', monospace; font-weight: 800; color: #1e293b; margin-top: 3px;">${escapeHtml(report.billing?.amount || 0)} AED</div>
                    </div>
                    <div style="background: #ffffff; padding: 7px 9px; border-radius: 6px; border: 1px solid #cbd5e1;">
                        <div style="font-size: 7.5px; font-weight: 700; color: #94a3b8; text-transform: uppercase;">TAX (5.0% GST)</div>
                        <div style="font-family: 'Courier New', monospace; font-weight: 700; color: #64748b; margin-top: 3px;">${escapeHtml(report.billing?.vat || 0)} AED</div>
                    </div>
                    <div style="background: #ecfdf5; padding: 7px 9px; border-radius: 6px; border: 1px solid #6ee7b7;">
                        <div style="font-size: 7.5px; font-weight: 900; color: #047857; text-transform: uppercase;">TOTAL SECURE CHARGE</div>
                        <div style="font-family: 'Courier New', monospace; font-weight: 900; color: #065f46; font-size: 11px; margin-top: 3px;">${escapeHtml(report.billing?.total || 0)} AED</div>
                    </div>
                </div>
            </div>`
            : ""
        }

        <!-- Section 8 Signature Block -->
        <div class="sig-block">
            <div class="sig-heading">8. OFFICIAL STAMP &amp; SEAL RECOGNITION</div>
            <div class="sig-grid">
                <div>
                    <div style="font-size: 8px; font-weight: 700; color: #64748b; text-transform: uppercase; margin-bottom: 4px;">CLIENT SEAL / SIGNATURE</div>
                    <div class="sig-box">
                        ${
                          report.signatures?.client
                            ? `<img src="${report.signatures.client}" alt="Client signature" />`
                            : `<span style="color: #cbd5e1; font-size: 8.5px; font-family: 'Courier New', monospace;">[ Clinician Representative ]</span>`
                        }
                    </div>
                    <div style="font-size: 9px; font-weight: 800; color: #1e293b; margin-top: 4px;">${escapeHtml(report.contactPerson || "Authorized Officer")}</div>
                </div>
                <div>
                    <div style="font-size: 8px; font-weight: 700; color: #64748b; text-transform: uppercase; margin-bottom: 4px;">ENGINEER &amp; TECHNICIAN SIGNATURE</div>
                    <div class="sig-box">
                        ${
                          report.signatures?.technician || report.signatures?.supervisor
                            ? `<img src="${report.signatures.technician || report.signatures.supervisor}" alt="Engineer signature" />`
                            : `<span style="background: #f0f9ff; color: #0369a1; font-size: 8.5px; font-weight: 700; padding: 4px 10px; border-radius: 4px; border: 1px solid #e0f2fe;">CERTIFIED OPERATOR</span>`
                        }
                    </div>
                    <div style="font-size: 9px; font-weight: 700; color: #1e293b; margin-top: 4px;">AL WAFA Specialist</div>
                </div>
            </div>
        </div>

        <!-- Footer Letterhead -->
        <div class="footer-letterhead">
            <p style="margin: 0;">Tel: 04-2959731, Fax: 04-2959732, P.O Box: 181244, Deira, Dubai - United Arab Emirates</p>
            <p style="margin: 2px 0 0 0; color: #ED1C24;">E-mail: pestcontrol@alwafagroupuae.com, wafastaruae@yahoo.com | Website: www.alwafagroupuae.com</p>
        </div>
    </div>
</body>
</html>`;

  return htmlContent;
};

export const generateBrowserPrintReportHTML = (report: any, language: string) => {
  const slNo = extractNumericSerialForBadge(report);

  const serviceCategories = [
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

  const rawBillAmt = Number(report.billing?.amount || 0);
  const isFreeBilling =
    !report.billing?.amount ||
    rawBillAmt <= 0 ||
    String(report.billing?.amount).toLowerCase().trim() === "no charge" ||
    String(report.billing?.amount).trim() === "" ||
    String(report.billing?.amount).trim() === "No";

  let facilityNameStr = "Service Report";
  const fRaw = report.facilityName ?? report.clientName;
  if (fRaw) {
    if (typeof fRaw === "object") {
      facilityNameStr =
        fRaw.name || fRaw.facilityName || fRaw.label || "Service Report";
    } else {
      facilityNameStr = String(fRaw);
    }
  }

  const escapeHtml = (val: any) =>
    String(val ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const safeFacility = escapeHtml(facilityNameStr);
  const safeSl = escapeHtml(slNo);
  const safeDate = escapeHtml(report.dateOfOperation || report.date || "");
  const contractVal = String(report.contractNo || "").trim();
  const safeContract = escapeHtml(contractVal || "Optional");
  const safeAddress = escapeHtml(report.address || report.emirate || "DUBAI");
  const safeMobile = escapeHtml(report.mobile || "+971 50 0000000");
  const safeEmail = escapeHtml(report.email || "pestcontrol@alwafagroupuae.com");
  const safeStart = escapeHtml(report.startTime || "2:45 PM");
  const safeEnd = escapeHtml(report.endTime || "3:20 PM");
  const safeSanitation = (report.sanitation || "Good").toLowerCase();
  const safeProofing = (report.proofing || "Good").toLowerCase();
  const safeSanRemarks = escapeHtml(
    report.sanitationRemarks || "No remarks.",
  );
  const safeProRemarks = escapeHtml(
    report.proofingRemarks || "No remarks.",
  );

  const areaItems = Array.isArray(report.areas)
    ? report.areas
        .flatMap((a: any) => String(a || "").split(/\r?\n/))
        .map((s: string) => s.trim())
        .filter(Boolean)
    : typeof report.areas === "string" && report.areas.trim()
      ? report.areas
          .split(/\r?\n/)
          .map((s: string) => s.trim())
          .filter(Boolean)
      : [];

  const starWatermarkHtml = `
        <div class="watermark-star" aria-hidden="true">
            <svg viewBox="0 0 100 100" width="420" height="420">
                <polygon points="50,5 64,36 98,36 71,57 81,91 50,70 19,91 29,57 2,36 36,36" fill="#ED1C24" />
            </svg>
        </div>`;

  const htmlContent = `<!DOCTYPE html>
<html lang="${language}">
<head>
    <meta charset="UTF-8">
    <title>${safeFacility}</title>
    <style>
        * {
            box-sizing: border-box;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
            color-adjust: exact !important;
        }
        html, body {
            margin: 0;
            padding: 12px;
            background-color: #ffffff;
            font-family: Arial, Helvetica, sans-serif;
            color: #0f172a;
            -webkit-text-size-adjust: 100%;
            text-size-adjust: 100%;
        }

        .report-wrapper {
            width: 766px;
            min-height: 1110px;
            margin: 0 auto 14px auto;
            padding: 12px 14px;
            background-color: #FFFDF3;
            border: 2px solid #0f172a;
            border-radius: 12px;
            position: relative;
            box-sizing: border-box;
            overflow: hidden;
        }
        .report-wrapper:last-of-type {
            margin-bottom: 0;
        }

        .watermark-star {
            position: absolute;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            width: 420px;
            height: 420px;
            opacity: 0.06;
            pointer-events: none;
            z-index: 0;
        }
        .watermark-star svg {
            width: 100%;
            height: 100%;
            display: block;
        }

        .header-box {
            background-color: #ffffff;
            border: 1px solid #1e293b;
            padding: 9px 12px;
            margin-bottom: 9px;
            position: relative;
            z-index: 10;
        }
        .meta-col {
            display: flex;
            flex-direction: column;
            gap: 3px;
        }
        .meta-row {
            display: flex;
            align-items: center;
            gap: 6px;
        }
        .meta-label {
            width: 54px;
            flex-shrink: 0;
            font-size: 10px;
            color: #64748b;
            font-weight: 600;
        }
        .meta-value-sl {
            width: 112px;
            min-width: 112px;
            border-radius: 4px;
            font-family: "Courier New", monospace;
            text-align: center;
            font-size: 10px;
            padding: 2px 6px;
            color: #dc2626;
            font-weight: 700;
            border: 1px solid #fca5a5;
            background-color: #fefce8;
        }
        .meta-value-box {
            width: 112px;
            min-width: 112px;
            border-radius: 4px;
            font-family: "Courier New", monospace;
            text-align: center;
            font-size: 10px;
            padding: 2px 6px;
            color: #0f172a;
            font-weight: 700;
            border: 1px solid #cbd5e1;
            background-color: #ffffff;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
        .brand-block-stacked {
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 10px;
            margin-top: 6px;
            padding-bottom: 7px;
            border-bottom: 1px solid #cbd5e1;
        }
        .brand-ar {
            font-family: Georgia, serif;
            font-size: 13px;
            font-weight: 700;
            color: #020617;
            line-height: 1.15;
        }
        .brand-en-line {
            display: flex;
            align-items: baseline;
            gap: 5px;
            margin-top: 1px;
        }
        .brand-main {
            font-family: "Courier New", monospace;
            font-size: 12px;
            font-weight: 900;
            color: #ED1C24;
        }
        .brand-sub {
            font-family: Arial, Helvetica, sans-serif;
            font-size: 10px;
            font-weight: 700;
            color: #ED1C24;
        }
        .division-pill {
            display: inline-block;
            margin-top: 3px;
            background-color: #0f172a;
            color: #facc15;
            font-family: "Courier New", monospace;
            font-size: 8.5px;
            font-weight: 800;
            text-transform: uppercase;
            letter-spacing: 0.06em;
            border-radius: 9999px;
            padding: 2px 10px;
        }
        .title-strip {
            width: 100%;
            background-color: #0f172a;
            color: #ffffff;
            font-family: Georgia, serif;
            font-weight: 700;
            font-size: 11.5px;
            text-transform: uppercase;
            letter-spacing: 0.08em;
            padding: 4px 0;
            margin-top: 6px;
            text-align: center;
        }

        .card-box {
            background-color: #ffffff;
            border: 1px solid #1e293b;
            margin-bottom: 9px;
            position: relative;
            z-index: 10;
        }
        .card-box-last {
            margin-bottom: 0;
        }

        .stacked-section {
            padding: 8px 12px;
        }
        .stacked-section + .stacked-section {
            border-top: 1px solid #1e293b;
        }

        .kv-row {
            display: flex;
            align-items: flex-start;
            gap: 8px;
            font-size: 9.5px;
            line-height: 1.35;
            margin-bottom: 3px;
        }
        .kv-row:last-child {
            margin-bottom: 0;
        }
        .kv-label {
            min-width: 122px;
            flex-shrink: 0;
            font-weight: 800;
            color: #64748b;
            text-transform: uppercase;
            font-size: 8.8px;
        }
        .kv-val {
            font-weight: 800;
            color: #0f172a;
            word-break: break-word;
        }

        .dashed-heading {
            font-size: 9px;
            font-weight: 800;
            color: #0f172a;
            text-transform: uppercase;
            letter-spacing: 0.04em;
            border-bottom: 1px dashed #cbd5e1;
            padding-bottom: 3px;
            margin-bottom: 6px;
        }

        .chk-item {
            display: flex;
            align-items: center;
            gap: 5px;
            font-size: 9px;
            font-weight: 700;
            color: #1e293b;
        }
        .chk-square {
            width: 14px;
            height: 14px;
            border: 1px solid #cbd5e1;
            border-radius: 3px;
            background-color: #ffffff;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            font-size: 9.5px;
            font-weight: 900;
            line-height: 1;
            flex-shrink: 0;
        }
        .chk-em {
            background-color: #ecfdf5;
            border-color: #1e293b;
            color: #064e3b;
        }
        .chk-in {
            background-color: #eef2ff;
            border-color: #1e293b;
            color: #312e81;
        }
        .chk-rs {
            background-color: #fff1f2;
            border-color: #1e293b;
            color: #881337;
        }

        .covered-mono-box {
            background-color: #FFFDF9;
            border: 1px solid #cbd5e1;
            border-radius: 4px;
            padding: 8px 11px;
            font-family: "Courier New", monospace;
            font-size: 9.2px;
            font-weight: 700;
            color: #1e293b;
            line-height: 1.45;
        }

        .safe-pill {
            padding: 3px 8px;
            background-color: #f8fafc;
            border: 1px solid #e2e8f0;
            border-radius: 4px;
            font-size: 8.2px;
            font-weight: 700;
            color: #64748b;
            display: inline-flex;
            align-items: center;
            gap: 5px;
        }

        .infest-table,
        .chem-table {
            width: 100%;
            border-collapse: collapse;
        }
        .infest-table thead th,
        .chem-table thead th {
            background-color: #0f172a;
            color: #ffffff;
            text-transform: uppercase;
            font-size: 8px;
            font-weight: 800;
            letter-spacing: 0.05em;
            padding: 5px 8px;
            border: 1px solid #1e293b;
        }
        .infest-table tbody td,
        .chem-table tbody td {
            background-color: #ffffff;
            color: #0f172a;
            border: 1px solid #cbd5e1;
            padding: 5px 8px;
            font-size: 9px;
            vertical-align: middle;
        }
        .infest-check {
            width: 18px;
            height: 18px;
            border: 1px solid #cbd5e1;
            border-radius: 4px;
            background-color: #ffffff;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            font-size: 10.5px;
            font-weight: 900;
            margin: 0 auto;
        }
        .infest-check.checked {
            background-color: #eef2ff;
            border-color: #1e293b;
            color: #312e81;
        }

        .slate-section-card {
            background-color: #f8fafc;
            border: 1px solid #1e293b;
            border-radius: 12px;
            padding: 15px;
            margin-bottom: 15px;
            position: relative;
            z-index: 10;
        }
        .indigo-dashed-heading {
            color: #4338ca;
            font-family: "Courier New", monospace;
            font-size: 10px;
            font-weight: 800;
            text-transform: uppercase;
            letter-spacing: 0.05em;
            border-bottom: 1px dashed #cbd5e1;
            padding-bottom: 5px;
            margin-bottom: 10px;
        }

        .cond-panel {
            background-color: #FFFDF9;
            padding: 10px 12px;
        }
        .cond-panel-top {
            border-bottom: 1px solid #1e293b;
        }
        .cond-header-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
            margin-bottom: 6px;
        }
        .cond-title {
            font-size: 9.5px;
            font-weight: 800;
            color: #0f172a;
            text-transform: uppercase;
        }
        .cond-radios {
            display: flex;
            align-items: center;
            gap: 14px;
            font-size: 9.5px;
            font-weight: 700;
        }
        .radio-circle {
            width: 12px;
            height: 12px;
            border-radius: 9999px;
            border: 1px solid #94a3b8;
            background-color: #ffffff;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            flex-shrink: 0;
        }
        .radio-dot-em {
            width: 7px;
            height: 7px;
            border-radius: 9999px;
            background-color: #059669;
        }
        .radio-dot-in {
            width: 7px;
            height: 7px;
            border-radius: 9999px;
            background-color: #4f46e5;
        }
        .cond-remarks-box {
            background-color: #FFFDF3;
            border: 1px solid #cbd5e1;
            border-radius: 4px;
            padding: 5px 8px;
            font-family: "Courier New", monospace;
            font-size: 9.5px;
            font-weight: 700;
            color: #0f172a;
        }

        .advisories-inner-card {
            background-color: #ffffff;
            border: 1px solid #cbd5e1;
            border-radius: 8px;
            padding: 12px;
            font-size: 10px;
            line-height: 1.5;
            color: #1e293b;
            font-weight: 500;
        }

        .sig-block {
            border-top: 1px solid #94a3b8;
            padding-top: 14px;
            position: relative;
            z-index: 10;
        }
        .sig-heading {
            text-align: center;
            color: #4338ca;
            font-family: "Courier New", monospace;
            font-size: 10px;
            font-weight: 800;
            text-transform: uppercase;
            letter-spacing: 0.05em;
            margin-bottom: 10px;
        }
        .sig-grid {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 16px;
            text-align: center;
        }
        .sig-box {
            height: 80px;
            background-color: #ffffff;
            border: 1px dashed #cbd5e1;
            border-radius: 8px;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 6px;
        }
        .sig-box img {
            max-height: 64px;
            max-width: 100%;
            object-fit: contain;
        }

        .footer-letterhead {
            border-top: 1px solid #cbd5e1;
            padding-top: 12px;
            margin-top: 16px;
            text-align: center;
            font-family: Georgia, serif;
            font-size: 8.5px;
            font-weight: 700;
            color: #94a3b8;
            line-height: 1.45;
            position: relative;
            z-index: 10;
        }

        @media print {
            @page {
                size: A4 portrait;
                margin: 6mm 8mm;
            }
            html, body {
                margin: 0 !important;
                padding: 0 !important;
                background-color: #ffffff !important;
            }
            .report-wrapper {
                width: 100% !important;
                min-height: 254mm !important;
                margin: 0 !important;
                padding: 10px 14px !important;
                background-color: #FFFDF3 !important;
                border: 2px solid #0f172a !important;
                border-radius: 12px !important;
                page-break-after: always !important;
                break-after: page !important;
            }
            .report-wrapper:last-of-type {
                page-break-after: avoid !important;
                break-after: avoid !important;
            }
            .header-box,
            .card-box {
                margin-bottom: 8px !important;
            }
            .card-box-last {
                margin-bottom: 0 !important;
            }
        }
    </style>
</head>
<body>
    <!-- ==================== PAGE 1 (STACKED FULL-WIDTH SECTIONS) ==================== -->
    <div class="report-wrapper">
        ${starWatermarkHtml}

        <!-- Header Box -->
        <div class="header-box">
            <div class="meta-col">
                <div class="meta-row">
                    <span class="meta-label">SL. No</span>
                    <span class="meta-value-sl">${safeSl}</span>
                </div>
                <div class="meta-row">
                    <span class="meta-label">Date:</span>
                    <span class="meta-value-box">${safeDate || "—"}</span>
                </div>
                <div class="meta-row">
                    <span class="meta-label">Contract:</span>
                    <span class="meta-value-box">${safeContract}</span>
                </div>
            </div>

            <div class="brand-block-stacked">
                <svg viewBox="0 0 100 100" style="width: 24px; height: 24px; flex-shrink: 0;">
                    <polygon points="50,5 64,36 98,36 71,57 81,91 50,70 19,91 29,57 2,36 36,36" fill="#ED1C24" />
                </svg>
                <div>
                    <div class="brand-ar">نجمة الوفاء</div>
                    <div class="brand-en-line">
                        <span class="brand-main">AL WAFA STAR</span>
                        <span class="brand-sub">Pest Control Services</span>
                    </div>
                    <div>
                        <span class="division-pill">PEST CONTROL DIVISION</span>
                    </div>
                </div>
            </div>

            <div class="title-strip">TREATMENT REPORT</div>
        </div>

        <!-- Client & Time Box (Full-Width Stacked) -->
        <div class="card-box">
            <div class="stacked-section">
                <div class="kv-row">
                    <span class="kv-label">CLIENT NAME:</span>
                    <span class="kv-val" style="text-transform: uppercase;">${safeFacility}</span>
                </div>
                <div class="kv-row">
                    <span class="kv-label">CONTACT NO. (OPT):</span>
                    <span class="kv-val">${safeMobile}</span>
                </div>
                <div class="kv-row">
                    <span class="kv-label">TIME START:</span>
                    <span class="kv-val" style="text-transform: uppercase;">${safeStart}</span>
                </div>
            </div>
            <div class="stacked-section">
                <div class="kv-row">
                    <span class="kv-label">ADDRESS:</span>
                    <span class="kv-val" style="text-transform: uppercase;">${safeAddress}</span>
                </div>
                <div class="kv-row">
                    <span class="kv-label">EMAIL (OPT):</span>
                    <span class="kv-val" style="word-break: break-all;">${safeEmail}</span>
                </div>
                <div class="kv-row">
                    <span class="kv-label">TIME END:</span>
                    <span class="kv-val" style="text-transform: uppercase;">${safeEnd}</span>
                </div>
            </div>
        </div>

        <!-- Service Checklists & Treatment Scope Box (Full-Width Stacked) -->
        <div class="card-box">
            <div class="stacked-section">
                <div class="dashed-heading">SERVICE CHECKLISTS:</div>
                <div style="display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 5px 8px;">
                    ${serviceCategories
                      .map((item) => {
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
                        return `<div class="chk-item">
                            <span class="chk-square ${isChecked ? "chk-em" : ""}">${isChecked ? "✔" : ""}</span>
                            <span style="white-space: nowrap;">${item}</span>
                        </div>`;
                      })
                      .join("")}
                </div>
            </div>
            <div class="stacked-section">
                <div class="dashed-heading">TREATMENT SCOPE (ABBR):</div>
                <div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 5px 8px;">
                    ${treatmentScopes
                      .map((item) => {
                        const isChecked = report.categories?.some((c: any) => {
                          if (!c || typeof c !== "string") return false;
                          const lc = c.toLowerCase();
                          return (
                            lc === item.toLowerCase() ||
                            lc === `${item.toLowerCase()} treatment` ||
                            lc.startsWith(item.toLowerCase() + " ")
                          );
                        });
                        return `<div class="chk-item">
                            <span class="chk-square ${isChecked ? "chk-in" : ""}">${isChecked ? "✔" : ""}</span>
                            <span style="white-space: nowrap;">${item}</span>
                        </div>`;
                      })
                      .join("")}
                </div>
            </div>
        </div>

        <!-- Covered Area Details & Findings Box -->
        <div class="card-box" style="padding: 8px 12px;">
            <div class="dashed-heading">COVERED AREA DETAILS &amp; FINDINGS:</div>
            ${
              areaItems.length > 0
                ? `<div class="covered-mono-box">
                    ${areaItems
                      .map((line: string) => `<div>• ${escapeHtml(line)}</div>`)
                      .join("")}
                </div>`
                : `<div class="covered-mono-box" style="color: #94a3b8; font-style: italic;">
                    ${language === "bn" ? "কোন কাভারেজ এরিয়া বিবরণী যুক্ত করা নাই।" : "No covered area details logged."}
                </div>`
            }
        </div>

        <!-- Methods & Efficacy Box (Full-Width Stacked) -->
        <div class="card-box">
            <div class="stacked-section">
                <div class="dashed-heading">METHOD OF APPLICATION:</div>
                <div style="display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 5px 8px;">
                    ${appMethods
                      .map((item) => {
                        const isChecked = report.methods?.some(
                          (m: any) =>
                            m &&
                            typeof m === "string" &&
                            m.toLowerCase() === item.toLowerCase(),
                        );
                        return `<div class="chk-item">
                            <span class="chk-square ${isChecked ? "chk-em" : ""}">${isChecked ? "✔" : ""}</span>
                            <span style="white-space: nowrap;">${item}</span>
                        </div>`;
                      })
                      .join("")}
                </div>
            </div>
            <div class="stacked-section">
                <div class="dashed-heading">METHOD OF TREATMENT:</div>
                <div style="display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 5px 8px;">
                    ${treatMethods
                      .map((item) => {
                        const isChecked = report.methods?.some(
                          (m: any) =>
                            m &&
                            typeof m === "string" &&
                            m.toLowerCase() === item.toLowerCase(),
                        );
                        return `<div class="chk-item">
                            <span class="chk-square ${isChecked ? "chk-in" : ""}">${isChecked ? "✔" : ""}</span>
                            <span style="white-space: nowrap;">${item}</span>
                        </div>`;
                      })
                      .join("")}
                </div>
            </div>
            <div class="stacked-section">
                <div class="dashed-heading">EFFECTIVENESS / EFFICACY:</div>
                <div style="display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;">
                    <div style="display: flex; align-items: center; gap: 20px;">
                        ${efficacyRatings
                          .map((item) => {
                            const isChecked = report.methods?.some(
                              (m: any) =>
                                m &&
                                typeof m === "string" &&
                                m.toLowerCase() === item.toLowerCase(),
                            );
                            return `<div class="chk-item">
                                <span class="chk-square ${isChecked ? "chk-rs" : ""}">${isChecked ? "✔" : ""}</span>
                                <span style="white-space: nowrap;">${item}</span>
                            </div>`;
                          })
                          .join("")}
                    </div>
                    <div class="safe-pill">
                        <span>🎫</span>
                        <span>Verified safe formula values</span>
                    </div>
                </div>
            </div>
        </div>

        <!-- Section 4 Card (Last block on Page 1) -->
        <div class="card-box card-box-last" style="padding: 8px 12px;">
            <div class="dashed-heading">4. INFESTATION MONITORING TABLE / DETAILED INCIDENCE MATRIX:</div>
            <table class="infest-table">
                <thead>
                    <tr>
                        <th style="width: 34%; text-align: left;">PEST TYPE / SPECIES</th>
                        <th style="width: 9%; text-align: center;">NONE</th>
                        <th style="width: 9%; text-align: center;">LOW</th>
                        <th style="width: 9%; text-align: center;">MEDIUM</th>
                        <th style="width: 9%; text-align: center;">HIGH</th>
                        <th style="width: 30%; text-align: left;">FINDINGS LOCATION</th>
                    </tr>
                </thead>
                <tbody>
                    ${
                      Object.keys(report.infestation || {}).length > 0
                        ? Object.entries(report.infestation)
                            .map(([key, level]: any) => {
                              const match = key.match(/^([^(]+)(?:\s*\(([^)]+)\))?/);
                              const pestName = escapeHtml(match ? match[1].trim() : key);
                              const findingsLocation = escapeHtml(
                                match && match[2] ? match[2].trim() : "N/A",
                              );
                              const currentLevel = String(level || "None")
                                .trim()
                                .toLowerCase();
                              return `<tr>
                                <td style="font-weight: 800; text-transform: uppercase;">${pestName}</td>
                                ${["none", "low", "medium", "high"]
                                  .map((lvl) => {
                                    const isSel = currentLevel === lvl;
                                    return `<td style="text-align: center;">
                                      <span class="infest-check ${isSel ? "checked" : ""}">${isSel ? "✔" : ""}</span>
                                    </td>`;
                                  })
                                  .join("")}
                                <td style="font-weight: 700; text-transform: uppercase; color: #1e293b;">${findingsLocation}</td>
                              </tr>`;
                            })
                            .join("")
                        : `<tr>
                            <td colspan="6" style="text-align: center; font-style: italic; color: #94a3b8; padding: 6px;">
                                ${language === "bn" ? "কোন প্রকার উপদ্রব সনাক্ত করা যায়নি।" : "No pest infestation incidence parameters recorded."}
                            </td>
                          </tr>`
                    }
                </tbody>
            </table>
        </div>
    </div>

    <!-- ==================== PAGE 2 ==================== -->
    <div class="report-wrapper">
        ${starWatermarkHtml}

        <!-- Section 5 Card -->
        <div class="slate-section-card">
            <div class="indigo-dashed-heading">
                5. CHEMICAL DOSAGES &amp; DILUTION DOSES REGISTERED
            </div>
            <table class="chem-table" style="font-family: 'Courier New', monospace;">
                <thead>
                    <tr>
                        <th style="width: 45%; text-align: left;">CHEMICAL NAME</th>
                        <th style="width: 30%; text-align: left;">DILUTION RATE</th>
                        <th style="width: 25%; text-align: left;">QTY SPEC</th>
                    </tr>
                </thead>
                <tbody>
                    ${
                      report.chemicals && report.chemicals.length > 0
                        ? report.chemicals
                            .map(
                              (chem: any) => `<tr>
                                <td style="font-weight: 800; text-transform: uppercase;">${escapeHtml(chem.name)}</td>
                                <td style="color: #334155; font-weight: 700;">${escapeHtml(chem.dilution || "10ml / 1 L")}</td>
                                <td style="font-weight: 800; color: #0f172a;">${escapeHtml(chem.used || "100 ML")}</td>
                              </tr>`,
                            )
                            .join("")
                        : `<tr>
                            <td colspan="3" style="text-align: center; font-style: italic; color: #94a3b8; padding: 8px;">
                                ${language === "bn" ? "কোন প্রকার কেমিক্যাল উপাদান ব্যবহার করার প্রয়োজন হয়নি।" : "No chemical material usage parameters recorded for this schedule service."}
                            </td>
                          </tr>`
                    }
                </tbody>
            </table>
        </div>

        <!-- Sanitation & Proofing Card -->
        <div class="card-box" style="background-color: #FFFDF9; margin-bottom: 15px;">
            <div class="cond-panel cond-panel-top">
                <div class="cond-header-row">
                    <span class="cond-title">SANITATION CONDITION:</span>
                    <div class="cond-radios">
                        ${(["poor", "satisfactory", "good"] as const)
                          .map((opt) => {
                            const isSel = safeSanitation === opt;
                            const label = opt.charAt(0).toUpperCase() + opt.slice(1);
                            return `<div style="display: flex; align-items: center; gap: 5px; color: ${isSel ? "#0f172a" : "#64748b"};">
                                <span class="radio-circle">${isSel ? '<span class="radio-dot-em"></span>' : ""}</span>
                                <span>${label}</span>
                            </div>`;
                          })
                          .join("")}
                    </div>
                </div>
                <div class="cond-remarks-box">${safeSanRemarks}</div>
            </div>

            <div class="cond-panel">
                <div class="cond-header-row">
                    <span class="cond-title">PROOFING CONDITION:</span>
                    <div class="cond-radios">
                        ${(["poor", "satisfactory", "good"] as const)
                          .map((opt) => {
                            const isSel = safeProofing === opt;
                            const label = opt.charAt(0).toUpperCase() + opt.slice(1);
                            return `<div style="display: flex; align-items: center; gap: 5px; color: ${isSel ? "#0f172a" : "#64748b"};">
                                <span class="radio-circle">${isSel ? '<span class="radio-dot-in"></span>' : ""}</span>
                                <span>${label}</span>
                            </div>`;
                          })
                          .join("")}
                    </div>
                </div>
                <div class="cond-remarks-box">${safeProRemarks}</div>
            </div>
        </div>

        <!-- Section 6 Card -->
        <div class="slate-section-card">
            <div class="indigo-dashed-heading">
                6. OPERATIONAL COMPLIANCE ADVISORIES / RECOMMENDATIONS
            </div>
            <div class="advisories-inner-card">
                ${
                  Array.isArray(report.recommendations) && report.recommendations.length > 0
                    ? report.recommendations
                        .map((rec: string) => `<div style="margin-bottom: 4px;">${escapeHtml(rec)}</div>`)
                        .join("")
                    : typeof report.recommendations === "string" && report.recommendations.trim()
                      ? `<div>${escapeHtml(report.recommendations)}</div>`
                      : `<div style="color: #64748b; font-style: italic;">Keep environmental water inlets airtight and sanitization channels active.</div>`
                }
            </div>
        </div>

        <!-- Section 7 (Optional Billing Card, rendered only if billing amount > 0) -->
        ${
          !isFreeBilling
            ? `<div class="slate-section-card">
                <div class="indigo-dashed-heading" style="color: #1e293b;">
                    7. BILLING INVOICE REPORT SUMMARY
                </div>
                <div style="display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; font-size: 9.5px;">
                    <div style="background: #ffffff; padding: 7px 9px; border-radius: 6px; border: 1px solid #cbd5e1;">
                        <div style="font-size: 7.5px; font-weight: 700; color: #94a3b8; text-transform: uppercase;">INVOICE SERIAL NO</div>
                        <div style="font-family: 'Courier New', monospace; font-weight: 800; color: #1e293b; margin-top: 3px;">${escapeHtml(report.billing?.invoiceNo || `PC-${report.id}`)}</div>
                    </div>
                    <div style="background: #ffffff; padding: 7px 9px; border-radius: 6px; border: 1px solid #cbd5e1;">
                        <div style="font-size: 7.5px; font-weight: 700; color: #94a3b8; text-transform: uppercase;">SUBTOTAL AMOUNT</div>
                        <div style="font-family: 'Courier New', monospace; font-weight: 800; color: #1e293b; margin-top: 3px;">${escapeHtml(report.billing?.amount || 0)} AED</div>
                    </div>
                    <div style="background: #ffffff; padding: 7px 9px; border-radius: 6px; border: 1px solid #cbd5e1;">
                        <div style="font-size: 7.5px; font-weight: 700; color: #94a3b8; text-transform: uppercase;">TAX (5.0% GST)</div>
                        <div style="font-family: 'Courier New', monospace; font-weight: 700; color: #64748b; margin-top: 3px;">${escapeHtml(report.billing?.vat || 0)} AED</div>
                    </div>
                    <div style="background: #ecfdf5; padding: 7px 9px; border-radius: 6px; border: 1px solid #6ee7b7;">
                        <div style="font-size: 7.5px; font-weight: 900; color: #047857; text-transform: uppercase;">TOTAL SECURE CHARGE</div>
                        <div style="font-family: 'Courier New', monospace; font-weight: 900; color: #065f46; font-size: 11px; margin-top: 3px;">${escapeHtml(report.billing?.total || 0)} AED</div>
                    </div>
                </div>
            </div>`
            : ""
        }

        <!-- Section 8 Signature Block -->
        <div class="sig-block">
            <div class="sig-heading">8. OFFICIAL STAMP &amp; SEAL RECOGNITION</div>
            <div class="sig-grid">
                <div>
                    <div style="font-size: 8px; font-weight: 700; color: #64748b; text-transform: uppercase; margin-bottom: 4px;">CLIENT SEAL / SIGNATURE</div>
                    <div class="sig-box">
                        ${
                          report.signatures?.client
                            ? `<img src="${report.signatures.client}" alt="Client signature" />`
                            : `<span style="color: #cbd5e1; font-size: 8.5px; font-family: 'Courier New', monospace;">[ Clinician Representative ]</span>`
                        }
                    </div>
                    <div style="font-size: 9px; font-weight: 800; color: #1e293b; margin-top: 4px;">${escapeHtml(report.contactPerson || "Authorized Officer")}</div>
                </div>
                <div>
                    <div style="font-size: 8px; font-weight: 700; color: #64748b; text-transform: uppercase; margin-bottom: 4px;">ENGINEER &amp; TECHNICIAN SIGNATURE</div>
                    <div class="sig-box">
                        ${
                          report.signatures?.technician || report.signatures?.supervisor
                            ? `<img src="${report.signatures.technician || report.signatures.supervisor}" alt="Engineer signature" />`
                            : `<span style="background: #f0f9ff; color: #0369a1; font-size: 8.5px; font-weight: 700; padding: 4px 10px; border-radius: 4px; border: 1px solid #e0f2fe;">CERTIFIED OPERATOR</span>`
                        }
                    </div>
                    <div style="font-size: 9px; font-weight: 700; color: #1e293b; margin-top: 4px;">AL WAFA Specialist</div>
                </div>
            </div>
        </div>

        <!-- Footer Letterhead -->
        <div class="footer-letterhead">
            <p style="margin: 0;">Tel: 04-2959731, Fax: 04-2959732, P.O Box: 181244, Deira, Dubai - United Arab Emirates</p>
            <p style="margin: 2px 0 0 0; color: #ED1C24;">E-mail: pestcontrol@alwafagroupuae.com, wafastaruae@yahoo.com | Website: www.alwafagroupuae.com</p>
        </div>
    </div>
</body>
</html>`;

  return htmlContent;
};

export const getReportPdfFilename = (report: any): string => {
  if (!report) return "Report";
  let facilityNameStr = "Report";
  const fName = report.facilityName ?? report.clientName;
  if (fName) {
    if (typeof fName === "object") {
      facilityNameStr = (fName as any).name || (fName as any).facilityName || (fName as any).label || "Report";
    } else {
      facilityNameStr = String(fName);
    }
  }
  return facilityNameStr.replace(/[\/\\:*?"<>|]/g, "_").trim() || "Report";
};

export const printHTMLContent = (htmlContent: string, title?: string): Promise<void> => {
  return new Promise<void>((resolve) => {
    const originalTitle = document.title;
    if (title) {
      document.title = title;
    }

    let resolved = false;
    const cleanUpAndResolve = () => {
      if (resolved) return;
      resolved = true;
      if (title) {
        // Keep the report clinic title briefly after afterprint so Android Print Spooler captures it reliably
        setTimeout(() => {
          if (document.title === title) {
            document.title = originalTitle;
          }
        }, 5000);
      }
      resolve();
    };

    try {
      const frameId = `alwafa-print-frame-${Math.random().toString(36).substring(7)}`;
      const iframe = document.createElement("iframe");
      iframe.id = frameId;
      iframe.style.position = "fixed";
      iframe.style.bottom = "0";
      iframe.style.right = "0";
      iframe.style.width = "1px";
      iframe.style.height = "1px";
      iframe.style.border = "none";
      iframe.style.zIndex = "-99999";
      iframe.style.opacity = "0.01";
      iframe.style.pointerEvents = "none";
      iframe.style.display = "block";
      iframe.style.visibility = "visible";
      document.body.appendChild(iframe);

      const doc = iframe.contentWindow?.document || iframe.contentDocument;
      if (doc) {
        doc.open();
        doc.write(htmlContent);
        doc.close();
        if (title) {
          doc.title = title;
        }

        const waitForDocumentImages = (targetDoc: Document): Promise<void> => {
          const imgs = Array.from(targetDoc.images || []);
          if (imgs.length === 0) return Promise.resolve();
          return Promise.race([
            Promise.all(
              imgs.map((img) =>
                img.complete
                  ? Promise.resolve()
                  : new Promise<void>((res) => {
                      img.addEventListener("load", () => res(), { once: true });
                      img.addEventListener("error", () => res(), { once: true });
                    }),
              ),
            ).then(() => undefined),
            new Promise<void>((res) => setTimeout(res, 2500)),
          ]);
        };

        // Handle print closure using afterprint
        iframe.contentWindow?.addEventListener("afterprint", () => {
          cleanUpAndResolve();
          setTimeout(() => {
            if (iframe && iframe.parentNode) {
              iframe.parentNode.removeChild(iframe);
            }
          }, 1000);
        });

        // Failsafe in case afterprint is not supported or missed
        setTimeout(() => {
          cleanUpAndResolve();
          setTimeout(() => {
            if (iframe && iframe.parentNode) {
              iframe.parentNode.removeChild(iframe);
            }
          }, 1000);
        }, 20000); // 20-second failsafe to give user time to save

        waitForDocumentImages(doc).then(() => {
          setTimeout(() => {
            try {
              iframe.contentWindow?.focus();
              iframe.contentWindow?.print();
            } catch (printErr) {
              console.error(
                "Iframe print failed, falling back to window.open",
                printErr,
              );
              const printWindow = window.open("", "_blank");
              if (printWindow) {
                printWindow.document.open();
                printWindow.document.write(htmlContent);
                printWindow.document.close();
                if (title) {
                  printWindow.document.title = title;
                }
                printWindow.addEventListener("afterprint", () => {
                  cleanUpAndResolve();
                  printWindow.close();
                });
                setTimeout(() => {
                  cleanUpAndResolve();
                }, 20000);
                waitForDocumentImages(printWindow.document).then(() => {
                  setTimeout(() => {
                    printWindow.focus();
                    printWindow.print();
                  }, 200);
                });
              } else {
                cleanUpAndResolve();
              }
            }
          }, 180);
        });
      } else {
        cleanUpAndResolve();
      }
    } catch (err) {
      console.error("Failed to setup print iframe:", err);
      const printWindow = window.open("", "_blank");
      if (printWindow) {
        printWindow.document.open();
        printWindow.document.write(htmlContent);
        printWindow.document.close();
        if (title) {
          printWindow.document.title = title;
        }
        printWindow.addEventListener("afterprint", () => {
          cleanUpAndResolve();
          printWindow.close();
        });
        setTimeout(() => {
          cleanUpAndResolve();
        }, 20000);
        setTimeout(() => {
          printWindow.focus();
          printWindow.print();
        }, 600);
      } else {
        cleanUpAndResolve();
      }
    }
  });
};

export const generateEngineeringHTML = (report: any, language: string) => {
  const amountLabel = report.serviceType || "Routine Visit";

  let clientNameStr = "Engineering Report";
  if (report.clientName) {
    if (typeof report.clientName === "object") {
      clientNameStr =
        report.clientName.name ||
        report.clientName.clientName ||
        report.clientName.label ||
        "Engineering Report";
    } else {
      clientNameStr = report.clientName;
    }
  }

  const isBengali = language === "bn";
  const tLang = (en: string, bn: string) => (isBengali ? bn : en);

  const allReportPhotos = (report.photos || []) as {
    url: string;
    caption: string;
    zone?: string;
    videoUrl?: string;
  }[];
  const recommendationPhotos = (report.recommendationPhotos || []) as {
    url: string;
    caption: string;
    zone?: string;
    videoUrl?: string;
  }[];

  const docTitle =
    report.reportTitle ||
    `Pest Control Inspection & Treatment Report – ${clientNameStr}`;

  let photoCount = 0;

  // Define standard elegant default bullets if fields are empty
  const defaultPurposeLines = [
    "To monitor mosquito activity following the last treatment conducted in the previous week.",
    "To verify compliance with and effectiveness of the recommendations from the last service visit.",
    "To conduct a routine inspection of manhole areas in order to detect pest activity and implement appropriate preventive measures and treatments.",
  ];

  const defaultFindingsLines = [
    "Mosquito activity is still observed outside, especially in garden areas near the Maternity and Emergency.",
    "Some manholes contain a significant accumulation of debris, sludge, and organic waste, creating favorable conditions for mosquito breeding, drainage fly development, and American cockroach infestation.",
    "A high presence of mosquitoes was found inside several manholes.",
    "Some plants are heavily infested with mosquitoes.",
    "High infestation rate of American cockroaches observed inside several manholes.",
    "There are maintenance issues inside some manholes, including cracks and gaps in concrete.",
  ];

  const defaultRecLines = [
    "Clean all manholes from sludge, debris, and organic accumulation to prevent mosquito breeding.",
    "Apply appropriate larvicide treatments regularly to all water-holding areas and manholes.",
    "Repair concrete cracks and structural gaps in some manholes to prevent insect entry and nesting.",
    "Prune overgrown garden plants and eliminate active standing water vectors immediately.",
  ];

  const purposeTextLines = report.purposeOfVisitText
    ? report.purposeOfVisitText.split("\n").filter((l: string) => l.trim())
    : defaultPurposeLines;
  const findingsLines = report.workDetails
    ? report.workDetails.split("\n").filter((l: string) => l.trim())
    : defaultFindingsLines;
  const recLines = report.recommendationText
    ? report.recommendationText.split("\n").filter((l: string) => l.trim())
    : defaultRecLines;

  const htmlContent = `<!DOCTYPE html>
<html lang="${language}">
<head>
    <meta charset="UTF-8">
    <title>${clientNameStr}</title>
    <style>
        * { box-sizing: border-box; }
        body {
            margin: 0;
            padding: 0;
            background-color: #f1f5f9;
            font-family: Arial, Helvetica, sans-serif;
            color: #000000;
        }
        .engineering-report-wrapper {
            max-width: 210mm;
            margin: 30px auto;
            background-color: #ffffff;
            box-shadow: 0 10px 30px rgba(0,0,0,0.15);
            border: 2px solid #000000;
            outline: 1px double #000000;
            border-radius: 8px;
            padding: 15mm 15mm 20mm 15mm;
            position: relative;
            -webkit-box-decoration-break: clone;
            box-decoration-break: clone;
        }
        
        table {
            width: 100%;
            border-collapse: collapse;
            border: none;
            background: transparent;
        }
        
        thead {
            display: table-header-group !important;
        }
        
        tbody {
            display: table-row-group !important;
        }

        @media print {
            @page {
                size: A4 portrait;
                margin: 10mm 8mm !important;
            }
            body {
                background-color: #ffffff !important;
                margin: 0 !important;
                padding: 0 !important;
            }
            .engineering-report-wrapper {
                margin: 0 auto !important;
                padding: 7mm 9mm !important;
                box-shadow: none !important;
                border: 2px solid #000000 !important;
                outline: 1px double #000000 !important;
                border-radius: 0 !important;
                background-color: #ffffff !important;
                width: 100% !important;
                max-width: 100% !important;
                min-height: auto !important;
                box-sizing: border-box !important;
                page-break-after: always !important;
                break-after: page !important;
                page-break-inside: auto !important;
                break-inside: auto !important;
                position: relative !important;
                -webkit-box-decoration-break: clone !important;
                box-decoration-break: clone !important;
            }
            .engineering-report-wrapper:last-of-type {
                page-break-after: avoid !important;
                break-after: avoid !important;
                height: auto !important;
                max-height: none !important;
            }
            * {
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
                color-adjust: exact !important;
            }
            thead {
                display: table-header-group !important;
            }
            tbody {
                display: table-row-group !important;
            }
            .photo-card {
                page-break-inside: avoid !important;
                break-inside: avoid !important;
            }
        }
        
        /* Absolute Watermark */
        .watermark-absolute {
           position: absolute;
           top: 50%;
           left: 50%;
           transform: translate(-50%, -50%);
           width: 140mm;
           height: 140mm;
           opacity: 0.05;
           z-index: 0;
           pointer-events: none;
        }
        .watermark-absolute svg {
            width: 100%;
            height: 100%;
            object-fit: contain;
        }
        .header {
            margin-bottom: 25px;
            position: relative;
            z-index: 10;
        }
        .photo-grid {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 16px;
            margin-top: 15px;
            position: relative;
            z-index: 10;
        }
        .photo-card {
            border: 1px solid #cbd5e1;
            border-radius: 6px;
            padding: 10px;
            background-color: #ffffff;
            position: relative;
        }
        .photo-wrapper {
            position: relative;
            overflow: hidden;
            border-radius: 4px;
            border: 1px solid #000000;
            height: 210px;
            background-color: #000000;
            display: flex;
            align-items: center;
            justify-content: center;
        }
        .photo-wrapper img {
            width: 100%;
            height: 100%;
            object-fit: cover;
            display: block;
        }
        .rec-badge {
            position: absolute;
            bottom: 6px;
            right: 6px;
            background-color: rgba(26, 18, 11, 0.9);
            color: #f59e0b;
            border: 1.2px solid #d97706;
            font-size: 8px;
            font-weight: 900;
            padding: 2.5px 6.5px;
            border-radius: 3.5px;
            font-family: monospace;
            z-index: 20;
            letter-spacing: 0.5px;
            line-height: 1;
        }
    </style>
</head>
<body>
    <div class="engineering-report-wrapper">
        <!-- Background Watermark Star -->
        <div class="watermark-absolute">
            <svg viewBox="0 0 100 100"><polygon points="50,5 64,36 98,36 71,57 81,91 50,70 19,91 29,57 2,36 36,36" fill="#ED1C24" /></svg>
        </div>
        
        <table style="width: 100%; border-collapse: collapse; border: none; background: transparent; position: relative; z-index: 10;">
            <thead>
                <tr>
                    <td style="border: none; padding: 0;">
                        <!-- HEADER BLOCK -->
                        <div class="header" style="width: 100%; padding-bottom: 5px;">
                            <div style="display: flex; align-items: center; justify-content: flex-start; gap: 15px;">
                                <svg viewBox="0 0 100 100" style="width: 58px; height: 58px; display: block; flex-shrink: 0;">
                                    <polygon points="50,5 64,36 98,36 71,57 81,91 50,70 19,91 29,57 2,36 36,36" fill="#ED1C24" stroke="#000000" stroke-width="4.5" />
                                </svg>
                                <div style="display: flex; flex-direction: column; justify-content: center; gap: 2px;">
                                    <div style="font-size: 20.5px; font-weight: bold; color: #000000; font-family: Arial, sans-serif; line-height: 1.1; margin: 0; white-space: nowrap; letter-spacing: -0.2px;">نجمة الوفاء لخدمات التنظيف والحراسة</div>
                                    <div style="display: flex; align-items: baseline; font-family: Arial, sans-serif; margin-top: 1px; white-space: nowrap;">
                                        <span style="font-size: 20.5px; font-weight: 950; color: #000000; font-family: Arial, sans-serif; font-weight: bold; letter-spacing: -0.5px; text-transform: uppercase;">AL WAFA STAR</span>
                                        <span style="font-size: 13.5px; font-weight: bold; color: #000000; margin-left: 6px;">Cleaning & Security Services</span>
                                    </div>
                                </div>
                            </div>
                            <!-- DOUBLE LINE UNDER HEADER GOES CORNER TO CORNER -->
                            <div style="margin-top: 12px; margin-bottom: 20px; text-align: left;">
                                <div style="height: 1.2px; background-color: #000000; width: 100%;"></div>
                                <div style="height: 2.8px; background-color: #ED1C24; width: 100%; margin-top: 2px;"></div>
                            </div>
                        </div>
                    </td>
                </tr>
            </thead>
            <tbody>
                <tr>
                    <td style="border: none; padding: 0; vertical-align: top;">
                        <!-- REPORT ADMINISTRATIVE DETAILS -->
                        <div style="position: relative; z-index: 10; margin-top: 5px; font-family: Arial, sans-serif;">
                            <h2 style="font-size: 16px; font-weight: bold; color: #003366; text-decoration: underline; text-align: center; margin-bottom: 25px; font-family: Arial, sans-serif; letter-spacing: 0.1px;">${docTitle}</h2>
                            
                            <!-- REPORT ADMINISTRATIVE DETAILS CARD -->
                            <div style="border: 1.5px solid #000000; background-color: #ffffff; padding: 14px 18px; margin-bottom: 25px; border-radius: 8px; position: relative; z-index: 10; box-shadow: 0 2px 4px rgba(0,0,0,0.02);">
                                <table style="width: 100%; border: none; margin: 0; padding: 0; background: transparent; border-collapse: collapse;">
                                    <tr style="border: none;">
                                        <td style="width: 50%; border: none; padding: 6px 12px 6px 0; background: transparent; vertical-align: top;">
                                            <div style="font-size: 11px; font-family: Arial, sans-serif; display: flex; align-items: baseline;">
                                                <strong style="color: #003366; width: 130px; flex-shrink: 0; text-transform: uppercase; font-size: 10.5px; letter-spacing: 0.2px;">FROM:</strong>
                                                <span style="color: #000000; font-weight: bold; text-transform: uppercase; font-size: 11px;">${report.companyName || "AL WAFA STAR – PEST CONTROL"}</span>
                                            </div>
                                        </td>
                                        <td style="width: 50%; border: none; padding: 6px 0 6px 12px; background: transparent; vertical-align: top; border-left: 1px dashed #cbd5e1;">
                                            <div style="font-size: 11px; font-family: Arial, sans-serif; display: flex; align-items: baseline;">
                                                <strong style="color: #003366; width: 130px; flex-shrink: 0; text-transform: uppercase; font-size: 10.5px; letter-spacing: 0.2px;">DATE OF VISIT:</strong>
                                                <span style="color: #000000; font-weight: bold; font-size: 11px;">${report.date || "17/06/2026"}</span>
                                            </div>
                                        </td>
                                    </tr>
                                    <tr style="border: none; border-top: 1px solid #f1f5f9;">
                                        <td style="width: 50%; border: none; padding: 6px 12px 6px 0; background: transparent; vertical-align: top;">
                                            <div style="font-size: 11px; font-family: Arial, sans-serif; display: flex; align-items: baseline;">
                                                <strong style="color: #003366; width: 130px; flex-shrink: 0; text-transform: uppercase; font-size: 10.5px; letter-spacing: 0.2px;">PREPARED BY:</strong>
                                                <span style="color: #000000; font-weight: bold; text-transform: uppercase; font-size: 11px;">ENGINEER ${report.engineerName ? report.engineerName.toUpperCase() : "AISHA"}</span>
                                            </div>
                                        </td>
                                        <td style="width: 50%; border: none; padding: 6px 0 6px 12px; background: transparent; vertical-align: top; border-left: 1px dashed #cbd5e1;">
                                            <div style="font-size: 11px; font-family: Arial, sans-serif; display: flex; align-items: baseline;">
                                                <strong style="color: #003366; width: 130px; flex-shrink: 0; text-transform: uppercase; font-size: 10.5px; letter-spacing: 0.2px;">LOCATION:</strong>
                                                <span style="color: #000000; font-weight: bold; font-size: 11px; line-height: 1.4; text-transform: uppercase;">${report.visitLocation || "Hospital parameter outside"}</span>
                                            </div>
                                        </td>
                                    </tr>
                                    <tr style="border: none; border-top: 1px solid #f1f5f9;">
                                        <td style="width: 50%; border: none; padding: 6px 12px 6px 0; background: transparent; vertical-align: top;">
                                            <div style="font-size: 11px; font-family: Arial, sans-serif; display: flex; align-items: baseline;">
                                                <strong style="color: #003366; width: 130px; flex-shrink: 0; text-transform: uppercase; font-size: 10.5px; letter-spacing: 0.2px;">TO:</strong>
                                                <span style="color: #000000; font-weight: bold; text-transform: uppercase; font-size: 11px;">${clientNameStr}</span>
                                            </div>
                                        </td>
                                        <td style="width: 50%; border: none; padding: 6px 0 6px 12px; background: transparent; vertical-align: top; border-left: 1px dashed #cbd5e1;">
                                            <div style="font-size: 11px; font-family: Arial, sans-serif; display: flex; align-items: baseline;">
                                                <strong style="color: #003366; width: 130px; flex-shrink: 0; text-transform: uppercase; font-size: 10.5px; letter-spacing: 0.2px;">TYPE OF VISIT:</strong>
                                                <span style="color: #000000; font-weight: bold; text-transform: uppercase; font-size: 11px;">${amountLabel}</span>
                                            </div>
                                        </td>
                                    </tr>
                                    <tr style="border: none; border-top: 1px solid #f1f5f9;">
                                        <td style="width: 50%; border: none; padding: 6px 12px 0 0; background: transparent; vertical-align: top;">
                                            <div style="font-size: 11px; font-family: Arial, sans-serif; display: flex; align-items: baseline;">
                                                <strong style="color: #003366; width: 130px; flex-shrink: 0; text-transform: uppercase; font-size: 10.5px; letter-spacing: 0.2px;">STATE NAME:</strong>
                                                <span style="color: #000000; font-weight: bold; text-transform: uppercase; font-size: 11px;">${report.emirate ? report.emirate.toUpperCase() : "DUBAI"}</span>
                                            </div>
                                        </td>
                                        <td style="width: 50%; border: none; padding: 6px 0 0 12px; background: transparent; vertical-align: top; border-left: 1px dashed #cbd5e1;">
                                            <!-- Structured Spacer -->
                                        </td>
                                    </tr>
                                </table>
                            </div>

                            <!-- 1. Purpose of inspection -->
                            ${
                              report.includePurposeInOutput !== false
                                ? `
                            <div style="margin-bottom: 25px; padding-left: 5px;">
                                <h3 style="font-size: 14px; font-weight: bold; color: #003366; font-family: Georgia, serif; font-style: italic; margin-bottom: 12px; margin-top: 5px;">1. Purpose of inspection:</h3>
                                <div style="margin-left: 15px;">
                                    <ul style="margin: 0; padding-left: 15px; font-size: 11px; line-height: 1.6; color: #000000; font-family: Arial, sans-serif;">
                                        ${purposeTextLines
                                          .map(
                                            (line: string) => `
                                            <li style="margin-bottom: 8px;">${line.trim().replace(/^[•\-\*]\s*/, "")}</li>
                                        `,
                                          )
                                          .join("")}
                                    </ul>
                                </div>
                            </div>
                            `
                                : ""
                            }

                            <!-- 2. Inspection Findings -->
                            ${
                              report.includeFindingsInOutput !== false
                                ? `
                            <div style="margin-bottom: 25px; padding-left: 5px; page-break-inside: avoid; break-inside: avoid;">
                                <h3 style="font-size: 14px; font-weight: bold; color: #003366; font-family: Georgia, serif; font-style: italic; margin-bottom: 12px; margin-top: 5px;">2. Inspection Findings:</h3>
                                <div style="margin-left: 15px;">
                                    ${
                                      (report.workDetails || "")
                                        .split("\n")
                                        .filter((l: string) => l.trim())
                                        .map(
                                          (line: string) => `
                                        <p style="font-size: 11px; color: #000000; font-weight: bold; margin: 3px 0; display: flex; align-items: flex-start; gap: 5px;"><span>•</span> <span>${line.trim()}</span></p>
                                    `,
                                        )
                                        .join("") ||
                                      `<p style="font-size: 11.5px; color: #000000; font-weight: bold; margin: 3px 0;">• No outstanding findings recorded.</p>`
                                    }
                                </div>
                            </div>
                            `
                                : ""
                            }

                            <!-- 3. Recommendations -->
                            ${
                              report.includeRecommendationsInOutput !== false
                                ? `
                            <div style="margin-bottom: 25px; padding-left: 5px; page-break-inside: avoid; break-inside: avoid;">
                                <h3 style="font-size: 14px; font-weight: bold; color: #003366; font-family: Georgia, serif; font-style: italic; margin-bottom: 12px; margin-top: 5px;">3. Recommendations:</h3>
                                <div style="margin-left: 15px;">
                                    ${
                                      (report.recommendationText || "")
                                        .split("\n")
                                        .filter((l: string) => l.trim())
                                        .map(
                                          (line: string) => `
                                        <p style="font-size: 11px; color: #000000; font-weight: bold; margin: 3px 0; display: flex; align-items: flex-start; gap: 5px;"><span>•</span> <span>${line.trim()}</span></p>
                                    `,
                                        )
                                        .join("") ||
                                      `<p style="font-size: 11.5px; color: #000000; font-weight: bold; margin: 3px 0;">• Maintain continuous housekeeping practices and close chemical vectors.</p>`
                                    }
                                </div>
                            </div>
                            `
                                : ""
                            }

                            <!-- INSPECTION FIELD LOGS (If operationalLogs exists) -->
                            ${
                              report.includeOperationalLogInOutput !== false &&
                              report.operationalLogs
                                ? `
                            <div style="margin-bottom: 30px; padding-left: 5px; page-break-inside: avoid; break-inside: avoid;">
                                <h3 style="font-size: 13.5px; font-weight: bold; color: #003366; font-family: Georgia, serif; font-style: italic; margin-bottom: 12px; margin-top: 5px; margin-left: 5px;">Operational logs & treatment records:</h3>
                                <div style="margin-left: 15px; font-size: 11px; color: #000000; line-height: 1.6; font-family: Arial, sans-serif;">
                                    ${report.operationalLogs
                                      .split("\n")
                                      .filter((l: string) => l.trim())
                                      .map(
                                        (line: string) => `
                                        <p style="margin: 6px 0;">${line}</p>
                                    `,
                                      )
                                      .join("")}
                                </div>
                            </div>
                            `
                                : ""
                            }
                        </div>
                    </td>
                </tr>
            </tbody>
        </table>
    </div> <!-- END PAGE 1 WRAPPER -->
    
    <!-- SECTION 5: IMAGES PAGES IF APPLICABLE -->
    ${
      allReportPhotos.length > 0 ||
      recommendationPhotos.length > 0
        ? `
    <div class="engineering-report-wrapper">
        <!-- Background Watermark Star -->
        <div class="watermark-absolute">
            <svg viewBox="0 0 100 100"><polygon points="50,5 64,36 98,36 71,57 81,91 50,70 19,91 29,57 2,36 36,36" fill="#ED1C24" /></svg>
        </div>
        
        <h3 style="font-size: 14px; font-weight: bold; color: #003366; font-family: Georgia, serif; font-style: italic; margin-bottom: 15px; margin-top: 5px;">4. Recommended Action & Inspection Field Logs:</h3>
        
        <div class="photo-grid">
            ${allReportPhotos
              .map((photo) => {
                photoCount++;
                return `
                <div class="photo-card">
                   <div class="photo-wrapper">
                     <img src="${photo.url}" alt="${photo.caption || "Inspection photo"}">
                     <div class="rec-badge">REC ${photoCount}</div>
                   </div>
                   <div style="margin-top: 8px; font-size: 9.5px; font-weight: bold; color: #1e293b; text-transform: uppercase; font-family: Arial, sans-serif;">
                     ${photo.caption || "Observation view"}
                   </div>
                </div>
                `;
              })
              .join("")}
            
            ${recommendationPhotos
              .map((photo) => {
                photoCount++;
                return `
                <div class="photo-card">
                   <div class="photo-wrapper">
                     <img src="${photo.url}" alt="${photo.caption || "Reform photo"}">
                     <div class="rec-badge">REC ${photoCount}</div>
                   </div>
                   <div style="margin-top: 8px; font-size: 9.5px; font-weight: bold; color: #1e293b; text-transform: uppercase; font-family: Arial, sans-serif;">
                     ${photo.caption || "Proposed reformation view"}
                   </div>
                </div>
                `;
              })
              .join("")}
        </div>
    </div>
    `
        : ""
    }
</body>
</html>`;

  return htmlContent;
};

export const generateBulkReportsHTML = (reports: any[], language: string): string => {
  if (reports.length === 0) return "";

  const stylesSet = new Set<string>();
  let combinedBody = "";

  reports.forEach((report, index) => {
    if (!report) return;
    const isEng = !!report.rawEngineeringData;
    const content = isEng
      ? generateEngineeringHTML(report.rawEngineeringData, language)
      : generateReportHTML(report, language);

    // Extract all <style> block contents dynamically
    let pos = 0;
    while (true) {
      const styleStart = content.indexOf("<style>", pos);
      if (styleStart === -1) break;
      const styleEnd = content.indexOf("</style>", styleStart);
      if (styleEnd === -1) break;
      const styleCss = content.substring(styleStart + 7, styleEnd);
      stylesSet.add(styleCss);
      pos = styleEnd + 8;
    }

    // Extract body content between <body> and </body>
    const bodyStart = content.indexOf("<body>");
    const bodyEnd = content.lastIndexOf("</body>");
    if (bodyStart !== -1 && bodyEnd !== -1) {
      const bodyHtml = content.substring(bodyStart + 6, bodyEnd);
      combinedBody += `
        <!-- REPORT ${index + 1} START -->
        ${bodyHtml}
        <!-- REPORT ${index + 1} END -->
      `;
    }
  });

  // Combine extracted styles
  const allStyles = Array.from(stylesSet).join("\n");

  return `<!DOCTYPE html>
<html lang="${language}">
<head>
    <meta charset="UTF-8">
    <title>${language === "bn" ? "সম্মিলিত রিপোর্ট" : "Combined Reports"}</title>
    <style>
        ${allStyles}
        
        /* Strict page-break between every 2-page .report-wrapper and engineering report in bulk mode */
        @media print {
            .report-wrapper:not(:last-of-type),
            .engineering-report-wrapper:not(:last-of-type),
            .page-sheet.page-2-sheet:not(:last-of-type) {
                page-break-after: always !important;
                break-after: page !important;
            }
            .report-wrapper:last-of-type,
            .engineering-report-wrapper:last-of-type,
            .page-sheet.page-2-sheet:last-of-type {
                page-break-after: avoid !important;
                break-after: avoid !important;
            }
        }
    </style>
</head>
<body>
    ${combinedBody}
    </body>
</html>`;
};

export const generateBulkBrowserPrintReportsHTML = (reports: any[], language: string): string => {
  if (reports.length === 0) return "";

  const stylesSet = new Set<string>();
  let combinedBody = "";

  reports.forEach((report, index) => {
    if (!report) return;
    const isEng = !!report.rawEngineeringData;
    const content = isEng
      ? generateEngineeringHTML(report.rawEngineeringData, language)
      : generateBrowserPrintReportHTML(report, language);

    let pos = 0;
    while (true) {
      const styleStart = content.indexOf("<style>", pos);
      if (styleStart === -1) break;
      const styleEnd = content.indexOf("</style>", styleStart);
      if (styleEnd === -1) break;
      const styleCss = content.substring(styleStart + 7, styleEnd);
      stylesSet.add(styleCss);
      pos = styleEnd + 8;
    }

    const bodyStart = content.indexOf("<body>");
    const bodyEnd = content.lastIndexOf("</body>");
    if (bodyStart !== -1 && bodyEnd !== -1) {
      const bodyHtml = content.substring(bodyStart + 6, bodyEnd);
      combinedBody += `
        <!-- REPORT ${index + 1} START -->
        ${bodyHtml}
        <!-- REPORT ${index + 1} END -->
      `;
    }
  });

  const allStyles = Array.from(stylesSet).join("\n");

  return `<!DOCTYPE html>
<html lang="${language}">
<head>
    <meta charset="UTF-8">
    <title>${language === "bn" ? "সম্মিলিত রিপোর্ট" : "Combined Reports"}</title>
    <style>
        ${allStyles}
        
        @media print {
            .report-wrapper:not(:last-of-type),
            .engineering-report-wrapper:not(:last-of-type),
            .page-sheet.page-2-sheet:not(:last-of-type) {
                page-break-after: always !important;
                break-after: page !important;
            }
            .report-wrapper:last-of-type,
            .engineering-report-wrapper:last-of-type,
            .page-sheet.page-2-sheet:last-of-type {
                page-break-after: avoid !important;
                break-after: avoid !important;
            }
        }
    </style>
</head>
<body>
    ${combinedBody}
</body>
</html>`;
};

export default function ClientDirectory({
  onSelectClientToPrefill,
  language,
  reports,
  onUpdateReports,
  loggedInUser: propLoggedInUser
}: ClientDirectoryProps) {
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
  const isVisitor = !getCurrentUserPermissions().canEditReport;

  const [search, setSearch] = useState("");
  const [selectedEmirate, setSelectedEmirate] = useState<string>("ALL");
  const [showCopiedAlert, setShowCopiedAlert] = useState<string | null>(null);

  // Secondary local Tab Selector: Option 1 (Locations Map Cards), Option 2 (State Ledger Spreadsheet Excel)
  const [activeSubTab, setActiveSubTab] = useState<"cards" | "excel">("excel");

  // Custom report preview modal before downloading
  const [previewReport, setPreviewReport] = useState<ReportItem | null>(null);

  // Continuous Stacked PDF Scroll Viewer state
  const [stackedPreview, setStackedPreview] = useState<{
    title: string;
    reports: ReportItem[];
  } | null>(null);

  useEffect(() => {
    if (!previewReport) return;
    const originalTitle = document.title;
    document.title = getReportPdfFilename(previewReport);
    return () => {
      document.title = originalTitle;
    };
  }, [previewReport]);

  useEffect(() => {
    if (!stackedPreview) return;
    const originalTitle = document.title;
    document.title = stackedPreview.title;
    return () => {
      document.title = originalTitle;
    };
  }, [stackedPreview]);

  // Multi-selection state for deleting or batch-exporting ledger items
  const [selectedReportIds, setSelectedReportIds] = useState<string[]>([]);
  const [showBulkDeleteConfirm, setShowBulkDeleteConfirm] = useState(false);
  const [isDeleteSelectionMode, setIsDeleteSelectionMode] = useState(false);
  const [isBatchExporting, setIsBatchExporting] = useState(false);
  const [batchStatus, setBatchStatus] = useState<BatchExportProgress | null>(null);
  const [batchNotice, setBatchNotice] = useState<string | null>(null);
  const batchCancelRef = useRef(false);

  // Custom delete state to avoid iframe window.confirm blockages
  const [deleteId, setDeleteId] = useState<string | null>(null);

  // Custom facilities suggestions added dynamically by the user
  const [customFacilities, setCustomFacilities] = useState<
    Record<string, string[]>
  >(() => {
    try {
      const saved = localStorage.getItem("ALW_CUSTOM_EMIRATE_FACILITIES");
      return saved ? JSON.parse(saved) : {};
    } catch (e) {
      return {};
    }
  });

  // Sync custom facilities with Firestore on load
  useEffect(() => {
    const unsub = subscribeStoreValue<Record<string, string[]>>("custom_emirate_facilities", {}, (val) => {
      if (val) {
        setCustomFacilities(curr => {
          if (JSON.stringify(curr) !== JSON.stringify(val)) {
            localStorage.setItem(
              "ALW_CUSTOM_EMIRATE_FACILITIES",
              JSON.stringify(val),
            );
            return val;
          }
          return curr;
        });
      }
    });
    return () => unsub();
  }, []);

  // Track which input row has its dropdown suggestions visible
  const [openDropdownId, setOpenDropdownId] = useState<string | null>(null);

  // States for the newly requested screen-centered full-screen selection popup modal
  const [activeModalReportId, setActiveModalReportId] = useState<string | null>(
    null,
  );
  const [facilitySearchQuery, setFacilitySearchQuery] = useState<string>("");

  const saveCustomFacility = (emirate: string, facilityName: string) => {
    const normEmirate = (emirate || "ajman").toLowerCase().trim();
    const trimmedName = (facilityName || "").trim();
    if (!trimmedName) return;

    const currentList = customFacilities[normEmirate] || [];
    if (!currentList.includes(trimmedName)) {
      const nextList = [...currentList, trimmedName];
      const nextObj = { ...customFacilities, [normEmirate]: nextList };
      setCustomFacilities(nextObj);
      localStorage.setItem(
        "ALW_CUSTOM_EMIRATE_FACILITIES",
        JSON.stringify(nextObj),
      );
      saveStoreValue("custom_emirate_facilities", nextObj).catch((err) =>
        console.log("Failed to sync new facility to Firestore:", err),
      );
    }
  };

  const downloadFullReport = (report: ReportItem | any) => {
    const htmlContent = report.rawEngineeringData
      ? generateEngineeringHTML(report.rawEngineeringData, language)
      : generateReportHTML(report, language);

    const blob = new Blob([htmlContent], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `AlWafaStar-Report-${report.id}.html`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const downloadFullReportPDF = async (
    report: ReportItem | any,
    customNameOverride?: string,
  ) => {
    try {
      const defaultName = getReportPdfFilename(report);
      let customFileName = customNameOverride || defaultName;

      if (!customFileName) return;

      const contentHtml = report.rawEngineeringData
        ? generateEngineeringHTML(report.rawEngineeringData, language)
        : generateReportHTML(report, language);
      await printHTMLContent(contentHtml, customFileName);
    } catch (err) {
      console.error(err);
      alert("Failed to create PDF view.");
    }
  };

  const handleCancelBatchExport = () => {
    batchCancelRef.current = true;
  };

  const handleBulkDownloadPDFs = async (mode: BatchExportMode = "download") => {
    if (selectedReportIds.length === 0 || isBatchExporting) return;

    const selectedSet = new Set(selectedReportIds);
    const selectedReports = activeExcelReports.filter((r) => selectedSet.has(r.id));
    if (selectedReports.length === 0) return;

    batchCancelRef.current = false;
    setIsBatchExporting(true);
    setBatchStatus(null);
    setBatchNotice(null);

    try {
      const result = await exportSelectedReportsBatch({
        reports: selectedReports,
        language,
        mode,
        onProgress: (progress) => setBatchStatus(progress),
        shouldCancel: () => batchCancelRef.current,
      });

      if (result.cancelledPicker) {
        setBatchNotice(
          language === "bn" ? "ফোল্ডার নির্বাচন বাতিল করা হয়েছে।" : "Folder selection cancelled.",
        );
      } else if (result.cancelled) {
        setBatchNotice(
          language === "bn"
            ? `বাতিল করা হয়েছে (${result.completed} / ${result.total} টি সম্পন্ন)।`
            : `Export cancelled (${result.completed} of ${result.total} completed).`,
        );
      } else if (result.savedToFolder) {
        setSelectedReportIds([]);
        setIsDeleteSelectionMode(false);
        setBatchNotice(
          language === "bn"
            ? `${result.completed} টি PDF ফাইল নির্বাচিত ফোল্ডারে সেভ হয়েছে!`
            : `Saved ${result.completed} separate PDF files to chosen folder!`,
        );
      } else {
        setSelectedReportIds([]);
        setIsDeleteSelectionMode(false);
        setBatchNotice(
          result.fellBackToDownload
            ? language === "bn"
              ? `ব্রাউজার সীমাবদ্ধতার কারণে ${result.completed} টি আলাদা PDF ডাউনলোড করা হয়েছে।`
              : `Folder picker unavailable here; downloaded ${result.completed} separate PDFs directly.`
            : language === "bn"
              ? `${result.completed} টি আলাদা PDF সফলভাবে ডাউনলোড হয়েছে!`
              : `Downloaded ${result.completed} separate PDF files successfully!`,
        );
      }
      setTimeout(() => setBatchNotice(null), 4000);
    } catch (e) {
      console.error("Batch PDF export failed", e);
      setBatchNotice(
        language === "bn" ? "আলাদা PDF তৈরি করতে সমস্যা হয়েছে।" : "Failed to export separate PDFs.",
      );
      setTimeout(() => setBatchNotice(null), 4000);
    } finally {
      setBatchStatus(null);
      setIsBatchExporting(false);
    }
  };

  const getFacilitiesForEmirate = (emirate: string): string[] => {
    const list = new Set<string>();
    const emLower = (emirate || "").toLowerCase().trim();

    // 1. Predefined map
    const mapped = EMIRATE_MAPPING_FACILITIES[emLower] || [];
    mapped.forEach((name) => list.add(name));

    // 2. Custom user-saved facilities
    const userSaved = customFacilities[emLower] || [];
    userSaved.forEach((name) => list.add(name));

    // Also look for matches by keyword in all standard facilities just in case
    STANDARD_FACILITIES.forEach((name) => {
      const nameLower = name.toLowerCase();
      if (nameLower.includes(emLower)) {
        list.add(name);
      }
    });

    // 3. Client inputted values currently in database (reports) for this emirate
    reports.forEach((r) => {
      if (
        r.emirate &&
        r.emirate.toLowerCase().trim() === emLower &&
        r.facilityName
      ) {
        const trimmed = r.facilityName.trim();
        if (trimmed) {
          list.add(trimmed);
        }
      }
    });

    return Array.from(list);
  };

  const t = {
    en: {
      title: "Admin: System Operations Ledger",
      subtitle:
        "Configure compliance states, view branch facilities, and perform rapid inline edits on UAE operations",
      searchPlaceholder: "Search registered hospitals, clinics, contracts...",
      emirateFilter: "All Emirates Locations",
      autoFillBtn: "Auto-Fill Web Form",
      copied: "Linked successfully! Form Prefilled.",
      tabCards: "📍 Registered UAE Locations Cards",
      tabExcel: "📊 Dynamic Operation Ledger (Excel Style)",
    },
    bn: {
      title: "অ্যাডমিন পোর্টাল: সিস্টেম অপারেশনাল লেজার",
      subtitle: "মেডিকেল সাইট ফিল্টার ও সম্পন্ন কাজের ডাইরেক্ট আপডেট পোর্টাল",
      searchPlaceholder: "ক্লিনিক, হসপিটাল বা চুক্তি অনুসন্ধান করুন...",
      emirateFilter: "সকল আমিরাত স্টেট",
      autoFillBtn: "ফর্ম অটো-ফিল করুন",
      copied: "সফলভাবে ফর্মে সংযুক্ত করা হয়েছে!",
      tabCards: "📍 নিবন্ধিত মেডিকেল লোকেশন সমূহ",
      tabExcel: "📊 অপারেশনাল ডাইরেক্ট এক্সেল লেজার",
    },
    ar: {
      title: "بوابة المدير: دفتر العمليات والتعقيم المعتمد",
      subtitle:
        "معالجة وتحديث لوحة العمليات وحالة التعقيم للمراكز الطبية دولة الإمارات",
      searchPlaceholder: "ابحث عن مستشفى، عيادة، عقد...",
      emirateFilter: "جميع الإمارات",
      autoFillBtn: "تعبئة تلقائية للنموذج",
      copied: "تم الربط والمزامنة تلقائياً بنجاح!",
      tabCards: "📍 بطاقات فروع المواقع الطبية",
      tabExcel: "📊 دفتر معالجة العمليات والبيانات المباشر",
    },
  }[language];

  // Primary Predefined locations list
  const locations = [
    // AJMAN
    {
      name: "Al Hamidiyah Health Center",
      emirate: "Ajman",
      type: "Health Center",
      contact: "Dr. Amna Al Shamsi",
      email: "hamidiyah.hc@moh.gov.ae",
      contract: "CON-4820-A",
      id: "ALW-CLI-3901",
    },
    {
      name: "Public Health Center",
      emirate: "Ajman",
      type: "Health Center",
      contact: "Mrs. Fatima Al Hammadi",
      email: "ajman.phc@moh.gov.ae",
      contract: "CON-4820-B",
      id: "ALW-CLI-3902",
    },
    {
      name: "Dental Health Center",
      emirate: "Ajman",
      type: "Health Center",
      contact: "Dr. Salem Obaid",
      email: "ajman.dhc@moh.gov.ae",
      contract: "CON-9301-C",
      id: "ALW-CLI-3903",
    },
    {
      name: "Mushairif Health Center",
      emirate: "Ajman",
      type: "Health Center",
      contact: "Dr. Khaled Al Nuaimi",
      email: "mushairif.hc@moh.gov.ae",
      contract: "CON-4021-X",
      id: "ALW-CLI-3904",
    },
    {
      name: "Maple Clinic",
      emirate: "Ajman",
      type: "Clinic",
      contact: "Dr. John Mathews",
      email: "info@mapleclinic.ae",
      contract: "CON-8821-M",
      id: "ALW-CLI-3905",
    },
    {
      name: "Ajman Medical Store",
      emirate: "Ajman",
      type: "Warehouse",
      contact: "Mr. Shafiqa Jaber",
      email: "ajman.store@medical.ae",
      contract: "CON-7432-Y",
      id: "ALW-CLI-3906",
    },
    {
      name: "Ajman DTC",
      emirate: "Ajman",
      type: "Health Center",
      contact: "Dr. Maryam Al Ali",
      email: "dtc.ajman@moh.gov.ae",
      contract: "CON-3392-L",
      id: "ALW-CLI-3907",
    },
    {
      name: "Al Rashidiya Clinic",
      emirate: "Ajman",
      type: "Clinic",
      contact: "Dr. Sara Al Mazrouei",
      email: "rashidiya.clinic@moh.gov.ae",
      contract: "CON-2849-Z",
      id: "ALW-CLI-3908",
    },

    // DUBAI
    {
      name: "Al Kuwait Hospital",
      emirate: "Dubai",
      type: "Hospital",
      contact: "Eng. Sayed Abdul Rahman",
      email: "s.rahman@kuwaithospital.ae",
      contract: "CON-9921-X",
      id: "ALW-CLI-4028",
    },
    {
      name: "Hor Al Anz Health Center",
      emirate: "Dubai",
      type: "Health Center",
      contact: "Dr. Mona Al Falasi",
      email: "horalanz.hc@dha.gov.ae",
      contract: "CON-1903-P",
      id: "ALW-CLI-4029",
    },
    {
      name: "Smart Salem Medical Fitness Centre",
      emirate: "Dubai",
      type: "Medical Center",
      contact: "Mr. Saeed Al Falasi",
      email: "info@smartsalem-fitness.ae",
      contract: "CON-3801-S",
      id: "ALW-CLI-4030",
    },
    {
      name: "DTC Rashidiya",
      emirate: "Dubai",
      type: "Health Center",
      contact: "Dr. Humaid Al Qutami",
      email: "dtc.rashidiya@dha.gov.ae",
      contract: "CON-9891-B",
      id: "ALW-CLI-4031",
    },
    {
      name: "ENOC Salem",
      emirate: "Dubai",
      type: "Medical Center",
      contact: "Mr. Salim Al Gurg",
      email: "enoc.salem@salem.ae",
      contract: "CON-1830-W",
      id: "ALW-CLI-4032",
    },
    {
      name: "Erada Center",
      emirate: "Dubai",
      type: "Health Center",
      contact: "Dr. Hamad Al Ghaferi",
      email: "erada.rehab@erada.ae",
      contract: "CON-8472-F",
      id: "ALW-CLI-4033",
    },
    {
      name: "Silicon Oasis Health Center",
      emirate: "Dubai",
      type: "Health Center",
      contact: "Dr. Aisha Bin Bishr",
      email: "silicon.oasis@dha.gov.ae",
      contract: "CON-4201-E",
      id: "ALW-CLI-4034",
    },

    // SHARJAH
    {
      name: "Al Kuwait Hospital",
      emirate: "Sharjah",
      type: "Hospital",
      contact: "Dr. Afra Al Suwaidi",
      email: "shj.kuwait@moh.gov.ae",
      contract: "CON-1122-A",
      id: "ALW-CLI-5001",
    },
    {
      name: "Family Health Promotion Center",
      emirate: "Sharjah",
      type: "Health Center",
      contact: "Mrs. Noura Al Nooman",
      email: "familyhealth.shj@moh.gov.ae",
      contract: "CON-3281-B",
      id: "ALW-CLI-5002",
    },
    {
      name: "Blood Transfusion Center",
      emirate: "Sharjah",
      type: "Laboratory",
      contact: "Dr. Amin Al Amiri",
      email: "sharjah.bloodbank@moh.gov.ae",
      contract: "CON-7431-L",
      id: "ALW-CLI-5003",
    },
    {
      name: "Khorfakkan Hospital",
      emirate: "Sharjah",
      type: "Hospital",
      contact: "Mr. Obaid Al Khalfan",
      email: "khorfakkan.hp@moh.gov.ae",
      contract: "CON-8422-C",
      id: "ALW-CLI-5004",
    },
    {
      name: "Malaria Unit",
      emirate: "Sharjah",
      type: "Health Center",
      contact: "Mr. Tariq Al Kaabi",
      email: "malaria.shj@moh.gov.ae",
      contract: "CON-9302-M",
      id: "ALW-CLI-5005",
    },

    // UMM AL QUWAIN
    {
      name: "Umm Al Quwain Hospital",
      emirate: "Umm Al Quwain",
      type: "Hospital",
      contact: "Dr. Maitha Al Shali",
      email: "uaq.hospital@moh.gov.ae",
      contract: "CON-5011-H",
      id: "ALW-CLI-6001",
    },
    {
      name: "Al Khazan Health Center",
      emirate: "Umm Al Quwain",
      type: "Health Center",
      contact: "Mrs. Maryam Al Ali",
      email: "khazan.hc@moh.gov.ae",
      contract: "CON-3394-K",
      id: "ALW-CLI-6002",
    },
    {
      name: "Falaj Al Mualla Health Center",
      emirate: "Umm Al Quwain",
      type: "Health Center",
      contact: "Dr. Saif Al Bedwawi",
      email: "falaj.hc@moh.gov.ae",
      contract: "CON-4822-F",
      id: "ALW-CLI-6003",
    },
    {
      name: "Al Rafa Health Center",
      emirate: "Umm Al Quwain",
      type: "Health Center",
      contact: "Dr. Fatima Al Nuaimi",
      email: "rafa.hc@moh.gov.ae",
      contract: "CON-5582-R",
      id: "ALW-CLI-6004",
    },
  ];

  const emirates = hasRegionalRestriction
    ? ["ALL", ...userAllowedEmirates]
    : [
        "ALL",
        "Ajman",
        "Dubai",
        "Sharjah",
        "Umm Al Quwain",
        "Ras Al Khaimah",
        "Fujairah",
      ];

  // Search filter for option 1 Locations Cards
  const filteredLocs = locations.filter((loc) => {
    const matchesSearch =
      (loc.name || "").toLowerCase().includes((search || "").toLowerCase()) ||
      (loc.contact || "")
        .toLowerCase()
        .includes((search || "").toLowerCase()) ||
      (loc.id || "").toLowerCase().includes((search || "").toLowerCase());
    const matchesEmirate =
      selectedEmirate === "ALL" ||
      (loc.emirate || "").toLowerCase() ===
        (selectedEmirate || "").toLowerCase();
    return matchesSearch && matchesEmirate;
  });

  const handleApplyPrefill = (loc: any) => {
    onSelectClientToPrefill(loc);
    setShowCopiedAlert(loc.id);
    setTimeout(() => {
      setShowCopiedAlert(null);
    }, 2500);
  };

  // Excel Cell Change handler
  const handleExcelCellChange = (
    reportId: string,
    field: string,
    value: any,
  ) => {
    if (isVisitor) { alert(language === "bn" ? "ভিজিটর মোডে এই কাজ করার অনুমতি নেই!" : "Read-only mode"); return; }
    if (!onUpdateReports) return;
    const updated = reports.map((r) => {
      if (r.id === reportId) {
        if (field === "dateOfOperation") {
          let nextDueDate = r.endDate;
          try {
            const d = new Date(value);
            if (!isNaN(d.getTime())) {
              d.setDate(d.getDate() + 30);
              nextDueDate = d.toISOString().split("T")[0];
            }
          } catch (e) {}
          return { ...r, dateOfOperation: value, endDate: nextDueDate };
        }
        if (field === "billingAmount") {
          return {
            ...r,
            billing: {
              ...r.billing,
              amount: value,
            },
          };
        }
        return {
          ...r,
          [field]: value,
        };
      }
      return r;
    });
    onUpdateReports(updated);
  };

  // Excel delete Row using custom safe modal state instead of default blocked confirm dialogs
  const handleExcelDeleteRow = (reportId: string) => {
    if (isVisitor) { alert(language === "bn" ? "ভিজিটর মোডে এই কাজ করার অনুমতি নেই!" : "Read-only mode"); return; }
    setDeleteId(reportId);
  };

  // Excel Add Row (Appended to Very Bottom!)
  const handleExcelAddRow = (emirateName: string) => {
    if (isVisitor) { alert(language === "bn" ? "ভিজিটর মোডে এই কাজ করার অনুমতি নেই!" : "Read-only mode"); return; }
    const newId = `ALW-CLI-${Math.floor(1000 + Math.random() * 9000)}`;
    const todayStr = new Date().toISOString().split("T")[0];
    const nextMonthStr = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
      .toISOString()
      .split("T")[0];

    const newReport: ReportItem = {
      id: `REP-${Math.floor(10000 + Math.random() * 90000)}`,
      facilityName: "",
      clientId: newId,
      contractNo: `CON-${Math.floor(10000 + Math.random() * 90000)}`,
      branchName: "Main Branch",
      facilityType: "Clinic",
      emirate: emirateName || "Dubai",
      address: `${emirateName} Health Sector, UAE`,
      contactPerson: "Dr. Ahmed Hamdy",
      mobile: "050-XXXXXXX",
      whatsapp: "050-XXXXXXX",
      email: "clinic@alwafastar.ae",
      startDate: todayStr,
      endDate: nextMonthStr,
      validity: "1 Year",
      dateOfOperation: todayStr,
      ticketNo: `TKT-${Math.floor(10000 + Math.random() * 90000)}-AL`,
      startTime: "09:00",
      endTime: "10:30",
      duration: "1h 30m",
      categories: ["Pest Control", "Disinfection"],
      areas: ["Internal Lobby", "Sanitation Zone"],
      reportText: "Automated service report logged on spreadsheet level.",
      workStatus: "Completed",
      methods: ["Spraying"],
      chemicals: [
        {
          name: "Deltacide SC",
          dilution: "1:100",
          used: "200 ml",
          batch: "DT-0294",
          expiry: "2027-02-18",
          remaining: "4.8 L",
        },
      ],
      infestation: { Cockroaches: "Low" },
      sanitation: "Satisfactory",
      proofing: "Satisfactory",
      recommendations: ["Ensure doors remain tightly closed after operations"],
      billing: {
        invoiceNo: `INV-2026-${Math.floor(1000 + Math.random() * 9000)}`,
        invoiceDate: todayStr,
        amount: "", // Initialized as Blank
        discount: 0,
        vat: 0,
        total: 0,
        method: "Bank Transfer",
        status: "Paid",
      },
      technicians: ["Hamdy", "Hussin"],
      signatures: {},
    };

    // Append to bottom as requested: "যেটা নতুন করব সেটা সবচেয়ে নিচে চলে যাবে"
    onUpdateReports([...reports, newReport]);
  };

  const isRunningMonth = (dateStr: string | undefined): boolean => {
    if (!dateStr) return false;
    try {
      const trimmed = dateStr.trim();
      const matchYMD = trimmed.match(/^(\d{4})[-/](\d{2})[-/](\d{2})/);
      const now = new Date();
      if (matchYMD) {
        const year = parseInt(matchYMD[1], 10);
        const month = parseInt(matchYMD[2], 10) - 1; // 0-indexed
        return year === now.getFullYear() && month === now.getMonth();
      }
      const matchDMY = trimmed.match(/^(\d{2})[-/](\d{2})[-/](\d{4})/);
      if (matchDMY) {
        const year = parseInt(matchDMY[3], 10);
        const month = parseInt(matchDMY[2], 10) - 1; // 0-indexed
        return year === now.getFullYear() && month === now.getMonth();
      }
      const parsedDate = new Date(trimmed);
      if (isNaN(parsedDate.getTime())) return false;
      return (
        parsedDate.getFullYear() === now.getFullYear() &&
        parsedDate.getMonth() === now.getMonth()
      );
    } catch (e) {
      return false;
    }
  };

  // Engineering Reports loading
  const [engineeringReports, setEngineeringReports] = useState<any[]>([]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem("ALW_ENGINEERING_REPORTS");
      if (raw) {
        setEngineeringReports(JSON.parse(raw));
      }
    } catch (e) {}
  }, []);

  // Map engineering reports to standard format
  const mappedEngineeringReports = engineeringReports.map(
    (eng) =>
      ({
        id: eng.id,
        facilityName: eng.clientName,
        clientId: eng.reportNo,
        contractNo: eng.reportNo,
        branchName: "Main",
        facilityType: "Engineering Report",
        emirate: eng.emirate || "Dubai",
        address: "",
        contactPerson: eng.engineerName || "",
        mobile: "",
        whatsapp: "",
        email: "",
        startDate: eng.date,
        endDate: "",
        validity: "N/A",
        dateOfOperation: eng.date,
        ticketNo: eng.reportNo,
        reportText: "Engineering Report",
        workStatus: "Completed",
        rawEngineeringData: eng,
      }) as any,
  );

  // Filter completed or active operational reports for Excel ledger
  const activeExcelReports = [...reports, ...mappedEngineeringReports].filter(
    (r) => {
      // Show only completed service reports as requested
      const isServiceReport = r.workStatus === "Completed" || !r.workStatus;
      if (!isServiceReport) return false;

      // Restrict based on regional limits if not Admin
      if (hasRegionalRestriction) {
        const isAllowed = userAllowedEmirates.some(
          (e) => e.toLowerCase() === (r.emirate || "").toLowerCase()
        );
        if (!isAllowed) return false;
      }

      // Note: If a row is added directly from the spreadsheet, it should always be visible so adding/editing is seamless.
      const isManuallyAddedInExcel =
        r.reportText ===
        "Automated service report logged on spreadsheet level.";

      const matchesSearch =
        (r.facilityName || "").toLowerCase().includes(search.toLowerCase()) ||
        (r.id || "").toLowerCase().includes(search.toLowerCase()) ||
        (r.clientId || "").toLowerCase().includes(search.toLowerCase());
      const matchesEmirate =
        selectedEmirate === "ALL" ||
        (r.emirate || "").toLowerCase() === selectedEmirate.toLowerCase();
      return matchesSearch && matchesEmirate;
    },
  );

  const LEDGER_EMIRATE_ORDER = [
    "Ajman",
    "Dubai",
    "Sharjah",
    "Umm Al Quwain",
    "Ras Al Khaimah",
    "Fujairah",
    "Abu Dhabi",
  ];

  const sortLedgerStateReports = (list: ReportItem[]) =>
    [...list].sort((a, b) => {
      const dateA = a.dateOfOperation || (a as any).date || "";
      const dateB = b.dateOfOperation || (b as any).date || "";
      if (dateA !== dateB) {
        return dateA.localeCompare(dateB);
      }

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

      const timeA = parseTimeToMinutes(a.startTime || "");
      const timeB = parseTimeToMinutes(b.startTime || "");
      if (timeA !== timeB) {
        return timeA - timeB;
      }

      const numA = parseInt(String(a.ticketNo || a.id || "").replace(/\D/g, ""), 10);
      const numB = parseInt(String(b.ticketNo || b.id || "").replace(/\D/g, ""), 10);
      if (!isNaN(numA) && !isNaN(numB) && numA !== numB) {
        return numA - numB;
      }

      const ticketA = String(a.ticketNo || a.id || "");
      const ticketB = String(b.ticketNo || b.id || "");
      return ticketA.localeCompare(ticketB);
    });

  const getAllSortedLedgerReports = (): ReportItem[] => {
    const ordered: ReportItem[] = [];
    const seen = new Set<string>();
    LEDGER_EMIRATE_ORDER.forEach((state) => {
      const stateItems = sortLedgerStateReports(
        activeExcelReports.filter(
          (r) => (r.emirate || "").toLowerCase() === state.toLowerCase(),
        ),
      );
      stateItems.forEach((item) => {
        if (!seen.has(item.id)) {
          seen.add(item.id);
          ordered.push(item);
        }
      });
    });
    activeExcelReports.forEach((item) => {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        ordered.push(item);
      }
    });
    return ordered;
  };

  const handleOpenStackedViewer = (title: string, targetReports: ReportItem[]) => {
    if (!targetReports || targetReports.length === 0) return;
    setStackedPreview({
      title,
      reports: targetReports,
    });
  };

  return (
    <div id="admin-location-ledger-view" className="space-y-6 pb-12">
      {/* Top Banner and Tabs Card */}
      <div className="bg-[#1E293B]/60 border border-[#334155] rounded-3xl p-6 shadow-xl relative overflow-hidden">
        <div className="absolute right-0 top-0 w-64 h-64 bg-[#10B981]/5 rounded-full blur-3xl pointer-events-none" />

        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div>
            <h2 className="text-lg font-black text-slate-100 tracking-tight flex items-center gap-2">
              <Layers className="text-[#10B981] w-5.5 h-5.5" />
              <span>{t.title}</span>
            </h2>
            <p className="text-xs text-slate-400 mt-1 leading-relaxed max-w-2xl">
              {t.subtitle}
            </p>
          </div>

          {/* Quick Sub-tab Switcher: Option 1 vs Option 2 */}
          <div className="flex bg-slate-900 border border-slate-700/60 p-1 rounded-2xl">
            <button
              onClick={() => setActiveSubTab("excel")}
              className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                activeSubTab === "excel"
                  ? "bg-[#10B981] text-slate-950 shadow-md shadow-emerald-500/10"
                  : "text-slate-400 hover:text-slate-100"
              }`}
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>{t.tabExcel}</span>
            </button>
            <button
              onClick={() => setActiveSubTab("cards")}
              className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                activeSubTab === "cards"
                  ? "bg-[#2563EB] text-slate-50 shadow-md shadow-blue-500/10"
                  : "text-slate-400 hover:text-slate-100"
              }`}
            >
              <MapPin className="w-4 h-4" />
              <span>{t.tabCards}</span>
            </button>
          </div>
        </div>

        {/* Global Toolbar */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-6 pt-6 border-t border-slate-700/50">
          <div className="relative">
            <Search className="absolute left-3.5 top-3 w-4 h-4 text-slate-400" />
            <input
              id="ledger-search-box"
              type="text"
              placeholder={t.searchPlaceholder}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full bg-slate-950 text-slate-100 border border-slate-700 rounded-xl py-2.5 pl-10 pr-4 text-xs focus:ring-1 focus:ring-[#10B981] focus:border-[#10B981] outline-none"
            />
          </div>

          <div>
            <select
              id="ledger-emirate-dropdown"
              value={selectedEmirate}
              onChange={(e) => setSelectedEmirate(e.target.value)}
              className="w-full bg-slate-950 text-slate-100 border border-slate-700 rounded-xl py-2.5 px-3.5 text-xs focus:ring-1 focus:ring-[#10B981] outline-none cursor-pointer"
            >
              {emirates.map((em) => (
                <option key={em} value={em}>
                  {em === "ALL" ? t.emirateFilter : em.toUpperCase() + " STATE"}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* RENDER VIEW TAB 1: REGISTERED CARDS */}
      {activeSubTab === "cards" && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 animate-fade-in">
          {filteredLocs.map((loc) => {
            const isCopied = showCopiedAlert === loc.id;
            return (
              <div
                id={`loc-card-${loc.id}`}
                key={loc.id}
                className="bg-slate-900 border border-slate-800 hover:border-[#10B981]/50 p-5 rounded-2xl shadow-md space-y-4 flex flex-col justify-between transition-all"
              >
                <div className="space-y-2">
                  <div className="flex justify-between items-start">
                    <span className="text-[10px] bg-emerald-500/10 text-[#10B981] font-mono font-bold uppercase rounded px-2.5 py-1 tracking-wider border border-[#10B981]/20">
                      {loc.emirate}
                    </span>
                    <span className="text-xs font-mono text-slate-500 text-right">
                      {loc.id}
                    </span>
                  </div>

                  <div>
                    <h3 className="text-sm font-bold text-slate-100 leading-tight">
                      {loc.name}
                    </h3>
                    <p className="text-[10px] text-slate-400 font-mono mt-0.5">
                      {loc.type} | Contract No: {loc.contract}
                    </p>
                  </div>

                  <div className="pt-2 border-t border-slate-800 space-y-1 text-slate-300">
                    <p className="text-xs flex items-center gap-1.5 leading-snug">
                      <span className="font-semibold text-slate-500 shrink-0">
                        Supervisor:
                      </span>
                      <span className="truncate">{loc.contact}</span>
                    </p>
                    <p className="text-xs flex items-center gap-1.5 leading-snug">
                      <span className="font-semibold text-slate-500 shrink-0">
                        Email:
                      </span>
                      <span className="text-[11px] font-mono text-emerald-400 truncate">
                        {loc.email}
                      </span>
                    </p>
                  </div>
                </div>

                <div>
                  <button
                    id={`link-btn-${loc.id}`}
                    onClick={() => handleApplyPrefill(loc)}
                    className={`w-full text-xs font-bold py-2.5 px-4 rounded-xl flex items-center justify-center gap-2 transition-all cursor-pointer ${
                      isCopied
                        ? "bg-slate-950 text-[#10B981] border border-[#10B981]"
                        : "bg-blue-600/10 hover:bg-blue-600/20 text-blue-400 border border-blue-500/20"
                    }`}
                  >
                    {isCopied ? (
                      <>
                        <Check className="w-4 h-4 animate-bounce" />
                        <span>{t.copied}</span>
                      </>
                    ) : (
                      <>
                        <ClipboardCopy className="w-4 h-4" />
                        <span>{t.autoFillBtn}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* RENDER VIEW TAB 2: EXCEL LEDGER Direct spreadsheet */}
      {activeSubTab === "excel" && (
        <div className="space-y-6 animate-fade-in font-sans text-xs">
          {/* Quick instructions widget */}
          <div className="p-4 bg-slate-900 border border-slate-800 rounded-2xl text-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3 font-medium">
            <div className="space-y-1">
              <p className="text-[#10B981] font-bold flex items-center gap-1.5">
                <span>⚡</span>
                <span>
                  {language === "bn"
                    ? "এক্সেল ডাইরেক্ট অপারেশনাল লেজার সক্রিয়"
                    : "Dynamic Operations Ledger Spreadsheet Active"}
                </span>
              </p>
              <p className="text-[11px] text-slate-400 leading-relaxed font-sans">
                {language === "bn"
                  ? "১. হসপিটাল/ক্লিনিক নামের ঘরে ক্লিক করলে সাজেশন্স পাবেন, ইচ্ছামত টাইপও করতে পারবেন। ২. কাজ করার তারিখ বদল করলে পরবর্তী মেয়াদ ৩০ দিন স্বয়ংক্রিয়ভাবে বৃদ্ধি পাবে। ৩. টাকার ঘরের ৩টি অপশন: ব্লাঙ্ক (ফাঁকা), No (ফ্রি), এবং কাস্টম পেইড (সবুজ রং)। ৪. প্রতিটি আমিরাত স্টেটের সিরিয়াল নং আলাদাভাবে হিসাব করা হয়।"
                  : "1. Click inside Facility Name to select from suggestions or custom type. 2. Modifying operations date auto-shifts due expiry by 30 days. 3. Three cash options: Blank, No Charge (No), or Custom Paid Cash (Emerald Green)."}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {isDeleteSelectionMode ? (
                <>
                  <button
                    type="button"
                    disabled={isBatchExporting}
                    onClick={() => {
                      setIsDeleteSelectionMode(false);
                      setSelectedReportIds([]);
                    }}
                    className="px-3.5 py-2.5 bg-slate-800 hover:bg-slate-750 disabled:opacity-50 text-slate-350 hover:text-white font-bold rounded-xl transition cursor-pointer text-xs flex items-center gap-1.5 border border-slate-700"
                  >
                    ✕ {language === "bn" ? "মোড বাতিল" : "Close"}
                  </button>

                  <button
                    type="button"
                    disabled={isBatchExporting || activeExcelReports.length === 0}
                    onClick={() => {
                      const allVisibleIds = Array.from(new Set(activeExcelReports.map((r) => r.id)));
                      const allSelected =
                        allVisibleIds.length > 0 &&
                        allVisibleIds.every((id) => selectedReportIds.includes(id));
                      setSelectedReportIds(allSelected ? [] : allVisibleIds);
                    }}
                    className="px-3.5 py-2.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-emerald-300 font-bold rounded-xl transition cursor-pointer text-xs flex items-center gap-1.5 border border-emerald-500/30"
                  >
                    {activeExcelReports.length > 0 &&
                    activeExcelReports.every((r) => selectedReportIds.includes(r.id))
                      ? language === "bn"
                        ? "সব বাতিল"
                        : "Deselect All"
                      : language === "bn"
                        ? `সব সিলেক্ট (${activeExcelReports.length})`
                        : `Select All (${activeExcelReports.length})`}
                  </button>

                  <button
                    type="button"
                    disabled={selectedReportIds.length === 0 || isBatchExporting}
                    onClick={() => handleBulkDownloadPDFs("folder")}
                    className={`px-4 py-2.5 font-black text-xs rounded-xl transition flex items-center gap-1.5 shadow-lg ${
                      selectedReportIds.length > 0 && !isBatchExporting
                        ? "bg-indigo-600 hover:bg-indigo-500 text-white shadow-indigo-600/30 cursor-pointer border border-indigo-500"
                        : "bg-slate-850 text-slate-500 cursor-not-allowed border border-slate-800"
                    }`}
                  >
                    <FolderDown className="w-3.5 h-3.5" />
                    <span>
                      {language === "bn" ? "ফোল্ডারে সেভ" : "Save to Folder"}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={selectedReportIds.length === 0 || isBatchExporting}
                    onClick={() => handleBulkDownloadPDFs("download")}
                    className={`px-4 py-2.5 font-black text-xs rounded-xl transition flex items-center gap-1.5 shadow-lg ${
                      selectedReportIds.length > 0 && !isBatchExporting
                        ? "bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-600/30 cursor-pointer border border-emerald-500"
                        : "bg-slate-850 text-slate-500 cursor-not-allowed border border-slate-800"
                    }`}
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>
                      {language === "bn"
                        ? selectedReportIds.length > 0
                          ? `আলাদা PDF ডাউনলোড (${new Set(selectedReportIds).size})`
                          : "PDF ডাউনলোড"
                        : selectedReportIds.length > 0
                          ? `Download Selected PDFs (${new Set(selectedReportIds).size})`
                          : "Download Selected PDFs"}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={selectedReportIds.length === 0 || isBatchExporting}
                    onClick={() => {
                      const uniqueIds = Array.from(new Set(selectedReportIds));
                      const selectedSet = new Set(uniqueIds);
                      const orderedSelected = getAllSortedLedgerReports().filter((r) =>
                        selectedSet.has(r.id),
                      );
                      handleOpenStackedViewer(
                        language === "bn"
                          ? `নির্বাচিত PDF স্ক্রল ভিউ (${orderedSelected.length})`
                          : `Selected Stacked PDFs (${orderedSelected.length})`,
                        orderedSelected,
                      );
                    }}
                    className={`px-4 py-2.5 font-black text-xs rounded-xl transition flex items-center gap-1.5 shadow-lg ${
                      selectedReportIds.length > 0 && !isBatchExporting
                        ? "bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-amber-500/25 cursor-pointer border border-amber-400"
                        : "bg-slate-850 text-slate-500 cursor-not-allowed border border-slate-800"
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>
                      {language === "bn"
                        ? selectedReportIds.length > 0
                          ? `একসাথে দেখুন (${new Set(selectedReportIds).size})`
                          : "একসাথে দেখুন"
                        : selectedReportIds.length > 0
                          ? `View Stacked (${new Set(selectedReportIds).size})`
                          : "View Stacked"}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={selectedReportIds.length === 0 || isBatchExporting}
                    onClick={() => setShowBulkDeleteConfirm(true)}
                    className={`px-4 py-2.5 font-black text-xs rounded-xl transition flex items-center gap-1.5 shadow-lg ${
                      selectedReportIds.length > 0 && !isBatchExporting
                        ? "bg-rose-650 hover:bg-red-500 text-white shadow-rose-600/30 cursor-pointer border border-rose-500"
                        : "bg-slate-850 text-slate-500 cursor-not-allowed border border-slate-800"
                    }`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>
                      {language === "bn"
                        ? selectedReportIds.length > 0
                          ? `নির্বাচিত ${new Set(selectedReportIds).size}টি মুছুন`
                          : "সিলেক্ট করুন"
                        : selectedReportIds.length > 0
                          ? `Delete Selected (${new Set(selectedReportIds).size})`
                          : "Delete Selected"}
                    </span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={activeExcelReports.length === 0}
                    onClick={() => {
                      const orderedAll = getAllSortedLedgerReports();
                      handleOpenStackedViewer(
                        selectedEmirate === "ALL"
                          ? language === "bn"
                            ? `সকল অপারেশনাল PDF (${orderedAll.length})`
                            : `All Operational PDFs (${orderedAll.length})`
                          : language === "bn"
                            ? `${selectedEmirate} সকল PDF (${orderedAll.length})`
                            : `${selectedEmirate} Stacked PDFs (${orderedAll.length})`,
                        orderedAll,
                      );
                    }}
                    className={`px-4 py-2.5 font-black rounded-xl border transition flex items-center gap-1.5 text-xs shadow-sm ${
                      activeExcelReports.length > 0
                        ? "bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/35 cursor-pointer hover:scale-[1.01]"
                        : "bg-slate-850 text-slate-500 border-slate-800 cursor-not-allowed"
                    }`}
                    title={
                      language === "bn"
                        ? "সব PDF একটার পর একটা স্ক্রল করে দেখুন"
                        : "Open all PDFs stacked vertically for continuous scroll inspection"
                    }
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>
                      {language === "bn"
                        ? `📄 সব PDF দেখুন (${activeExcelReports.length})`
                        : `📄 Stacked PDFs (${activeExcelReports.length})`}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsDeleteSelectionMode(true);
                      setSelectedReportIds([]);
                    }}
                    className="px-4 py-2.5 bg-indigo-600/10 hover:bg-indigo-600/20 text-indigo-400 hover:text-indigo-350 font-black rounded-xl border border-indigo-500/25 transition flex items-center gap-1.5 cursor-pointer text-xs shadow-sm shadow-indigo-600/5 hover:scale-[1.01]"
                    title={
                      language === "bn"
                        ? "একাধিক রো সিলেক্ট করে ডিলিট বা ডাউনলোড করুন"
                        : "Enable selection mode to delete or download multiple rows"
                    }
                  >
                    <Layers className="w-3.5 h-3.5 text-indigo-550" />
                    <span>
                      {language === "bn"
                        ? "⚙️ একাধিক সিলেক্ট করুন"
                        : "⚙️ Select Multiple"}
                    </span>
                  </button>
                </>
              )}

              <button
                onClick={() => {
                  const defaultEmirateName =
                    selectedEmirate === "ALL" ? "Dubai" : selectedEmirate;
                  handleExcelAddRow(defaultEmirateName);
                }}
                className="px-4 py-2.5 bg-[#10B981] hover:bg-emerald-400 text-slate-950 font-black rounded-xl transition shrink-0 cursor-pointer shadow-lg shadow-emerald-500/20 text-xs"
              >
                ➕ {language === "bn" ? "নতুন রো যোগ করুন" : "Add Facility Row"}
              </button>
            </div>
          </div>

          {/* DYNAMIC MULTI-SELECT ACTIVE BANNER */}
          {isDeleteSelectionMode && (
            <div className="p-3.5 bg-indigo-950/30 border border-indigo-500/25 rounded-2xl text-xs text-indigo-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-fade-in">
              <div className="flex items-center gap-2.5">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse shrink-0 block"></span>
                <span className="font-semibold text-[11px]">
                  {language === "bn"
                    ? "মাল্টি-সিলেক্ট মোড সক্রিয়: এক ক্লিকে আলাদা PDF ডাউনলোড, ফোল্ডারে সেভ বা ডিলিট করতে নিচের বক্সে টিক দিন।"
                    : "Multi-Select Mode Active: Tick rows below or use Select All to export separate PDFs, save to a folder, or delete entries."}
                </span>
              </div>
              <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
                <span className="text-[10px] bg-indigo-900/50 text-indigo-100 border border-indigo-500/30 px-2.5 py-1 rounded-lg font-bold font-mono">
                  {language === "bn"
                    ? `নির্বাচিত: ${new Set(selectedReportIds).size} টি`
                    : `Selected: ${new Set(selectedReportIds).size}`}
                </span>
              </div>
            </div>
          )}

          {/* LIVE BATCH PDF PROGRESS BAR */}
          {isBatchExporting && batchStatus && (
            <div className="p-4 bg-emerald-950/35 border border-emerald-500/30 rounded-2xl text-emerald-100 flex flex-col gap-2.5 animate-fade-in">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold min-w-0">
                  <span className="w-2.5 h-2.5 bg-emerald-400 rounded-full animate-ping shrink-0" />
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
              <div className="w-full h-2 rounded-full overflow-hidden bg-slate-800">
                <div
                  className="h-full bg-emerald-500 transition-all duration-300"
                  style={{ width: `${Math.round((batchStatus.current / Math.max(1, batchStatus.total)) * 100)}%` }}
                />
              </div>
            </div>
          )}

          {batchNotice && !isBatchExporting && (
            <div className="p-3.5 bg-emerald-500/10 border border-emerald-500/25 rounded-2xl text-emerald-300 text-xs font-bold flex items-center gap-2 animate-fade-in">
              <span className="w-2 h-2 bg-emerald-400 rounded-full shrink-0" />
              <span>{batchNotice}</span>
            </div>
          )}

          {/* Grouped state Tables to maintain individual state serials */}
          {[
            "Ajman",
            "Dubai",
            "Sharjah",
            "Umm Al Quwain",
            "Ras Al Khaimah",
            "Fujairah",
            "Abu Dhabi",
          ]
            .filter((state) => {
              if (hasRegionalRestriction) {
                return userAllowedEmirates.some(
                  (e) => e.toLowerCase() === state.toLowerCase()
                );
              }
              return true;
            })
            .filter(
              (state) =>
                selectedEmirate === "ALL" ||
                selectedEmirate.toLowerCase() === state.toLowerCase(),
            )
            .map((emirateState) => {
              const stateReports = activeExcelReports.filter(
                (r) =>
                  (r.emirate || "").toLowerCase() ===
                  emirateState.toLowerCase(),
              );
              if (stateReports.length === 0) return null;

              const sortedStateReports = sortLedgerStateReports(stateReports);

              return (
                <div
                  key={emirateState}
                  className="bg-[#1E293B]/40 border border-[#334155] rounded-2xl p-4 shadow-sm space-y-3"
                >
                  <div className="flex flex-wrap justify-between items-center gap-2 border-b border-slate-700/60 pb-2">
                    <h3 className="text-xs font-black text-emerald-400 tracking-wide flex items-center gap-1.5 uppercase">
                      <span className="text-xs">📍</span>
                      <span>{emirateState} Operational Ledger</span>
                      <span className="text-[9px] bg-slate-800 text-[#10B981] font-mono border border-[#10B981]/25 py-0.5 px-2 rounded-full">
                        {stateReports.length}{" "}
                        {stateReports.length === 1 ? "Line Item" : "Line Items"}
                      </span>
                    </h3>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          handleOpenStackedViewer(
                            language === "bn"
                              ? `${emirateState} — সকল PDF (${sortedStateReports.length})`
                              : `${emirateState} Stacked PDFs (${sortedStateReports.length})`,
                            sortedStateReports,
                          )
                        }
                        className="px-2.5 py-1 bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 hover:text-amber-200 rounded-lg text-[10px] font-bold transition flex items-center gap-1 cursor-pointer border border-amber-500/30"
                        title={
                          language === "bn"
                            ? `${emirateState}-এর সব PDF একটার পর একটা স্ক্রল করে দেখুন`
                            : `View all ${emirateState} PDFs stacked for continuous scrolling`
                        }
                      >
                        <Eye className="w-3 h-3" />
                        <span>
                          {language === "bn"
                            ? `সব PDF দেখুন (${sortedStateReports.length})`
                            : `View Stacked (${sortedStateReports.length})`}
                        </span>
                      </button>

                      <button
                        onClick={() => handleExcelAddRow(emirateState)}
                        className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white rounded-lg text-[10px] font-bold transition flex items-center gap-1 cursor-pointer border border-slate-700"
                      >
                        ➕ Add Entry ({emirateState})
                      </button>
                    </div>
                  </div>

                  {/* Spreadsheet Grid container */}
                  <div className="overflow-x-auto rounded-xl border border-slate-800">
                    <table className="w-full text-slate-200 text-left border-collapse table-auto text-[9.5px] font-medium min-w-[700px]">
                      <thead>
                        <tr className="bg-slate-950 text-slate-400 font-mono text-[8px] uppercase tracking-wider border-b border-slate-800">
                          {isDeleteSelectionMode && (
                            <th className="py-2 px-1 border-r border-slate-800 w-[30px] text-center">
                              <input
                                type="checkbox"
                                checked={
                                  stateReports.length > 0 &&
                                  stateReports.every((r) =>
                                    selectedReportIds.includes(r.id),
                                  )
                                }
                                onChange={(e) => {
                                  const checked = e.target.checked;
                                  if (checked) {
                                    const newSelections = Array.from(
                                      new Set([
                                        ...selectedReportIds,
                                        ...stateReports.map((r) => r.id),
                                      ]),
                                    );
                                    setSelectedReportIds(newSelections);
                                  } else {
                                    const newSelections =
                                      selectedReportIds.filter(
                                        (id) =>
                                          !stateReports.some(
                                            (r) => r.id === id,
                                          ),
                                      );
                                    setSelectedReportIds(newSelections);
                                  }
                                }}
                                className="rounded cursor-pointer accent-[#10B981]"
                              />
                            </th>
                          )}
                          <th className="py-2 px-1 border-r border-slate-800 w-[26px] text-center">
                            (#)
                          </th>
                          <th className="py-2 px-1 border-r border-slate-800 w-[124px]">
                            {language === "bn" ? "ক্লিনিক নাম" : "Clinic Name"}
                          </th>
                          <th className="py-2 px-1 border-r border-slate-800 w-[76px]">
                            {language === "bn" ? "কাজের অবস্থা" : "Status"}
                          </th>
                          <th className="py-2 px-1 border-r border-slate-800 w-[92px]">
                            {language === "bn" ? "কাজের তারিখ" : "Work Date"}
                          </th>
                          <th className="py-2 px-1 border-r border-slate-800 w-[92px]">
                            {language === "bn"
                              ? "পরবর্তী মেয়াদ"
                              : "Next Due (30d)"}
                          </th>
                          <th className="py-2 px-1 border-r border-slate-800 w-[76px]">
                            {language === "bn" ? "বাকি দিন" : "Days Left"}
                          </th>
                          <th className="py-2 px-1 border-r border-slate-800 w-[82px]">
                            {language === "bn" ? "বিলিং" : "Billing"}
                          </th>
                          <th className="py-2 px-1 border-r border-slate-800 w-[84px] text-center">
                            {language === "bn" ? "ডাউনলোড" : "Download"}
                          </th>
                          <th className="py-2 px-1 text-center w-[50px]">
                            Actions
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800">
                        {sortedStateReports.map((report, idx) => {
                          const isReadonly =
                            report.workStatus === "Completed" &&
                            report.reportText !==
                              "Automated service report logged on spreadsheet level.";

                          const amountValue = report.billing?.amount ?? "";
                          let pricingOption = "blank";
                          if (amountValue === "No" || amountValue === "no") {
                            pricingOption = "no";
                          } else if (
                            amountValue !== "" &&
                            !isNaN(Number(amountValue))
                          ) {
                            pricingOption = "paid";
                          }

                          return (
                            <tr
                              key={`${report.id}-${idx}`}
                              className="hover:bg-slate-800/40 bg-slate-950/20 transition"
                            >
                              {/* Selection checkbox */}
                              {isDeleteSelectionMode && (
                                <td className="py-1 px-1 border-r border-slate-800 text-center w-[30px] bg-slate-950/20">
                                  <input
                                    type="checkbox"
                                    checked={selectedReportIds.includes(
                                      report.id,
                                    )}
                                      onChange={(e) => {
                                        const checked = e.target.checked;
                                        if (checked) {
                                          setSelectedReportIds((prev) =>
                                            Array.from(new Set([...prev, report.id])),
                                          );
                                        } else {
                                          setSelectedReportIds((prev) =>
                                            prev.filter((id) => id !== report.id),
                                          );
                                        }
                                      }}
                                    className="rounded cursor-pointer accent-[#10B981]"
                                  />
                                </td>
                              )}

                              {/* Serial count localized per state starting at 1 */}
                              <td className="py-1 px-1 border-r border-slate-800 text-center font-bold text-slate-500 bg-slate-950/40 w-[26px] font-mono">
                                {idx + 1}
                              </td>

                              {/* Autocomplete Input Column utilizing the screen-centered selector Modal */}
                              <td className="py-1 px-1 border-r border-slate-800 w-[124px] font-sans">
                                <button
                                  type="button"
                                  disabled={isReadonly}
                                  onClick={() => {
                                    if (isReadonly) return;
                                    setActiveModalReportId(report.id);
                                    setFacilitySearchQuery("");
                                  }}
                                  className={`w-full text-left bg-slate-900 border text-slate-300 font-bold rounded px-1 py-0.5 outline-none transition text-[9.5px] flex justify-between items-center gap-0.5 ${isReadonly ? "opacity-60 cursor-not-allowed border-transparent" : "hover:bg-slate-850 border-[#334155]/60 hover:border-[#10B981]/50 cursor-pointer group"}`}
                                  title={
                                    language === "bn"
                                      ? "ক্লিনিক বা হসপিটাল নাম নির্বাচন করতে ক্লিক করুন"
                                      : "Click to select clinic"
                                  }
                                >
                                  <span
                                    className={`truncate flex-1 ${report.facilityName ? "text-[#10B981] font-black" : "text-slate-400 font-bold"}`}
                                  >
                                    {report.facilityName ||
                                      (language === "bn"
                                        ? "সিলেক্ট..."
                                        : "Select...")}
                                  </span>
                                  <span
                                    className={`text-[7.5px] shrink-0 transition-colors ${isReadonly ? "text-slate-600" : "text-slate-400 group-hover:text-[#10B981]"}`}
                                  >
                                    {isReadonly ? "🔒" : "▼"}
                                  </span>
                                </button>
                              </td>

                              {/* Sector Clinic Type Selection */}
                              <td className="py-1 px-0.5 border-r border-slate-800 w-[76px]">
                                <select
                                  disabled={isReadonly}
                                  value={report.facilityType}
                                  onChange={(e) =>
                                    handleExcelCellChange(
                                      report.id,
                                      "facilityType",
                                      e.target.value,
                                    )
                                  }
                                  className={`bg-slate-900 text-slate-300 border border-[#334155]/60 px-1 py-0.5 text-[9.5px] font-bold w-full rounded outline-none ${isReadonly ? "opacity-60 cursor-not-allowed" : "cursor-pointer focus:border-blue-500"}`}
                                >
                                  {(() => {
                                    const currentVal =
                                      report.facilityType || "Incomplete";
                                    const isStandard = [
                                      "Completed",
                                      "Partially Completed",
                                      "Incomplete",
                                    ].includes(currentVal);
                                    const options = [
                                      {
                                        value: "Completed",
                                        label:
                                          language === "bn"
                                            ? "কমপ্লিট"
                                            : "Completed",
                                      },
                                      {
                                        value: "Partially Completed",
                                        label:
                                          language === "bn"
                                            ? "অর্ধেক করা হয়েছে"
                                            : "Partially Completed",
                                      },
                                      {
                                        value: "Incomplete",
                                        label:
                                          language === "bn"
                                            ? "কমপ্লিট হয়নি"
                                            : "Incomplete",
                                      },
                                    ];
                                    if (!isStandard && currentVal) {
                                      options.push({
                                        value: currentVal,
                                        label: currentVal,
                                      });
                                    }
                                    return options.map((opt) => (
                                      <option key={opt.value} value={opt.value}>
                                        {opt.label}
                                      </option>
                                    ));
                                  })()}
                                </select>
                              </td>

                              {/* Operational Date Input */}
                              <td className="py-1 px-0.5 border-r border-[#1E293B] w-[92px]">
                                <input
                                  type="date"
                                  disabled={isReadonly}
                                  value={report.dateOfOperation}
                                  onChange={(e) =>
                                    handleExcelCellChange(
                                      report.id,
                                      "dateOfOperation",
                                      e.target.value,
                                    )
                                  }
                                  className={`w-full bg-slate-900 border border-slate-800 text-slate-100 px-1 py-0.5 text-[9px] font-mono font-bold rounded outline-none ${isReadonly ? "opacity-60 cursor-not-allowed" : "focus:border-blue-500 cursor-pointer"}`}
                                />
                              </td>

                              {/* Automatic Expiry date extension (+30 Days) */}
                              <td className="py-1 px-0.5 border-r border-[#1E293B] w-[92px]">
                                <input
                                  type="date"
                                  disabled={isReadonly}
                                  value={report.endDate}
                                  onChange={(e) =>
                                    handleExcelCellChange(
                                      report.id,
                                      "endDate",
                                      e.target.value,
                                    )
                                  }
                                  className={`w-full bg-slate-900 border border-slate-800 text-emerald-400 px-1 py-0.5 text-[9px] font-mono font-bold rounded outline-none ${isReadonly ? "opacity-60 cursor-not-allowed" : "focus:border-blue-500 cursor-pointer"}`}
                                />
                              </td>

                              {/* Days Remaining Live Countdown */}
                              <td className="py-1 px-1 border-r border-slate-800 w-[76px] text-center font-mono font-bold">
                                {(() => {
                                  if (!report.endDate)
                                    return (
                                      <span className="text-slate-500">—</span>
                                    );

                                  const today = new Date();
                                  today.setHours(0, 0, 0, 0);
                                  const due = new Date(report.endDate);
                                  due.setHours(0, 0, 0, 0);

                                  const diffTime =
                                    due.getTime() - today.getTime();
                                  const diffDays = Math.ceil(
                                    diffTime / (1000 * 60 * 60 * 24),
                                  );

                                  if (isNaN(diffDays)) {
                                    return (
                                      <span className="text-slate-500">—</span>
                                    );
                                  }

                                  if (diffDays < 0) {
                                    return (
                                      <span
                                        className="text-[8.5px] text-red-400 bg-red-400/10 px-0.5 py-0.5 rounded border border-red-500/20 block truncate max-w-full"
                                        title="Overdue"
                                      >
                                        {language === "bn"
                                          ? `${Math.abs(diffDays)} দিন পার`
                                          : `${Math.abs(diffDays)}d Over`}
                                      </span>
                                    );
                                  } else if (diffDays === 0) {
                                    return (
                                      <span className="text-[8.5px] text-amber-405 bg-amber-500/10 px-0.5 py-0.5 rounded border border-amber-500/25 block truncate max-w-full font-sans">
                                        {language === "bn" ? "আজ শেষ" : "Today"}
                                      </span>
                                    );
                                  } else if (diffDays <= 5) {
                                    return (
                                      <span className="text-[9px] text-rose-300 bg-rose-500/10 px-0.5 py-0.5 rounded border border-rose-500/20 block truncate max-w-full">
                                        {language === "bn"
                                          ? `${diffDays} দিন`
                                          : `${diffDays}d left`}
                                      </span>
                                    );
                                  } else if (diffDays <= 15) {
                                    return (
                                      <span className="text-[9px] text-amber-300 bg-amber-500/10 px-0.5 py-0.5 rounded border border-amber-500/20 block truncate max-w-full">
                                        {language === "bn"
                                          ? `${diffDays} দিন`
                                          : `${diffDays}d left`}
                                      </span>
                                    );
                                  } else {
                                    return (
                                      <span className="text-[9px] text-emerald-400 bg-emerald-500/10 px-0.5 py-0.5 rounded border border-emerald-500/25 block truncate max-w-full">
                                        {language === "bn"
                                          ? `${diffDays} দিন`
                                          : `${diffDays}d left`}
                                      </span>
                                    );
                                  }
                                })()}
                              </td>

                              {/* Billing Status with 3 choices & colors - COMPACTED in width */}
                              <td className="py-1 px-1 border-r border-[#1E293B] w-[82px]">
                                <div className="flex items-center gap-0.5 w-full justify-between">
                                  <select
                                    disabled={isReadonly}
                                    value={pricingOption}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      if (val === "blank") {
                                        handleExcelCellChange(
                                          report.id,
                                          "billingAmount",
                                          "",
                                        );
                                      } else if (val === "no") {
                                        handleExcelCellChange(
                                          report.id,
                                          "billingAmount",
                                          "No",
                                        );
                                      } else {
                                        handleExcelCellChange(
                                          report.id,
                                          "billingAmount",
                                          1200,
                                        );
                                      }
                                    }}
                                    className={`bg-slate-900 border border-slate-800 text-slate-200 rounded px-0.5 py-0.5 text-[8px] font-bold outline-none shrink-0 w-[42px] ${isReadonly ? "opacity-60 cursor-not-allowed" : "cursor-pointer"}`}
                                  >
                                    <option value="blank">
                                      {language === "bn" ? "খালি" : "Blank"}
                                    </option>
                                    <option value="no">
                                      {language === "bn" ? "ফ্রি" : "Free"}
                                    </option>
                                    <option value="paid">
                                      {language === "bn" ? "পেইড" : "Paid"}
                                    </option>
                                  </select>

                                  {pricingOption === "paid" && (
                                    <div
                                      className={`flex items-center bg-slate-950 border border-emerald-500/30 rounded px-0.5 py-0.5 shrink-0 w-[38px] ${isReadonly ? "opacity-60" : ""}`}
                                    >
                                      <input
                                        type="number"
                                        disabled={isReadonly}
                                        value={
                                          isNaN(Number(report.billing?.amount))
                                            ? ""
                                            : report.billing.amount
                                        }
                                        onChange={(e) => {
                                          const entered =
                                            e.target.value === ""
                                              ? ""
                                              : Number(e.target.value);
                                          handleExcelCellChange(
                                            report.id,
                                            "billingAmount",
                                            entered,
                                          );
                                        }}
                                        className={`w-full bg-transparent border-none text-[9.5px] font-mono font-extrabold text-[#10B981] text-right outline-none p-0 ${isReadonly ? "cursor-not-allowed" : ""}`}
                                        placeholder="0"
                                      />
                                    </div>
                                  )}

                                  {pricingOption === "no" && (
                                    <span className="text-[8px] font-black text-amber-550 bg-amber-500/10 px-0.5 py-0.5 rounded border border-amber-500/20 shrink-0 select-none">
                                      {language === "bn" ? "ফ্রি" : "FREE"}
                                    </span>
                                  )}

                                  {pricingOption === "blank" && (
                                    <span className="text-[9px] text-slate-500 italic font-mono px-0.5 shrink-0 select-none">
                                      —
                                    </span>
                                  )}
                                </div>
                              </td>

                              {/* Download Form Button */}
                              <td className="py-1 px-1 border-r border-slate-800 w-[84px] text-center">
                                <button
                                  type="button"
                                  onClick={() => setPreviewReport(report)}
                                  className="mx-auto px-1.5 py-0.5 bg-[#10B981] hover:bg-emerald-400 text-slate-950 font-black rounded transition-all duration-75 flex items-center justify-center gap-1 cursor-pointer text-[9px] active:scale-95 shadow-sm"
                                  title={
                                    language === "bn"
                                      ? "ডاونلوډ করার পূর্বে ফর্মটি চেক করুন"
                                      : "Preview form before downloading"
                                  }
                                >
                                  <Download className="w-2.5 h-2.5 shrink-0" />
                                  <span>
                                    {language === "bn" ? "ডাউনলোড" : "Download"}
                                  </span>
                                </button>
                              </td>

                              {/* Table row actions */}
                              <td className="py-1 px-1 w-[50px] text-center">
                                <div className="flex items-center justify-center gap-1">
                                  <button
                                    onClick={() => setPreviewReport(report)}
                                    className="p-1 text-blue-400 hover:text-blue-350 hover:bg-blue-500/15 bg-slate-900 border border-slate-800/85 rounded transition flex items-center justify-center cursor-pointer"
                                    title={
                                      language === "bn"
                                        ? "বিস্তারিত দেখুন"
                                        : "View Details"
                                    }
                                  >
                                    <Eye className="w-3 h-3" />
                                  </button>
                                  <button
                                    onClick={() =>
                                      handleExcelDeleteRow(report.id)
                                    }
                                    className="p-1 text-red-400 hover:text-red-350 hover:bg-red-500/15 bg-slate-900 border border-slate-800/85 rounded transition flex items-center justify-center cursor-pointer"
                                    title={
                                      language === "bn"
                                        ? "মুছে ফেলুন"
                                        : "Delete"
                                    }
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}
        </div>
      )}

      {/* CUSTOM RECONCILED CONFIRMATION DELETE DIALOG */}
      {deleteId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4 animate-fade-in font-sans">
          <div className="w-full max-w-md bg-slate-900 border border-red-550/30 rounded-3xl overflow-hidden shadow-2xl p-6 space-y-5">
            <div className="flex items-center gap-3 text-red-500">
              <div className="w-10 h-10 rounded-full bg-red-500/10 text-red-500 flex items-center justify-center font-bold text-xl">
                ⚠️
              </div>
              <div>
                <h3 className="text-base font-black text-slate-100">
                  {language === "bn"
                    ? "তথ্য মুছে ফেলা নিশ্চিত করুন"
                    : "Confirm Data Deletion"}
                </h3>
                <p className="text-xs text-slate-400">
                  {language === "bn"
                    ? "আপনি কি এই অপারেশনাল লাইন আইটেমটি মুছে ফেলতে চান?"
                    : "Are you sure you want to delete this operational ledger entry?"}
                </p>
              </div>
            </div>

            <div className="p-4 bg-slate-950 rounded-xl border border-slate-800 text-xs text-slate-300">
              <span className="text-slate-500 block text-[10px] uppercase font-bold font-mono">
                Ledger Row Reference
              </span>
              <span className="text-slate-200 font-bold block mt-0.5 text-ellipsis overflow-hidden whitespace-nowrap">
                {reports.find((r) => r.id === deleteId)?.facilityName ||
                  "Selected Facility"}
              </span>
              <span className="text-slate-500 font-mono text-[10px] block mt-0.5">
                ID: {deleteId}
              </span>
            </div>

            <p className="text-xs text-red-400 leading-relaxed bg-red-500/5 p-3 rounded-lg border border-red-500/10">
              {language === "bn"
                ? "সতর্কতা: এই পদক্ষেপটি অপূরণীয়। ডিলিট করার পর ডাটাবেজ এবং ক্লায়েন্ট হিস্ট্রি থেকে এটি চিরতরে হারিয়ে যাবে।"
                : "Warning: This action cannot be undone. Once deleted, this entry will be permanently removed from database and client histories."}
            </p>

            <div className="flex items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  setIsDeleteSelectionMode(true);
                  if (deleteId) {
                    setSelectedReportIds([deleteId]);
                  }
                  setDeleteId(null);
                }}
                className="px-3.5 py-2 bg-rose-950/40 hover:bg-rose-900/40 text-rose-300 border border-rose-800/30 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5"
                title={
                  language === "bn"
                    ? "একাধিক তথ্য একসাথে ডিলিট করুন"
                    : "Enable selection to delete multiple items"
                }
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>
                  {language === "bn" ? "একাধিক ডিলিট" : "Multi-Delete"}
                </span>
              </button>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteId(null)}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-350 hover:text-white rounded-xl text-xs font-bold transition cursor-pointer"
                >
                  {language === "bn" ? "বাতিল করুন" : "Cancel"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const isEngReport = engineeringReports.find(
                      (eng) => eng.id === deleteId,
                    );
                    if (isEngReport) {
                      const newEng = engineeringReports.filter(
                        (eng) => eng.id !== deleteId,
                      );
                      setEngineeringReports(newEng);
                      localStorage.setItem(
                        "ALW_ENGINEERING_REPORTS",
                        JSON.stringify(newEng),
                      );
                      deleteDocument("engineeringReports", deleteId as string);
                    } else {
                      onUpdateReports(reports.filter((r) => r.id !== deleteId));
                      deleteDocument("serviceReports", deleteId as string);
                    }
                    setSelectedReportIds(
                      selectedReportIds.filter((id) => id !== deleteId),
                    );
                    setDeleteId(null);
                  }}
                  className="px-5 py-2 bg-[#EF4444] hover:bg-red-500 text-white rounded-xl text-xs font-black transition cursor-pointer shadow-lg shadow-red-500/15"
                >
                  {language === "bn"
                    ? "হ্যাঁ, ডিলিট করুন"
                    : "Yes, Delete Entry"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CUSTOM RECONCILED CONFIRMATION BULK DELETE DIALOG */}
      {showBulkDeleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4 animate-fade-in font-sans">
          <div className="w-full max-w-md bg-slate-900 border border-slate-750 rounded-3xl overflow-hidden shadow-2xl p-6 space-y-5">
            <div className="flex items-center gap-3 text-red-550">
              <div className="w-10 h-10 rounded-full bg-red-500/10 text-red-500 flex items-center justify-center font-bold text-xl">
                ⚠️
              </div>
              <div>
                <h3 className="text-base font-black text-slate-100">
                  {language === "bn"
                    ? "একসঙ্গে একাধিক তথ্য ডিলিট নিশ্চিতকরণ"
                    : "Confirm Bulk Deletion"}
                </h3>
                <p className="text-xs text-slate-400">
                  {language === "bn"
                    ? `আপনি কি নিশ্চিত যে নির্বাচিত ${selectedReportIds.length}টি অপারেশনাল রেকর্ড ডিলিট করতে চান?`
                    : `Are you sure you want to delete the ${selectedReportIds.length} selected operational ledger entries?`}
                </p>
              </div>
            </div>

            <div className="max-h-32 overflow-y-auto bg-slate-950 rounded-xl border border-slate-850 p-3 divide-y divide-slate-800 text-xs text-slate-300">
              {activeExcelReports
                .filter((r) => selectedReportIds.includes(r.id))
                .map((r, idx) => (
                  <div
                    key={`${r.id}-${idx}`}
                    className="py-1.5 flex justify-between items-center text-slate-350 font-sans"
                  >
                    <span className="font-bold truncate max-w-[220px] text-emerald-400">
                      {r.facilityName ||
                        (language === "bn" ? "[নামহীন]" : "[Unnamed]")}
                    </span>
                    <span className="font-mono text-[9px] text-slate-500 uppercase shrink-0">
                      {r.emirate} ({r.id})
                    </span>
                  </div>
                ))}
            </div>

            <p className="text-xs text-rose-450 leading-relaxed bg-red-500/5 p-3 rounded-lg border border-red-500/10">
              {language === "bn"
                ? "সতর্কতা: এই পদক্ষেপটি অপূরণীয়। ডিলিট করার পর ডাটাবেজ এবং ক্লায়েন্ট হিস্ট্রি থেকে এই নির্বাচিত ডাটাগুলো চিরতরে হারিয়ে যাবে।"
                : "Warning: This action cannot be undone. Once deleted, these selected entries will be permanently removed from database and client histories."}
            </p>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowBulkDeleteConfirm(false)}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-350 hover:text-white rounded-xl text-xs font-bold transition cursor-pointer"
              >
                {language === "bn" ? "বাতিল করুন" : "Cancel"}
              </button>
              <button
                type="button"
                onClick={() => {
                  const newEng = engineeringReports.filter(
                    (eng) => !selectedReportIds.includes(eng.id),
                  );
                  if (newEng.length !== engineeringReports.length) {
                    setEngineeringReports(newEng);
                    localStorage.setItem(
                      "ALW_ENGINEERING_REPORTS",
                      JSON.stringify(newEng),
                    );
                    selectedReportIds.forEach((id) => {
                      if (engineeringReports.find((e) => e.id === id))
                        deleteDocument("engineeringReports", id);
                    });
                  }

                  const newReports = reports.filter(
                    (r) => !selectedReportIds.includes(r.id),
                  );
                  if (newReports.length !== reports.length) {
                    onUpdateReports(newReports);
                    selectedReportIds.forEach((id) => {
                      if (reports.find((e) => e.id === id))
                        deleteDocument("serviceReports", id);
                    });
                  }

                  setSelectedReportIds([]);
                  setShowBulkDeleteConfirm(false);
                  setIsDeleteSelectionMode(false);
                }}
                className="px-5 py-2 bg-red-650 hover:bg-red-500 text-white rounded-xl text-xs font-black transition cursor-pointer shadow-lg shadow-red-500/15"
              >
                {language === "bn"
                  ? "হ্যাঁ, ডিলিট করুন"
                  : "Yes, Delete Selected"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* REPORT VALIDATION PREVIEW BEFORE DOWNLOAD (Dashboard Style) */}
      {previewReport && (
        <StackedPdfViewerModal
          title={getReportPdfFilename(previewReport)}
          reports={[previewReport]}
          language={language}
          onClose={() => setPreviewReport(null)}
        />
      )}

      {/* CONTINUOUS STACKED PDF SCROLL VIEWER MODAL (60fps Dashboard Style) */}
      {stackedPreview && (
        <StackedPdfViewerModal
          title={stackedPreview.title}
          reports={stackedPreview.reports}
          language={language}
          onClose={() => setStackedPreview(null)}
        />
      )}

      {/* SCREEN-CENTERED CLINIC/HOSPITAL SELECTION MODAL */}
      {activeModalReportId &&
        (() => {
          const activeModalReport = reports.find(
            (r) => r.id === activeModalReportId,
          );
          if (!activeModalReport) return null;

          const currentEmirate = activeModalReport.emirate || "Ajman";
          const currentSelectedValue = activeModalReport.facilityName || "";
          const allSuggestions = getFacilitiesForEmirate(currentEmirate);

          // Filter suggestions based on what's typed in the search box
          const filtered = allSuggestions.filter((facility) =>
            facility.toLowerCase().includes(facilitySearchQuery.toLowerCase()),
          );

          const handleAddAndSelect = (customName: string) => {
            const trimmed = customName.trim();
            if (!trimmed) return;

            // Save option to custom storage list for this Emirate
            saveCustomFacility(currentEmirate, trimmed);

            // Set values on current spreadsheet item
            handleExcelCellChange(
              activeModalReport.id,
              "facilityName",
              trimmed,
            );

            // Clean up states
            setFacilitySearchQuery("");
            setActiveModalReportId(null);
          };

          return (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 animate-fade-in font-sans">
              <div className="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[80vh] animate-scale-up">
                {/* Modal Header */}
                <div className="p-3 px-4 border-b border-slate-800 bg-[#0F172A] flex justify-between items-center shrink-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm">🏥</span>
                    <div>
                      <h3 className="text-xs font-black text-slate-100 uppercase tracking-wide">
                        {language === "bn"
                          ? "ক্লিনিক ও হসপিটাল ম্যানেজার"
                          : "Clinic & Hospital Manager"}
                      </h3>
                      <p className="text-[9px] text-slate-400 font-bold font-mono">
                        {language === "bn"
                          ? `স্থান: ${currentEmirate}`
                          : `Emirate: ${currentEmirate}`}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setActiveModalReportId(null);
                      setFacilitySearchQuery("");
                    }}
                    className="p-1 px-2 rounded bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white font-bold transition-all text-[10px] cursor-pointer"
                  >
                    ✕
                  </button>
                </div>

                {/* Modal Core Content */}
                <div className="p-4 space-y-3.5 overflow-y-auto flex-1 select-text">
                  {/* Search & Dynamic Registration Input section */}
                  <div className="space-y-1.5">
                    <label className="text-[9px] uppercase tracking-wider font-extrabold text-[#10B981] block">
                      {language === "bn"
                        ? "ক্লিনিক খুঁজুন অথবা নতুন তৈরি করুন"
                        : "Search or Create"}
                    </label>

                    <div className="flex gap-1.5">
                      <div className="relative flex-1">
                        <input
                          type="text"
                          value={facilitySearchQuery}
                          onChange={(e) =>
                            setFacilitySearchQuery(e.target.value)
                          }
                          placeholder={
                            language === "bn"
                              ? "নাম..."
                              : "Clinic/hospital name..."
                          }
                          className="w-full bg-slate-950 text-slate-150 border border-slate-700/80 rounded-lg py-1.5 px-2.5 pr-7 text-[10.5px] font-bold font-sans outline-none focus:border-[#10B981] transition"
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              handleAddAndSelect(facilitySearchQuery);
                            }
                          }}
                          autoFocus
                        />
                        {facilitySearchQuery && (
                          <button
                            type="button"
                            onClick={() => setFacilitySearchQuery("")}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 text-[10px] cursor-pointer"
                          >
                            ✕
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={!facilitySearchQuery.trim()}
                        onClick={() => handleAddAndSelect(facilitySearchQuery)}
                        className="bg-[#10B981] disabled:bg-slate-800 disabled:text-slate-600 hover:bg-emerald-400 text-slate-950 font-black px-2.5 rounded-lg text-[10.5px] transition flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed transform active:scale-95 duration-75 shrink-0"
                        title={
                          language === "bn"
                            ? "নতুন নাম যোগ করুন"
                            : "Add as selected"
                        }
                      >
                        <span className="text-xs">➕</span>
                        <span>{language === "bn" ? "যোগ" : "Add"}</span>
                      </button>
                    </div>
                  </div>

                  {/* Suggestions List container */}
                  <div className="space-y-1.5 border-t border-slate-800/80 pt-2.5">
                    <div className="flex justify-between items-center text-[9.5px]">
                      <span className="uppercase tracking-wider font-extrabold text-slate-400">
                        {language === "bn"
                          ? `নিবন্ধিত ক্লিনিক সমূহ`
                          : `Registered`}
                        : {filtered.length}
                      </span>
                      {facilitySearchQuery && (
                        <button
                          onClick={() => setFacilitySearchQuery("")}
                          className="text-[#10B981] font-bold hover:underline cursor-pointer"
                        >
                          {language === "bn" ? "সবগুলো" : "Reset"}
                        </button>
                      )}
                    </div>

                    <div className="max-h-40 overflow-y-auto bg-slate-950 rounded-xl border border-slate-800/60 p-1.5">
                      {filtered.length === 0 ? (
                        <div className="p-4 text-center space-y-1">
                          <span className="text-lg block">🏥</span>
                          <p className="text-[10px] text-slate-500 font-bold italic">
                            {language === "bn"
                              ? "কোন তথ্য পাওয়া যায়নি"
                              : "No clinics found"}
                          </p>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 gap-0.5">
                          {filtered.map((facility) => {
                            const isSelected =
                              currentSelectedValue.toLowerCase().trim() ===
                              facility.toLowerCase().trim();
                            return (
                              <button
                                key={facility}
                                type="button"
                                onClick={() => {
                                  handleExcelCellChange(
                                    activeModalReport.id,
                                    "facilityName",
                                    facility,
                                  );
                                  setActiveModalReportId(null);
                                  setFacilitySearchQuery("");
                                }}
                                className={`w-full text-left py-1.5 px-2.5 rounded-md text-[10px] font-bold transition flex items-center justify-between gap-1.5 cursor-pointer ${
                                  isSelected
                                    ? "bg-[#10B981]/15 text-[#10B981] border border-[#10B981]/20"
                                    : "text-slate-200 hover:bg-slate-900 override-border"
                                }`}
                              >
                                <span className="truncate">{facility}</span>
                                {isSelected && (
                                  <span className="text-[8px] font-extrabold text-[#10B981] shrink-0 font-mono">
                                    ✓
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Modal Footer */}
                <div className="p-2.5 bg-slate-950 border-t border-slate-850 flex justify-end shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveModalReportId(null);
                      setFacilitySearchQuery("");
                    }}
                    className="px-3.5 py-1.5 bg-slate-800 hover:bg-slate-750 text-slate-300 hover:text-white rounded-lg text-[10px] font-bold transition cursor-pointer"
                  >
                    {language === "bn" ? "বন্ধ করুন" : "Close"}
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
    </div>
  );
}
