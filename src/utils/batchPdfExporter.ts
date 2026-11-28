import { jsPDF } from "jspdf";
import { ReportItem } from "../types";
import { getReportPdfFilename } from "../components/ClientDirectory";

export type BatchExportMode = "download" | "folder";

export interface BatchExportProgress {
  current: number;
  total: number;
  filename: string;
  mode: BatchExportMode;
}

export interface BatchExportResult {
  completed: number;
  total: number;
  cancelled: boolean;
  cancelledPicker?: boolean;
  savedToFolder: boolean;
  fellBackToDownload?: boolean;
}

export interface PreparedBatchItem {
  report: ReportItem;
  filename: string;
}

const sanitizeFilename = (name: string): string => {
  const cleaned = name
    .replace(/[\/\\:*?"<>|\x00-\x1F]/g, "_")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || "Report";
};

const extractSerialTag = (report: ReportItem): string => {
  const ticket = String(report.ticketNo || "").trim();
  if (ticket) {
    return sanitizeFilename(ticket);
  }
  const idStr = String(report.id || "").trim();
  const repMatch = idStr.match(/^REP-(\d+)/i);
  if (repMatch?.[1]) {
    return repMatch[1];
  }
  const engMatch = idStr.match(/ENG-[^-]+-(\d+)/i);
  if (engMatch?.[1]) {
    return engMatch[1];
  }
  const digits = idStr.replace(/\D/g, "");
  if (digits) {
    return digits.slice(-6);
  }
  return sanitizeFilename(idStr.slice(0, 8)) || "1";
};

const extractDisplaySerial = (report: ReportItem): string => {
  const idStr = String(report.id || "").trim();
  const splitSerial = idStr.split("-")[1];
  if (splitSerial && /^\d+$/.test(splitSerial)) {
    return splitSerial;
  }
  if (report.ticketNo && String(report.ticketNo).trim()) {
    return String(report.ticketNo).trim();
  }
  return extractSerialTag(report);
};

const extractSortSerial = (report: ReportItem): number => {
  const raw = String(report.ticketNo || report.id || "");
  const repMatch = raw.match(/^REP-(\d+)/i);
  if (repMatch?.[1]) {
    return parseInt(repMatch[1], 10);
  }
  const digits = raw.replace(/\D/g, "");
  if (digits) {
    return parseInt(digits.slice(0, 10), 10);
  }
  return 0;
};

/**
 * Deduplicates selected reports by unique report ID, sorts consistently by
 * date and serial number, and generates collision-free .pdf filenames named
 * after each report's clinic/facility name.
 */
export const prepareUniqueReportsForBatch = (
  selectedReports: ReportItem[],
): PreparedBatchItem[] => {
  const uniqueMap = new Map<string, ReportItem>();
  for (const report of selectedReports) {
    if (!report || !report.id) continue;
    if (!uniqueMap.has(report.id)) {
      uniqueMap.set(report.id, report);
    }
  }

  const sorted = Array.from(uniqueMap.values()).sort((a, b) => {
    const dateA = String(a.dateOfOperation || (a as any).date || "");
    const dateB = String(b.dateOfOperation || (b as any).date || "");
    if (dateA !== dateB) {
      return dateA.localeCompare(dateB);
    }

    const serialA = extractSortSerial(a);
    const serialB = extractSortSerial(b);
    if (serialA !== serialB) {
      return serialA - serialB;
    }

    const ticketA = String(a.ticketNo || a.id || "");
    const ticketB = String(b.ticketNo || b.id || "");
    if (ticketA !== ticketB) {
      return ticketA.localeCompare(ticketB);
    }

    return String(a.id).localeCompare(String(b.id));
  });

  const baseCounts = new Map<string, number>();
  const baseNames = sorted.map((report) => {
    const base = sanitizeFilename(getReportPdfFilename(report));
    const key = base.toLowerCase();
    baseCounts.set(key, (baseCounts.get(key) || 0) + 1);
    return base;
  });

  const usedFilenames = new Set<string>();

  return sorted.map((report, index) => {
    const base = baseNames[index];
    const isDuplicateFacility = (baseCounts.get(base.toLowerCase()) || 0) > 1;
    const serialTag = extractSerialTag(report);

    let candidate = isDuplicateFacility ? `${base} (${serialTag})` : base;
    if (usedFilenames.has(candidate.toLowerCase())) {
      let counter = 2;
      while (usedFilenames.has(`${candidate} (${counter})`.toLowerCase())) {
        counter++;
      }
      candidate = `${candidate} (${counter})`;
    }

    usedFilenames.add(candidate.toLowerCase());
    return {
      report,
      filename: `${candidate}.pdf`,
    };
  });
};

interface LoadedImageAsset {
  dataUrl: string;
  width: number;
  height: number;
}

const blobToDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Failed to read image blob"));
    reader.readAsDataURL(blob);
  });

const loadImageAsset = async (src?: string): Promise<LoadedImageAsset | null> => {
  if (!src || typeof src !== "string") return null;
  const trimmed = src.trim();
  if (!trimmed) return null;

  let effectiveSrc = trimmed;
  if (!trimmed.startsWith("data:") && !trimmed.startsWith("blob:")) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      const resp = await fetch(trimmed, {
        mode: "cors",
        credentials: "omit",
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (resp.ok) {
        const blob = await resp.blob();
        const dataUrl = await blobToDataUrl(blob);
        if (dataUrl) effectiveSrc = dataUrl;
      }
    } catch {
      // Try loading via Image crossOrigin fallback below
    }
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    let done = false;
    const finish = (val: LoadedImageAsset | null) => {
      if (done) return;
      done = true;
      resolve(val);
    };
    const timeout = setTimeout(() => finish(null), 3000);
    img.onload = () => {
      clearTimeout(timeout);
      try {
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, img.naturalWidth || img.width || 200);
        canvas.height = Math.max(1, img.naturalHeight || img.height || 100);
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          finish(null);
          return;
        }
        ctx.drawImage(img, 0, 0);
        const pngData = canvas.toDataURL("image/png");
        finish({
          dataUrl: pngData,
          width: canvas.width,
          height: canvas.height,
        });
      } catch {
        finish(null);
      }
    };
    img.onerror = () => {
      clearTimeout(timeout);
      finish(null);
    };
    img.src = effectiveSrc;
  });
};

const needsUnicodeRaster = (text: string): boolean => {
  // Standard PDF Helvetica handles ASCII + Latin-1 + smart dashes/quotes after normalization
  const normalized = normalizePdfText(text);
  return /[^\x20-\xFF]/.test(normalized);
};

const normalizePdfText = (text: string): string =>
  String(text || "")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u00A0/g, " ");

const renderTextLineImage = (
  text: string,
  fontSizePt: number,
  color: string,
  bold = true,
  fontFamily = "Arial, Helvetica, sans-serif",
): { dataUrl: string; widthMm: number; heightMm: number } => {
  const scale = 4;
  const pxPerPt = 1.3333;
  const fontPx = fontSizePt * pxPerPt * scale;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  const fontSpec = `${bold ? "bold " : ""}${fontPx}px ${fontFamily}`;
  ctx.font = fontSpec;
  const metrics = ctx.measureText(text);
  const textW = Math.ceil(metrics.width) + 8 * scale;
  const textH = Math.ceil(fontPx * 1.45);
  canvas.width = Math.max(16, textW);
  canvas.height = Math.max(16, textH);

  const ctx2 = canvas.getContext("2d")!;
  ctx2.font = fontSpec;
  ctx2.fillStyle = color;
  ctx2.textBaseline = "middle";
  ctx2.fillText(text, 4 * scale, canvas.height / 2);

  const mmPerPx = 25.4 / (96 * scale);
  return {
    dataUrl: canvas.toDataURL("image/png"),
    widthMm: canvas.width * mmPerPx,
    heightMm: canvas.height * mmPerPx,
  };
};

const drawVectorStar = (
  pdf: jsPDF,
  cx: number,
  cy: number,
  outerR: number,
  fillRgb: [number, number, number],
  strokeRgb?: [number, number, number],
  strokeWidth = 0,
): void => {
  const innerR = outerR * 0.39;
  const pts: [number, number][] = [];
  for (let i = 0; i < 10; i++) {
    const angle = (-90 + i * 36) * (Math.PI / 180);
    const r = i % 2 === 0 ? outerR : innerR;
    pts.push([cx + r * Math.cos(angle), cy + r * Math.sin(angle)]);
  }
  const deltas: [number, number][] = [];
  for (let i = 1; i < pts.length; i++) {
    deltas.push([pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]]);
  }
  pdf.setFillColor(fillRgb[0], fillRgb[1], fillRgb[2]);
  if (strokeRgb && strokeWidth > 0) {
    pdf.setDrawColor(strokeRgb[0], strokeRgb[1], strokeRgb[2]);
    pdf.setLineWidth(strokeWidth);
    pdf.lines(deltas, pts[0][0], pts[0][1], [1, 1], "FD", true);
  } else {
    pdf.lines(deltas, pts[0][0], pts[0][1], [1, 1], "F", true);
  }
};

const drawCheckmarkVector = (
  pdf: jsPDF,
  x: number,
  y: number,
  size: number,
  rgb: [number, number, number],
): void => {
  pdf.setDrawColor(rgb[0], rgb[1], rgb[2]);
  pdf.setLineWidth(0.42);
  pdf.line(x + size * 0.22, y + size * 0.54, x + size * 0.43, y + size * 0.76);
  pdf.line(x + size * 0.43, y + size * 0.76, x + size * 0.80, y + size * 0.26);
};

