import { saveStoreValue, subscribeStoreValue, safeLocalStorageSet } from "../localDatabase";

const SERIAL_STORAGE_KEY = "ALW_SEQ_SERIAL_V2";
const SERIAL_STORE_KEY = "serial_counter";
export const DEFAULT_LAST_SERIAL = 428;

export interface SerialCounterState {
  lastSerial: number;
  updatedAt: number;
}

export const formatSerialNumber = (num: number): string => {
  const safeNum = Math.max(1, Math.floor(num));
  return String(safeNum).padStart(4, "0");
};

export const parseSerialDigits = (raw: unknown): number | null => {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw)
    .trim()
    .replace(/^(?:PDF|SL|TKT|REP)-?/gi, "")
    .replace(/-AL$/i, "")
    .trim();
  const digits = cleaned.replace(/\D/g, "");
  if (!digits) return null;
  const parsed = parseInt(digits, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

export const getSerialCounterState = (): SerialCounterState => {
  if (typeof window === "undefined") {
    return { lastSerial: DEFAULT_LAST_SERIAL, updatedAt: 0 };
  }
  try {
    const raw = localStorage.getItem(SERIAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (
        parsed &&
        typeof parsed.lastSerial === "number" &&
        Number.isFinite(parsed.lastSerial) &&
        parsed.lastSerial > 0
      ) {
        return {
          lastSerial: Math.floor(parsed.lastSerial),
          updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : 0,
        };
      }
    }
  } catch {
    // Fallback to default baseline 428
  }
  return { lastSerial: DEFAULT_LAST_SERIAL, updatedAt: 0 };
};

export const peekNextSerial = (): string => {
  const state = getSerialCounterState();
  return formatSerialNumber(state.lastSerial + 1);
};

export const recordUsedSerial = (rawSerial: string | number): string => {
  const parsed = parseSerialDigits(rawSerial);
  const current = getSerialCounterState();
  const nextLast = parsed ?? current.lastSerial + 1;
  const nextState: SerialCounterState = {
    lastSerial: nextLast,
    updatedAt: Date.now(),
  };

  if (typeof window !== "undefined") {
    safeLocalStorageSet(SERIAL_STORAGE_KEY, JSON.stringify(nextState));
  }
  saveStoreValue<SerialCounterState>(SERIAL_STORE_KEY, nextState).catch(() => {
    // Offline fallback is already saved in localStorage
  });

  return formatSerialNumber(nextLast);
};

export const allocateNextSerial = (): string => {
  const current = getSerialCounterState();
  const nextNum = current.lastSerial + 1;
  recordUsedSerial(nextNum);
  return formatSerialNumber(nextNum);
};

export const subscribeSerialCounter = (
  onNextSerialChange: (nextSerial: string) => void,
): (() => void) => {
  return subscribeStoreValue<SerialCounterState>(
    SERIAL_STORE_KEY,
    { lastSerial: DEFAULT_LAST_SERIAL, updatedAt: 0 },
    (remoteState) => {
      if (
        !remoteState ||
        typeof remoteState.lastSerial !== "number" ||
        !Number.isFinite(remoteState.lastSerial) ||
        remoteState.lastSerial <= 0
      ) {
        return;
      }
      const localState = getSerialCounterState();
      const remoteUpdated = typeof remoteState.updatedAt === "number" ? remoteState.updatedAt : 0;
      if (remoteUpdated > localState.updatedAt) {
        const syncedState: SerialCounterState = {
          lastSerial: Math.floor(remoteState.lastSerial),
          updatedAt: remoteUpdated,
        };
        if (typeof window !== "undefined") {
          safeLocalStorageSet(SERIAL_STORAGE_KEY, JSON.stringify(syncedState));
        }
        onNextSerialChange(formatSerialNumber(syncedState.lastSerial + 1));
      }
    },
  );
};

export const extractCleanSerial = (report: any, fallback = "0429"): string => {
  if (!report) return fallback;

  const explicitSl = report?.slNo;
  if (explicitSl) {
    const stripped = String(explicitSl)
      .trim()
      .replace(/^(?:PDF|SL|TKT|REP)-?/gi, "")
      .replace(/-AL$/i, "")
      .trim();
    const digitsOnly = stripped.replace(/\D/g, "");
    if (digitsOnly) return digitsOnly;
  }

  const idStr = String(report?.id || "").trim();
  const repMatch = idStr.match(/^(?:REP|PDF|SL|TKT)-(\d+)/i);
  if (repMatch?.[1]) return repMatch[1];

  const ticketRaw = report?.ticketNo;
  if (ticketRaw) {
    const stripped = String(ticketRaw)
      .trim()
      .replace(/^(?:PDF|SL|TKT|REP)-?/gi, "")
      .replace(/-AL$/i, "")
      .trim();
    const digitsOnly = stripped.replace(/\D/g, "");
    if (digitsOnly) return digitsOnly;
  }

  const anyDigits = idStr.replace(/\D/g, "");
  if (anyDigits) return anyDigits.slice(0, 8);

  return fallback;
};
