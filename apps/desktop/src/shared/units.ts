/** Unit conversion tables for the Convert tile. Pure functions, no I/O. Currency is handled separately (rates come from the network). */

export interface Unit {
  key: string;
  label: string;
  /** Multiplier to the category's base unit. Temperature uses `toBase`/`fromBase` instead. */
  f: number;
  toBase?: (v: number) => number;
  fromBase?: (v: number) => number;
}

export interface Category {
  key: string;
  name: string;
  units: Unit[];
}

const u = (key: string, label: string, f: number): Unit => ({ key, label, f });

export const CATEGORIES: Category[] = [
  {
    key: "length",
    name: "Length",
    units: [u("mm", "Millimeter", 0.001), u("cm", "Centimeter", 0.01), u("m", "Meter", 1), u("km", "Kilometer", 1000), u("in", "Inch", 0.0254), u("ft", "Foot", 0.3048), u("yd", "Yard", 0.9144), u("mi", "Mile", 1609.344), u("nmi", "Nautical mile", 1852)],
  },
  {
    key: "mass",
    name: "Weight",
    units: [u("mg", "Milligram", 0.000001), u("g", "Gram", 0.001), u("kg", "Kilogram", 1), u("t", "Metric ton", 1000), u("oz", "Ounce", 0.028349523125), u("lb", "Pound", 0.45359237), u("st", "Stone", 6.35029318)],
  },
  {
    key: "temp",
    name: "Temperature",
    units: [
      { key: "C", label: "Celsius", f: 1 },
      { key: "F", label: "Fahrenheit", f: 1, toBase: (v) => ((v - 32) * 5) / 9, fromBase: (v) => (v * 9) / 5 + 32 },
      { key: "K", label: "Kelvin", f: 1, toBase: (v) => v - 273.15, fromBase: (v) => v + 273.15 },
    ],
  },
  {
    key: "volume",
    name: "Volume",
    units: [u("ml", "Milliliter", 0.001), u("l", "Liter", 1), u("tsp", "Teaspoon (US)", 0.00492892159375), u("tbsp", "Tablespoon (US)", 0.01478676478125), u("floz", "Fluid ounce (US)", 0.0295735295625), u("cup", "Cup (US)", 0.2365882365), u("pt", "Pint (US)", 0.473176473), u("gal", "Gallon (US)", 3.785411784), u("m3", "Cubic meter", 1000)],
  },
  {
    key: "area",
    name: "Area",
    units: [u("cm2", "Sq centimeter", 0.0001), u("m2", "Sq meter", 1), u("ha", "Hectare", 10000), u("km2", "Sq kilometer", 1_000_000), u("in2", "Sq inch", 0.00064516), u("ft2", "Sq foot", 0.09290304), u("ac", "Acre", 4046.8564224), u("mi2", "Sq mile", 2589988.110336)],
  },
  {
    key: "speed",
    name: "Speed",
    units: [u("ms", "Meter/second", 1), u("kmh", "Kilometer/hour", 1 / 3.6), u("mph", "Mile/hour", 0.44704), u("kn", "Knot", 1852 / 3600), u("fts", "Foot/second", 0.3048)],
  },
  {
    key: "time",
    name: "Time",
    units: [u("ms", "Millisecond", 0.001), u("s", "Second", 1), u("min", "Minute", 60), u("h", "Hour", 3600), u("d", "Day", 86400), u("wk", "Week", 604800), u("yr", "Year (365 d)", 31_536_000)],
  },
  {
    key: "data",
    name: "Data",
    units: [u("B", "Byte", 1), u("KB", "Kilobyte", 1e3), u("MB", "Megabyte", 1e6), u("GB", "Gigabyte", 1e9), u("TB", "Terabyte", 1e12), u("KiB", "Kibibyte", 1024), u("MiB", "Mebibyte", 1024 ** 2), u("GiB", "Gibibyte", 1024 ** 3)],
  },
];

export function convertUnit(cat: Category, from: string, to: string, value: number): number | null {
  const a = cat.units.find((x) => x.key === from);
  const b = cat.units.find((x) => x.key === to);
  if (!a || !b || !Number.isFinite(value)) return null;
  const base = a.toBase ? a.toBase(value) : value * a.f;
  return b.fromBase ? b.fromBase(base) : base / b.f;
}

/** Converts between currencies given rates quoted against one common base (rates[base] = 1). */
export function convertCurrency(rates: Record<string, number>, from: string, to: string, value: number): number | null {
  const a = rates[from];
  const b = rates[to];
  if (!(a > 0) || !(b > 0) || !Number.isFinite(value)) return null;
  return (value / a) * b;
}

/** Compact, readable number: up to 6 significant digits, no float noise, thousands separators. */
export function fmt(n: number | null): string {
  if (n == null || !Number.isFinite(n)) return "—";
  if (n === 0) return "0";
  const abs = Math.abs(n);
  if (abs >= 1e15 || abs < 1e-6) return n.toExponential(4);
  const digits = abs >= 1000 ? 2 : abs >= 1 ? 4 : 6;
  return Number(n.toFixed(digits)).toLocaleString("en-US", { maximumFractionDigits: digits });
}

/** Parses user input like "1,234.5" or "12". Returns null for anything that isn't a plain number. */
export function parseAmount(s: string): number | null {
  const t = s.replace(/,/g, "").trim();
  if (!t || !/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t)) return null;
  return Number(t);
}
