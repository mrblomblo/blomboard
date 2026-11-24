import type { SearchEngine } from "../schemas/search.js";

/* ============================================================================
 * 1. Safe Math Expression Evaluator (recursive-descent parser, no eval)
 * ============================================================================ */

export interface MathResult {
  expression: string;
  value: number;
  formatted: string;
}

type MathToken =
  | { type: "number"; value: number }
  | { type: "ident"; value: string }
  | { type: "op"; value: "+" | "-" | "*" | "/" | "%" | "^" }
  | { type: "lparen" }
  | { type: "rparen" }
  | { type: "comma" };

const MATH_CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  e: Math.E,
  tau: Math.PI * 2,
};

const MATH_FUNCTIONS: Record<string, (...args: number[]) => number> = {
  sqrt: (x) => Math.sqrt(x),
  abs: (x) => Math.abs(x),
  round: (x) => Math.round(x),
  floor: (x) => Math.floor(x),
  ceil: (x) => Math.ceil(x),
  sin: (x) => Math.sin(x),
  cos: (x) => Math.cos(x),
  tan: (x) => Math.tan(x),
  log: (x) => Math.log10(x),
  ln: (x) => Math.log(x),
  pow: (a, b) => Math.pow(a, b),
  min: (...args) => Math.min(...args),
  max: (...args) => Math.max(...args),
};

function formatSmartNumber(n: number): string {
  if (!Number.isFinite(n)) return "";
  const rounded = Math.abs(n) < 1e-12 ? 0 : Number(n.toPrecision(12));
  if (Math.abs(rounded) >= 1e12 || (Math.abs(rounded) > 0 && Math.abs(rounded) < 1e-6)) {
    return rounded.toExponential(6).replace(/\.?0+e/, "e");
  }
  return rounded.toLocaleString("en-US", { maximumFractionDigits: 8 });
}

function tokenizeMath(input: string): MathToken[] | null {
  const tokens: MathToken[] = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i]!;
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    if (/[0-9.]/.test(ch)) {
      let numStr = "";
      let dotCount = 0;
      while (i < input.length && /[0-9._]/.test(input[i]!)) {
        const c = input[i]!;
        if (c === "_") {
          i += 1;
          continue;
        }
        if (c === ".") dotCount += 1;
        numStr += c;
        i += 1;
      }
      if (dotCount > 1 || numStr === ".") return null;
      const val = Number(numStr);
      if (Number.isNaN(val)) return null;
      tokens.push({ type: "number", value: val });
      continue;
    }

    if (/[a-zA-Z]/.test(ch)) {
      let ident = "";
      while (i < input.length && /[a-zA-Z0-9]/.test(input[i]!)) {
        ident += input[i]!;
        i += 1;
      }
      const lower = ident.toLowerCase();
      if (!(lower in MATH_CONSTANTS) && !(lower in MATH_FUNCTIONS)) {
        return null;
      }
      tokens.push({ type: "ident", value: lower });
      continue;
    }

    if (ch === "+" || ch === "-" || ch === "*" || ch === "/" || ch === "%" || ch === "^") {
      tokens.push({ type: "op", value: ch });
      i += 1;
      continue;
    }

    if (ch === "×") {
      tokens.push({ type: "op", value: "*" });
      i += 1;
      continue;
    }
    if (ch === "÷") {
      tokens.push({ type: "op", value: "/" });
      i += 1;
      continue;
    }

    if (ch === "(") {
      tokens.push({ type: "lparen" });
      i += 1;
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: "rparen" });
      i += 1;
      continue;
    }
    if (ch === ",") {
      tokens.push({ type: "comma" });
      i += 1;
      continue;
    }

    return null;
  }

  return tokens;
}