const drawCheckbox = (
  pdf: jsPDF,
  x: number,
  y: number,
  size: number,
  checked: boolean,
  fillRgb: [number, number, number] = [236, 253, 245],
  checkRgb: [number, number, number] = [6, 95, 70],
): void => {
  if (checked) {
    pdf.setFillColor(fillRgb[0], fillRgb[1], fillRgb[2]);
    pdf.setDrawColor(30, 41, 59);
    pdf.setLineWidth(0.28);
    pdf.roundedRect(x, y, size, size, 0.55, 0.55, "FD");
    drawCheckmarkVector(pdf, x, y, size, checkRgb);
  } else {
    pdf.setFillColor(255, 255, 255);
    pdf.setDrawColor(180, 192, 208);
    pdf.setLineWidth(0.25);
    pdf.roundedRect(x, y, size, size, 0.55, 0.55, "FD");
  }
};

const drawDashedHorizontalLine = (
  pdf: jsPDF,
  x1: number,
  x2: number,
  y: number,
  rgb: [number, number, number] = [203, 213, 225],
): void => {
  pdf.setDrawColor(rgb[0], rgb[1], rgb[2]);
  pdf.setLineWidth(0.22);
  const dash = 1.2;
  const gap = 0.9;
  let cx = x1;
  while (cx < x2) {
    const nextX = Math.min(x2, cx + dash);
    pdf.line(cx, y, nextX, y);
    cx += dash + gap;
  }
};

const drawDashedRoundedRect = (
  pdf: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  rgb: [number, number, number] = [180, 192, 208],
): void => {
  pdf.setFillColor(255, 255, 255);
  pdf.roundedRect(x, y, w, h, r, r, "F");
  pdf.setDrawColor(rgb[0], rgb[1], rgb[2]);
  pdf.setLineWidth(0.24);
  if (typeof (pdf as any).setLineDashPattern === "function") {
    (pdf as any).setLineDashPattern([1.2, 0.9], 0);
    pdf.roundedRect(x, y, w, h, r, r, "S");
    (pdf as any).setLineDashPattern([], 0);
  } else {
    pdf.roundedRect(x, y, w, h, r, r, "S");
  }
};

const drawTextSmart = (
  pdf: jsPDF,
  rawText: string,
  x: number,
  y: number,
  options: {
    fontSize: number;
    color?: [number, number, number];
    bold?: boolean;
    font?: "helvetica" | "courier" | "times";
    align?: "left" | "center" | "right";
    baseline?: "top" | "middle" | "alphabetic" | "bottom";
  },
): void => {
  const text = String(rawText ?? "");
  const rgb = options.color || [15, 23, 42];

  if (needsUnicodeRaster(text)) {
    const img = renderTextLineImage(
      text,
      options.fontSize,
      `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`,
      !!options.bold,
    );
    let drawX = x;
    if (options.align === "center") drawX = x - img.widthMm / 2;
    else if (options.align === "right") drawX = x - img.widthMm;

    let drawY = y;
    if (options.baseline === "middle") drawY = y - img.heightMm / 2;
    else if (options.baseline === "bottom") drawY = y - img.heightMm;
    else if (options.baseline === "alphabetic" || !options.baseline) {
      drawY = y - img.heightMm * 0.72;
    }

    pdf.addImage(img.dataUrl, "PNG", drawX, drawY, img.widthMm, img.heightMm);
    return;
  }

  pdf.setFont(options.font || "helvetica", options.bold ? "bold" : "normal");
  pdf.setFontSize(options.fontSize);
  pdf.setTextColor(rgb[0], rgb[1], rgb[2]);
  pdf.text(normalizePdfText(text), x, y, {
    align: options.align || "left",
    baseline: options.baseline || "alphabetic",
  });
};

const renderWrappedUnicodeLines = (
  text: string,
  maxWidthMm: number,
  fontSizePt: number,
  bold = false,
): string[] => {
  const scale = 4;
  const pxPerPt = 1.3333;
  const fontPx = fontSizePt * pxPerPt * scale;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  ctx.font = `${bold ? "bold " : ""}${fontPx}px Arial, Helvetica, sans-serif`;
  const maxWidthPx = maxWidthMm / (25.4 / (96 * scale));

  const words = String(text || "").split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidthPx || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [""];
};

const drawServiceReportFrame = (pdf: jsPDF): void => {
  // Outer cream card matching Browser Print (#FFFDF3, 2px solid #0f172a, rounded 12px)
  pdf.setFillColor(255, 253, 243);
  pdf.setDrawColor(15, 23, 42);
  pdf.setLineWidth(0.52);
  pdf.roundedRect(3.5, 3.5, 203, 290, 3.2, 3.2, "FD");

  // Subtle centered red star watermark blended onto #FFFDF3 (5% #ED1C24 over #FFFDF3)
  drawVectorStar(pdf, 105, 148.5, 62, [254, 241, 232]);
};

const resolveFacilityName = (report: any): string => {
  const fName = report?.facilityName ?? report?.clientName;
  if (!fName) return "MEDICAL FACILITY";
  if (typeof fName === "object") {
    return String(fName.name || fName.facilityName || fName.label || "MEDICAL FACILITY");
  }
  return String(fName);
};

/**
 * Generates an exact, crisp vector A4 Portrait PDF matching Browser Print
 * (#printable-service-report / CompletedRegistry print layout) with zero raster blur.
 */
