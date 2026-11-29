import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {
  EMIRATE_MAPPING_FACILITIES,
  LocationRegistryItem,
  ReportItem,
  STANDARD_FACILITIES,
} from "../types";

// Configure bundled offline worker for pdfjs-dist
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export type ParsingConfidence = "high" | "medium" | "low";

export interface ParsedChemicalDraft {
  name: string;
  dilution: string;
  used: string;
}

export interface DuplicateMatchInfo {
  matchedReportId: string;
  matchedTicketNo: string;
  matchedDate: string;
  matchedFacility: string;
  reason: string;
  source?: "registry" | "queue";
}

export interface ParsedPdfDraft {
  draftId: string;
  fileName: string;
  fileSizeBytes: number;
  pageCount: number;
  rawText: string;
  isScannedOrImageOnly: boolean;
  confidence: ParsingConfidence;
  confidenceReasons: string[];
  duplicateMatch: DuplicateMatchInfo | null;
  userAllowedDuplicate?: boolean;

  // Editable core fields
  slNo: string;
  dateOfOperation: string;
  startTime: string;
  endTime: string;
  contractNo: string;
  facilityName: string;
  mobile: string;
  email: string;
  address: string;
  emirate: string;
  workStatus: "Completed" | "Partially Completed";

  // Extracted rich fields
  categories: string[];
  areas: string[];
  methods: string[];
  chemicals: ParsedChemicalDraft[];
  technicianName: string;
  sanitation: "Poor" | "Satisfactory" | "Good";
  proofing: "Poor" | "Satisfactory" | "Good";
  sanitationRemarks: string;
  proofingRemarks: string;
  recommendations: string[];
  billingAmount: number;
  isFreeService: boolean;
  reportText: string;
}

const ALL_EMIRATES = [
  "Dubai",
  "Ajman",
  "Sharjah",
  "Umm Al Quwain",
  "Ras Al Khaimah",
  "Fujairah",
  "Abu Dhabi",
] as const;

const SERVICE_CATEGORIES = [
  "Basic",
  "Follow Up",
  "Call Back",
  "One Time",
  "Replenishing",
  "Free",
  "Sample",
];

const TREATMENT_SCOPES = ["GPC", "FICP", "RCP", "TCP", "BCP", "SCP"];

const KNOWN_METHODS = [
  "Spraying",
  "Trapping",
  "Dusting",
  "Baiting",
  "Repellents",
  "IGR's",
  "ULV",
  "Fogging",
  "Space Treatment",
  "Spot Treatment",
  "Cracks/Crevices",
  "Band Treatment",
  "Residual Treatment",
  "Knockdown Treatment",
];

const cleanNormalized = (s: string): string =>
  String(s || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

export const cleanSerialForId = (slNo: string): string => {
  const cleaned = String(slNo || "")
    .trim()
    .replace(/^REP-/i, "")
    .replace(/[^a-zA-Z0-9]/g, "");
  return cleaned || "IMP";
};

const normalizeDateToIso = (raw: string): string => {
  const s = String(raw || "").trim();
  if (!s) return "";

  // 1. YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = s.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const y = isoMatch[1];
    const m = isoMatch[2].padStart(2, "0");
    const d = isoMatch[3].padStart(2, "0");
    if (Number(m) >= 1 && Number(m) <= 12 && Number(d) >= 1 && Number(d) <= 31) {
      return `${y}-${m}-${d}`;
    }
  }

  // 2. DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = s.match(/(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/);
  if (dmyMatch) {
    let p1 = parseInt(dmyMatch[1], 10);
    let p2 = parseInt(dmyMatch[2], 10);
    let y = dmyMatch[3];
    if (y.length === 2) y = `20${y}`;

    // If second segment > 12, it was MM/DD/YYYY
    let day = p1;
    let month = p2;
    if (p2 > 12 && p1 <= 12) {
      month = p1;
      day = p2;
    }
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }

  // 3. Text month formats: "27 Nov 2026" or "November 27, 2026"
  const parsed = new Date(s);
  if (!isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, "0");
    const d = String(parsed.getDate()).padStart(2, "0");
    if (y >= 2000 && y <= 2099) {
      return `${y}-${m}-${d}`;
    }
  }

  return "";
};