export function evaluateMathExpression(rawInput: string): MathResult | null {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.length > 160) return null;

  // Handle "15% of 240" phrasing cleanly
  const pctOfMatch = trimmed.match(/^(-?\d+(?:\.\d+)?)\s*%\s+of\s+(.+)$/i);
  if (pctOfMatch) {
    const pct = Number(pctOfMatch[1]);
    const rhs = evaluateMathExpression(pctOfMatch[2]!);
    const rhsVal = rhs ? rhs.value : Number(pctOfMatch[2]!.trim());
    if (!Number.isFinite(pct) || !Number.isFinite(rhsVal)) return null;
    const value = (pct / 100) * rhsVal;
    return {
      expression: `${pct}% of ${rhs ? rhs.expression : rhsVal}`,
      value,
      formatted: formatSmartNumber(value),
    };
  }

  // Handle "200 + 15%" or "200 - 20%" phrasing cleanly
  const pctAddSubMatch = trimmed.match(/^(-?\d+(?:\.\d+)?)\s*([+-])\s*(\d+(?:\.\d+)?)\s*%$/);
  if (pctAddSubMatch) {
    const base = Number(pctAddSubMatch[1]);
    const op = pctAddSubMatch[2]!;
    const pct = Number(pctAddSubMatch[3]);
    if (!Number.isFinite(base) || !Number.isFinite(pct)) return null;
    const delta = base * (pct / 100);
    const value = op === "+" ? base + delta : base - delta;
    return {
      expression: `${base} ${op} ${pct}%`,
      value,
      formatted: formatSmartNumber(value),
    };
  }

  // Normalize x/X used as multiply between numbers (e.g. "12x8")
  const normalized = trimmed
    .replace(/(\d)\s*[xX]\s*(\d)/g, "$1 * $2")
    .replace(/,/g, (match, offset, str) => {
      // Keep commas inside function calls like max(1, 2)
      const before = str.slice(0, offset);
      return /[a-zA-Z]\s*\([^)]*$/.test(before) ? match : "";
    });

  const tokens = tokenizeMath(normalized);
  if (!tokens || tokens.length === 0) return null;

  // Require at least one operator or function call so bare numbers like "2026" don't trigger calculator
  const hasComputation = tokens.some(
    (t) => t.type === "op" || (t.type === "ident" && t.value in MATH_FUNCTIONS),
  );
  if (!hasComputation) return null;

  let pos = 0;

  function peek(): MathToken | undefined {
    return tokens![pos];
  }

  function consume(): MathToken {
    return tokens![pos++]!;
  }

  function parseExpression(): number {
    let left = parseTerm();
    while (true) {
      const tok = peek();
      if (tok && tok.type === "op" && (tok.value === "+" || tok.value === "-")) {
        consume();
        const right = parseTerm();
        left = tok.value === "+" ? left + right : left - right;
      } else {
        break;
      }
    }
    return left;
  }

  function parseTerm(): number {
    let left = parsePower();
    while (true) {
      const tok = peek();
      if (tok && tok.type === "op" && (tok.value === "*" || tok.value === "/" || tok.value === "%")) {
        consume();
        const right = parsePower();
        if (tok.value === "*") left *= right;
        else if (tok.value === "/") {
          if (right === 0) return Number.NaN;
          left /= right;
        } else {
          if (right === 0) return Number.NaN;
          left %= right;
        }
      } else if (tok && (tok.type === "lparen" || tok.type === "ident")) {
        // Implicit multiplication like 2(3+4) or 2pi
        left *= parsePower();
      } else {
        break;
      }
    }
    return left;
  }

  function parsePower(): number {
    const base = parseUnary();
    const tok = peek();
    if (tok && tok.type === "op" && tok.value === "^") {
      consume();
      const exp = parsePower(); // right-associative
      return Math.pow(base, exp);
    }
    return base;
  }

  function parseUnary(): number {
    const tok = peek();
    if (tok && tok.type === "op" && (tok.value === "+" || tok.value === "-")) {
      consume();
      const val = parseUnary();
      return tok.value === "-" ? -val : val;
    }
    return parsePrimary();
  }

  function parsePrimary(): number {
    const tok = peek();
    if (!tok) return Number.NaN;

    if (tok.type === "number") {
      consume();
      return tok.value;
    }

    if (tok.type === "ident") {
      consume();
      if (tok.value in MATH_CONSTANTS) {
        return MATH_CONSTANTS[tok.value]!;
      }
      const fn = MATH_FUNCTIONS[tok.value];
      if (!fn) return Number.NaN;
      const next = peek();
      if (!next || next.type !== "lparen") return Number.NaN;
      consume();
      const args: number[] = [];
      if (peek()?.type !== "rparen") {
        args.push(parseExpression());
        while (peek()?.type === "comma") {
          consume();
          args.push(parseExpression());
        }
      }
      if (peek()?.type !== "rparen") return Number.NaN;
      consume();
      if (args.length === 0) return Number.NaN;
      return fn(...args);
    }

    if (tok.type === "lparen") {
      consume();
      const val = parseExpression();
      if (peek()?.type !== "rparen") return Number.NaN;
      consume();
      return val;
    }

    return Number.NaN;
  }

  const value = parseExpression();
  if (pos !== tokens.length || !Number.isFinite(value)) {
    return null;
  }

  return {
    expression: trimmed,
    value,
    formatted: formatSmartNumber(value),
  };
}

