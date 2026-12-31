import market from "@/data/market.json";

export type MarketSymbol = (typeof market.symbols)[number];

export const MARKET = market;

export const GROUPS = [
  "Majors",
  "Crosses",
  "Metals",
  "Energies",
  "Indices",
  "Crypto",
  "Core tech",
  "Other stocks",
] as const;