const detectEmirateFromSignals = (
  text: string,
  fileName: string,
  facilityName: string,
  address: string,
  locations: LocationRegistryItem[],
): string => {
  const facilityNorm = cleanNormalized(facilityName);
  const addrLower = String(address || "").toLowerCase();
  const combinedLower = `${facilityName} ${address} ${fileName} ${text}`.toLowerCase();

  // 1. Exact or partial match in Locations Registry
  if (facilityNorm) {
    const exactLoc = locations.find(
      (loc) => loc?.name && cleanNormalized(loc.name) === facilityNorm,
    );
    if (exactLoc?.emirate) return exactLoc.emirate;

    const partialLoc = locations.find(
      (loc) =>
        loc?.name &&
        cleanNormalized(loc.name).length > 4 &&
        (facilityNorm.includes(cleanNormalized(loc.name)) ||
          cleanNormalized(loc.name).includes(facilityNorm)),
    );
    if (partialLoc?.emirate) return partialLoc.emirate;
  }

  // 2. Match against built-in EMIRATE_MAPPING_FACILITIES
  const mapEntries = Object.entries(EMIRATE_MAPPING_FACILITIES);
  for (const [regionKey, facList] of mapEntries) {
    for (const f of facList) {
      const fNorm = cleanNormalized(f);
      if (facilityNorm && fNorm && (facilityNorm.includes(fNorm) || fNorm.includes(facilityNorm))) {
        const proper = ALL_EMIRATES.find(
          (em) => em.toLowerCase() === regionKey.toLowerCase(),
        );
        if (proper) return proper;
        if (regionKey.toLowerCase() === "al dhaid") return "Sharjah";
      }
    }
  }

  // 3. Explicit Emirate hints in Address or Facility Name first (higher priority than generic footer address)
  const checkExplicit = (target: string): string | null => {
    if (/\bumm\s+al\s+quwain\b|\buaq\b/i.test(target)) return "Umm Al Quwain";
    if (/\bras\s+al\s+khaimah\b|\brak\b/i.test(target)) return "Ras Al Khaimah";
    if (/\bfujairah\b|\bdibba\b|\bkhorfakkan\b/i.test(target)) {
      if (/\bkhorfakkan\b/i.test(target)) return "Sharjah";
      return "Fujairah";
    }
    if (/\bsharjah\b|\bkalba\b|\bal\s+dhaid\b|\bdhaid\b|\bmadam\b|\bmaliha\b/i.test(target))
      return "Sharjah";
    if (/\bajman\b|\bmushairif\b|\bhamidiya\b|\bhamidiyah\b|\bal\s+jurf\b|\bmanama\b/i.test(target))
      return "Ajman";
    if (/\babu\s+dhabi\b|\bal\s+ain\b/i.test(target)) return "Abu Dhabi";
    if (/\bdubai\b/i.test(target)) return "Dubai";
    return null;
  };

  const fromFacOrAddr =
    checkExplicit(facilityName) || checkExplicit(address) || checkExplicit(fileName);
  if (fromFacOrAddr) return fromFacOrAddr;

  // 4. Match STANDARD_FACILITIES keywords
  const stdHit = STANDARD_FACILITIES.find((sf) => {
    const sfNorm = cleanNormalized(sf);
    return facilityNorm && sfNorm && (sfNorm.includes(facilityNorm) || facilityNorm.includes(sfNorm));
  });
  if (stdHit) {
    const hitEm = checkExplicit(stdHit);
    if (hitEm) return hitEm;
  }

  // 5. Fallback to full PDF text (strip company Deira Dubai footer first to avoid false Dubai match)
  const textWithoutFooter = combinedLower
    .replace(/p\.?o\.?\s*box\s*:?\s*181244[^\n]*/gi, "")
    .replace(/deira,\s*dubai\s*-?\s*united\s*arab\s*emirates/gi, "");

  return checkExplicit(textWithoutFooter) || (addrLower.includes("dubai") ? "Dubai" : "Dubai");
};

