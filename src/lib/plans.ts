export type Side = "BUY" | "SELL";
export type PlanStatus = "planned" | "active" | "closed" | "cancelled";

export type Revision = {
  at: string;
  side: Side;
  entry: number;
  stop: number;
  target1: number;
  target2: number;
  note: string;
};

export type Plan = {
  id: string;
  symbol: string;
  side: Side;
  entry: number;
  stop: number;
  target1: number;
  target2: number;
  holdDays: number;
  note: string;
  status: PlanStatus;
  planDate: string;
  createdAt: string;
  updatedAt: string;
  revisions: Revision[];
};

const KEY = "entry-desk-plans-v1";
const HIDDEN_SYMBOLS_KEY = "entry-desk-hidden-symbols-v1";
const PAIR_STATUS_KEY = "entry-desk-pair-status-v1";
const STATUS_INTERVAL_KEY = "entry-desk-status-interval-hours-v1";
const DEFAULT_STATUS_INTERVAL_HOURS = 4;
const listeners = new Set<() => void>();
const hiddenSymbolListeners = new Set<() => void>();
const pairStatusListeners = new Set<() => void>();
const statusIntervalListeners = new Set<() => void>();
const EMPTY_PLANS: Plan[] = [];
const EMPTY_HIDDEN_SYMBOLS: string[] = [];
const EMPTY_PAIR_STATUSES: Record<string, string> = {};
let cachedRaw = "";
let cachedPlans: Plan[] = EMPTY_PLANS;
let cachedHiddenRaw = "";
let cachedHiddenSymbols: string[] = EMPTY_HIDDEN_SYMBOLS;
let cachedPairStatusRaw = "";
let cachedPairStatuses = EMPTY_PAIR_STATUSES;
let cachedStatusIntervalRaw = "";
let cachedStatusIntervalHours = DEFAULT_STATUS_INTERVAL_HOURS;

function parsePlans(raw: string | null): Plan[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as Plan[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function subscribePlans(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getPlansSnapshot(): Plan[] {
  const raw = window.localStorage.getItem(KEY) ?? "";
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedPlans = parsePlans(raw);
  }
  return cachedPlans;
}

export function getPlansServerSnapshot(): Plan[] {
  return EMPTY_PLANS;
}

export function savePlans(plans: Plan[]) {
  const raw = JSON.stringify(plans);
  window.localStorage.setItem(KEY, raw);
  cachedRaw = raw;
  cachedPlans = plans;
  listeners.forEach((listener) => listener());
}

export function subscribeHiddenSymbols(listener: () => void) {
  hiddenSymbolListeners.add(listener);
  return () => hiddenSymbolListeners.delete(listener);
}

export function getHiddenSymbolsSnapshot(): string[] {
  const raw = window.localStorage.getItem(HIDDEN_SYMBOLS_KEY) ?? "";
  if (raw !== cachedHiddenRaw) {
    cachedHiddenRaw = raw;
    try {
      const parsed = JSON.parse(raw) as unknown;
      cachedHiddenSymbols =
        Array.isArray(parsed) && parsed.every((symbol) => typeof symbol === "string")
          ? parsed
          : EMPTY_HIDDEN_SYMBOLS;
    } catch {
      cachedHiddenSymbols = EMPTY_HIDDEN_SYMBOLS;
    }
  }
  return cachedHiddenSymbols;
}

export function getHiddenSymbolsServerSnapshot(): string[] {
  return EMPTY_HIDDEN_SYMBOLS;
}

export function saveHiddenSymbols(symbols: string[]) {
  const raw = JSON.stringify([...new Set(symbols)]);
  window.localStorage.setItem(HIDDEN_SYMBOLS_KEY, raw);
  cachedHiddenRaw = raw;
  cachedHiddenSymbols = JSON.parse(raw) as string[];
  hiddenSymbolListeners.forEach((listener) => listener());
}

export function subscribePairStatuses(listener: () => void) {
  pairStatusListeners.add(listener);
  return () => pairStatusListeners.delete(listener);
}

export function getPairStatusesSnapshot(): Record<string, string> {
  const raw = window.localStorage.getItem(PAIR_STATUS_KEY) ?? "";
  if (raw !== cachedPairStatusRaw) {
    cachedPairStatusRaw = raw;
    try {
      const parsed = JSON.parse(raw) as unknown;
      cachedPairStatuses =
        parsed != null &&
        typeof parsed === "object" &&
        !Array.isArray(parsed) &&
        Object.values(parsed).every((updatedAt) => typeof updatedAt === "string")
          ? (parsed as Record<string, string>)
          : EMPTY_PAIR_STATUSES;
    } catch {
      cachedPairStatuses = EMPTY_PAIR_STATUSES;
    }
  }
  return cachedPairStatuses;
}

export function getPairStatusesServerSnapshot(): Record<string, string> {
  return EMPTY_PAIR_STATUSES;
}

export function savePairStatuses(statuses: Record<string, string>) {
  const raw = JSON.stringify(statuses);
  window.localStorage.setItem(PAIR_STATUS_KEY, raw);
  cachedPairStatusRaw = raw;
  cachedPairStatuses = statuses;
  pairStatusListeners.forEach((listener) => listener());
}

export function subscribeStatusInterval(listener: () => void) {
  statusIntervalListeners.add(listener);
  return () => statusIntervalListeners.delete(listener);
}

export function getStatusIntervalSnapshot(): number {
  const raw = window.localStorage.getItem(STATUS_INTERVAL_KEY) ?? "";
  if (raw !== cachedStatusIntervalRaw) {
    cachedStatusIntervalRaw = raw;
    const hours = Number(raw);
    cachedStatusIntervalHours =
      Number.isInteger(hours) && hours >= 1 && hours <= 24
        ? hours
        : DEFAULT_STATUS_INTERVAL_HOURS;
  }
  return cachedStatusIntervalHours;
}

export function getStatusIntervalServerSnapshot(): number {
  return DEFAULT_STATUS_INTERVAL_HOURS;
}

export function saveStatusInterval(hours: number) {
  if (!Number.isInteger(hours) || hours < 1 || hours > 24) {
    throw new Error("Status interval must be between 1 and 24 hours.");
  }
  const raw = String(hours);
  window.localStorage.setItem(STATUS_INTERVAL_KEY, raw);
  cachedStatusIntervalRaw = raw;
  cachedStatusIntervalHours = hours;
  statusIntervalListeners.forEach((listener) => listener());
}

export function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

export function formatPrice(value: number | null | undefined) {
  if (value == null || Number.isNaN(value)) return "—";
  if (Math.abs(value) >= 1000) return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (Math.abs(value) >= 100) return value.toFixed(2);
  if (Math.abs(value) >= 10) return value.toFixed(2);
  if (Math.abs(value) >= 2) return value.toFixed(3);
  return value.toFixed(4);
}

export function rewardRisk(plan: Pick<Plan, "side" | "entry" | "stop" | "target1">) {
  const risk = Math.abs(plan.entry - plan.stop);
  const reward = Math.abs(plan.target1 - plan.entry);
  if (!risk) return null;
  return reward / risk;
}
