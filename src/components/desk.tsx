"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { RefreshCw, RotateCcw, Trash2 } from "lucide-react";
import { GROUPS, MARKET, type MarketSymbol } from "@/lib/market";
import {
  formatPrice,
  getHiddenSymbolsServerSnapshot,
  getHiddenSymbolsSnapshot,
  getPairStatusesServerSnapshot,
  getPairStatusesSnapshot,
  getPlansServerSnapshot,
  getPlansSnapshot,
  getStatusIntervalServerSnapshot,
  getStatusIntervalSnapshot,
  rewardRisk,
  saveHiddenSymbols,
  savePairStatuses,
  savePlans,
  saveStatusInterval,
  subscribeHiddenSymbols,
  subscribePairStatuses,
  subscribePlans,
  subscribeStatusInterval,
  todayIso,
  type Plan,
  type PlanStatus,
  type Side,
} from "@/lib/plans";

const STATUSES: PlanStatus[] = ["planned", "active", "closed", "cancelled"];
const MAX_REFRESH_CONCURRENCY = 8;
const HISTORY_DAYS = 5;
type RefreshedQuote = {
  price: number;
  fiveDayLow: number;
  asOf: string;
};

function yahooSymbol(symbol: string, group: string) {
  if (group === "Majors" || group === "Crosses") return `${symbol}=X`;
  if (group === "Metals") return symbol === "XAUUSD" ? "GC=F" : "SI=F";
  if (group === "Energies") {
    return symbol === "USOIL" ? "CL=F" : symbol === "UKOIL" ? "BZ=F" : "NG=F";
  }
  if (group === "Indices") {
    const indices: Record<string, string> = {
      US500: "^GSPC",
      US30: "^DJI",
      USTEC: "^NDX",
      DE30: "^GDAXI",
      UK100: "^FTSE",
      FR40: "^FCHI",
      STOXX50: "^STOXX50E",
      JP225: "^N225",
      HK50: "^HSI",
      AUS200: "^AXJO",
    };
    return indices[symbol] ?? symbol;
  }
  if (group === "Crypto") return `${symbol.slice(0, -3)}-${symbol.slice(-3)}`;
  if (symbol === "SPCX" || symbol === "ANT") return null;
  return symbol;
}

type Draft = {
  symbol: string;
  side: Side;
  entry: string;
  stop: string;
  target1: string;
  target2: string;
  holdDays: string;
  note: string;
  planDate: string;
  status: PlanStatus;
};

function emptyDraft(symbol = "EURUSD"): Draft {
  return {
    symbol,
    side: "BUY",
    entry: "",
    stop: "",
    target1: "",
    target2: "",
    holdDays: "15",
    note: "",
    planDate: todayIso(),
    status: "planned",
  };
}

function draftFromPlan(plan: Plan): Draft {
  return {
    symbol: plan.symbol,
    side: plan.side,
    entry: String(plan.entry),
    stop: String(plan.stop),
    target1: String(plan.target1),
    target2: String(plan.target2),
    holdDays: String(plan.holdDays),
    note: plan.note,
    planDate: plan.planDate,
    status: plan.status,
  };
}

function parseDraft(draft: Draft) {
  const entry = Number(draft.entry);
  const stop = Number(draft.stop);
  const target1 = Number(draft.target1);
  const target2 = Number(draft.target2);
  const holdDays = Number(draft.holdDays);
  if (![entry, stop, target1, target2, holdDays].every((n) => Number.isFinite(n) && n > 0)) {
    return "Enter entry, stop, both targets, and hold days as positive numbers.";
  }
  if (draft.side === "BUY" && !(stop < entry && target1 > entry && target2 >= target1)) {
    return "For a buy, the stop sits below entry and target 2 is at or beyond target 1.";
  }
  if (draft.side === "SELL" && !(stop > entry && target1 < entry && target2 <= target1)) {
    return "For a sell, the stop sits above entry and target 2 is at or beyond target 1.";
  }
  return null;
}