/* ============================================================================
 * 2. Offline Unit Converter
 * ============================================================================ */

export interface ConversionResult {
  kind: "unit" | "currency";
  fromText: string;
  toUnit: string;
  value: number;
  formatted: string;
  copyValue: string;
}

interface LinearUnit {
  category: "length" | "mass" | "data" | "time" | "volume";
  symbol: string;
  toBase: number;
}

const LINEAR_UNITS: Record<string, LinearUnit> = {
  // Length (base: meter)
  mm: { category: "length", symbol: "mm", toBase: 0.001 },
  millimeter: { category: "length", symbol: "mm", toBase: 0.001 },
  millimeters: { category: "length", symbol: "mm", toBase: 0.001 },
  cm: { category: "length", symbol: "cm", toBase: 0.01 },
  centimeter: { category: "length", symbol: "cm", toBase: 0.01 },
  centimeters: { category: "length", symbol: "cm", toBase: 0.01 },
  m: { category: "length", symbol: "m", toBase: 1 },
  meter: { category: "length", symbol: "m", toBase: 1 },
  meters: { category: "length", symbol: "m", toBase: 1 },
  metre: { category: "length", symbol: "m", toBase: 1 },
  metres: { category: "length", symbol: "m", toBase: 1 },
  km: { category: "length", symbol: "km", toBase: 1000 },
  kilometer: { category: "length", symbol: "km", toBase: 1000 },
  kilometers: { category: "length", symbol: "km", toBase: 1000 },
  in: { category: "length", symbol: "in", toBase: 0.0254 },
  inch: { category: "length", symbol: "in", toBase: 0.0254 },
  inches: { category: "length", symbol: "in", toBase: 0.0254 },
  ft: { category: "length", symbol: "ft", toBase: 0.3048 },
  foot: { category: "length", symbol: "ft", toBase: 0.3048 },
  feet: { category: "length", symbol: "ft", toBase: 0.3048 },
  yd: { category: "length", symbol: "yd", toBase: 0.9144 },
  yard: { category: "length", symbol: "yd", toBase: 0.9144 },
  yards: { category: "length", symbol: "yd", toBase: 0.9144 },
  mi: { category: "length", symbol: "mi", toBase: 1609.344 },
  mile: { category: "length", symbol: "mi", toBase: 1609.344 },
  miles: { category: "length", symbol: "mi", toBase: 1609.344 },

  // Mass (base: gram)
  mg: { category: "mass", symbol: "mg", toBase: 0.001 },
  g: { category: "mass", symbol: "g", toBase: 1 },
  gram: { category: "mass", symbol: "g", toBase: 1 },
  grams: { category: "mass", symbol: "g", toBase: 1 },
  kg: { category: "mass", symbol: "kg", toBase: 1000 },
  kilogram: { category: "mass", symbol: "kg", toBase: 1000 },
  kilograms: { category: "mass", symbol: "kg", toBase: 1000 },
  oz: { category: "mass", symbol: "oz", toBase: 28.349523125 },
  ounce: { category: "mass", symbol: "oz", toBase: 28.349523125 },
  ounces: { category: "mass", symbol: "oz", toBase: 28.349523125 },
  lb: { category: "mass", symbol: "lb", toBase: 453.59237 },
  lbs: { category: "mass", symbol: "lb", toBase: 453.59237 },
  pound: { category: "mass", symbol: "lb", toBase: 453.59237 },
  pounds: { category: "mass", symbol: "lb", toBase: 453.59237 },
  t: { category: "mass", symbol: "t", toBase: 1_000_000 },
  tonne: { category: "mass", symbol: "t", toBase: 1_000_000 },

  // Data (base: byte)
  b: { category: "data", symbol: "B", toBase: 1 },
  byte: { category: "data", symbol: "B", toBase: 1 },
  bytes: { category: "data", symbol: "B", toBase: 1 },
  kb: { category: "data", symbol: "KB", toBase: 1_000 },
  mb: { category: "data", symbol: "MB", toBase: 1_000_000 },
  gb: { category: "data", symbol: "GB", toBase: 1_000_000_000 },
  tb: { category: "data", symbol: "TB", toBase: 1_000_000_000_000 },
  kib: { category: "data", symbol: "KiB", toBase: 1024 },
  mib: { category: "data", symbol: "MiB", toBase: 1024 ** 2 },
  gib: { category: "data", symbol: "GiB", toBase: 1024 ** 3 },
  tib: { category: "data", symbol: "TiB", toBase: 1024 ** 4 },

  // Time (base: second)
  ms: { category: "time", symbol: "ms", toBase: 0.001 },
  s: { category: "time", symbol: "s", toBase: 1 },
  sec: { category: "time", symbol: "s", toBase: 1 },
  second: { category: "time", symbol: "s", toBase: 1 },
  seconds: { category: "time", symbol: "s", toBase: 1 },
  min: { category: "time", symbol: "min", toBase: 60 },
  mins: { category: "time", symbol: "min", toBase: 60 },
  minute: { category: "time", symbol: "min", toBase: 60 },
  minutes: { category: "time", symbol: "min", toBase: 60 },
  h: { category: "time", symbol: "h", toBase: 3600 },
  hr: { category: "time", symbol: "h", toBase: 3600 },
  hrs: { category: "time", symbol: "h", toBase: 3600 },
  hour: { category: "time", symbol: "h", toBase: 3600 },
  hours: { category: "time", symbol: "h", toBase: 3600 },
  d: { category: "time", symbol: "d", toBase: 86400 },
  day: { category: "time", symbol: "d", toBase: 86400 },
  days: { category: "time", symbol: "d", toBase: 86400 },
  wk: { category: "time", symbol: "wk", toBase: 604800 },
  week: { category: "time", symbol: "wk", toBase: 604800 },
  weeks: { category: "time", symbol: "wk", toBase: 604800 },

  // Volume (base: milliliter)
  ml: { category: "volume", symbol: "mL", toBase: 1 },
  dl: { category: "volume", symbol: "dL", toBase: 100 },
  l: { category: "volume", symbol: "L", toBase: 1000 },
  liter: { category: "volume", symbol: "L", toBase: 1000 },
  liters: { category: "volume", symbol: "L", toBase: 1000 },
  litre: { category: "volume", symbol: "L", toBase: 1000 },
  litres: { category: "volume", symbol: "L", toBase: 1000 },
  tsp: { category: "volume", symbol: "tsp", toBase: 4.92892 },
  tbsp: { category: "volume", symbol: "tbsp", toBase: 14.7868 },
  floz: { category: "volume", symbol: "fl oz", toBase: 29.5735 },
  cup: { category: "volume", symbol: "cup", toBase: 236.588 },
  cups: { category: "volume", symbol: "cups", toBase: 236.588 },
  pt: { category: "volume", symbol: "pt", toBase: 473.176 },
  qt: { category: "volume", symbol: "qt", toBase: 946.353 },
  gal: { category: "volume", symbol: "gal", toBase: 3785.41 },
  gallon: { category: "volume", symbol: "gal", toBase: 3785.41 },
  gallons: { category: "volume", symbol: "gal", toBase: 3785.41 },
};