const renderServiceReportVectorPdf = async (
  report: ReportItem,
  language: string,
): Promise<Blob> => {
  const pdf = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
    compress: true,
  });

  const [clientSigAsset, techSigAsset] = await Promise.all([
    loadImageAsset(report.signatures?.client),
    loadImageAsset(report.signatures?.technician || report.signatures?.supervisor),
  ]);

  const marginLeft = 7.5;
  const contentW = 195;
  const pageBottomLimit = 289.5;
  const startYOnNewPage = 7.5;

  drawServiceReportFrame(pdf);
  let y = startYOnNewPage;

  const ensureSpace = (neededH: number) => {
    if (y + neededH > pageBottomLimit) {
      pdf.addPage("a4", "portrait");
      drawServiceReportFrame(pdf);
      y = startYOnNewPage;
    }
  };

  // ==================== 1. HEADER BLOCK ====================
  const headerH = 26.5;
  pdf.setFillColor(255, 255, 255);
  pdf.setDrawColor(71, 85, 105);
  pdf.setLineWidth(0.32);
  pdf.rect(marginLeft, y, contentW, headerH, "FD");

  // Left metadata column
  const metaLabelX = marginLeft + 2.5;
  const metaBoxX = marginLeft + 15.5;
  const slNo = extractDisplaySerial(report);

  drawTextSmart(pdf, "SL. No", metaLabelX, y + 4.3, {
    fontSize: 7.5,
    bold: true,
    font: "courier",
    color: [100, 116, 139],
    baseline: "middle",
  });
  pdf.setFillColor(254, 252, 232);
  pdf.setDrawColor(252, 165, 165);
  pdf.setLineWidth(0.3);
  pdf.roundedRect(metaBoxX, y + 1.9, 17, 4.6, 0.9, 0.9, "FD");
  drawTextSmart(pdf, slNo, metaBoxX + 8.5, y + 4.3, {
    fontSize: 8,
    bold: true,
    font: "courier",
    color: [220, 38, 38],
    align: "center",
    baseline: "middle",
  });

  drawTextSmart(pdf, "Date:", metaLabelX, y + 10.1, {
    fontSize: 7.5,
    bold: false,
    color: [100, 116, 139],
    baseline: "middle",
  });
  pdf.setFillColor(255, 255, 255);
  pdf.setDrawColor(203, 213, 225);
  pdf.setLineWidth(0.25);
  pdf.roundedRect(metaBoxX, y + 7.7, 27, 4.5, 0.9, 0.9, "FD");
  drawTextSmart(pdf, report.dateOfOperation || "", metaBoxX + 13.5, y + 10.0, {
    fontSize: 7.8,
    bold: true,
    font: "courier",
    color: [15, 23, 42],
    align: "center",
    baseline: "middle",
  });

  drawTextSmart(pdf, "Contract:", metaLabelX, y + 15.7, {
    fontSize: 7.5,
    bold: false,
    color: [100, 116, 139],
    baseline: "middle",
  });
  pdf.setFillColor(255, 255, 255);
  pdf.setDrawColor(203, 213, 225);
  pdf.roundedRect(metaBoxX, y + 13.3, 27, 4.5, 0.9, 0.9, "FD");
  drawTextSmart(
    pdf,
    report.contractNo || "CON-PRE-2026",
    metaBoxX + 13.5,
    y + 15.6,
    {
      fontSize: 7.5,
      bold: true,
      color: [15, 23, 42],
      align: "center",
      baseline: "middle",
    },
  );

  // Center Brand Block (Star + Arabic + AL WAFA STAR Pest Control Services + Division Pill)
  const brandCenterX = marginLeft + contentW / 2 + 6;
  drawVectorStar(pdf, brandCenterX - 31, y + 9.2, 4.2, [237, 28, 36]);

  const arabicImg = renderTextLineImage("نجمة الوفاء", 10.5, "#020617", true);
  pdf.addImage(
    arabicImg.dataUrl,
    "PNG",
    brandCenterX - 24,
    y + 1.4,
    arabicImg.widthMm,
    arabicImg.heightMm,
  );

  drawTextSmart(pdf, "AL WAFA STAR", brandCenterX - 23.5, y + 9.4, {
    fontSize: 9.5,
    bold: true,
    font: "courier",
    color: [237, 28, 36],
    baseline: "middle",
  });
  drawTextSmart(pdf, "Pest Control Services", brandCenterX + 3.5, y + 9.4, {
    fontSize: 8.3,
    bold: true,
    color: [237, 28, 36],
    baseline: "middle",
  });

  // Black/Gold Pill
  const pillW = 40;
  const pillH = 4.3;
  const pillX = brandCenterX - 23.5 + 8;
  const pillY = y + 12.6;
  pdf.setFillColor(15, 23, 42);
  pdf.setDrawColor(51, 65, 85);
  pdf.setLineWidth(0.25);
  pdf.roundedRect(pillX, pillY, pillW, pillH, 2.1, 2.1, "FD");
  drawTextSmart(pdf, "PEST CONTROL DIVISION", pillX + pillW / 2, pillY + pillH / 2 + 0.15, {
    fontSize: 6.4,
    bold: true,
    font: "courier",
    color: [250, 204, 21],
    align: "center",
    baseline: "middle",
  });

  // TREATMENT REPORT Dark Banner
  const bannerY = y + 20;
  pdf.setFillColor(15, 23, 42);
  pdf.rect(marginLeft + 2, bannerY, contentW - 4, 5.2, "F");
  drawTextSmart(pdf, "TREATMENT REPORT", marginLeft + contentW / 2, bannerY + 2.7, {
    fontSize: 9.2,
    bold: true,
    font: "times",
    color: [255, 255, 255],
    align: "center",
    baseline: "middle",
  });

  y += headerH + 2.2;

  // ==================== 2. CLIENT & DETAILS SECTION ====================
  const facilityNameStr = resolveFacilityName(report).toUpperCase();
  const addressStr = String(report.address || report.emirate || "DUBAI").toUpperCase();
  const mobileStr = String(report.mobile || "+971 50 0000000");
  const emailStr = String(report.email || "pestcontrol@alwafagroupuae.com");
  const startTimeStr = String(report.startTime || "N/A").toUpperCase();
  const endTimeStr = String(report.endTime || "N/A").toUpperCase();

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(8);
  const clientLines = pdf.splitTextToSize(normalizePdfText(facilityNameStr), 58);
  const addrLines = pdf.splitTextToSize(normalizePdfText(addressStr), 64);
  const row1Lines = Math.max(clientLines.length, addrLines.length);
  const clientBoxH = 14.5 + (row1Lines - 1) * 3.5;

  const halfW = contentW / 2;
  pdf.setFillColor(255, 255, 255);
  pdf.setDrawColor(71, 85, 105);
  pdf.setLineWidth(0.32);
  pdf.rect(marginLeft, y, contentW, clientBoxH, "FD");
  pdf.line(marginLeft + halfW, y, marginLeft + halfW, y + clientBoxH);

  // Row 1
  const row1Y = y + 4.0;
  drawTextSmart(pdf, "CLIENT NAME:", marginLeft + 2.5, row1Y, {
    fontSize: 7.5,
    bold: true,
    color: [100, 116, 139],
  });
  if (needsUnicodeRaster(facilityNameStr)) {
    drawTextSmart(pdf, facilityNameStr, marginLeft + 30.5, row1Y, {
      fontSize: 8,
      bold: true,
      color: [15, 23, 42],
    });
  } else {
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(8);
    pdf.setTextColor(15, 23, 42);
    pdf.text(clientLines, marginLeft + 30.5, row1Y);
  }

  drawTextSmart(pdf, "ADDRESS:", marginLeft + halfW + 2.5, row1Y, {
    fontSize: 7.5,
    bold: true,
    color: [100, 116, 139],
  });
  if (needsUnicodeRaster(addressStr)) {
    drawTextSmart(pdf, addressStr, marginLeft + halfW + 24.5, row1Y, {
      fontSize: 8,
      bold: true,
      color: [15, 23, 42],
    });
  } else {
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(8);
    pdf.setTextColor(15, 23, 42);
    pdf.text(addrLines, marginLeft + halfW + 24.5, row1Y);
  }

  // Row 2
  const row2Y = row1Y + 4.3 + (row1Lines - 1) * 3.5;
  drawTextSmart(pdf, "CONTACT NO. (OPT):", marginLeft + 2.5, row2Y, {
    fontSize: 7.3,
    bold: true,
    color: [100, 116, 139],
  });
  drawTextSmart(pdf, mobileStr, marginLeft + 30.5, row2Y, {
    fontSize: 7.8,
    bold: true,
    color: [30, 41, 59],
  });
  drawTextSmart(pdf, "EMAIL (OPT):", marginLeft + halfW + 2.5, row2Y, {
    fontSize: 7.3,
    bold: true,
    color: [100, 116, 139],
  });
  drawTextSmart(pdf, emailStr, marginLeft + halfW + 24.5, row2Y, {
    fontSize: 7.8,
    bold: true,
    color: [30, 41, 59],
  });

  // Row 3
  const row3Y = row2Y + 4.3;
  drawTextSmart(pdf, "TIME START:", marginLeft + 2.5, row3Y, {
    fontSize: 7.3,
    bold: true,
    color: [100, 116, 139],
  });
  drawTextSmart(pdf, startTimeStr, marginLeft + 30.5, row3Y, {
    fontSize: 7.8,
    bold: true,
    color: [30, 41, 59],
  });
  drawTextSmart(pdf, "TIME END:", marginLeft + halfW + 2.5, row3Y, {
    fontSize: 7.3,
    bold: true,
    color: [100, 116, 139],
  });
  drawTextSmart(pdf, endTimeStr, marginLeft + halfW + 24.5, row3Y, {
    fontSize: 7.8,
    bold: true,
    color: [15, 23, 42],
  });

  y += clientBoxH + 2.2;

  // ==================== 3. SERVICE CHECKLISTS & TREATMENT SCOPE ====================
  const checklistH = 20.5;
  pdf.setFillColor(255, 255, 255);
  pdf.setDrawColor(71, 85, 105);
  pdf.setLineWidth(0.32);
  pdf.rect(marginLeft, y, contentW, checklistH, "FD");
  pdf.line(marginLeft + halfW, y, marginLeft + halfW, y + checklistH);

  drawTextSmart(pdf, "SERVICE CHECKLISTS:", marginLeft + 2.5, y + 4.2, {
    fontSize: 7.8,
    bold: true,
    color: [15, 23, 42],
  });
  drawDashedHorizontalLine(pdf, marginLeft + 2.5, marginLeft + halfW - 2.5, y + 5.6);

  const serviceCategories = [
    "Basic",
    "Follow Up",
    "Call Back",
    "One Time",
    "Replenishing",
    "Free",
    "Sample",
  ];
  const colW4 = (halfW - 5) / 4;
  serviceCategories.forEach((item, idx) => {
    const col = idx % 4;
    const row = Math.floor(idx / 4);
    const cx = marginLeft + 2.5 + col * colW4;
    const cy = y + 7.6 + row * 5.6;
    const isChecked =
      report.categories?.some(
        (c: any) => typeof c === "string" && c.toLowerCase() === item.toLowerCase(),
      ) ||
      report.methods?.some(
        (m: any) => typeof m === "string" && m.toLowerCase() === item.toLowerCase(),
      );
    drawCheckbox(pdf, cx, cy, 3.3, !!isChecked, [236, 253, 245], [6, 95, 70]);
    drawTextSmart(pdf, item, cx + 4.3, cy + 1.85, {
      fontSize: 7.4,
      bold: true,
      color: [30, 41, 59],
      baseline: "middle",
    });
  });

  drawTextSmart(pdf, "TREATMENT SCOPE (ABBR):", marginLeft + halfW + 2.5, y + 4.2, {
    fontSize: 7.8,
    bold: true,
    color: [15, 23, 42],
  });
  drawDashedHorizontalLine(
    pdf,
    marginLeft + halfW + 2.5,
    marginLeft + contentW - 2.5,
    y + 5.6,
  );

  const treatmentScopes = ["GPC", "FICP", "RCP", "TCP", "BCP", "SCP"];
  const colW3 = (halfW - 5) / 3;
  treatmentScopes.forEach((item, idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const cx = marginLeft + halfW + 2.5 + col * colW3;
    const cy = y + 7.6 + row * 5.6;
    const isChecked = report.categories?.some((c: any) => {
      if (!c || typeof c !== "string") return false;
      const lc = c.toLowerCase();
      return (
        lc === item.toLowerCase() ||
        lc === `${item.toLowerCase()} treatment` ||
        lc.startsWith(item.toLowerCase() + " ")
      );
    });
    drawCheckbox(pdf, cx, cy, 3.3, !!isChecked, [238, 242, 255], [49, 46, 129]);
    drawTextSmart(pdf, item, cx + 4.3, cy + 1.85, {
      fontSize: 7.6,
      bold: true,
      color: [30, 41, 59],
      baseline: "middle",
    });
  });

  y += checklistH + 2.2;

  // ==================== 4. COVERED AREA DETAILS & FINDINGS ====================
  const rawAreasField: any = report.areas;
  const rawAreas: string[] = Array.isArray(rawAreasField)
    ? rawAreasField
        .flatMap((a: any) => String(a || "").split(/\r?\n/))
        .map((s: string) => s.trim())
        .filter(Boolean)
    : typeof rawAreasField === "string" && rawAreasField.trim()
      ? rawAreasField
          .split(/\r?\n/)
          .map((s: string) => s.trim())
          .filter(Boolean)
      : [];

  const areaInnerW = contentW - 10;
  type AreaBlock = { text: string; lines: string[]; fullRow: boolean };
  const areaBlocks: AreaBlock[] = [];

  pdf.setFont("courier", "bold");
  pdf.setFontSize(7.6);

  if (rawAreas.length === 0) {
    const emptyMsg = language === "bn" ? "কোন কাভারেজ এরিয়া বিবরণী যুক্ত করা নাই।" : "No covered area details logged.";
    const emptyWrapped = needsUnicodeRaster(emptyMsg)
      ? renderWrappedUnicodeLines(emptyMsg, areaInnerW - 2, 7.5, true)
      : [emptyMsg];
    areaBlocks.push({
      text: emptyMsg,
      lines: emptyWrapped,
      fullRow: true,
    });
  } else {
    rawAreas.forEach((line) => {
      const fullRow = line.length > 34;
      const maxW = fullRow ? areaInnerW - 2 : areaInnerW / 3 - 4;
      const bulletLine = `• ${line}`;
      const wrapped = needsUnicodeRaster(bulletLine)
        ? renderWrappedUnicodeLines(bulletLine, maxW, 7.5, true)
        : pdf.splitTextToSize(normalizePdfText(bulletLine), maxW);
      areaBlocks.push({ text: line, lines: wrapped, fullRow });
    });
  }

  // Compute grid/flow height of Covered Areas
  let innerAreaH = 4;
  let colCursor = 0;
  let rowMaxLines = 0;
  for (const blk of areaBlocks) {
    if (blk.fullRow) {
      if (colCursor > 0) {
        innerAreaH += rowMaxLines * 3.4 + 1.2;
        colCursor = 0;
        rowMaxLines = 0;
      }
      innerAreaH += blk.lines.length * 3.4 + 1.2;
    } else {
      rowMaxLines = Math.max(rowMaxLines, blk.lines.length);
      colCursor++;
      if (colCursor === 3) {
        innerAreaH += rowMaxLines * 3.4 + 1.2;
        colCursor = 0;
        rowMaxLines = 0;
      }
    }
  }
  if (colCursor > 0) {
    innerAreaH += rowMaxLines * 3.4 + 1.2;
  }
  innerAreaH = Math.max(12, innerAreaH + 2);
  const coveredBoxH = 9.5 + innerAreaH;

  ensureSpace(coveredBoxH + 2.2);

  pdf.setFillColor(255, 255, 255);
  pdf.setDrawColor(71, 85, 105);
  pdf.setLineWidth(0.32);
  pdf.rect(marginLeft, y, contentW, coveredBoxH, "FD");
  drawTextSmart(pdf, "COVERED AREA DETAILS & FINDINGS:", marginLeft + 2.5, y + 4.2, {
    fontSize: 7.8,
    bold: true,
    color: [15, 23, 42],
  });
  drawDashedHorizontalLine(pdf, marginLeft + 2.5, marginLeft + contentW - 2.5, y + 5.6);

  const areaInnerY = y + 7.2;
  pdf.setFillColor(255, 253, 249);
  pdf.setDrawColor(203, 213, 225);
  pdf.setLineWidth(0.25);
  pdf.roundedRect(marginLeft + 2.5, areaInnerY, contentW - 5, innerAreaH, 1, 1, "FD");

  let curAreaY = areaInnerY + 4.2;
  colCursor = 0;
  rowMaxLines = 0;
  const areaColW = (contentW - 10) / 3;

  for (const blk of areaBlocks) {
    if (blk.fullRow) {
      if (colCursor > 0) {
        curAreaY += rowMaxLines * 3.4 + 1.2;
        colCursor = 0;
        rowMaxLines = 0;
      }
      if (needsUnicodeRaster(blk.text)) {
        blk.lines.forEach((uLine, uIdx) => {
          drawTextSmart(pdf, uLine, marginLeft + 5, curAreaY + uIdx * 3.4, {
            fontSize: 7.5,
            bold: true,
            color: [30, 41, 59],
          });
        });
      } else {
        pdf.setFont("courier", "bold");
        pdf.setFontSize(7.5);
        pdf.setTextColor(30, 41, 59);
        pdf.text(blk.lines, marginLeft + 5, curAreaY);
      }
      curAreaY += blk.lines.length * 3.4 + 1.2;
    } else {
      const colX = marginLeft + 5 + colCursor * areaColW;
      if (needsUnicodeRaster(blk.text)) {
        blk.lines.forEach((uLine, uIdx) => {
          drawTextSmart(pdf, uLine, colX, curAreaY + uIdx * 3.4, {
            fontSize: 7.5,
            bold: true,
            color: [30, 41, 59],
          });
        });
      } else {
        pdf.setFont("courier", "bold");
        pdf.setFontSize(7.5);
        pdf.setTextColor(30, 41, 59);
        pdf.text(blk.lines, colX, curAreaY);
      }
      rowMaxLines = Math.max(rowMaxLines, blk.lines.length);
      colCursor++;
      if (colCursor === 3) {
        curAreaY += rowMaxLines * 3.4 + 1.2;
        colCursor = 0;
        rowMaxLines = 0;
      }
    }
  }

  y += coveredBoxH + 2.2;

  // ==================== 5. METHOD OF APPLICATION / TREATMENT / EFFICACY ====================
  const methodBoxH = 29;
  ensureSpace(methodBoxH + 2.2);

  const thirdW = contentW / 3;
  pdf.setFillColor(255, 255, 255);
  pdf.setDrawColor(71, 85, 105);
  pdf.setLineWidth(0.32);
  pdf.rect(marginLeft, y, contentW, methodBoxH, "FD");
  pdf.line(marginLeft + thirdW, y, marginLeft + thirdW, y + methodBoxH);
  pdf.line(marginLeft + thirdW * 2, y, marginLeft + thirdW * 2, y + methodBoxH);

  // Column 1: Method of Application
  drawTextSmart(pdf, "METHOD OF APPLICATION:", marginLeft + 2.5, y + 4.2, {
    fontSize: 7.6,
    bold: true,
    color: [15, 23, 42],
  });
  drawDashedHorizontalLine(pdf, marginLeft + 2.5, marginLeft + thirdW - 2.5, y + 5.6);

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
  const appColW = (thirdW - 5) / 2;
  appMethods.forEach((item, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const cx = marginLeft + 2.5 + col * appColW;
    const cy = y + 7.5 + row * 4.8;
    const isChecked = report.methods?.some(
      (m: any) => typeof m === "string" && m.toLowerCase() === item.toLowerCase(),
    );
    drawCheckbox(pdf, cx, cy, 3.1, !!isChecked, [236, 253, 245], [6, 95, 70]);
    drawTextSmart(pdf, item, cx + 4.0, cy + 1.75, {
      fontSize: 7.4,
      bold: true,
      color: [30, 41, 59],
      baseline: "middle",
    });
  });

  // Column 2: Method of Treatment
  const col2X = marginLeft + thirdW + 2.5;
  drawTextSmart(pdf, "METHOD OF TREATMENT:", col2X, y + 4.2, {
    fontSize: 7.6,
    bold: true,
    color: [15, 23, 42],
  });
  drawDashedHorizontalLine(pdf, col2X, marginLeft + thirdW * 2 - 2.5, y + 5.6);

  const treatMethods = [
    "Space Treatment",
    "Spot Treatment",
    "Cracks/Crevices",
    "Band Treatment",
  ];
  treatMethods.forEach((item, idx) => {
    const cy = y + 7.5 + idx * 4.8;
    const isChecked = report.methods?.some(
      (m: any) => typeof m === "string" && m.toLowerCase() === item.toLowerCase(),
    );
    drawCheckbox(pdf, col2X, cy, 3.1, !!isChecked, [238, 242, 255], [49, 46, 129]);
    drawTextSmart(pdf, item, col2X + 4.0, cy + 1.75, {
      fontSize: 7.4,
      bold: true,
      color: [30, 41, 59],
      baseline: "middle",
    });
  });

  // Column 3: Effectiveness / Efficacy
  const col3X = marginLeft + thirdW * 2 + 2.5;
  drawTextSmart(pdf, "EFFECTIVENESS / EFFICACY:", col3X, y + 4.2, {
    fontSize: 7.6,
    bold: true,
    color: [15, 23, 42],
  });
  drawDashedHorizontalLine(pdf, col3X, marginLeft + contentW - 2.5, y + 5.6);

  const efficacyRatings = ["Residual Treatment", "Knockdown Treatment"];
  efficacyRatings.forEach((item, idx) => {
    const cy = y + 7.5 + idx * 4.8;
    const isChecked = report.methods?.some(
      (m: any) => typeof m === "string" && m.toLowerCase() === item.toLowerCase(),
    );
    drawCheckbox(pdf, col3X, cy, 3.1, !!isChecked, [255, 241, 242], [159, 18, 57]);
    drawTextSmart(pdf, item, col3X + 4.0, cy + 1.75, {
      fontSize: 7.4,
      bold: true,
      color: [30, 41, 59],
      baseline: "middle",
    });
  });

  // Verified safe formula values box
  const badgeY = y + methodBoxH - 7.0;
  pdf.setFillColor(248, 250, 252);
  pdf.setDrawColor(203, 213, 225);
  pdf.setLineWidth(0.25);
  pdf.roundedRect(col3X, badgeY, thirdW - 5, 4.8, 0.8, 0.8, "FD");
  pdf.setFillColor(217, 119, 6);
  pdf.roundedRect(col3X + 1.5, badgeY + 1.2, 2.4, 2.4, 0.4, 0.4, "F");
  drawCheckmarkVector(pdf, col3X + 1.5, badgeY + 1.2, 2.4, [255, 255, 255]);
  drawTextSmart(pdf, "Verified safe formula values", col3X + 5.0, badgeY + 2.5, {
    fontSize: 6.7,
    bold: false,
    color: [100, 116, 139],
    baseline: "middle",
  });

  y += methodBoxH + 2.2;

  // ==================== 6. SECTION 4: INFESTATION MONITORING TABLE ====================
  const infestationEntries = Object.entries(report.infestation || {});
  const infRowCount = Math.max(1, infestationEntries.length);
  const infTableH = 17 + infRowCount * 7.2;

  ensureSpace(infTableH + 2.2);

  pdf.setFillColor(255, 255, 255);
  pdf.setDrawColor(71, 85, 105);
  pdf.setLineWidth(0.32);
  pdf.rect(marginLeft, y, contentW, infTableH, "FD");

  drawTextSmart(
    pdf,
    "4. INFESTATION MONITORING TABLE / DETAILED INCIDENCE MATRIX:",
    marginLeft + 2.5,
    y + 4.2,
    {
      fontSize: 7.8,
      bold: true,
      color: [15, 23, 42],
    },
  );
  drawDashedHorizontalLine(pdf, marginLeft + 2.5, marginLeft + contentW - 2.5, y + 5.6);

  const tblX = marginLeft + 2.5;
  const tblW = contentW - 5;
  let tblY = y + 7.2;
  const colWidths = [tblW * 0.34, tblW * 0.09, tblW * 0.09, tblW * 0.09, tblW * 0.09, tblW * 0.30];
  const headers = ["PEST TYPE / SPECIES", "NONE", "LOW", "MEDIUM", "HIGH", "FINDINGS LOCATION"];

  // Header row
  const headerRowH = 6.8;
  pdf.setFillColor(15, 23, 42);
  pdf.rect(tblX, tblY, tblW, headerRowH, "F");
  let hx = tblX;
  headers.forEach((hText, i) => {
    pdf.setDrawColor(30, 41, 59);
    pdf.setLineWidth(0.25);
    pdf.rect(hx, tblY, colWidths[i], headerRowH, "S");
    const align = i >= 1 && i <= 4 ? "center" : "left";
    const tx = align === "center" ? hx + colWidths[i] / 2 : hx + 2.2;
    drawTextSmart(pdf, hText, tx, tblY + headerRowH / 2 + 0.1, {
      fontSize: 6.6,
      bold: true,
      color: [255, 255, 255],
      align,
      baseline: "middle",
    });
    hx += colWidths[i];
  });
  tblY += headerRowH;

  if (infestationEntries.length > 0) {
    infestationEntries.forEach(([key, level]) => {
      const match = key.match(/^([^(]+)(?:\s*\(([^)]+)\))?/);
      const pestName = (match ? match[1].trim() : key).toUpperCase();
      const findingsLocation = (match && match[2] ? match[2].trim() : "N/A").toUpperCase();
      const currentLevel = String(level || "None").trim().toLowerCase();
      const rowH = 7.2;

      let rx = tblX;
      colWidths.forEach((cw) => {
        pdf.setFillColor(255, 255, 255);
        pdf.setDrawColor(148, 163, 184);
        pdf.setLineWidth(0.22);
        pdf.rect(rx, tblY, cw, rowH, "FD");
        rx += cw;
      });

      drawTextSmart(pdf, pestName, tblX + 2.2, tblY + rowH / 2 + 0.1, {
        fontSize: 7.4,
        bold: true,
        color: [2, 6, 23],
        baseline: "middle",
      });

      const levels = ["none", "low", "medium", "high"];
      let lx = tblX + colWidths[0];
      levels.forEach((lvl, li) => {
        const cw = colWidths[li + 1];
        const isSel = currentLevel === lvl;
        drawCheckbox(
          pdf,
          lx + cw / 2 - 2.0,
          tblY + rowH / 2 - 2.0,
          4.0,
          isSel,
          [238, 242, 255],
          [67, 56, 202],
        );
        lx += cw;
      });

      drawTextSmart(pdf, findingsLocation, lx + 2.2, tblY + rowH / 2 + 0.1, {
        fontSize: 7.3,
        bold: true,
        color: [30, 41, 59],
        baseline: "middle",
      });

      tblY += rowH;
    });
  } else {
    const rowH = 7.2;
    pdf.setFillColor(255, 255, 255);
    pdf.setDrawColor(148, 163, 184);
    pdf.setLineWidth(0.22);
    pdf.rect(tblX, tblY, tblW, rowH, "FD");
    drawTextSmart(
      pdf,
      language === "bn"
        ? "কোন প্রকার উপদ্রব সনাক্ত করা যায়নি।"
        : "No pest infestation incidence parameters recorded.",
      tblX + tblW / 2,
      tblY + rowH / 2 + 0.1,
      {
        fontSize: 7.5,
        bold: false,
        color: [148, 163, 184],
        align: "center",
        baseline: "middle",
      },
    );
  }

  y += infTableH + 2.5;

  // ==================== CLEAN PAGE 2 BREAK BEFORE SECTION 5 ====================
  // If we are still on Page 1 (before Page 2), start Page 2 cleanly before Section 5
  // so Section 5 heading + table never splits across Page 1 & Page 2.
  if (pdf.getNumberOfPages() === 1) {
    pdf.addPage("a4", "portrait");
    drawServiceReportFrame(pdf);
    y = startYOnNewPage;
  }

  // ==================== 7. SECTION 5: CHEMICAL DOSAGES ====================
  const chemicals = Array.isArray(report.chemicals) ? report.chemicals : [];
  const chemRowCount = Math.max(1, chemicals.length);
  const chemBoxH = 18.5 + chemRowCount * 6.8;
  ensureSpace(chemBoxH + 2.5);

  pdf.setFillColor(248, 250, 252);
  pdf.setDrawColor(71, 85, 105);
  pdf.setLineWidth(0.32);
  pdf.roundedRect(marginLeft, y, contentW, chemBoxH, 1.5, 1.5, "FD");

  drawTextSmart(
    pdf,
    "5. CHEMICAL DOSAGES & DILUTION DOSES REGISTERED",
    marginLeft + 3.2,
    y + 4.8,
    {
      fontSize: 7.8,
      bold: true,
      font: "courier",
      color: [67, 56, 202],
    },
  );
  drawDashedHorizontalLine(pdf, marginLeft + 3.2, marginLeft + contentW - 3.2, y + 6.8);

  const chemTblX = marginLeft + 3.2;
  const chemTblW = contentW - 6.4;
  let chemTblY = y + 8.6;
  const chemCols = [chemTblW * 0.5, chemTblW * 0.3, chemTblW * 0.2];
  const chemHeaders = ["CHEMICAL NAME", "DILUTION RATE", "QTY SPEC"];

  pdf.setFillColor(15, 23, 42);
  pdf.rect(chemTblX, chemTblY, chemTblW, 6.4, "F");
  let chx = chemTblX;
  chemHeaders.forEach((ch, i) => {
    pdf.setDrawColor(30, 41, 59);
    pdf.setLineWidth(0.25);
    pdf.rect(chx, chemTblY, chemCols[i], 6.4, "S");
    drawTextSmart(pdf, ch, chx + 2.4, chemTblY + 3.3, {
      fontSize: 6.8,
      bold: true,
      color: [255, 255, 255],
      baseline: "middle",
    });
    chx += chemCols[i];
  });
  chemTblY += 6.4;

  if (chemicals.length > 0) {
    chemicals.forEach((chem: any) => {
      const rowH = 6.8;
      let crx = chemTblX;
      chemCols.forEach((cw) => {
        pdf.setFillColor(255, 255, 255);
        pdf.setDrawColor(148, 163, 184);
        pdf.setLineWidth(0.22);
        pdf.rect(crx, chemTblY, cw, rowH, "FD");
        crx += cw;
      });
      drawTextSmart(pdf, String(chem.name || "").toUpperCase(), chemTblX + 2.4, chemTblY + rowH / 2 + 0.1, {
        fontSize: 7.8,
        bold: true,
        color: [2, 6, 23],
        baseline: "middle",
      });
      drawTextSmart(pdf, String(chem.dilution || "N/A"), chemTblX + chemCols[0] + 2.4, chemTblY + rowH / 2 + 0.1, {
        fontSize: 7.8,
        bold: false,
        font: "courier",
        color: [51, 65, 85],
        baseline: "middle",
      });
      drawTextSmart(pdf, String(chem.used || "N/A"), chemTblX + chemCols[0] + chemCols[1] + 2.4, chemTblY + rowH / 2 + 0.1, {
        fontSize: 7.8,
        bold: true,
        font: "courier",
        color: [15, 23, 42],
        baseline: "middle",
      });
      chemTblY += rowH;
    });
  } else {
    const rowH = 6.8;
    pdf.setFillColor(255, 255, 255);
    pdf.setDrawColor(148, 163, 184);
    pdf.setLineWidth(0.22);
    pdf.rect(chemTblX, chemTblY, chemTblW, rowH, "FD");
    drawTextSmart(
      pdf,
      language === "bn"
        ? "কোন প্রকার কেমিক্যাল উপাদান ব্যবহার করার প্রয়োজন হয়নি।"
        : "No chemical material usage parameters recorded for this schedule service.",
      chemTblX + chemTblW / 2,
      chemTblY + rowH / 2 + 0.1,
      {
        fontSize: 7.5,
        bold: false,
        color: [148, 163, 184],
        align: "center",
        baseline: "middle",
      },
    );
  }

  y += chemBoxH + 2.8;

  // ==================== 8. SANITATION & PROOFING CONDITIONS ====================
  const drawConditionSubBox = (
    boxY: number,
    title: string,
    selectedVal: string,
    remarksText: string,
    dotRgb: [number, number, number],
  ) => {
    const subH = 16.5;
    pdf.setFillColor(255, 253, 249);
    pdf.setDrawColor(71, 85, 105);
    pdf.setLineWidth(0.3);
    pdf.rect(marginLeft, boxY, contentW, subH, "FD");

    drawTextSmart(pdf, title, marginLeft + 3, boxY + 4.4, {
      fontSize: 7.8,
      bold: true,
      color: [15, 23, 42],
      baseline: "middle",
    });

    const opts = ["Poor", "Satisfactory", "Good"];
    let ox = marginLeft + 3;
    const radioY = boxY + 7.2;
    opts.forEach((opt) => {
      const isSelected = (selectedVal || "Good").toLowerCase() === opt.toLowerCase();
      pdf.setFillColor(255, 255, 255);
      pdf.setDrawColor(148, 163, 184);
      pdf.setLineWidth(0.25);
      pdf.circle(ox + 1.6, radioY + 1.6, 1.6, "FD");
      if (isSelected) {
        pdf.setFillColor(dotRgb[0], dotRgb[1], dotRgb[2]);
        pdf.circle(ox + 1.6, radioY + 1.6, 0.95, "F");
      }
      drawTextSmart(pdf, opt, ox + 4.2, radioY + 1.7, {
        fontSize: 7.6,
        bold: true,
        color: isSelected ? [15, 23, 42] : [100, 116, 139],
        baseline: "middle",
      });
      ox += opt === "Satisfactory" ? 23 : 15;
    });

    // Remarks inner bar
    pdf.setFillColor(255, 253, 243);
    pdf.setDrawColor(203, 213, 225);
    pdf.setLineWidth(0.25);
    pdf.roundedRect(marginLeft + 3, boxY + 10.6, contentW - 6, 4.4, 0.8, 0.8, "FD");
    drawTextSmart(pdf, remarksText || "No remarks.", marginLeft + 5.2, boxY + 12.9, {
      fontSize: 7.6,
      bold: true,
      font: "courier",
      color: [15, 23, 42],
      baseline: "middle",
    });

    return subH;
  };

  ensureSpace(35);
  y += drawConditionSubBox(
    y,
    "SANITATION CONDITION:",
    report.sanitation || "Good",
    report.sanitationRemarks || "No remarks.",
    [5, 150, 105],
  );
  y += drawConditionSubBox(
    y,
    "PROOFING CONDITION:",
    report.proofing || "Good",
    report.proofingRemarks || "No remarks.",
    [79, 70, 229],
  );
  y += 2.8;

  // ==================== 9. SECTION 6: ADVISORIES / RECOMMENDATIONS ====================
  const rawRecField: any = report.recommendations;
  const recItems: string[] =
    Array.isArray(rawRecField) && rawRecField.length > 0
      ? rawRecField.map((r: any) => String(r || "").trim()).filter(Boolean)
      : typeof rawRecField === "string" && rawRecField.trim()
        ? [rawRecField.trim()]
        : ["Keep environmental water inlets airtight and sanitization channels active."];

  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8);
  const recInnerW = contentW - 12;
  const wrappedRecs: { raw: string; lines: string[] }[] = recItems.map((raw) => ({
    raw,
    lines: needsUnicodeRaster(raw)
      ? renderWrappedUnicodeLines(raw, recInnerW, 8, false)
      : pdf.splitTextToSize(normalizePdfText(raw), recInnerW),
  }));
  const totalRecLines = wrappedRecs.reduce((sum, r) => sum + r.lines.length, 0);
  const recInnerH = Math.max(12, totalRecLines * 3.8 + recItems.length * 1.4 + 4);
  const recBoxH = 11.5 + recInnerH;

  ensureSpace(recBoxH + 2.8);

  pdf.setFillColor(248, 250, 252);
  pdf.setDrawColor(71, 85, 105);
  pdf.setLineWidth(0.32);
  pdf.roundedRect(marginLeft, y, contentW, recBoxH, 1.5, 1.5, "FD");
  drawTextSmart(
    pdf,
    "6. OPERATIONAL COMPLIANCE ADVISORIES / RECOMMENDATIONS",
    marginLeft + 3.2,
    y + 4.8,
    {
      fontSize: 7.8,
      bold: true,
      font: "courier",
      color: [67, 56, 202],
    },
  );

  const recCardY = y + 7.2;
  pdf.setFillColor(255, 255, 255);
  pdf.setDrawColor(176, 190, 207);
  pdf.setLineWidth(0.25);
  pdf.roundedRect(marginLeft + 3.2, recCardY, contentW - 6.4, recInnerH, 1.2, 1.2, "FD");

  let ry = recCardY + 5.2;
  wrappedRecs.forEach((item) => {
    if (needsUnicodeRaster(item.raw)) {
      item.lines.forEach((uLine, uIdx) => {
        drawTextSmart(pdf, uLine, marginLeft + 5.8, ry + uIdx * 3.8, {
          fontSize: 8,
          bold: false,
          color: [30, 41, 59],
        });
      });
      ry += item.lines.length * 3.8 + 1.4;
    } else {
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(8);
      pdf.setTextColor(30, 41, 59);
      pdf.text(item.lines, marginLeft + 5.8, ry);
      ry += item.lines.length * 3.8 + 1.4;
    }
  });

  y += recBoxH + 2.8;

  // ==================== 10. SECTION 7: BILLING INVOICE SUMMARY (IF PAID) ====================
  const billAmt = report.billing?.amount;
  const isFreeBilling =
    !billAmt ||
    billAmt === 0 ||
    String(billAmt).toLowerCase().trim() === "no charge" ||
    String(billAmt).trim() === "" ||
    String(billAmt).trim() === "No";

  if (!isFreeBilling) {
    const billBoxH = 20.5;
    ensureSpace(billBoxH + 2.8);

    pdf.setFillColor(248, 250, 252);
    pdf.setDrawColor(71, 85, 105);
    pdf.setLineWidth(0.32);
    pdf.roundedRect(marginLeft, y, contentW, billBoxH, 1.5, 1.5, "FD");
    drawTextSmart(pdf, "7. BILLING INVOICE REPORT SUMMARY", marginLeft + 3.2, y + 4.8, {
      fontSize: 7.8,
      bold: true,
      font: "courier",
      color: [30, 41, 59],
    });

    const cardGap = 2.5;
    const cardW = (contentW - 6.4 - cardGap * 3) / 4;
    const cardY = y + 7.0;
    const cardH = 10.8;
    const billCards = [
      {
        label: "INVOICE SERIAL NO",
        val: String(report.billing?.invoiceNo || `PC-${report.id}`),
        isTotal: false,
      },
      {
        label: "SUBTOTAL AMOUNT",
        val: `${report.billing?.amount || 0} AED`,
        isTotal: false,
      },
      {
        label: "TAX (5.0% GST)",
        val: `${report.billing?.vat || 0} AED`,
        isTotal: false,
      },
      {
        label: "TOTAL SECURE CHARGE",
        val: `${report.billing?.total || 0} AED`,
        isTotal: true,
      },
    ];

    billCards.forEach((bc, idx) => {
      const bx = marginLeft + 3.2 + idx * (cardW + cardGap);
      if (bc.isTotal) {
        pdf.setFillColor(236, 253, 245);
        pdf.setDrawColor(110, 231, 183);
      } else {
        pdf.setFillColor(255, 255, 255);
        pdf.setDrawColor(203, 213, 225);
      }
      pdf.setLineWidth(0.28);
      pdf.roundedRect(bx, cardY, cardW, cardH, 1.1, 1.1, "FD");
      drawTextSmart(pdf, bc.label, bx + 2.2, cardY + 3.6, {
        fontSize: 6.0,
        bold: true,
        color: bc.isTotal ? [4, 120, 87] : [148, 163, 184],
      });
      drawTextSmart(pdf, bc.val, bx + 2.2, cardY + 8.3, {
        fontSize: bc.isTotal ? 8.8 : 7.8,
        bold: true,
        font: "courier",
        color: bc.isTotal ? [6, 95, 70] : [15, 23, 42],
      });
    });

    y += billBoxH + 2.8;
  }

  // ==================== 11. SECTION 8: OFFICIAL STAMP & SEAL RECOGNITION ====================
  const sigSectionH = 34;
  const footerH = 12;
  ensureSpace(sigSectionH + footerH + 2);

  pdf.setDrawColor(148, 163, 184);
  pdf.setLineWidth(0.28);
  pdf.line(marginLeft, y, marginLeft + contentW, y);
  y += 4.5;

  drawTextSmart(
    pdf,
    "8. OFFICIAL STAMP & SEAL RECOGNITION",
    marginLeft + contentW / 2,
    y,
    {
      fontSize: 7.8,
      bold: true,
      font: "courier",
      color: [67, 56, 202],
      align: "center",
    },
  );
  y += 3.5;

  const sigGap = 4;
  const sigColW = (contentW - sigGap) / 2;
  const leftSigX = marginLeft;
  const rightSigX = marginLeft + sigColW + sigGap;

  drawTextSmart(pdf, "CLIENT SEAL / SIGNATURE", leftSigX + sigColW / 2, y, {
    fontSize: 6.4,
    bold: true,
    color: [100, 116, 139],
    align: "center",
  });
  drawTextSmart(pdf, "ENGINEER & TECHNICIAN SIGNATURE", rightSigX + sigColW / 2, y, {
    fontSize: 6.4,
    bold: true,
    color: [100, 116, 139],
    align: "center",
  });
  y += 1.6;

  const sigBoxH = 16.5;
  drawDashedRoundedRect(pdf, leftSigX, y, sigColW, sigBoxH, 1.2);
  drawDashedRoundedRect(pdf, rightSigX, y, sigColW, sigBoxH, 1.2);

  const drawSigInsideBox = (
    asset: LoadedImageAsset | null,
    bx: number,
    by: number,
    bw: number,
    bh: number,
    placeholder: string,
    isTech: boolean,
  ) => {
    if (asset) {
      const maxW = bw - 6;
      const maxH = bh - 2.4;
      const ratio = Math.min(maxW / asset.width, maxH / asset.height);
      const dw = asset.width * ratio;
      const dh = asset.height * ratio;
      pdf.addImage(
        asset.dataUrl,
        "PNG",
        bx + (bw - dw) / 2,
        by + (bh - dh) / 2,
        dw,
        dh,
      );
      return;
    }
    if (isTech) {
      pdf.setFillColor(240, 249, 255);
      pdf.setDrawColor(224, 242, 254);
      pdf.setLineWidth(0.25);
      pdf.roundedRect(bx + bw / 2 - 17, by + bh / 2 - 2.4, 34, 4.8, 0.8, 0.8, "FD");
      drawTextSmart(pdf, placeholder, bx + bw / 2, by + bh / 2 + 0.1, {
        fontSize: 6.4,
        bold: true,
        color: [3, 105, 161],
        align: "center",
        baseline: "middle",
      });
    } else {
      drawTextSmart(pdf, placeholder, bx + bw / 2, by + bh / 2 + 0.1, {
        fontSize: 6.8,
        bold: false,
        font: "courier",
        color: [203, 213, 225],
        align: "center",
        baseline: "middle",
      });
    }
  };

  drawSigInsideBox(
    clientSigAsset,
    leftSigX,
    y,
    sigColW,
    sigBoxH,
    "[ Clinician Representative ]",
    false,
  );
  drawSigInsideBox(
    techSigAsset,
    rightSigX,
    y,
    sigColW,
    sigBoxH,
    "CERTIFIED OPERATOR",
    true,
  );

  y += sigBoxH + 3.4;
  drawTextSmart(
    pdf,
    report.contactPerson || "Authorized Officer",
    leftSigX + sigColW / 2,
    y,
    {
      fontSize: 7.5,
      bold: true,
      color: [30, 41, 59],
      align: "center",
    },
  );
  drawTextSmart(pdf, "AL WAFA Specialist", rightSigX + sigColW / 2, y, {
    fontSize: 7.5,
    bold: true,
    color: [30, 41, 59],
    align: "center",
  });

  // ==================== 12. LETTERHEAD FOOTER ====================
  y += 4.0;
  pdf.setDrawColor(203, 213, 225);
  pdf.setLineWidth(0.25);
  pdf.line(marginLeft, y, marginLeft + contentW, y);
  y += 3.8;
  drawTextSmart(
    pdf,
    "Tel: 04-2959731, Fax: 04-2959732, P.O Box: 181244, Deira, Dubai - United Arab Emirates",
    marginLeft + contentW / 2,
    y,
    {
      fontSize: 6.8,
      bold: true,
      font: "times",
      color: [148, 163, 184],
      align: "center",
    },
  );
  y += 3.3;
  drawTextSmart(
    pdf,
    "E-mail: pestcontrol@alwafagroupuae.com, wafastaruae@yahoo.com | Website: www.alwafagroupuae.com",
    marginLeft + contentW / 2,
    y,
    {
      fontSize: 6.8,
      bold: true,
      font: "times",
      color: [148, 163, 184],
      align: "center",
    },
  );

  return pdf.output("blob");
};

