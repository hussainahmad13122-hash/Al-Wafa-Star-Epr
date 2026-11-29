import { jsPDF } from "jspdf";
import { ReportItem } from "../types";
import { getReportPdfFilename } from "../components/ClientDirectory";
import { extractCleanSerial } from "./serialManager";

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
  return extractCleanSerial(report, "0429");
};

const extractSortSerial = (report: ReportItem): number => {
  const serialStr = extractCleanSerial(report, "0");
  const parsed = parseInt(serialStr, 10);
  return Number.isFinite(parsed) ? parsed : 0;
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
  const maxWidthPx = Math.max(10, maxWidthMm / (25.4 / (96 * scale)));

  const words = String(text || "").split(/\s+/);
  const lines: string[] = [];
  let current = "";

  const pushBrokenWord = (word: string) => {
    let chunk = "";
    for (const ch of word) {
      const nextChunk = chunk + ch;
      if (ctx.measureText(nextChunk).width <= maxWidthPx || !chunk) {
        chunk = nextChunk;
      } else {
        lines.push(chunk);
        chunk = ch;
      }
    }
    if (chunk) {
      current = chunk;
    }
  };

  for (const word of words) {
    if (!word) continue;
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidthPx) {
      current = candidate;
    } else if (!current) {
      pushBrokenWord(word);
    } else {
      lines.push(current);
      if (ctx.measureText(word).width <= maxWidthPx) {
        current = word;
      } else {
        current = "";
        pushBrokenWord(word);
      }
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [""];
};

const wrapTextConsistent = (
  pdf: jsPDF,
  rawText: string,
  maxWidthMm: number,
  fontSize: number,
  bold = false,
  font: "helvetica" | "courier" | "times" = "helvetica",
): { lines: string[]; isUnicode: boolean } => {
  const text = String(rawText ?? "");
  const isUnicode = needsUnicodeRaster(text);
  if (isUnicode) {
    return {
      lines: renderWrappedUnicodeLines(text, maxWidthMm, fontSize, bold),
      isUnicode: true,
    };
  }
  const normalized = normalizePdfText(text);
  pdf.setFont(font, bold ? "bold" : "normal");
  pdf.setFontSize(fontSize);
  const rawSplit: string[] = pdf.splitTextToSize(normalized, maxWidthMm);
  // Extra safeguard against unspaced/long tokens exceeding maxWidthMm
  const safeLines: string[] = [];
  for (const seg of rawSplit) {
    if (pdf.getTextWidth(seg) <= maxWidthMm + 0.5) {
      safeLines.push(seg);
    } else {
      let chunk = "";
      for (const ch of seg) {
        const next = chunk + ch;
        if (pdf.getTextWidth(next) <= maxWidthMm || !chunk) {
          chunk = next;
        } else {
          safeLines.push(chunk);
          chunk = ch;
        }
      }
      if (chunk) safeLines.push(chunk);
    }
  }
  return {
    lines: safeLines.length > 0 ? safeLines : [""],
    isUnicode: false,
  };
};

const drawWrappedBlock = (
  pdf: jsPDF,
  wrapped: { lines: string[]; isUnicode: boolean },
  x: number,
  y: number,
  lineHeight: number,
  options: {
    fontSize: number;
    color?: [number, number, number];
    bold?: boolean;
    font?: "helvetica" | "courier" | "times";
    baseline?: "top" | "middle" | "alphabetic" | "bottom";
  },
): void => {
  const rgb = options.color || [15, 23, 42];
  if (wrapped.isUnicode) {
    wrapped.lines.forEach((line, idx) => {
      drawTextSmart(pdf, line, x, y + idx * lineHeight, options);
    });
    return;
  }
  pdf.setFont(options.font || "helvetica", options.bold ? "bold" : "normal");
  pdf.setFontSize(options.fontSize);
  pdf.setTextColor(rgb[0], rgb[1], rgb[2]);
  wrapped.lines.forEach((line, idx) => {
    pdf.text(line, x, y + idx * lineHeight, {
      baseline: options.baseline || "alphabetic",
    });
  });
};

const drawServiceReportFrame = (pdf: jsPDF): void => {
  // Balanced A4 margins (12mm left/right, 10mm top/bottom) so both Page 1 bottom and Page 2 top have clean margins
  pdf.setFillColor(255, 253, 243);
  pdf.setDrawColor(15, 23, 42);
  pdf.setLineWidth(0.55);
  pdf.roundedRect(12, 10, 186, 277, 3.2, 3.2, "FD");

  // Centered faint red 5-point star watermark (#ED1C24, 0.06 opacity) strictly behind all content cards
  try {
    const GStateCtor = (pdf as any).GState;
    if (typeof GStateCtor === "function" && typeof (pdf as any).saveGraphicsState === "function") {
      (pdf as any).saveGraphicsState();
      (pdf as any).setGState(new GStateCtor({ opacity: 0.06 }));
      drawVectorStar(pdf, 105, 148.5, 58, [237, 28, 36]);
      (pdf as any).restoreGraphicsState();
      return;
    }
  } catch {
    // Fallback below if GState isn't available
  }
  drawVectorStar(pdf, 105, 148.5, 58, [253, 240, 237]);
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
 * Generates an exact, crisp vector A4 Portrait PDF matching the reference
 * Treatment Report layout with clean Page 1 bottom margin, Page 2 top margin,
 * and zero text overflow outside any container.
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

  const marginLeft = 16.5;
  const contentW = 177;
  const pageBottomLimit = 282.5;
  const startYOnPage = 14.5;

  drawServiceReportFrame(pdf);
  let y = startYOnPage;

  const startNewPage = () => {
    pdf.addPage("a4", "portrait");
    drawServiceReportFrame(pdf);
    y = startYOnPage;
  };

  const ensureSpace = (neededH: number) => {
    if (y + neededH > pageBottomLimit) {
      startNewPage();
    }
  };

  // ==================== 1. HEADER BLOCK ====================
  const headerH = 27;
  pdf.setFillColor(255, 255, 255);
  pdf.setDrawColor(71, 85, 105);
  pdf.setLineWidth(0.32);
  pdf.rect(marginLeft, y, contentW, headerH, "FD");

  // Left metadata column (uniform 27mm value boxes aligned across SL. No, Date, Contract)
  const metaLabelX = marginLeft + 2.8;
  const metaBoxX = marginLeft + 15.8;
  const metaBoxW = 27.0;
  const slNo = extractDisplaySerial(report);

  drawTextSmart(pdf, "SL. No", metaLabelX, y + 4.4, {
    fontSize: 7.4,
    bold: false,
    font: "helvetica",
    color: [100, 116, 139],
    baseline: "middle",
  });
  pdf.setFillColor(254, 252, 232);
  pdf.setDrawColor(252, 165, 165);
  pdf.setLineWidth(0.3);
  pdf.roundedRect(metaBoxX, y + 2.0, metaBoxW, 4.6, 0.9, 0.9, "FD");
  drawTextSmart(pdf, slNo, metaBoxX + metaBoxW / 2, y + 4.4, {
    fontSize: slNo.length > 9 ? 6.8 : 7.8,
    bold: true,
    font: "courier",
    color: [220, 38, 38],
    align: "center",
    baseline: "middle",
  });

  drawTextSmart(pdf, "Date:", metaLabelX, y + 10.2, {
    fontSize: 7.4,
    bold: false,
    color: [100, 116, 139],
    baseline: "middle",
  });
  pdf.setFillColor(255, 255, 255);
  pdf.setDrawColor(203, 213, 225);
  pdf.setLineWidth(0.25);
  pdf.roundedRect(metaBoxX, y + 7.8, metaBoxW, 4.5, 0.9, 0.9, "FD");
  drawTextSmart(pdf, String(report.dateOfOperation || (report as any).date || "—").slice(0, 16), metaBoxX + metaBoxW / 2, y + 10.1, {
    fontSize: 7.5,
    bold: true,
    font: "courier",
    color: [15, 23, 42],
    align: "center",
    baseline: "middle",
  });

  drawTextSmart(pdf, "Contract:", metaLabelX, y + 15.8, {
    fontSize: 7.4,
    bold: false,
    color: [100, 116, 139],
    baseline: "middle",
  });
  pdf.setFillColor(255, 255, 255);
  pdf.setDrawColor(203, 213, 225);
  pdf.roundedRect(metaBoxX, y + 13.4, metaBoxW, 4.5, 0.9, 0.9, "FD");
  drawTextSmart(
    pdf,
    (String(report.contractNo || "").trim() || "Optional").slice(0, 16),
    metaBoxX + metaBoxW / 2,
    y + 15.7,
    {
      fontSize: 7.1,
      bold: true,
      font: "courier",
      color: [15, 23, 42],
      align: "center",
      baseline: "middle",
    },
  );

  // Center Brand Block (Star + Arabic + AL WAFA STAR Pest Control Services + Division Pill)
  const brandCenterX = marginLeft + contentW / 2 + 4;
  drawVectorStar(pdf, brandCenterX - 30, y + 9.2, 4.0, [237, 28, 36]);

  const arabicImg = renderTextLineImage("نجمة الوفاء", 10.2, "#020617", true);
  pdf.addImage(
    arabicImg.dataUrl,
    "PNG",
    brandCenterX - 23.5,
    y + 1.5,
    arabicImg.widthMm,
    arabicImg.heightMm,
  );

  drawTextSmart(pdf, "AL WAFA STAR", brandCenterX - 23, y + 9.4, {
    fontSize: 9.2,
    bold: true,
    font: "courier",
    color: [237, 28, 36],
    baseline: "middle",
  });
  drawTextSmart(pdf, "Pest Control Services", brandCenterX + 3.5, y + 9.4, {
    fontSize: 8.0,
    bold: true,
    color: [237, 28, 36],
    baseline: "middle",
  });

  // Black/Gold Pill
  const pillW = 39;
  const pillH = 4.2;
  const pillX = brandCenterX - 15;
  const pillY = y + 12.7;
  pdf.setFillColor(15, 23, 42);
  pdf.setDrawColor(51, 65, 85);
  pdf.setLineWidth(0.25);
  pdf.roundedRect(pillX, pillY, pillW, pillH, 2.1, 2.1, "FD");
  drawTextSmart(pdf, "PEST CONTROL DIVISION", pillX + pillW / 2, pillY + pillH / 2 + 0.15, {
    fontSize: 6.2,
    bold: true,
    font: "courier",
    color: [250, 204, 21],
    align: "center",
    baseline: "middle",
  });

  // Divider above TREATMENT REPORT Dark Banner
  pdf.setDrawColor(203, 213, 225);
  pdf.setLineWidth(0.22);
  pdf.line(marginLeft + 2, y + 18.9, marginLeft + contentW - 2, y + 18.9);

  // TREATMENT REPORT Dark Banner
  const bannerY = y + 20.2;
  pdf.setFillColor(15, 23, 42);
  pdf.rect(marginLeft + 2, bannerY, contentW - 4, 5.2, "F");
  drawTextSmart(pdf, "TREATMENT REPORT", marginLeft + contentW / 2, bannerY + 2.7, {
    fontSize: 9.0,
    bold: true,
    font: "times",
    color: [255, 255, 255],
    align: "center",
    baseline: "middle",
  });

  y += headerH + 2.4;

  // ==================== 2. CLIENT & DETAILS SECTION (FULL-WIDTH STACKED) ====================
  const facilityNameStr = resolveFacilityName(report).toUpperCase();
  const addressStr = String(report.address || report.emirate || "DUBAI").toUpperCase();
  const mobileStr = String(report.mobile || "+971 50 0000000");
  const emailStr = String(report.email || "pestcontrol@alwafagroupuae.com");
  const startTimeStr = String(report.startTime || "N/A").toUpperCase();
  const endTimeStr = String(report.endTime || "N/A").toUpperCase();

  const stackedValX = marginLeft + 34.5;
  const stackedValMaxW = contentW - 37.5;

  const clientWrapped = wrapTextConsistent(pdf, facilityNameStr, stackedValMaxW, 7.6, true, "helvetica");
  const mobileWrapped = wrapTextConsistent(pdf, mobileStr, stackedValMaxW, 7.5, true, "helvetica");
  const startWrapped = wrapTextConsistent(pdf, startTimeStr, stackedValMaxW, 7.5, true, "helvetica");
  const addrWrapped = wrapTextConsistent(pdf, addressStr, stackedValMaxW, 7.6, true, "helvetica");
  const emailWrapped = wrapTextConsistent(pdf, emailStr, stackedValMaxW, 7.5, true, "helvetica");
  const endWrapped = wrapTextConsistent(pdf, endTimeStr, stackedValMaxW, 7.5, true, "helvetica");

  const clientLineH = 3.35;
  const rowGap = 1.15;
  const topPanelH =
    3.6 +
    (clientWrapped.lines.length + mobileWrapped.lines.length + startWrapped.lines.length) * clientLineH +
    rowGap * 2 +
    1.8;
  const bottomPanelH =
    3.6 +
    (addrWrapped.lines.length + emailWrapped.lines.length + endWrapped.lines.length) * clientLineH +
    rowGap * 2 +
    1.8;
  const clientBoxH = topPanelH + bottomPanelH;

  pdf.setFillColor(255, 255, 255);
  pdf.setDrawColor(71, 85, 105);
  pdf.setLineWidth(0.32);
  pdf.rect(marginLeft, y, contentW, clientBoxH, "FD");
  pdf.line(marginLeft, y + topPanelH, marginLeft + contentW, y + topPanelH);

  // Top Stacked Panel: CLIENT NAME, CONTACT NO., TIME START
  let cy = y + 3.9;
  drawTextSmart(pdf, "CLIENT NAME:", marginLeft + 2.8, cy, {
    fontSize: 7.2,
    bold: true,
    color: [100, 116, 139],
  });
  drawWrappedBlock(pdf, clientWrapped, stackedValX, cy, clientLineH, {
    fontSize: 7.6,
    bold: true,
    color: [15, 23, 42],
  });

  cy += clientWrapped.lines.length * clientLineH + rowGap;
  drawTextSmart(pdf, "CONTACT NO. (OPT):", marginLeft + 2.8, cy, {
    fontSize: 7.0,
    bold: true,
    color: [100, 116, 139],
  });
  drawWrappedBlock(pdf, mobileWrapped, stackedValX, cy, clientLineH, {
    fontSize: 7.5,
    bold: true,
    color: [30, 41, 59],
  });

  cy += mobileWrapped.lines.length * clientLineH + rowGap;
  drawTextSmart(pdf, "TIME START:", marginLeft + 2.8, cy, {
    fontSize: 7.0,
    bold: true,
    color: [100, 116, 139],
  });
  drawWrappedBlock(pdf, startWrapped, stackedValX, cy, clientLineH, {
    fontSize: 7.5,
    bold: true,
    color: [30, 41, 59],
  });

  // Bottom Stacked Panel: ADDRESS, EMAIL, TIME END
  cy = y + topPanelH + 3.9;
  drawTextSmart(pdf, "ADDRESS:", marginLeft + 2.8, cy, {
    fontSize: 7.2,
    bold: true,
    color: [100, 116, 139],
  });
  drawWrappedBlock(pdf, addrWrapped, stackedValX, cy, clientLineH, {
    fontSize: 7.6,
    bold: true,
    color: [15, 23, 42],
  });

  cy += addrWrapped.lines.length * clientLineH + rowGap;
  drawTextSmart(pdf, "EMAIL (OPT):", marginLeft + 2.8, cy, {
    fontSize: 7.0,
    bold: true,
    color: [100, 116, 139],
  });
  drawWrappedBlock(pdf, emailWrapped, stackedValX, cy, clientLineH, {
    fontSize: 7.5,
    bold: true,
    color: [30, 41, 59],
  });

  cy += emailWrapped.lines.length * clientLineH + rowGap;
  drawTextSmart(pdf, "TIME END:", marginLeft + 2.8, cy, {
    fontSize: 7.0,
    bold: true,
    color: [100, 116, 139],
  });
  drawWrappedBlock(pdf, endWrapped, stackedValX, cy, clientLineH, {
    fontSize: 7.5,
    bold: true,
    color: [15, 23, 42],
  });

  y += clientBoxH + 2.4;

  // ==================== 3. SERVICE CHECKLISTS & TREATMENT SCOPE (FULL-WIDTH STACKED) ====================
  const checklistPanel1H = 18.2;
  const checklistPanel2H = 18.2;
  const checklistH = checklistPanel1H + checklistPanel2H;
  pdf.setFillColor(255, 255, 255);
  pdf.setDrawColor(71, 85, 105);
  pdf.setLineWidth(0.32);
  pdf.rect(marginLeft, y, contentW, checklistH, "FD");
  pdf.line(marginLeft, y + checklistPanel1H, marginLeft + contentW, y + checklistPanel1H);

  drawTextSmart(pdf, "SERVICE CHECKLISTS:", marginLeft + 2.8, y + 3.9, {
    fontSize: 7.5,
    bold: true,
    color: [15, 23, 42],
  });
  drawDashedHorizontalLine(pdf, marginLeft + 2.8, marginLeft + contentW - 2.8, y + 5.2);

  const serviceCategories = [
    "Basic",
    "Follow Up",
    "Call Back",
    "One Time",
    "Replenishing",
    "Free",
    "Sample",
  ];
  const scColW = (contentW - 5.6) / 4;
  serviceCategories.forEach((item, idx) => {
    const row = Math.floor(idx / 4);
    const col = idx % 4;
    const cx = marginLeft + 2.8 + col * scColW;
    const cyChk = y + 6.9 + row * 5.0;
    const isChecked =
      report.categories?.some(
        (c: any) => typeof c === "string" && c.toLowerCase() === item.toLowerCase(),
      ) ||
      report.methods?.some(
        (m: any) => typeof m === "string" && m.toLowerCase() === item.toLowerCase(),
      );
    drawCheckbox(pdf, cx, cyChk, 3.2, !!isChecked, [236, 253, 245], [6, 95, 70]);
    drawTextSmart(pdf, item, cx + 4.2, cyChk + 1.8, {
      fontSize: 7.2,
      bold: true,
      color: [30, 41, 59],
      baseline: "middle",
    });
  });

  const scopeBaseY = y + checklistPanel1H;
  drawTextSmart(pdf, "TREATMENT SCOPE (ABBR):", marginLeft + 2.8, scopeBaseY + 3.9, {
    fontSize: 7.5,
    bold: true,
    color: [15, 23, 42],
  });
  drawDashedHorizontalLine(
    pdf,
    marginLeft + 2.8,
    marginLeft + contentW - 2.8,
    scopeBaseY + 5.2,
  );

  const treatmentScopes = ["GPC", "FICP", "RCP", "TCP", "BCP", "SCP"];
  const colW3 = (contentW - 5.6) / 3;
  treatmentScopes.forEach((item, idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const cx = marginLeft + 2.8 + col * colW3;
    const cyChk = scopeBaseY + 6.9 + row * 5.0;
    const isChecked = report.categories?.some((c: any) => {
      if (!c || typeof c !== "string") return false;
      const lc = c.toLowerCase();
      return (
        lc === item.toLowerCase() ||
        lc === `${item.toLowerCase()} treatment` ||
        lc.startsWith(item.toLowerCase() + " ")
      );
    });
    drawCheckbox(pdf, cx, cyChk, 3.2, !!isChecked, [238, 242, 255], [49, 46, 129]);
    drawTextSmart(pdf, item, cx + 4.2, cyChk + 1.8, {
      fontSize: 7.4,
      bold: true,
      color: [30, 41, 59],
      baseline: "middle",
    });
  });

  y += checklistH + 2.4;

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

  const areaInnerBoxW = contentW - 5;
  const areaTextMaxW = areaInnerBoxW - 7;
  const areaColW = areaTextMaxW / 3;

  type AreaBlock = {
    wrapped: { lines: string[]; isUnicode: boolean };
    fullRow: boolean;
  };
  const areaBlocks: AreaBlock[] = [];

  if (rawAreas.length === 0) {
    const emptyMsg =
      language === "bn"
        ? "কোন কাভারেজ এরিয়া বিবরণী যুক্ত করা নাই।"
        : "No covered area details logged.";
    areaBlocks.push({
      wrapped: wrapTextConsistent(pdf, emptyMsg, areaTextMaxW, 7.2, true, "courier"),
      fullRow: true,
    });
  } else {
    const hasLongProse = rawAreas.some((l) => l.length > 34);
    rawAreas.forEach((line) => {
      const fullRow = hasLongProse || line.length > 30;
      const maxW = fullRow ? areaTextMaxW : areaColW - 3;
      const displayLine = `• ${line}`;
      areaBlocks.push({
        wrapped: wrapTextConsistent(pdf, displayLine, maxW, 7.2, true, "courier"),
        fullRow,
      });
    });
  }

  // Dynamically compute line height so long area notes fit cleanly on Page 1 alongside Sections 1-4
  const totalAreaTextLines = areaBlocks.reduce((s, b) => s + b.wrapped.lines.length, 0);
  const areaLineH = totalAreaTextLines > 16 ? 3.05 : 3.55;

  let innerAreaH = 3.2;
  let colCursor = 0;
  let rowMaxLines = 0;
  for (const blk of areaBlocks) {
    if (blk.fullRow) {
      if (colCursor > 0) {
        innerAreaH += rowMaxLines * areaLineH + 1.2;
        colCursor = 0;
        rowMaxLines = 0;
      }
      innerAreaH += blk.wrapped.lines.length * areaLineH + 1.2;
    } else {
      rowMaxLines = Math.max(rowMaxLines, blk.wrapped.lines.length);
      colCursor++;
      if (colCursor === 3) {
        innerAreaH += rowMaxLines * areaLineH + 1.2;
        colCursor = 0;
        rowMaxLines = 0;
      }
    }
  }
  if (colCursor > 0) {
    innerAreaH += rowMaxLines * areaLineH + 1.2;
  }
  innerAreaH = Math.max(13, innerAreaH + 2.0);
  const coveredBoxH = 9.5 + innerAreaH;

  ensureSpace(coveredBoxH + 2.6);

  pdf.setFillColor(255, 255, 255);
  pdf.setDrawColor(71, 85, 105);
  pdf.setLineWidth(0.32);
  pdf.rect(marginLeft, y, contentW, coveredBoxH, "FD");
  drawTextSmart(pdf, "COVERED AREA DETAILS & FINDINGS:", marginLeft + 2.5, y + 4.2, {
    fontSize: 7.6,
    bold: true,
    color: [15, 23, 42],
  });
  drawDashedHorizontalLine(pdf, marginLeft + 2.5, marginLeft + contentW - 2.5, y + 5.6);

  const areaInnerY = y + 7.2;
  pdf.setFillColor(255, 253, 249);
  pdf.setDrawColor(203, 213, 225);
  pdf.setLineWidth(0.25);
  pdf.roundedRect(marginLeft + 2.5, areaInnerY, areaInnerBoxW, innerAreaH, 1, 1, "FD");

  let curAreaY = areaInnerY + 4.2;
  colCursor = 0;
  rowMaxLines = 0;

  for (const blk of areaBlocks) {
    if (blk.fullRow) {
      if (colCursor > 0) {
        curAreaY += rowMaxLines * areaLineH + 1.2;
        colCursor = 0;
        rowMaxLines = 0;
      }
      drawWrappedBlock(pdf, blk.wrapped, marginLeft + 5.6, curAreaY, areaLineH, {
        fontSize: 7.2,
        bold: true,
        font: "courier",
        color: rawAreas.length === 0 ? [148, 163, 184] : [30, 41, 59],
      });
      curAreaY += blk.wrapped.lines.length * areaLineH + 1.2;
    } else {
      const colX = marginLeft + 5.6 + colCursor * areaColW;
      drawWrappedBlock(pdf, blk.wrapped, colX, curAreaY, areaLineH, {
        fontSize: 7.2,
        bold: true,
        font: "courier",
        color: [30, 41, 59],
      });
      rowMaxLines = Math.max(rowMaxLines, blk.wrapped.lines.length);
      colCursor++;
      if (colCursor === 3) {
        curAreaY += rowMaxLines * areaLineH + 1.2;
        colCursor = 0;
        rowMaxLines = 0;
      }
    }
  }

  y += coveredBoxH + 2.6;

  // ==================== 5. METHOD OF APPLICATION / TREATMENT / EFFICACY (FULL-WIDTH STACKED) ====================
  const methodP1H = 17.5;
  const methodP2H = 12.6;
  const methodP3H = 13.6;
  const methodBoxH = methodP1H + methodP2H + methodP3H;
  ensureSpace(methodBoxH + 2.4);

  pdf.setFillColor(255, 255, 255);
  pdf.setDrawColor(71, 85, 105);
  pdf.setLineWidth(0.32);
  pdf.rect(marginLeft, y, contentW, methodBoxH, "FD");
  pdf.line(marginLeft, y + methodP1H, marginLeft + contentW, y + methodP1H);
  pdf.line(marginLeft, y + methodP1H + methodP2H, marginLeft + contentW, y + methodP1H + methodP2H);

  // Panel 1: Method of Application (4-col grid)
  drawTextSmart(pdf, "METHOD OF APPLICATION:", marginLeft + 2.8, y + 3.9, {
    fontSize: 7.4,
    bold: true,
    color: [15, 23, 42],
  });
  drawDashedHorizontalLine(pdf, marginLeft + 2.8, marginLeft + contentW - 2.8, y + 5.2);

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
  const appColW4 = (contentW - 5.6) / 4;
  appMethods.forEach((item, idx) => {
    const col = idx % 4;
    const row = Math.floor(idx / 4);
    const cx = marginLeft + 2.8 + col * appColW4;
    const cyChk = y + 6.9 + row * 4.8;
    const isChecked = report.methods?.some(
      (m: any) => typeof m === "string" && m.toLowerCase() === item.toLowerCase(),
    );
    drawCheckbox(pdf, cx, cyChk, 3.0, !!isChecked, [236, 253, 245], [6, 95, 70]);
    drawTextSmart(pdf, item, cx + 4.0, cyChk + 1.7, {
      fontSize: 7.2,
      bold: true,
      color: [30, 41, 59],
      baseline: "middle",
    });
  });

  // Panel 2: Method of Treatment (4-col grid)
  const p2Y = y + methodP1H;
  drawTextSmart(pdf, "METHOD OF TREATMENT:", marginLeft + 2.8, p2Y + 3.9, {
    fontSize: 7.4,
    bold: true,
    color: [15, 23, 42],
  });
  drawDashedHorizontalLine(pdf, marginLeft + 2.8, marginLeft + contentW - 2.8, p2Y + 5.2);

  const treatMethods = [
    "Space Treatment",
    "Spot Treatment",
    "Cracks/Crevices",
    "Band Treatment",
  ];
  treatMethods.forEach((item, idx) => {
    const cx = marginLeft + 2.8 + idx * appColW4;
    const cyChk = p2Y + 7.1;
    const isChecked = report.methods?.some(
      (m: any) => typeof m === "string" && m.toLowerCase() === item.toLowerCase(),
    );
    drawCheckbox(pdf, cx, cyChk, 3.0, !!isChecked, [238, 242, 255], [49, 46, 129]);
    drawTextSmart(pdf, item, cx + 4.0, cyChk + 1.7, {
      fontSize: 7.2,
      bold: true,
      color: [30, 41, 59],
      baseline: "middle",
    });
  });

  // Panel 3: Effectiveness / Efficacy + Verified Badge
  const p3Y = y + methodP1H + methodP2H;
  drawTextSmart(pdf, "EFFECTIVENESS / EFFICACY:", marginLeft + 2.8, p3Y + 3.9, {
    fontSize: 7.4,
    bold: true,
    color: [15, 23, 42],
  });
  drawDashedHorizontalLine(pdf, marginLeft + 2.8, marginLeft + contentW - 2.8, p3Y + 5.2);

  const efficacyRatings = ["Residual Treatment", "Knockdown Treatment"];
  efficacyRatings.forEach((item, idx) => {
    const cx = marginLeft + 2.8 + idx * 45;
    const cyChk = p3Y + 7.5;
    const isChecked = report.methods?.some(
      (m: any) => typeof m === "string" && m.toLowerCase() === item.toLowerCase(),
    );
    drawCheckbox(pdf, cx, cyChk, 3.0, !!isChecked, [255, 241, 242], [159, 18, 57]);
    drawTextSmart(pdf, item, cx + 4.0, cyChk + 1.7, {
      fontSize: 7.2,
      bold: true,
      color: [30, 41, 59],
      baseline: "middle",
    });
  });

  // Verified safe formula values box (aligned right in Panel 3)
  const badgeW = 46;
  const badgeX = marginLeft + contentW - badgeW - 2.8;
  const badgeY = p3Y + 6.7;
  pdf.setFillColor(248, 250, 252);
  pdf.setDrawColor(203, 213, 225);
  pdf.setLineWidth(0.25);
  pdf.roundedRect(badgeX, badgeY, badgeW, 4.8, 0.8, 0.8, "FD");
  pdf.setFillColor(217, 119, 6);
  pdf.roundedRect(badgeX + 1.5, badgeY + 1.2, 2.4, 2.4, 0.4, 0.4, "F");
  drawCheckmarkVector(pdf, badgeX + 1.5, badgeY + 1.2, 2.4, [255, 255, 255]);
  drawTextSmart(pdf, "Verified safe formula values", badgeX + 4.8, badgeY + 2.5, {
    fontSize: 6.4,
    bold: false,
    color: [100, 116, 139],
    baseline: "middle",
  });

  y += methodBoxH + 2.4;

  // ==================== 6. SECTION 4: INFESTATION MONITORING TABLE ====================
  const infestationEntries = Object.entries(report.infestation || {});
  const tblX = marginLeft + 2.5;
  const tblW = contentW - 5;
  const colWidths = [tblW * 0.33, tblW * 0.09, tblW * 0.09, tblW * 0.09, tblW * 0.09, tblW * 0.31];

  const preparedInfRows = infestationEntries.map(([key, level]) => {
    const match = key.match(/^([^(]+)(?:\s*\(([^)]+)\))?/);
    const pestName = (match ? match[1].trim() : key).toUpperCase();
    const findingsLocation = (match && match[2] ? match[2].trim() : "N/A").toUpperCase();
    const pestWrapped = wrapTextConsistent(pdf, pestName, colWidths[0] - 4, 7.1, true, "helvetica");
    const locWrapped = wrapTextConsistent(pdf, findingsLocation, colWidths[5] - 4, 7.0, true, "helvetica");
    const lineCnt = Math.max(pestWrapped.lines.length, locWrapped.lines.length);
    const rowH = Math.max(7.2, 3.6 + lineCnt * 3.3);
    return {
      pestWrapped,
      locWrapped,
      currentLevel: String(level || "None").trim().toLowerCase(),
      rowH,
    };
  });

  const totalInfRowsH =
    preparedInfRows.length > 0
      ? preparedInfRows.reduce((s, r) => s + r.rowH, 0)
      : 7.2;
  const infTableH = 16.8 + totalInfRowsH;

  ensureSpace(infTableH + 2.6);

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
      fontSize: 7.6,
      bold: true,
      color: [15, 23, 42],
    },
  );
  drawDashedHorizontalLine(pdf, marginLeft + 2.5, marginLeft + contentW - 2.5, y + 5.6);

  let tblY = y + 7.2;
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
    const tx = align === "center" ? hx + colWidths[i] / 2 : hx + 2.0;
    drawTextSmart(pdf, hText, tx, tblY + headerRowH / 2 + 0.1, {
      fontSize: 6.4,
      bold: true,
      color: [255, 255, 255],
      align,
      baseline: "middle",
    });
    hx += colWidths[i];
  });
  tblY += headerRowH;

  if (preparedInfRows.length > 0) {
    preparedInfRows.forEach((row) => {
      const { pestWrapped, locWrapped, currentLevel, rowH } = row;
      let rx = tblX;
      colWidths.forEach((cw) => {
        pdf.setFillColor(255, 255, 255);
        pdf.setDrawColor(148, 163, 184);
        pdf.setLineWidth(0.22);
        pdf.rect(rx, tblY, cw, rowH, "FD");
        rx += cw;
      });

      const pestBlockStartY = tblY + (rowH - pestWrapped.lines.length * 3.3) / 2 + 1.6;
      drawWrappedBlock(pdf, pestWrapped, tblX + 2.0, pestBlockStartY, 3.3, {
        fontSize: 7.1,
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

      const locBlockStartY = tblY + (rowH - locWrapped.lines.length * 3.3) / 2 + 1.6;
      drawWrappedBlock(pdf, locWrapped, lx + 2.0, locBlockStartY, 3.3, {
        fontSize: 7.0,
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
        fontSize: 7.4,
        bold: false,
        color: [148, 163, 184],
        align: "center",
        baseline: "middle",
      },
    );
  }

  y += infTableH + 2.6;

  // ==================== 7. SECTION 5: CHEMICAL DOSAGES ====================
  if (pdf.getNumberOfPages() === 1) {
    startNewPage();
  }
  const chemicals = Array.isArray(report.chemicals) ? report.chemicals : [];
  const chemTblX = marginLeft + 3.2;
  const chemTblW = contentW - 6.4;
  const chemCols = [chemTblW * 0.5, chemTblW * 0.3, chemTblW * 0.2];

  const preparedChemRows = chemicals.map((chem: any) => {
    const nameW = wrapTextConsistent(pdf, String(chem.name || "").toUpperCase(), chemCols[0] - 4, 7.5, true, "helvetica");
    const dilW = wrapTextConsistent(pdf, String(chem.dilution || "N/A"), chemCols[1] - 4, 7.4, false, "courier");
    const qtyW = wrapTextConsistent(pdf, String(chem.used || "N/A"), chemCols[2] - 4, 7.4, true, "courier");
    const lineCnt = Math.max(nameW.lines.length, dilW.lines.length, qtyW.lines.length);
    const rowH = Math.max(6.8, 3.4 + lineCnt * 3.3);
    return { nameW, dilW, qtyW, rowH };
  });

  const totalChemRowsH =
    preparedChemRows.length > 0
      ? preparedChemRows.reduce((s, r) => s + r.rowH, 0)
      : 6.8;
  const chemBoxH = 18.2 + totalChemRowsH;
  ensureSpace(chemBoxH + 2.8);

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
      fontSize: 7.6,
      bold: true,
      font: "courier",
      color: [67, 56, 202],
    },
  );
  drawDashedHorizontalLine(pdf, marginLeft + 3.2, marginLeft + contentW - 3.2, y + 6.8);

  let chemTblY = y + 8.6;
  const chemHeaders = ["CHEMICAL NAME", "DILUTION RATE", "QTY SPEC"];

  pdf.setFillColor(15, 23, 42);
  pdf.rect(chemTblX, chemTblY, chemTblW, 6.4, "F");
  let chx = chemTblX;
  chemHeaders.forEach((ch, i) => {
    pdf.setDrawColor(30, 41, 59);
    pdf.setLineWidth(0.25);
    pdf.rect(chx, chemTblY, chemCols[i], 6.4, "S");
    drawTextSmart(pdf, ch, chx + 2.2, chemTblY + 3.3, {
      fontSize: 6.6,
      bold: true,
      color: [255, 255, 255],
      baseline: "middle",
    });
    chx += chemCols[i];
  });
  chemTblY += 6.4;

  if (preparedChemRows.length > 0) {
    preparedChemRows.forEach((row) => {
      const { nameW, dilW, qtyW, rowH } = row;
      let crx = chemTblX;
      chemCols.forEach((cw) => {
        pdf.setFillColor(255, 255, 255);
        pdf.setDrawColor(148, 163, 184);
        pdf.setLineWidth(0.22);
        pdf.rect(crx, chemTblY, cw, rowH, "FD");
        crx += cw;
      });

      const nStartY = chemTblY + (rowH - nameW.lines.length * 3.3) / 2 + 1.6;
      drawWrappedBlock(pdf, nameW, chemTblX + 2.2, nStartY, 3.3, {
        fontSize: 7.5,
        bold: true,
        font: "helvetica",
        color: [2, 6, 23],
        baseline: "middle",
      });

      const dStartY = chemTblY + (rowH - dilW.lines.length * 3.3) / 2 + 1.6;
      drawWrappedBlock(pdf, dilW, chemTblX + chemCols[0] + 2.2, dStartY, 3.3, {
        fontSize: 7.4,
        bold: false,
        font: "courier",
        color: [51, 65, 85],
        baseline: "middle",
      });

      const qStartY = chemTblY + (rowH - qtyW.lines.length * 3.3) / 2 + 1.6;
      drawWrappedBlock(pdf, qtyW, chemTblX + chemCols[0] + chemCols[1] + 2.2, qStartY, 3.3, {
        fontSize: 7.4,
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
        fontSize: 7.3,
        bold: false,
        color: [148, 163, 184],
        align: "center",
        baseline: "middle",
      },
    );
  }

  y += chemBoxH + 3.0;

  // ==================== 8. SANITATION & PROOFING CONDITIONS ====================
  // Stacked 2-panel card matching Page 2 design: Title (left) + Radios (right) above full-width cream remarks box
  const condRemMaxW = contentW - 10.0;

  const computeConditionPanel = (remarksText: string) => {
    const wrapped = wrapTextConsistent(
      pdf,
      remarksText || (language === "bn" ? "কোন রিমার্কস বা মন্তব্য নেই।" : "No remarks."),
      condRemMaxW,
      7.2,
      true,
      "courier",
    );
    const remBoxH = Math.max(5.8, wrapped.lines.length * 3.2 + 2.6);
    const panelH = 8.4 + remBoxH + 2.8;
    return { wrapped, remBoxH, panelH };
  };

  const drawConditionPanel = (
    boxY: number,
    title: string,
    selectedVal: string,
    prepared: { wrapped: { lines: string[]; isUnicode: boolean }; remBoxH: number; panelH: number },
    dotRgb: [number, number, number],
  ) => {
    const { wrapped, remBoxH, panelH } = prepared;
    pdf.setFillColor(255, 253, 249);
    pdf.setDrawColor(30, 41, 59);
    pdf.setLineWidth(0.32);
    pdf.rect(marginLeft, boxY, contentW, panelH, "FD");

    const topRowY = boxY + 4.4;
    drawTextSmart(pdf, title, marginLeft + 3.2, topRowY, {
      fontSize: 7.3,
      bold: true,
      color: [15, 23, 42],
      baseline: "middle",
    });

    // Right-aligned radio options
    const opts = ["Poor", "Satisfactory", "Good"];
    let ox = marginLeft + contentW - 60.5;
    opts.forEach((opt) => {
      const isSelected = (selectedVal || "Good").toLowerCase() === opt.toLowerCase();
      pdf.setFillColor(255, 255, 255);
      pdf.setDrawColor(148, 163, 184);
      pdf.setLineWidth(0.25);
      pdf.circle(ox + 1.5, topRowY, 1.5, "FD");
      if (isSelected) {
        pdf.setFillColor(dotRgb[0], dotRgb[1], dotRgb[2]);
        pdf.circle(ox + 1.5, topRowY, 0.92, "F");
      }
      drawTextSmart(pdf, opt, ox + 3.8, topRowY + 0.1, {
        fontSize: 7.2,
        bold: true,
        color: isSelected ? [15, 23, 42] : [100, 116, 139],
        baseline: "middle",
      });
      ox += opt === "Satisfactory" ? 23.5 : 15.5;
    });

    const remY = boxY + 7.4;
    const remX = marginLeft + 3.2;
    const remW = contentW - 6.4;
    pdf.setFillColor(255, 253, 243);
    pdf.setDrawColor(203, 213, 225);
    pdf.setLineWidth(0.25);
    pdf.roundedRect(remX, remY, remW, remBoxH, 1.0, 1.0, "FD");

    const textStartY = remY + (remBoxH - wrapped.lines.length * 3.2) / 2 + 1.6;
    drawWrappedBlock(pdf, wrapped, remX + 2.2, textStartY, 3.2, {
      fontSize: 7.2,
      bold: true,
      font: "courier",
      color: [15, 23, 42],
      baseline: "middle",
    });

    return panelH;
  };

  const sanPrep = computeConditionPanel(report.sanitationRemarks || "");
  const proPrep = computeConditionPanel(report.proofingRemarks || "");
  ensureSpace(sanPrep.panelH + proPrep.panelH + 3.5);

  y += drawConditionPanel(
    y,
    "SANITATION CONDITION:",
    report.sanitation || "Good",
    sanPrep,
    [5, 150, 105],
  );
  y += drawConditionPanel(
    y,
    "PROOFING CONDITION:",
    report.proofing || "Good",
    proPrep,
    [79, 70, 229],
  );
  y += 3.5;

  // ==================== 9. SECTION 6: ADVISORIES / RECOMMENDATIONS ====================
  const rawRecField: any = report.recommendations;
  const recItems: string[] =
    Array.isArray(rawRecField) && rawRecField.length > 0
      ? rawRecField.map((r: any) => String(r || "").trim()).filter(Boolean)
      : typeof rawRecField === "string" && rawRecField.trim()
        ? [rawRecField.trim()]
        : ["Keep environmental water inlets airtight and sanitization channels active."];

  const recInnerW = contentW - 12.5;
  const recLineH = 3.75;
  const wrappedRecs = recItems.map((raw) =>
    wrapTextConsistent(pdf, raw, recInnerW, 7.9, false, "helvetica"),
  );
  const totalRecLines = wrappedRecs.reduce((sum, r) => sum + r.lines.length, 0);
  const recInnerH = Math.max(12, totalRecLines * recLineH + recItems.length * 1.4 + 4.2);
  const recBoxH = 11.5 + recInnerH;

  ensureSpace(recBoxH + 3.0);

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
      fontSize: 7.6,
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
  wrappedRecs.forEach((wrapped) => {
    drawWrappedBlock(pdf, wrapped, marginLeft + 6.0, ry, recLineH, {
      fontSize: 7.9,
      bold: false,
      font: "helvetica",
      color: [30, 41, 59],
    });
    ry += wrapped.lines.length * recLineH + 1.4;
  });

  y += recBoxH + 3.0;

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
    ensureSpace(billBoxH + 3.0);

    pdf.setFillColor(248, 250, 252);
    pdf.setDrawColor(71, 85, 105);
    pdf.setLineWidth(0.32);
    pdf.roundedRect(marginLeft, y, contentW, billBoxH, 1.5, 1.5, "FD");
    drawTextSmart(pdf, "7. BILLING INVOICE REPORT SUMMARY", marginLeft + 3.2, y + 4.8, {
      fontSize: 7.6,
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
        val: String(report.billing?.invoiceNo || `PC-${report.id}`).slice(0, 18),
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
      drawTextSmart(pdf, bc.label, bx + 2.0, cardY + 3.6, {
        fontSize: 5.8,
        bold: true,
        color: bc.isTotal ? [4, 120, 87] : [148, 163, 184],
      });
      drawTextSmart(pdf, bc.val, bx + 2.0, cardY + 8.3, {
        fontSize: bc.isTotal ? 8.4 : 7.5,
        bold: true,
        font: "courier",
        color: bc.isTotal ? [6, 95, 70] : [15, 23, 42],
      });
    });

    y += billBoxH + 3.0;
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
      fontSize: 7.6,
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
    fontSize: 6.3,
    bold: true,
    color: [100, 116, 139],
    align: "center",
  });
  drawTextSmart(pdf, "ENGINEER & TECHNICIAN SIGNATURE", rightSigX + sigColW / 2, y, {
    fontSize: 6.3,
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
    String(report.contactPerson || "Authorized Officer").slice(0, 38),
    leftSigX + sigColW / 2,
    y,
    {
      fontSize: 7.4,
      bold: true,
      color: [30, 41, 59],
      align: "center",
    },
  );
  drawTextSmart(pdf, "AL WAFA Specialist", rightSigX + sigColW / 2, y, {
    fontSize: 7.4,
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
      fontSize: 6.7,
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
      fontSize: 6.7,
      bold: true,
      font: "times",
      color: [237, 28, 36],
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