const TEMP_ALIASES: Record<string, "c" | "f" | "k"> = {
  c: "c",
  "°c": "c",
  celsius: "c",
  f: "f",
  "°f": "f",
  fahrenheit: "f",
  k: "k",
  kelvin: "k",
};

const TEMP_SYMBOLS: Record<"c" | "f" | "k", string> = {
  c: "°C",
  f: "°F",
  k: "K",
};

export function evaluateUnitConversion(rawInput: string): ConversionResult | null {
  const match = rawInput
    .trim()
    .match(/^(-?\d+(?:[.,]\d+)?)\s*([°a-zA-Z]+)\s+(?:to|in|as|->)\s+([°a-zA-Z]+)$/i);
  if (!match) return null;

  const amount = Number(match[1]!.replace(",", "."));
  if (!Number.isFinite(amount)) return null;

  const fromKey = match[2]!.toLowerCase();
  const toKey = match[3]!.toLowerCase();

  // Temperature
  const fromTemp = TEMP_ALIASES[fromKey];
  const toTemp = TEMP_ALIASES[toKey];
  if (fromTemp && toTemp) {
    let celsius = amount;
    if (fromTemp === "f") celsius = ((amount - 32) * 5) / 9;
    else if (fromTemp === "k") celsius = amount - 273.15;

    let result = celsius;
    if (toTemp === "f") result = (celsius * 9) / 5 + 32;
    else if (toTemp === "k") result = celsius + 273.15;

    const numStr = formatSmartNumber(result);
    const toSymbol = TEMP_SYMBOLS[toTemp];
    return {
      kind: "unit",
      fromText: `${formatSmartNumber(amount)} ${TEMP_SYMBOLS[fromTemp]}`,
      toUnit: toSymbol,
      value: result,
      formatted: `${numStr} ${toSymbol}`,
      copyValue: `${numStr} ${toSymbol}`,
    };
  }

  // Linear units
  const fromUnit = LINEAR_UNITS[fromKey];
  const toUnit = LINEAR_UNITS[toKey];
  if (!fromUnit || !toUnit || fromUnit.category !== toUnit.category) {
    return null;
  }

  const result = (amount * fromUnit.toBase) / toUnit.toBase;
  const numStr = formatSmartNumber(result);
  return {
    kind: "unit",
    fromText: `${formatSmartNumber(amount)} ${fromUnit.symbol}`,
    toUnit: toUnit.symbol,
    value: result,
    formatted: `${numStr} ${toUnit.symbol}`,
    copyValue: `${numStr} ${toUnit.symbol}`,
  };
}