const drawEngineeringPageFrame = (pdf: jsPDF): void => {
  // Exact @page { margin: 10mm 8mm } + border: 2px solid #000000
  pdf.setFillColor(255, 255, 255);
  pdf.setDrawColor(0, 0, 0);
  pdf.setLineWidth(0.55);
  pdf.rect(8, 10, 194, 277, "FD");
  drawVectorStar(pdf, 105, 148.5, 62, [254, 242, 242]);
};

const drawEngineeringHeader = (pdf: jsPDF, startX: number, startY: number, innerW: number): number => {
  drawVectorStar(pdf, startX + 7.5, startY + 7.5, 7.2, [237, 28, 36], [0, 0, 0], 0.5);

  const arabicImg = renderTextLineImage(
    "نجمة الوفاء لخدمات التنظيف والحراسة",
    13,
    "#000000",
    true,
  );
  pdf.addImage(
    arabicImg.dataUrl,
    "PNG",
    startX + 18,
    startY + 0.5,
    arabicImg.widthMm,
    arabicImg.heightMm,
  );

  drawTextSmart(pdf, "AL WAFA STAR", startX + 18.5, startY + 11.8, {
    fontSize: 13.5,
    bold: true,
    color: [0, 0, 0],
  });
  drawTextSmart(pdf, "Cleaning & Security Services", startX + 57, startY + 11.8, {
    fontSize: 9.5,
    bold: true,
    color: [0, 0, 0],
  });

  const lineY = startY + 16.5;
  pdf.setDrawColor(0, 0, 0);
  pdf.setLineWidth(0.35);
  pdf.line(startX, lineY, startX + innerW, lineY);
  pdf.setDrawColor(237, 28, 36);
  pdf.setLineWidth(0.85);
  pdf.line(startX, lineY + 1.1, startX + innerW, lineY + 1.1);

  return lineY + 6.5;
};