export function Desk() {
  const plans = useSyncExternalStore(subscribePlans, getPlansSnapshot, getPlansServerSnapshot);
  const hiddenSymbols = useSyncExternalStore(
    subscribeHiddenSymbols,
    getHiddenSymbolsSnapshot,
    getHiddenSymbolsServerSnapshot,
  );
  const pairStatuses = useSyncExternalStore(
    subscribePairStatuses,
    getPairStatusesSnapshot,
    getPairStatusesServerSnapshot,
  );
  const statusIntervalHours = useSyncExternalStore(
    subscribeStatusInterval,
    getStatusIntervalSnapshot,
    getStatusIntervalServerSnapshot,
  );
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("All");
  const [scope, setScope] = useState("All");
  const [statusFilter, setStatusFilter] = useState("Open");
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft());
  const [error, setError] = useState("");
  const [tab, setTab] = useState("today");
  const [pairStatusFilter, setPairStatusFilter] = useState("All");
  const [statusClock, setStatusClock] = useState(() => Date.now());
  const [settingsMessage, setSettingsMessage] = useState("");
  const [quotes, setQuotes] = useState<Record<string, RefreshedQuote>>({});
  const [alerts, setAlerts] = useState<string[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshMessage, setRefreshMessage] = useState("");
  const [lastRefreshed, setLastRefreshed] = useState("");

  useEffect(() => {
    const timer = window.setInterval(() => setStatusClock(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const bySymbol = useMemo(() => {
    const map = new Map<string, MarketSymbol>();
    for (const row of MARKET.symbols) {
      const quote = quotes[row.symbol];
      map.set(row.symbol, quote ? { ...row, price: quote.price, source: "Yahoo Finance" } : row);
    }
    return map;
  }, [quotes]);

  const board = useMemo(() => {
    const q = query.trim().toUpperCase();
    return MARKET.symbols.filter((row) => {
      if (hiddenSymbols.includes(row.symbol)) return false;
      if (q && !row.symbol.includes(q)) return false;
      if (group !== "All" && row.group !== group) return false;
      if (scope === "Top 19" && !row.top19) return false;
      if (scope === "Action now" && !row.action) return false;
      if (scope === "Planned" && !plans.some((p) => p.symbol === row.symbol && (p.status === "planned" || p.status === "active"))) return false;
      return true;
    }).map((row) => {
      const quote = quotes[row.symbol];
      return quote ? { ...row, price: quote.price, asOf: quote.asOf, source: "Yahoo Finance" } : row;
    });
  }, [group, hiddenSymbols, plans, query, quotes, scope]);
  const hiddenRows = useMemo(
    () => MARKET.symbols.filter((row) => hiddenSymbols.includes(row.symbol)),
    [hiddenSymbols],
  );

  const today = todayIso();
  const statusRefreshIntervalMs = statusIntervalHours * 60 * 60 * 1000;
  const updatedFilterLabel = `Updated in last ${statusIntervalHours} ${statusIntervalHours === 1 ? "hour" : "hours"}`;
  const statusIntervalOptions = Array.from({ length: 24 }, (_, index) => {
    const hours = index + 1;
    return `${hours} ${hours === 1 ? "hour" : "hours"}`;
  });
  const todayPlans = plans.filter((p) => p.planDate === today && p.status !== "cancelled");
  const openPlans = plans.filter((p) => p.status === "planned" || p.status === "active");
  const visiblePlans = plans.filter((p) => {
    if (statusFilter === "Open") return p.status === "planned" || p.status === "active";
    if (statusFilter === "All") return true;
    return p.status === statusFilter;
  });

  function openNew(symbol?: string, preset?: MarketSymbol["action"]) {
    const next = emptyDraft(symbol || "EURUSD");
    if (preset) {
      next.side = preset.side as Side;
      next.entry = String(bySymbol.get(symbol || "")?.price ?? "");
      next.stop = preset.stop.replace(/,/g, "");
      const [t1, t2] = preset.targets.split("/").map((part) => part.trim().replace(/,/g, ""));
      next.target1 = t1;
      next.target2 = t2;
      next.note = "Copied from the current action snapshot.";
    } else if (symbol) {
      const price = bySymbol.get(symbol)?.price;
      if (price) next.entry = String(price);
    }
    setEditingId(null);
    setDraft(next);
    setError("");
    setOpen(true);
  }

  function openReplan(plan: Plan) {
    setEditingId(plan.id);
    setDraft(draftFromPlan(plan));
    setError("");
    setOpen(true);
  }

  function saveDraft() {
    const problem = parseDraft(draft);
    if (problem) {
      setError(problem);
      return;
    }
    const now = new Date().toISOString();
    const values = {
      symbol: draft.symbol,
      side: draft.side,
      entry: Number(draft.entry),
      stop: Number(draft.stop),
      target1: Number(draft.target1),
      target2: Number(draft.target2),
      holdDays: Number(draft.holdDays),
      note: draft.note.trim(),
      status: draft.status,
      planDate: draft.planDate,
    };
    if (editingId) {
      savePlans(
        plans.map((plan) => {
          if (plan.id !== editingId) return plan;
          return {
            ...plan,
            ...values,
            updatedAt: now,
            revisions: [
              ...plan.revisions,
              {
                at: now,
                side: plan.side,
                entry: plan.entry,
                stop: plan.stop,
                target1: plan.target1,
                target2: plan.target2,
                note: plan.note,
              },
            ],
          };
        }),
      );
    } else {
      const plan: Plan = {
        id: crypto.randomUUID(),
        ...values,
        createdAt: now,
        updatedAt: now,
        revisions: [],
      };
      savePlans([plan, ...plans]);
    }
    setOpen(false);
    setTab("plans");
  }

  function setStatus(id: string, status: PlanStatus) {
    savePlans(
      plans.map((plan) => (plan.id === id ? { ...plan, status, updatedAt: new Date().toISOString() } : plan)),
    );
  }

  function hideSymbol(symbol: string) {
    saveHiddenSymbols([...hiddenSymbols, symbol]);
  }

  function restoreSymbol(symbol: string) {
    saveHiddenSymbols(hiddenSymbols.filter((hidden) => hidden !== symbol));
  }

  function togglePairStatus(symbol: string) {
    const next = { ...pairStatuses };
    const now = new Date();
    next[symbol] = now.toISOString();
    savePairStatuses(next);
    setStatusClock(now.getTime());
  }

  function updateStatusInterval(value: string) {
    const hours = Number.parseInt(value, 10);
    if (!Number.isInteger(hours) || hours < 1 || hours > 24) return;
    saveStatusInterval(hours);
    setPairStatusFilter("All");
    setSettingsMessage(`Saved. Pairs are ready to update again after ${hours} ${hours === 1 ? "hour" : "hours"}.`);
  }

  async function refreshPrices() {
    if (refreshing) return;
    setRefreshing(true);
    setRefreshMessage("");
    const supported = MARKET.symbols.flatMap((row) => {
      const ticker = yahooSymbol(row.symbol, row.group);
      return ticker ? [{ row, ticker }] : [];
    });
    const updated: Record<string, RefreshedQuote> = {};
    const failures: string[] = [];
    let cursor = 0;

    async function worker() {
      while (cursor < supported.length) {
        const item = supported[cursor++];
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 12000);
        try {
          const url = new URL(
            `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(item.ticker)}`,
          );
          url.searchParams.set("range", "1mo");
          url.searchParams.set("interval", "1d");
          const response = await fetch(url, { signal: controller.signal });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const payload = (await response.json()) as {
            chart?: {
              error?: { description?: string } | null;
              result?: Array<{
                meta?: { regularMarketPrice?: number; regularMarketTime?: number };
                timestamp?: number[];
                indicators?: {
                  quote?: Array<{ close?: Array<number | null>; low?: Array<number | null> }>;
                };
              }> | null;
            };
          };
          const result = payload.chart?.result?.[0];
          const quote = result?.indicators?.quote?.[0];
          const lows = (quote?.low ?? []).filter(
            (value): value is number => typeof value === "number" && Number.isFinite(value),
          );
          const closes = (quote?.close ?? []).filter(
            (value): value is number => typeof value === "number" && Number.isFinite(value),
          );
          const price = result?.meta?.regularMarketPrice ?? closes.at(-1);
          if (payload.chart?.error || typeof price !== "number" || lows.length === 0) {
            throw new Error(payload.chart?.error?.description ?? "No recent price history");
          }
          const timestamps = result?.timestamp ?? [];
          updated[item.row.symbol] = {
            price,
            fiveDayLow: Math.min(...lows.slice(-HISTORY_DAYS)),
            asOf: timestamps.length ? new Date(timestamps.at(-1)! * 1000).toISOString() : new Date().toISOString(),
          };
        } catch (cause) {
          failures.push(`${item.row.symbol}: ${cause instanceof Error ? cause.message : "request failed"}`);
        } finally {
          window.clearTimeout(timeout);
        }
      }
    }

    await Promise.all(
      Array.from({ length: Math.min(MAX_REFRESH_CONCURRENCY, supported.length) }, () => worker()),
    );

    const nextAlerts: string[] = [];
    for (const row of MARKET.symbols) {
      const quote = updated[row.symbol];
      if (!quote) continue;
      if (quote.price <= quote.fiveDayLow * 1.001) {
        nextAlerts.push(`${row.symbol} is at or near its 5-day low (${formatPrice(quote.fiveDayLow)}).`);
      }
      const activePlans = plans.filter(
        (plan) => plan.symbol === row.symbol && (plan.status === "planned" || plan.status === "active"),
      );
      for (const plan of activePlans) {
        const previousPrice = quotes[row.symbol]?.price;
        const levels = [
          ["entry", plan.entry],
          ["stop", plan.stop],
          ["target 1", plan.target1],
          ["target 2", plan.target2],
        ] as const;
        for (const [label, level] of levels) {
          const crossed =
            previousPrice != null &&
            ((previousPrice < level && quote.price >= level) ||
              (previousPrice > level && quote.price <= level));
          const near = Math.abs(quote.price - level) / level <= 0.001;
          if (crossed || near) {
            nextAlerts.push(
              `${row.symbol} ${crossed ? "crossed" : "is near"} your ${label} level (${formatPrice(level)}).`,
            );
          }
        }
      }
    }
    if (Object.keys(updated).length) {
      setQuotes((current) => ({ ...current, ...updated }));
      setLastRefreshed(new Date().toLocaleString());
    }
    setAlerts(nextAlerts);
    setRefreshMessage(
      `${Object.keys(updated).length} of ${MARKET.symbols.length} symbols refreshed.${
        failures.length ? ` ${failures.length} unavailable, including ${failures.slice(0, 3).join("; ")}.` : ""
      }${supported.length < MARKET.symbols.length ? " SPCX and ANT are not covered by this public quote source." : ""}`,
    );
    setRefreshing(false);
  }

  const selected = bySymbol.get(draft.symbol);
  const statusRows = board.filter((row) => {
    const updatedAt = pairStatuses[row.symbol] ? Date.parse(pairStatuses[row.symbol]) : 0;
    const recentlyUpdated = updatedAt > 0 && statusClock - updatedAt < statusRefreshIntervalMs;
    if (pairStatusFilter === updatedFilterLabel) {
      return recentlyUpdated;
    }
    if (pairStatusFilter === "Ready to update") {
      return !recentlyUpdated;
    }
    return true;
  });

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 md:px-6">
      <header className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="space-y-1">
          <p className="text-xs tracking-[0.18em] text-primary uppercase">Focus list · 15-day holds</p>
          <h1 className="text-3xl font-semibold tracking-tight">Entry Desk</h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            Plan a new entry or replan an earlier one on any of the {MARKET.symbols.length} focus symbols.
            Plans and your symbol list stay in this browser.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => openNew()}>Plan entry</Button>
          <Button variant="outline" onClick={refreshPrices} disabled={refreshing}>
            <RefreshCw className={refreshing ? "animate-spin" : ""} />
            {refreshing ? "Refreshing…" : "Refresh prices"}
          </Button>
        </div>
      </header>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Open plans" value={String(openPlans.length)} />
        <Stat label="Dated today" value={String(todayPlans.length)} />
        <Stat label="Action snapshot" value={String(MARKET.symbols.filter((s) => s.action).length)} />
        <Stat label="Symbols shown" value={String(MARKET.symbols.length - hiddenSymbols.length)} />
      </div>

      <p className="text-xs text-muted-foreground">{MARKET.note}</p>
      <div className="space-y-1" aria-live="polite">
        {lastRefreshed ? (
          <p className="text-xs text-muted-foreground">Prices last refreshed {lastRefreshed}. Source: Yahoo Finance public chart data.</p>
        ) : null}
        {refreshMessage ? <p className="text-xs text-muted-foreground">{refreshMessage}</p> : null}
      </div>
      {alerts.length ? (
        <Card role="status" aria-live="polite">
          <CardHeader>
            <CardTitle className="text-base">Price alerts</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1">
            {alerts.map((alert) => <p key={alert} className="text-sm">{alert}</p>)}
          </CardContent>
        </Card>
      ) : null}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="today">Today</TabsTrigger>
          <TabsTrigger value="board">Board</TabsTrigger>
          <TabsTrigger value="pair-status">Status only</TabsTrigger>
          <TabsTrigger value="plans">Plans</TabsTrigger>
          <TabsTrigger value="settings">Settings</TabsTrigger>
        </TabsList>

        <TabsContent value="today" className="pt-4">
          {todayPlans.length === 0 ? (
            <Empty
              title="No entries planned for today"
              body="Open the board, pick a symbol, and save the entry, stop, and targets you want to hold."
              action={<Button onClick={() => setTab("board")}>Open board</Button>}
            />
          ) : (
            <PlanList plans={todayPlans} bySymbol={bySymbol} onReplan={openReplan} onStatus={setStatus} />
          )}
        </TabsContent>

        <TabsContent value="board" className="space-y-4 pt-4">
          {hiddenRows.length ? (
            <details className="rounded-xl border p-3">
              <summary className="cursor-pointer text-sm font-medium">Hidden symbols ({hiddenRows.length})</summary>
              <div className="mt-3 flex flex-wrap gap-2">
                {hiddenRows.map((row) => (
                  <Button key={row.symbol} size="sm" variant="outline" onClick={() => restoreSymbol(row.symbol)}>
                    <RotateCcw />
                    Restore {row.symbol}
                  </Button>
                ))}
              </div>
            </details>
          ) : null}
          <div className="grid gap-2 md:grid-cols-[1fr_180px_180px]">
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search symbol"
              aria-label="Search symbol"
            />
            <FilterSelect value={group} onChange={setGroup} options={["All", ...GROUPS]} label="Group" />
            <FilterSelect
              value={scope}
              onChange={setScope}
              options={["All", "Top 19", "Action now", "Planned"]}
              label="Show"
            />
          </div>
          <div className="grid gap-3 md:hidden">
            {board.map((row) => {
              const existing = openPlans.find((plan) => plan.symbol === row.symbol);
              return (
                <Card key={row.symbol}>
                  <CardContent className="flex flex-col gap-3 pt-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-medium">{row.symbol}</p>
                        <p className="text-xs text-muted-foreground">
                          {row.group}
                          {row.top19 ? " · Top 19" : ""}
                          {quotes[row.symbol] ? ` · Refreshed ${row.asOf.slice(0, 10)}` : ""}
                        </p>
                      </div>
                      <Badge variant={row.action ? "default" : "secondary"}>{row.action ? row.action.side : row.signal}</Badge>
                    </div>
                    <p className="text-sm tabular-nums text-muted-foreground">
                      {formatPrice(row.price)} · {row.changePct == null ? "—" : `${row.changePct > 0 ? "+" : ""}${row.changePct.toFixed(2)}%`} · RSI {row.rsi ?? "—"} · 200-day {formatPrice(row.ema200)}
                    </p>
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline" onClick={() => openNew(row.symbol, row.action ?? undefined)}>
                        {existing ? "Add" : "Plan"}
                      </Button>
                      {existing ? (
                        <Button size="sm" onClick={() => openReplan(existing)}>
                          Replan
                        </Button>
                      ) : null}
                      <Button size="sm" variant="ghost" aria-label={`Hide ${row.symbol}`} onClick={() => hideSymbol(row.symbol)}>
                        <Trash2 />
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
            {board.length === 0 ? <p className="text-sm text-muted-foreground">No symbols match that search.</p> : null}
          </div>
          <div className="hidden overflow-x-auto rounded-xl border md:block">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead className="bg-muted/40 text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Symbol</th>
                  <th className="px-3 py-2 font-medium">Price</th>
                  <th className="px-3 py-2 font-medium">Change</th>
                  <th className="px-3 py-2 font-medium">RSI</th>
                  <th className="px-3 py-2 font-medium">200-day</th>
                  <th className="px-3 py-2 font-medium">Snapshot</th>
                  <th className="px-3 py-2 font-medium">Plan</th>
                </tr>
              </thead>
              <tbody>
                {board.map((row) => {
                  const existing = openPlans.find((plan) => plan.symbol === row.symbol);
                  return (
                    <tr key={row.symbol} className="border-t">
                      <td className="px-3 py-2">
                        <div className="font-medium">{row.symbol}</div>
                        <div className="text-xs text-muted-foreground">
                          {row.group}
                          {row.top19 ? " · Top 19" : ""}
                          {quotes[row.symbol] ? ` · Refreshed ${row.asOf.slice(0, 10)}` : ""}
                        </div>
                      </td>
                      <td className="px-3 py-2 tabular-nums">{formatPrice(row.price)}</td>
                      <td className={`px-3 py-2 tabular-nums ${(row.changePct ?? 0) < 0 ? "text-red-300" : "text-emerald-300"}`}>
                        {row.changePct == null ? "—" : `${row.changePct > 0 ? "+" : ""}${row.changePct.toFixed(2)}%`}
                      </td>
                      <td className="px-3 py-2 tabular-nums">{row.rsi ?? "—"}</td>
                      <td className="px-3 py-2 tabular-nums">{formatPrice(row.ema200)}</td>
                      <td className="px-3 py-2">
                        <Badge variant={row.action ? "default" : "secondary"}>{row.action ? row.action.side : row.signal}</Badge>
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex gap-2">
                          <Button size="sm" variant="outline" onClick={() => openNew(row.symbol, row.action ?? undefined)}>
                            {existing ? "Add" : "Plan"}
                          </Button>
                          {existing ? (
                            <Button size="sm" onClick={() => openReplan(existing)}>
                              Replan
                            </Button>
                          ) : null}
                          <Button size="sm" variant="ghost" aria-label={`Hide ${row.symbol}`} onClick={() => hideSymbol(row.symbol)}>
                            <Trash2 />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {board.length === 0 ? (
              <p className="px-3 py-6 text-sm text-muted-foreground">No symbols match that search.</p>
            ) : null}
          </div>
        </TabsContent>

        <TabsContent value="pair-status" className="space-y-4 pt-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="max-w-2xl text-sm text-muted-foreground">
              Track which pairs you updated in Exness. The ready-again timer is configurable in Settings. Status is saved in this browser only.
            </p>
            <FilterSelect
              value={pairStatusFilter}
              onChange={setPairStatusFilter}
              options={["All", "Ready to update", updatedFilterLabel]}
              label="Pair status"
            />
          </div>
          <div className="grid gap-2">
            {statusRows.map((row) => {
              const updatedAt = pairStatuses[row.symbol];
              const updatedTime = updatedAt ? Date.parse(updatedAt) : 0;
              const elapsed = updatedTime ? statusClock - updatedTime : statusRefreshIntervalMs;
              const recentlyUpdated = updatedTime > 0 && elapsed < statusRefreshIntervalMs;
              const remainingMs = Math.max(0, statusRefreshIntervalMs - elapsed);
              const remainingMinutes = Math.ceil(remainingMs / 60_000);
              const remainingLabel = `${Math.floor(remainingMinutes / 60)}h ${remainingMinutes % 60}m`;
              const signalText = row.action
                ? `${row.action.side} signal · Entry ${row.action.entry} · Stop ${row.action.stop} · Targets ${row.action.targets}`
                : row.signal === "BUY" || row.signal === "SELL"
                  ? `${row.signal} signal`
                  : row.signal;
              return (
                <Card key={row.symbol}>
                  <CardContent className="flex flex-col gap-3 pt-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-1">
                      <p className="font-medium">{row.symbol}</p>
                      <p className="text-xs text-muted-foreground">
                        {row.group} · Price {formatPrice(row.price)}
                      </p>
                      <Badge variant={row.action ? "default" : "secondary"}>{row.signal}</Badge>
                      <p className="text-sm">{signalText}</p>
                      <p className="text-xs text-muted-foreground">
                        {recentlyUpdated && updatedAt
                          ? `Updated ${new Date(updatedAt).toLocaleString()} · Ready again in ${remainingLabel}`
                          : updatedAt
                            ? `Last updated ${new Date(updatedAt).toLocaleString()} · Ready to update`
                            : "Ready to update"}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-2">
                      <Button
                        size="sm"
                        variant={recentlyUpdated ? "outline" : "default"}
                        disabled={recentlyUpdated}
                        onClick={() => togglePairStatus(row.symbol)}
                      >
                        {recentlyUpdated ? `Ready in ${remainingLabel}` : "Mark updated"}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Delete ${row.symbol} from the list`}
                        title={`Delete ${row.symbol} from the list`}
                        onClick={() => hideSymbol(row.symbol)}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
            {statusRows.length === 0 ? (
              <p className="text-sm text-muted-foreground">No pairs match this status filter.</p>
            ) : null}
          </div>
        </TabsContent>

        <TabsContent value="settings" className="space-y-4 pt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Pair status reminder</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm text-muted-foreground">
                Choose how long after marking a pair updated it becomes ready to update again. This preference is saved in this browser.
              </p>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="grid gap-1.5">
                  <Label>Hours between updates</Label>
                  <FilterSelect
                    value={`${statusIntervalHours} ${statusIntervalHours === 1 ? "hour" : "hours"}`}
                    onChange={updateStatusInterval}
                    options={statusIntervalOptions}
                    label="Hours between updates"
                  />
                </div>
              </div>
              {settingsMessage ? <p className="text-sm text-muted-foreground" role="status">{settingsMessage}</p> : null}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="plans" className="space-y-4 pt-4">
          <FilterSelect
            value={statusFilter}
            onChange={setStatusFilter}
            options={["Open", "All", ...STATUSES]}
            label="Status"
          />
          {visiblePlans.length === 0 ? (
            <Empty
              title="No saved plans"
              body="A plan records the side, entry, stop, two targets, and the day you set it. Replanning keeps the earlier numbers."
              action={<Button onClick={() => openNew()}>Plan entry</Button>}
            />
          ) : (
            <PlanList plans={visiblePlans} bySymbol={bySymbol} onReplan={openReplan} onStatus={setStatus} />
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingId ? "Replan entry" : "Plan entry"}</DialogTitle>
            <DialogDescription>
              {selected
                ? `${selected.symbol} last price ${formatPrice(selected.price)} · ${selected.source}`
                : "Choose a symbol and the levels you will use."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Symbol">
                <FilterSelect
                  value={draft.symbol}
                  onChange={(symbol) => setDraft((d) => ({ ...d, symbol }))}
                  options={MARKET.symbols.map((row) => row.symbol)}
                  label="Symbol"
                />
              </Field>
              <Field label="Side">
                <FilterSelect
                  value={draft.side}
                  onChange={(side) => setDraft((d) => ({ ...d, side: side as Side }))}
                  options={["BUY", "SELL"]}
                  label="Side"
                />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Entry">
                <Input value={draft.entry} onChange={(e) => setDraft((d) => ({ ...d, entry: e.target.value }))} inputMode="decimal" />
              </Field>
              <Field label="Stop">
                <Input value={draft.stop} onChange={(e) => setDraft((d) => ({ ...d, stop: e.target.value }))} inputMode="decimal" />
              </Field>
              <Field label="Target 1">
                <Input value={draft.target1} onChange={(e) => setDraft((d) => ({ ...d, target1: e.target.value }))} inputMode="decimal" />
              </Field>
              <Field label="Target 2">
                <Input value={draft.target2} onChange={(e) => setDraft((d) => ({ ...d, target2: e.target.value }))} inputMode="decimal" />
              </Field>
              <Field label="Hold days">
                <Input value={draft.holdDays} onChange={(e) => setDraft((d) => ({ ...d, holdDays: e.target.value }))} inputMode="numeric" />
              </Field>
              <Field label="Plan date">
                <Input type="date" value={draft.planDate} onChange={(e) => setDraft((d) => ({ ...d, planDate: e.target.value }))} />
              </Field>
            </div>
            {editingId ? (
              <Field label="Status">
                <FilterSelect
                  value={draft.status}
                  onChange={(status) => setDraft((d) => ({ ...d, status: status as PlanStatus }))}
                  options={STATUSES}
                  label="Status"
                />
              </Field>
            ) : null}
            <div className="grid gap-1.5">
              <Label htmlFor="plan-note">Note</Label>
              <Textarea id="plan-note" value={draft.note} onChange={(e) => setDraft((d) => ({ ...d, note: e.target.value }))} placeholder="Why this entry, and what would make you change it." />
            </div>
            {error ? <p className="text-sm text-destructive">{error}</p> : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={saveDraft}>{editingId ? "Save replan" : "Save plan"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Card>
      <CardHeader className="pb-1">
        <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-2xl font-semibold tabular-nums">{value}</p>
      </CardContent>
    </Card>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Label>{label}</Label>
      {children}
    </div>
  );
}

function FilterSelect({
  value,
  onChange,
  options,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  options: readonly string[];
  label: string;
}) {
  return (
    <Select value={value} onValueChange={(next) => next && onChange(next)}>
      <SelectTrigger className="w-full" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option} value={option}>
            {option}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function Empty({ title, body, action }: { title: string; body: string; action: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed px-4 py-10 text-center">
      <h2 className="text-lg font-medium">{title}</h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">{body}</p>
      <div className="mt-4 flex justify-center">{action}</div>
    </div>
  );
}

function PlanList({
  plans,
  bySymbol,
  onReplan,
  onStatus,
}: {
  plans: Plan[];
  bySymbol: Map<string, MarketSymbol>;
  onReplan: (plan: Plan) => void;
  onStatus: (id: string, status: PlanStatus) => void;
}) {
  return (
    <div className="grid gap-3">
      {plans.map((plan) => {
        const market = bySymbol.get(plan.symbol);
        const rr = rewardRisk(plan);
        const gap =
          market?.price != null ? ((market.price - plan.entry) / plan.entry) * 100 : null;
        return (
          <Card key={plan.id}>
            <CardContent className="flex flex-col gap-3 pt-4 md:flex-row md:items-start md:justify-between">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-lg font-semibold">{plan.symbol}</h3>
                  <Badge>{plan.side}</Badge>
                  <Badge variant="secondary">{plan.status}</Badge>
                </div>
                <p className="text-sm tabular-nums text-muted-foreground">
                  Entry {formatPrice(plan.entry)} · Stop {formatPrice(plan.stop)} · Targets {formatPrice(plan.target1)} / {formatPrice(plan.target2)}
                </p>
                <p className="text-sm text-muted-foreground">
                  {plan.planDate} · {plan.holdDays}-day hold
                  {rr ? ` · ${rr.toFixed(2)}R to target 1` : ""}
                  {gap != null ? ` · price ${gap > 0 ? "+" : ""}${gap.toFixed(2)}% from entry` : ""}
                </p>
                {plan.note ? <p className="text-sm">{plan.note}</p> : null}
                {plan.revisions.length ? (
                  <p className="text-xs text-muted-foreground">
                    {plan.revisions.length} earlier {plan.revisions.length === 1 ? "version" : "versions"}. Last was {plan.revisions.at(-1)?.side} at {formatPrice(plan.revisions.at(-1)?.entry)}.
                  </p>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => onReplan(plan)}>
                  Replan
                </Button>
                {plan.status === "planned" ? (
                  <Button size="sm" variant="outline" onClick={() => onStatus(plan.id, "active")}>
                    Mark active
                  </Button>
                ) : null}
                {plan.status === "planned" || plan.status === "active" ? (
                  <Button size="sm" variant="outline" onClick={() => onStatus(plan.id, "closed")}>
                    Close
                  </Button>
                ) : null}
                {plan.status !== "cancelled" && plan.status !== "closed" ? (
                  <Button size="sm" variant="ghost" onClick={() => onStatus(plan.id, "cancelled")}>
                    Cancel
                  </Button>
                ) : null}
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