/* ============================================================================
 * 3. Currency Conversion Parser & Calculator
 * ============================================================================ */

export interface ParsedCurrencyQuery {
  amount: number;
  from: string;
  to: string;
}

const CURRENCY_SYMBOL_MAP: Record<string, string> = {
  $: "USD",
  "€": "EUR",
  "£": "GBP",
  "¥": "JPY",
  kr: "SEK",
  sek: "SEK",
  nok: "NOK",
  dkk: "DKK",
  usd: "USD",
  eur: "EUR",
  gbp: "GBP",
  jpy: "JPY",
  cad: "CAD",
  aud: "AUD",
  chf: "CHF",
  cny: "CNY",
  pln: "PLN",
  czk: "CZK",
  brl: "BRL",
  inr: "INR",
  krw: "KRW",
  mxn: "MXN",
  nzd: "NZD",
  sgd: "SGD",
  hkd: "HKD",
  try: "TRY",
  zar: "ZAR",
  huf: "HUF",
  ron: "RON",
  isk: "ISK",
  ils: "ILS",
  thb: "THB",
  myr: "MYR",
  php: "PHP",
  idr: "IDR",
};

export function parseCurrencyQuery(rawInput: string): ParsedCurrencyQuery | null {
  const trimmed = rawInput.trim();

  // Pattern A: "$50 to eur" or "€25 in sek"
  const prefixMatch = trimmed.match(
    /^([$€£¥])\s*(\d+(?:[.,]\d+)?)\s+(?:to|in|->)\s+([$€£¥]|[a-zA-Z]{2,3})$/i,
  );
  if (prefixMatch) {
    const from = CURRENCY_SYMBOL_MAP[prefixMatch[1]!.toLowerCase()];
    const amount = Number(prefixMatch[2]!.replace(",", "."));
    const to = CURRENCY_SYMBOL_MAP[prefixMatch[3]!.toLowerCase()];
    if (from && to && Number.isFinite(amount)) {
      return { amount, from, to };
    }
  }

  // Pattern B: "100 usd to eur" or "250 sek in $"
  const suffixMatch = trimmed.match(
    /^(\d+(?:[.,]\d+)?)\s*([a-zA-Z]{2,3}|[$€£¥])\s+(?:to|in|->)\s+([a-zA-Z]{2,3}|[$€£¥])$/i,
  );
  if (suffixMatch) {
    const amount = Number(suffixMatch[1]!.replace(",", "."));
    const from = CURRENCY_SYMBOL_MAP[suffixMatch[2]!.toLowerCase()];
    const to = CURRENCY_SYMBOL_MAP[suffixMatch[3]!.toLowerCase()];
    if (from && to && Number.isFinite(amount)) {
      return { amount, from, to };
    }
  }

  return null;
}