/**
 * Generates a crisp vector A4 Portrait PDF for Engineering Reports,
 * including embedded CORS-safe inspection photos.
 */
const renderEngineeringReportVectorPdf = async (
  report: ReportItem,
): Promise<Blob> => {
  const eng = report.rawEngineeringData || {};
  const pdf = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
    compress: true,
  });

  const startX = 16;
  const innerW = 178;
  const bottomLimit = 278;

  drawEngineeringPageFrame(pdf);
  let y = drawEngineeringHeader(pdf, startX, 17, innerW);

  const ensureEngSpace = (neededH: number) => {
    if (y + neededH > bottomLimit) {
      pdf.addPage("a4", "portrait");
      drawEngineeringPageFrame(pdf);
      y = drawEngineeringHeader(pdf, startX, 17, innerW);
    }
  };

  const clientName = resolveFacilityName(report);
  const docTitle =
    eng.reportTitle || `Pest Control Inspection & Treatment Report - ${clientName}`;
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(12);
  const titleLines = pdf.splitTextToSize(normalizePdfText(docTitle), innerW);
  ensureEngSpace(titleLines.length * 5.2 + 6);
  pdf.setTextColor(0, 51, 102);
  pdf.text(titleLines, 105, y + 3, { align: "center" });
  const titleBottomY = y + 3 + (titleLines.length - 1) * 5.2 + 1.2;
  pdf.setDrawColor(0, 51, 102);
  pdf.setLineWidth(0.35);
  pdf.line(25, titleBottomY, 185, titleBottomY);
  y = titleBottomY + 5;

  // Admin details card
  const adminCardH = 29;
  ensureEngSpace(adminCardH + 5);
  pdf.setFillColor(255, 255, 255);
  pdf.setDrawColor(0, 0, 0);
  pdf.setLineWidth(0.4);
  pdf.roundedRect(startX, y, innerW, adminCardH, 2, 2, "FD");
  pdf.setDrawColor(203, 213, 225);
  pdf.setLineWidth(0.25);
  pdf.line(startX + innerW / 2, y + 2, startX + innerW / 2, y + adminCardH - 2);

  const rows: [string, string, string, string][] = [
    ["FROM:", String(eng.companyName || "AL WAFA STAR - PEST CONTROL").toUpperCase(), "DATE OF VISIT:", String(eng.date || report.dateOfOperation || "")],
    ["PREPARED BY:", `ENGINEER ${String(eng.engineerName || "AISHA").toUpperCase()}`, "LOCATION:", String(eng.visitLocation || "Facility perimeter").toUpperCase()],
    ["TO:", clientName.toUpperCase(), "TYPE OF VISIT:", String(eng.serviceType || "Routine Visit").toUpperCase()],
    ["STATE NAME:", String(eng.emirate || report.emirate || "DUBAI").toUpperCase(), "", ""],
  ];

  rows.forEach(([l1, v1, l2, v2], idx) => {
    const ry = y + 6 + idx * 6.3;
    drawTextSmart(pdf, l1, startX + 3.5, ry, { fontSize: 7.5, bold: true, color: [0, 51, 102] });
    drawTextSmart(pdf, v1.slice(0, 32), startX + 30, ry, { fontSize: 7.8, bold: true, color: [0, 0, 0] });
    if (l2) {
      drawTextSmart(pdf, l2, startX + innerW / 2 + 3.5, ry, { fontSize: 7.5, bold: true, color: [0, 51, 102] });
      drawTextSmart(pdf, v2.slice(0, 32), startX + innerW / 2 + 30, ry, { fontSize: 7.8, bold: true, color: [0, 0, 0] });
    }
  });
  y += adminCardH + 7;

  const drawBulletSection = (heading: string, lines: string[], boldBullets = false) => {
    if (lines.length === 0) return;
    ensureEngSpace(14);
    drawTextSmart(pdf, heading, startX + 1, y, {
      fontSize: 10.5,
      bold: true,
      font: "times",
      color: [0, 51, 102],
    });
    y += 5.5;

    pdf.setFont("helvetica", boldBullets ? "bold" : "normal");
    pdf.setFontSize(8.8);
    lines.forEach((rawLine) => {
      const clean = rawLine.trim().replace(/^[•\-\*]\s*/, "");
      if (!clean) return;
      const isUni = needsUnicodeRaster(clean);
      const wrapped = isUni
        ? renderWrappedUnicodeLines(`• ${clean}`, innerW - 8, 8.8, boldBullets)
        : pdf.splitTextToSize(normalizePdfText(`• ${clean}`), innerW - 8);
      ensureEngSpace(wrapped.length * 4.2 + 2);
      if (isUni) {
        wrapped.forEach((uLine: string, uIdx: number) => {
          drawTextSmart(pdf, uLine, startX + 5, y + uIdx * 4.2, {
            fontSize: 8.8,
            bold: boldBullets,
            color: [0, 0, 0],
          });
        });
        y += wrapped.length * 4.2 + 1.8;
      } else {
        pdf.setFont("helvetica", boldBullets ? "bold" : "normal");
        pdf.setFontSize(8.8);
        pdf.setTextColor(0, 0, 0);
        pdf.text(wrapped, startX + 5, y);
        y += wrapped.length * 4.2 + 1.8;
      }
    });
    y += 4;
  };

  if (eng.includePurposeInOutput !== false) {
    const purposeLines = String(eng.purposeOfVisitText || "")
      .split("\n")
      .filter((l: string) => l.trim());
    drawBulletSection("1. Purpose of inspection:", purposeLines, false);
  }
  if (eng.includeFindingsInOutput !== false) {
    const findingLines = String(eng.workDetails || "")
      .split("\n")
      .filter((l: string) => l.trim());
    drawBulletSection("2. Inspection Findings:", findingLines, true);
  }
  if (eng.includeRecommendationsInOutput !== false) {
    const recLines = String(eng.recommendationText || "")
      .split("\n")
      .filter((l: string) => l.trim());
    drawBulletSection("3. Recommendations:", recLines, true);
  }
  if (eng.includeOperationalLogInOutput !== false && eng.operationalLogs) {
    const logLines = String(eng.operationalLogs)
      .split("\n")
      .filter((l: string) => l.trim());
    drawBulletSection("Operational logs & treatment records:", logLines, false);
  }

  const allPhotos = [
    ...((eng.photos || []) as { url: string; caption?: string }[]),
    ...((eng.recommendationPhotos || []) as { url: string; caption?: string }[]),
  ];

  if (allPhotos.length > 0) {
    const loadedPhotos = await Promise.all(
      allPhotos.map(async (p) => ({
        caption: p.caption || "Observation view",
        asset: await loadImageAsset(p.url),
      })),
    );

    pdf.addPage("a4", "portrait");
    drawEngineeringPageFrame(pdf);
    y = 20;
    drawTextSmart(pdf, "4. Recommended Action & Inspection Field Logs:", startX + 1, y, {
      fontSize: 10.5,
      bold: true,
      font: "times",
      color: [0, 51, 102],
    });
    y += 6;

    const cardGap = 5;
    const cardW = (innerW - cardGap) / 2;
    const cardH = 66;

    for (let i = 0; i < loadedPhotos.length; i += 2) {
      ensureEngSpace(cardH + 4);
      for (let col = 0; col < 2; col++) {
        const item = loadedPhotos[i + col];
        if (!item) continue;
        const cx = startX + col * (cardW + cardGap);
        pdf.setFillColor(255, 255, 255);
        pdf.setDrawColor(203, 213, 225);
        pdf.setLineWidth(0.3);
        pdf.roundedRect(cx, y, cardW, cardH, 1.5, 1.5, "FD");

        const imgBoxH = 54;
        pdf.setFillColor(0, 0, 0);
        pdf.rect(cx + 2.5, y + 2.5, cardW - 5, imgBoxH, "F");
        if (item.asset) {
          const ratio = Math.min((cardW - 5) / item.asset.width, imgBoxH / item.asset.height);
          const dw = item.asset.width * ratio;
          const dh = item.asset.height * ratio;
          pdf.addImage(
            item.asset.dataUrl,
            "PNG",
            cx + 2.5 + (cardW - 5 - dw) / 2,
            y + 2.5 + (imgBoxH - dh) / 2,
            dw,
            dh,
          );
        }

        // REC badge
        pdf.setFillColor(26, 18, 11);
        pdf.setDrawColor(217, 119, 6);
        pdf.roundedRect(cx + cardW - 17, y + imgBoxH - 4, 13, 4.5, 0.8, 0.8, "FD");
        drawTextSmart(pdf, `REC ${i + col + 1}`, cx + cardW - 10.5, y + imgBoxH - 1.6, {
          fontSize: 6.5,
          bold: true,
          font: "courier",
          color: [245, 158, 11],
          align: "center",
          baseline: "middle",
        });

        drawTextSmart(pdf, item.caption.toUpperCase().slice(0, 42), cx + 2.5, y + imgBoxH + 7, {
          fontSize: 7.2,
          bold: true,
          color: [30, 41, 59],
        });
      }
      y += cardH + 4;
    }
  }

  return pdf.output("blob");
};