/**
 * Extracts structured lines page by page using pdfjs-dist with coordinate sorting
 * so two-column boxes and tables keep readable visual line alignment.
 */
export const extractTextFromPdfFile = async (
  file: File,
): Promise<{ rawText: string; pageCount: number }> => {
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(arrayBuffer),
    useSystemFonts: true,
  });
  const pdfDoc = await loadingTask.promise;
  const pageCount = pdfDoc.numPages;
  const pageTexts: string[] = [];

  for (let p = 1; p <= pageCount; p++) {
    const page = await pdfDoc.getPage(p);
    const content = await page.getTextContent();
    const items = (content.items || []) as any[];

    interface LineBucket {
      y: number;
      chunks: { x: number; str: string }[];
    }
    const buckets: LineBucket[] = [];

    for (const item of items) {
      const str = String(item?.str ?? "");
      if (!str.trim() && !item?.hasEOL) continue;
      const transform = item?.transform || [1, 0, 0, 1, 0, 0];
      const x = Number(transform[4] || 0);
      const y = Number(transform[5] || 0);

      let bucket = buckets.find((b) => Math.abs(b.y - y) <= 3.5);
      if (!bucket) {
        bucket = { y, chunks: [] };
        buckets.push(bucket);
      }
      if (str.trim()) {
        bucket.chunks.push({ x, str });
      }
    }

    buckets.sort((a, b) => b.y - a.y);
    const lines = buckets
      .map((b) => {
        b.chunks.sort((c1, c2) => c1.x - c2.x);
        return b.chunks
          .map((c) => c.str.trim())
          .filter(Boolean)
          .join(" ");
      })
      .filter(Boolean);

    pageTexts.push(`--- PAGE ${p} ---\n${lines.join("\n")}`);
  }

  try {
    await pdfDoc.cleanup?.();
    await (pdfDoc as unknown as { destroy?: () => Promise<void> }).destroy?.();
  } catch {
    // ignore cleanup error
  }

  return {
    rawText: pageTexts.join("\n\n"),
    pageCount,
  };
};

const extractSectionBlock = (
  text: string,
  startPatterns: RegExp[],
  endPatterns: RegExp[],
): string => {
  let startIndex = -1;
  for (const pat of startPatterns) {
    const m = pat.exec(text);
    if (m) {
      startIndex = m.index + m[0].length;
      break;
    }
  }
  if (startIndex === -1) return "";

  const tail = text.slice(startIndex);
  let endIndex = tail.length;
  for (const pat of endPatterns) {
    const m = pat.exec(tail);
    if (m && m.index < endIndex) {
      endIndex = m.index;
    }
  }
  return tail.slice(0, endIndex).trim();
};

const parseCheckedTokens = (block: string, candidates: string[]): string[] => {
  if (!block) return [];
  const found: string[] = [];
  const hasExplicitCheckGlyphs = /[✔✓☑■▪]/.test(block);

  for (const cand of candidates) {
    const escaped = cand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (hasExplicitCheckGlyphs) {
      // Check if glyph appears immediately before or right after token on same line
      const checkedBefore = new RegExp(`[✔✓☑■▪]\\s*${escaped}\\b`, "i");
      const checkedBracket = new RegExp(`\\[\\s*[xX✔✓]\\s*\\]\\s*${escaped}\\b`, "i");
      if (checkedBefore.test(block) || checkedBracket.test(block)) {
        found.push(cand);
      }
    }
  }

  return found;
};