export function computeCurrencyConversion(
  query: ParsedCurrencyQuery,
  base: string,
  rates: Record<string, number>,
): ConversionResult | null {
  const normalizedBase = base.toUpperCase();
  const table: Record<string, number> = { [normalizedBase]: 1 };
  for (const [k, v] of Object.entries(rates)) {
    if (typeof v === "number" && Number.isFinite(v) && v > 0) {
      table[k.toUpperCase()] = v;
    }
  }

  const fromRate = table[query.from];
  const toRate = table[query.to];
  if (!fromRate || !toRate) return null;

  const converted = (query.amount / fromRate) * toRate;
  const formattedNum = converted.toLocaleString("en-US", {
    minimumFractionDigits: converted < 1 ? 4 : 2,
    maximumFractionDigits: converted < 1 ? 4 : 2,
  });

  return {
    kind: "currency",
    fromText: `${formatSmartNumber(query.amount)} ${query.from}`,
    toUnit: query.to,
    value: converted,
    formatted: `${formattedNum} ${query.to}`,
    copyValue: `${formattedNum} ${query.to}`,
  };
}

/* ============================================================================
 * 4. Direct URL, Domain, Localhost & IP Detection
 * ============================================================================ */

export function detectDirectUrl(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;

  // Explicit http(s) scheme
  if (/^https?:\/\/\S+$/i.test(trimmed)) {
    try {
      return new URL(trimmed).toString();
    } catch {
      return null;
    }
  }

  // Localhost with optional port and path
  if (/^localhost(:\d{1,5})?(\/\S*)?$/i.test(trimmed)) {
    return `http://${trimmed}`;
  }

  // IPv4 address with optional port and path
  const ipv4Match = trimmed.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?::(\d{1,5}))?(\/\S*)?$/);
  if (ipv4Match) {
    const octets = [ipv4Match[1], ipv4Match[2], ipv4Match[3], ipv4Match[4]].map(Number);
    if (octets.every((o) => o >= 0 && o <= 255)) {
      return `http://${trimmed}`;
    }
  }

  // www. or bare domain with valid TLD (at least 2 alpha letters) and optional port/path
  if (/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}(?::\d{1,5})?(?:\/\S*)?$/i.test(trimmed)) {
    return `https://${trimmed}`;
  }

  return null;
}

/* ============================================================================
 * 5. !bang Prefix Parser & Autocomplete
 * ============================================================================ */

export interface ParsedBang {
  engine: SearchEngine;
  bang: string;
  query: string;
}

export function parseBangQuery(rawInput: string, engines: readonly SearchEngine[]): ParsedBang | null {
  const trimmed = rawInput.trimStart();
  const match = trimmed.match(/^!([a-z0-9_-]+)(?:\s+(.*))?$/i);
  if (!match) return null;

  const bang = match[1]!.toLowerCase();
  const engine = engines.find((e) => e.bang?.toLowerCase() === bang);
  if (!engine) return null;

  return {
    engine,
    bang,
    query: (match[2] ?? "").trim(),
  };
}

export function findMatchingBangs(
  rawInput: string,
  engines: readonly SearchEngine[],
): SearchEngine[] {
  const trimmed = rawInput.trimStart();
  if (!trimmed.startsWith("!") || trimmed.includes(" ")) return [];
  const prefix = trimmed.slice(1).toLowerCase();
  return engines.filter((e) => e.bang && e.bang.toLowerCase().startsWith(prefix));
}

export function buildSearchUrl(engine: SearchEngine, query: string): string {
  return engine.urlTemplate.replace(/%s/g, encodeURIComponent(query));
}