/**
 * Renders a single report into a standalone crisp vector A4 Portrait PDF Blob
 * matching the Browser Print design identically (no blurry raster screenshots).
 */
export const renderReportToPdfBlob = async (
  report: ReportItem,
  language: string,
): Promise<Blob> => {
  if (report.rawEngineeringData) {
    return renderEngineeringReportVectorPdf(report);
  }
  return renderServiceReportVectorPdf(report, language);
};

const triggerDirectPdfDownload = (blob: Blob, filename: string): void => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 2000);
};

export interface BatchExportOptions {
  reports: ReportItem[];
  language: string;
  mode: BatchExportMode;
  onProgress?: (progress: BatchExportProgress) => void;
  shouldCancel?: () => boolean;
}

/**
 * Generates and downloads (or saves directly to a chosen folder via File System Access API)
 * each selected report sequentially as its own separate standalone .pdf file.
 */
export const exportSelectedReportsBatch = async ({
  reports,
  language,
  mode,
  onProgress,
  shouldCancel,
}: BatchExportOptions): Promise<BatchExportResult> => {
  const prepared = prepareUniqueReportsForBatch(reports);
  if (prepared.length === 0) {
    return {
      completed: 0,
      total: 0,
      cancelled: false,
      savedToFolder: false,
    };
  }

  let effectiveMode: BatchExportMode = mode;
  let dirHandle: any = null;
  let fellBackToDownload = false;

  if (mode === "folder") {
    const picker = (window as any).showDirectoryPicker;
    if (typeof picker === "function") {
      try {
        dirHandle = await picker.call(window, { mode: "readwrite" });
      } catch (err: any) {
        if (err?.name === "AbortError") {
          return {
            completed: 0,
            total: prepared.length,
            cancelled: true,
            cancelledPicker: true,
            savedToFolder: false,
          };
        }
        effectiveMode = "download";
        fellBackToDownload = true;
      }
    } else {
      effectiveMode = "download";
      fellBackToDownload = true;
    }
  }

  let completed = 0;

  for (let i = 0; i < prepared.length; i++) {
    if (shouldCancel?.()) {
      return {
        completed,
        total: prepared.length,
        cancelled: true,
        savedToFolder: effectiveMode === "folder",
        fellBackToDownload,
      };
    }

    const { report, filename } = prepared[i];
    onProgress?.({
      current: i + 1,
      total: prepared.length,
      filename,
      mode: effectiveMode,
    });

    const pdfBlob = await renderReportToPdfBlob(report, language);

    if (shouldCancel?.()) {
      return {
        completed,
        total: prepared.length,
        cancelled: true,
        savedToFolder: effectiveMode === "folder",
        fellBackToDownload,
      };
    }

    if (effectiveMode === "folder" && dirHandle) {
      try {
        const fileHandle = await dirHandle.getFileHandle(filename, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(pdfBlob);
        await writable.close();
      } catch (writeErr) {
        console.warn("Folder write failed, falling back to direct download:", writeErr);
        triggerDirectPdfDownload(pdfBlob, filename);
        fellBackToDownload = true;
      }
    } else {
      triggerDirectPdfDownload(pdfBlob, filename);
      if (i < prepared.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, 280));
      }
    }

    completed++;
  }

  return {
    completed,
    total: prepared.length,
    cancelled: false,
    savedToFolder: effectiveMode === "folder" && !fellBackToDownload,
    fellBackToDownload,
  };
};