export const findDuplicateReportMatch = (
  draft: { slNo: string; dateOfOperation: string; facilityName: string },
  existingReports: ReportItem[],
): DuplicateMatchInfo | null => {
  if (!existingReports || existingReports.length === 0) return null;

  const draftSerial = cleanSerialForId(draft.slNo);
  const hasRealSerial = draftSerial && draftSerial !== "IMP";
  const draftDate = String(draft.dateOfOperation || "").trim();
  const draftFacilityNorm = cleanNormalized(draft.facilityName);

  for (const rep of existingReports) {
    const repTicket = String(rep.ticketNo || "").trim();
    const repIdSerial = String(rep.id || "").split("-")[1] || "";
    const repSerialClean = cleanSerialForId(repTicket || repIdSerial);
    const repDate = String(rep.dateOfOperation || "").trim();
    const repFacilityNorm = cleanNormalized(rep.facilityName || "");
    const source: "registry" | "queue" = (rep as any).__isDraftQueue ? "queue" : "registry";

    const serialMatches =
      hasRealSerial &&
      repSerialClean !== "IMP" &&
      repSerialClean.toLowerCase() === draftSerial.toLowerCase();
    const dateMatches = !!draftDate && !!repDate && draftDate === repDate;
    const minFacLen = Math.min(draftFacilityNorm.length, repFacilityNorm.length);
    const facilityMatches =
      !!draftFacilityNorm &&
      !!repFacilityNorm &&
      (draftFacilityNorm === repFacilityNorm ||
        (minFacLen >= 5 &&
          (draftFacilityNorm.includes(repFacilityNorm) ||
            repFacilityNorm.includes(draftFacilityNorm))));

    if (serialMatches && dateMatches && facilityMatches) {
      return {
        matchedReportId: rep.id,
        matchedTicketNo: repTicket || repIdSerial,
        matchedDate: repDate,
        matchedFacility: rep.facilityName,
        reason: "Exact match on SL. No, Date & Facility",
        source,
      };
    }

    if (dateMatches && facilityMatches) {
      return {
        matchedReportId: rep.id,
        matchedTicketNo: repTicket || repIdSerial,
        matchedDate: repDate,
        matchedFacility: rep.facilityName,
        reason: "Same Facility/Location & Operation Date",
        source,
      };
    }

    if (serialMatches && (dateMatches || facilityMatches)) {
      return {
        matchedReportId: rep.id,
        matchedTicketNo: repTicket || repIdSerial,
        matchedDate: repDate,
        matchedFacility: rep.facilityName,
        reason: dateMatches ? "Matching SL. No & Date" : "Matching SL. No & Facility",
        source,
      };
    }
  }

  return null;
};

