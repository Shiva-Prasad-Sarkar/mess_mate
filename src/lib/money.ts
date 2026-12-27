/** Money is always an integer number of minor units (paisa). */

/** Splits `total` in proportion to `weights` so the parts add up to exactly `total`. */
export function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum <= 0) return weights.map(() => 0);
  const raw = weights.map((w) => (total * w) / sum);
  const out = raw.map((v) => Math.floor(v));
  let rest = total - out.reduce((a, b) => a + b, 0);
  const order = raw
    .map((v, i) => ({ i, frac: v - Math.floor(v), w: weights[i] }))
    .filter((x) => x.w > 0)
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; rest > 0 && order.length > 0; k = (k + 1) % order.length, rest--) {
    out[order[k].i] += 1;
  }
  return out;
}

export function formatMoney(minor: number, currency = "৳"): string {
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(Math.round(minor));
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  const text = whole.toLocaleString("en-US") + (frac ? "." + String(frac).padStart(2, "0") : "");
  return `${sign}${currency}${text}`;
}

export const MAX_AMOUNT = 100_000_000; // 1,000,000.00

/** "1,250.50" -> 125050. Returns null for anything that is not a positive amount. */
export function parseMoney(input: string | number): number | null {
  let text = String(input).trim();
  // Commas must group thousands ("1,250" or "1,00,000"), so "12,50" is never read as 1250.
  if (text.includes(",")) {
    if (!/^\d{1,3}(,\d{2,3})*,\d{3}(\.\d{1,2})?$/.test(text)) return null;
    text = text.replace(/,/g, "");
  }
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  const minor = Math.round(Number(text) * 100);
  return minor > 0 && minor <= MAX_AMOUNT ? minor : null;
}