export const parsePdfReportToDraft = async (
  file: File,
  existingReports: ReportItem[],
  locations: LocationRegistryItem[],
): Promise<ParsedPdfDraft> => {
  const { rawText, pageCount } = await extractTextFromPdfFile(file);
  const cleanText = rawText.replace(/--- PAGE \d+ ---/g, "").trim();
  const strippedChars = cleanText.replace(/\s+/g, "").length;
  const isScannedOrImageOnly = strippedChars < 45;

  const baseFileName = file.name.replace(/\.pdf$/i, "").trim();
  const fileSerialMatch = baseFileName.match(/\((\d{2,8})\)\s*$/) || baseFileName.match(/#?(\d{3,6})\b/);
  const fileFacilityGuess = baseFileName
    .replace(/\(\d+\)\s*$/, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  // 1. SL. No / Ticket No
  let slNo = "";
  const slMatch =
    cleanText.match(/SL\.?\s*No\.?\s*[:#-]?\s*([A-Z0-9-]{2,16})/i) ||
    cleanText.match(/TICKET\s*NO\.?\s*[:#-]?\s*([A-Z0-9-]{2,16})/i) ||
    cleanText.match(/SERIAL\s*(?:NO\.?)?\s*[:#-]?\s*([A-Z0-9-]{2,16})/i) ||
    cleanText.match(/\bREP-(\d{2,10})(?:-\d+)?\b/i);
  if (slMatch?.[1]) {
    slNo = slMatch[1].trim();
  } else if (fileSerialMatch?.[1]) {
    slNo = fileSerialMatch[1].trim();
  }

  // 2. Date of Operation
  let dateOfOperation = "";
  const datePatterns = [
    /DATE\s*(?:OF\s*OPERATION|OF\s*VISIT)?\s*[:#-]?\s*(\d{4}[-/]\d{1,2}[-/]\d{1,2})/i,
    /DATE\s*(?:OF\s*OPERATION|OF\s*VISIT)?\s*[:#-]?\s*(\d{1,2}[-/]\d{1,2}[-/]\d{2,4})/i,
    /DATE\s*(?:OF\s*OPERATION|OF\s*VISIT)?\s*[:#-]?\s*([A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})/i,
    /\b(20\d{2}[-/]\d{2}[-/]\d{2})\b/,
    /\b(\d{2}[-/]\d{2}[-/]20\d{2})\b/,
  ];
  for (const pat of datePatterns) {
    const m = cleanText.match(pat);
    if (m?.[1]) {
      const normalized = normalizeDateToIso(m[1]);
      if (normalized) {
        dateOfOperation = normalized;
        break;
      }
    }
  }
  if (!dateOfOperation) {
    dateOfOperation = new Date().toISOString().split("T")[0];
  }

  // 3. Start Time & End Time & Contract No
  const startTimeMatch = cleanText.match(
    /(?:TIME\s*START|START\s*TIME)\s*[:#-]?\s*(\d{1,2}:\d{2}(?:\s*(?:AM|PM))?)/i,
  );
  const endTimeMatch = cleanText.match(
    /(?:TIME\s*END|END\s*TIME)\s*[:#-]?\s*(\d{1,2}:\d{2}(?:\s*(?:AM|PM))?)/i,
  );
  const startTime = startTimeMatch?.[1]?.trim().toUpperCase() || "09:00 AM";
  const endTime = endTimeMatch?.[1]?.trim().toUpperCase() || "10:00 AM";

  const contractMatch = cleanText.match(/CONTRACT(?:\s*NO\.?)?\s*[:#-]?\s*([A-Z0-9][A-Z0-9/-]{2,24})/i);
  const contractNo = contractMatch?.[1]?.trim() || "CON-PRE-2026";

  // 4. Client / Facility Name, Phone, Email, Address
  let facilityName = "";
  const clientLineMatch =
    cleanText.match(/CLIENT\s*NAME\s*[:#-]?\s*(.+?)(?=\s+ADDRESS\s*:|\s+CONTACT|\s+EMAIL|\n|$)/i) ||
    cleanText.match(/FACILITY\s*NAME\s*[:#-]?\s*(.+?)(?=\s+ADDRESS\s*:|\n|$)/i) ||
    cleanText.match(/\bTO\s*:\s*(.+?)(?=\s+TYPE\s+OF\s+VISIT|\n|$)/i);
  if (clientLineMatch?.[1]) {
    facilityName = clientLineMatch[1].trim();
  }
  if (!facilityName || facilityName.length < 2) {
    facilityName = fileFacilityGuess || "Imported Medical Facility";
  }

  const addressMatch = cleanText.match(
    /ADDRESS\s*[:#-]?\s*(.+?)(?=\s+EMAIL|\s+CONTACT|\s+TIME\s*START|\n|$)/i,
  );
  let address = addressMatch?.[1]?.trim() || "";

  const phoneMatch = cleanText.match(
    /(?:CONTACT\s*NO\.?(?:\s*\(OPT\))?|MOBILE|PHONE)\s*[:#-]?\s*(\+?\d[\d\s()-]{6,18}\d)/i,
  );
  let mobile = phoneMatch?.[1]?.trim() || "+971 50 0000000";
  if (/04-?295973[12]/.test(mobile)) {
    mobile = "+971 50 0000000";
  }

  const emailWithoutFooter = cleanText.replace(
    /wafastaruae@yahoo\.com/gi,
    "",
  );
  const emailMatch = emailWithoutFooter.match(
    /EMAIL(?:\s*\(OPT\))?\s*[:#-]?\s*([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i,
  );
  const email = emailMatch?.[1]?.trim() || "pestcontrol@alwafagroupuae.com";

  // 5. Emirate Detection
  const emirate = detectEmirateFromSignals(
    cleanText,
    file.name,
    facilityName,
    address,
    locations,
  );
  if (!address) {
    address = emirate;
  }

  // 6. Categories & Treatment Scope
  const serviceBlock = extractSectionBlock(
    cleanText,
    [/SERVICE\s*CHECKLISTS?\s*:?/i],
    [/TREATMENT\s*SCOPE/i, /COVERED\s*AREA/i],
  );
  const scopeBlock = extractSectionBlock(
    cleanText,
    [/TREATMENT\s*SCOPE(?:\s*\(ABBR\))?\s*:?/i],
    [/COVERED\s*AREA/i, /METHOD\s*OF\s*APPLICATION/i],
  );
  const parsedCategories = [
    ...parseCheckedTokens(serviceBlock, SERVICE_CATEGORIES),
    ...parseCheckedTokens(scopeBlock, TREATMENT_SCOPES),
  ];
  const categories =
    parsedCategories.length > 0 ? Array.from(new Set(parsedCategories)) : ["GPC"];

  // 7. Covered Areas
  const areasBlock = extractSectionBlock(
    cleanText,
    [/COVERED\s*AREA\s*DETAILS(?:\s*&\s*FINDINGS)?\s*:?/i],
    [/METHOD\s*OF\s*APPLICATION/i, /4\.\s*INFESTATION/i],
  );
  const areas = areasBlock
    ? areasBlock
        .split(/\n|•/)
        .map((line) => line.trim())
        .filter(
          (line) =>
            line.length > 2 &&
            !/^no covered area details/i.test(line),
        )
    : [];

  // 8. Methods
  const methodBlock = extractSectionBlock(
    cleanText,
    [/METHOD\s*OF\s*APPLICATION\s*:?/i],
    [/4\.\s*INFESTATION/i, /5\.\s*CHEMICAL/i],
  );
  const parsedMethods = parseCheckedTokens(methodBlock, KNOWN_METHODS);
  const methods = parsedMethods.length > 0 ? parsedMethods : ["Spraying"];

  // 9. Chemicals
  const chemBlock = extractSectionBlock(
    cleanText,
    [/QTY\s*SPEC/i, /5\.\s*CHEMICAL\s*DOSAGES[^\n]*/i],
    [/SANITATION\s*CONDITION/i, /6\.\s*OPERATIONAL/i],
  );
  const chemicals: ParsedChemicalDraft[] = [];
  if (chemBlock) {
    const chemLines = chemBlock
      .split("\n")
      .map((l) => l.trim())
      .filter(
        (l) =>
          l &&
          !/^CHEMICAL\s*NAME/i.test(l) &&
          !/^no\s*chemical/i.test(l) &&
          !/^5\.\s*CHEMICAL/i.test(l),
      );
    for (const row of chemLines) {
      // Typical row: "COMMAND 2.0 MC 10ml / 1 L 200ml" or "TOPBAIT MAX N/A 10g"
      const m = row.match(
        /^(.+?)\s+((?:\d+(?:\.\d+)?\s*(?:ml|g|l|kg)\s*\/\s*\d+(?:\.\d+)?\s*(?:ml|l|g|kg)|N\/A|Ready\s*to\s*use))\s+(\S+(?:\s*(?:ml|g|l|kg|pcs))?)$/i,
      );
      if (m) {
        chemicals.push({
          name: m[1].trim(),
          dilution: m[2].trim(),
          used: m[3].trim(),
        });
      } else {
        const parts = row.split(/\s{2,}/).filter(Boolean);
        if (parts.length >= 2) {
          chemicals.push({
            name: parts[0],
            dilution: parts[1] || "N/A",
            used: parts[2] || "As required",
          });
        }
      }
    }
  }

  // 10. Sanitation & Proofing
  const sanitationMatch = cleanText.match(/SANITATION\s*CONDITION\s*:?[\s\S]{0,80}?\b(Poor|Satisfactory|Good)\b/i);
  const proofingMatch = cleanText.match(/PROOFING\s*CONDITION\s*:?[\s\S]{0,80}?\b(Poor|Satisfactory|Good)\b/i);
  const sanitation = (sanitationMatch?.[1]
    ? sanitationMatch[1][0].toUpperCase() + sanitationMatch[1].slice(1).toLowerCase()
    : "Good") as "Poor" | "Satisfactory" | "Good";
  const proofing = (proofingMatch?.[1]
    ? proofingMatch[1][0].toUpperCase() + proofingMatch[1].slice(1).toLowerCase()
    : "Good") as "Poor" | "Satisfactory" | "Good";

  // 11. Recommendations
  const recBlock = extractSectionBlock(
    cleanText,
    [/6\.\s*OPERATIONAL\s*COMPLIANCE\s*ADVISORIES[^\n]*/i, /RECOMMENDATIONS\s*:?/i],
    [/7\.\s*BILLING/i, /8\.\s*OFFICIAL\s*STAMP/i],
  );
  const recommendations = recBlock
    ? recBlock
        .split(/\n/)
        .map((l) => l.trim())
        .filter((l) => l.length > 3)
    : ["Keep environmental water inlets airtight and sanitization channels active."];

  // 12. Technician Name
  let technicianName = "AL WAFA Specialist";
  const techMatch =
    cleanText.match(/TECHNICIAN\s*NAME\s*[:#-]?\s*([A-Za-z .]{2,40})/i) ||
    cleanText.match(/PREPARED\s*BY\s*[:#-]?\s*(?:ENGINEER\s*)?([A-Za-z .]{2,40})/i);
  if (techMatch?.[1]) {
    technicianName = techMatch[1].trim();
  } else if (/AL\s*WAFA\s*Specialist/i.test(cleanText)) {
    technicianName = "AL WAFA Specialist";
  }

  // 13. Billing
  let billingAmount = 0;
  let isFreeService = true;
  if (!/Complimentary\s*Service|No\s*Charge/i.test(cleanText)) {
    const billMatch =
      cleanText.match(/TOTAL\s*SECURE\s*CHARGE[^\d]{0,20}(\d+(?:\.\d+)?)\s*AED/i) ||
      cleanText.match(/SUBTOTAL\s*AMOUNT[^\d]{0,20}(\d+(?:\.\d+)?)\s*AED/i);
    if (billMatch?.[1]) {
      const amt = parseFloat(billMatch[1]);
      if (!isNaN(amt) && amt > 0) {
        billingAmount = amt;
        isFreeService = false;
      }
    }
  }

  // 14. Work Status
  const workStatus: "Completed" | "Partially Completed" =
    /Partially\s*Completed/i.test(cleanText) ? "Partially Completed" : "Completed";

  // 15. Confidence scoring
  const confidenceReasons: string[] = [];
  let score = 0;
  if (isScannedOrImageOnly) {
    confidenceReasons.push("Scanned or image-only PDF (no selectable text)");
  } else {
    if (slNo) {
      score += 2;
      confidenceReasons.push("SL. No extracted");
    }
    if (dateOfOperation && datePatterns.some((p) => p.test(cleanText))) {
      score += 2;
      confidenceReasons.push("Date parsed");
    }
    if (clientLineMatch?.[1]) {
      score += 2;
      confidenceReasons.push("Client name matched");
    }
    if (areas.length > 0 || chemicals.length > 0) {
      score += 2;
      confidenceReasons.push("Service details extracted");
    }
  }

  const confidence: ParsingConfidence = isScannedOrImageOnly
    ? "low"
    : score >= 6
      ? "high"
      : score >= 3
        ? "medium"
        : "low";

  const duplicateMatch = findDuplicateReportMatch(
    { slNo, dateOfOperation, facilityName },
    existingReports,
  );

  return {
    draftId: `DRAFT-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    fileName: file.name,
    fileSizeBytes: file.size,
    pageCount,
    rawText: rawText || "(No selectable text found in this PDF)",
    isScannedOrImageOnly,
    confidence,
    confidenceReasons,
    duplicateMatch,
    slNo,
    dateOfOperation,
    startTime,
    endTime,
    contractNo,
    facilityName,
    mobile,
    email,
    address,
    emirate,
    workStatus,
    categories,
    areas,
    methods,
    chemicals,
    technicianName,
    sanitation,
    proofing,
    sanitationRemarks: "No remarks.",
    proofingRemarks: "No remarks.",
    recommendations,
    billingAmount,
    isFreeService,
    reportText: areas.length > 0 ? areas.join("\n") : `Imported from PDF: ${file.name}`,
  };
};

export const convertDraftToReportItem = (
  draft: ParsedPdfDraft,
  loggedInUser?: any,
  indexOffset = 0,
): ReportItem => {
  const cleanSerial = cleanSerialForId(draft.slNo);
  const uniqueSuffix = `${Date.now().toString().slice(-4)}${String(indexOffset).padStart(2, "0")}`;
  const generatedId = `REP-${cleanSerial}-${uniqueSuffix}`;
  const vat = draft.isFreeService ? 0 : parseFloat((draft.billingAmount * 0.05).toFixed(2));
  const total = draft.isFreeService ? 0 : parseFloat((draft.billingAmount + vat).toFixed(2));

  return {
    id: generatedId,
    facilityName: draft.facilityName.trim() || "Imported Medical Facility",
    clientId: `ALW-IMP-${cleanSerial}`,
    contractNo: draft.contractNo.trim() || "CON-PRE-2026",
    branchName: draft.emirate || "Dubai",
    facilityType: draft.workStatus,
    emirate: draft.emirate || "Dubai",
    address: draft.address.trim() || draft.emirate || "Dubai",
    contactPerson: "Authorized Officer",
    mobile: draft.mobile.trim() || "+971 50 0000000",
    whatsapp: draft.mobile.trim() || "+971 50 0000000",
    email: draft.email.trim() || "pestcontrol@alwafagroupuae.com",
    startDate: "2026-01-01",
    endDate: "2026-12-31",
    validity: "Quarterly",
    dateOfOperation: draft.dateOfOperation || new Date().toISOString().split("T")[0],
    ticketNo: draft.slNo.trim() || cleanSerial,
    startTime: draft.startTime || "09:00 AM",
    endTime: draft.endTime || "10:00 AM",
    duration: "60 mins",
    categories: draft.categories.length > 0 ? draft.categories : ["GPC"],
    areas: draft.areas.length > 0 ? draft.areas : [],
    reportText: draft.reportText || `Imported from PDF (${draft.fileName})`,
    workStatus: draft.workStatus,
    methods: draft.methods.length > 0 ? draft.methods : ["Spraying"],
    chemicals: draft.chemicals.map((c) => ({
      name: c.name,
      dilution: c.dilution || "N/A",
      used: c.used || "10ml",
      batch: "ST-2026-PDF",
      expiry: "2028-12-31",
      remaining: "Ok",
      quantityPcs: "1",
      storeRetrievalDate: draft.dateOfOperation,
      disposalDate: "",
      disposalQty: "0",
    })),
    infestation: {
      "NOTHING IDENTIFIED": "None",
    },
    sanitation: draft.sanitation || "Good",
    proofing: draft.proofing || "Good",
    sanitationRemarks: draft.sanitationRemarks || "No remarks.",
    proofingRemarks: draft.proofingRemarks || "No remarks.",
    recommendations:
      draft.recommendations.length > 0
        ? draft.recommendations
        : ["Keep environmental water inlets airtight and sanitization channels active."],
    billing: {
      invoiceNo: `INV-${cleanSerial}`,
      invoiceDate: draft.dateOfOperation || new Date().toISOString().split("T")[0],
      amount: draft.isFreeService ? 0 : draft.billingAmount,
      discount: 0,
      vat,
      total,
      method: "Cash",
      status: "Paid",
    },
    technicians: [draft.technicianName || "AL WAFA Specialist"],
    signatures: {},
    createdBy: loggedInUser
      ? {
          username: loggedInUser.username,
          role: loggedInUser.role,
        }
      : {
          username: "PDF Import Hub",
          role: "Admin",
        },
    comments: `Imported via PDF Report Import Hub (${draft.fileName})`,
    updatedAt: Date.now(),
  };
};
