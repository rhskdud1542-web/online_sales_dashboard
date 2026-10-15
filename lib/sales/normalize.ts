export function parseMoney(value: unknown): number {
  if (value === null || value === undefined || value === "") return 0;
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  const raw = String(value)
    .replace(/[₩원,\s]/g, "")
    .replace(/[^\d.-]/g, "");
  if (!raw || raw === "-" || raw === ".") return 0;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

export function parseQuantity(value: unknown): number {
  if (value === null || value === undefined || value === "") return 0;
  if (typeof value === "number") return Math.trunc(value);
  const raw = String(value).replace(/[^\d.-]/g, "");
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? Math.trunc(parsed) : Number.NaN;
}

export function parseDateToYmd(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  if (typeof value === "number") {
    const date = new Date(Math.round((value - 25569) * 86400 * 1000));
    return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
  }
  if (value === null || value === undefined || value === "") return null;

  const raw = String(value).trim();
  const compact = raw.match(/^(\d{4})(\d{2})(\d{2})/);
  if (compact) return `${compact[1]}-${compact[2]}-${compact[3]}`;

  const shortSlash = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2})(?:\s|$)/);
  if (shortSlash) {
    return `20${shortSlash[3]}-${shortSlash[1].padStart(2, "0")}-${shortSlash[2].padStart(2, "0")}`;
  }

  const normalized = raw.replace(/[.\/]/g, "-").replace(/\s.+$/, "");
  const parsed = new Date(normalized);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);

  const match = raw.match(/(\d{4})[-.\/년\s]*(\d{1,2})[-.\/월\s]*(\d{1,2})/);
  if (!match) return null;
  return `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`;
}

export function text(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const cleaned = String(value).trim();
  return cleaned.length ? cleaned : null;
}

export function normalizeProductName(value: string) {
  return value.replace(/\s+/g, " ").trim().toLowerCase();
}

export function inferRegion(address: string | null) {
  if (!address) return null;
  const first = address.trim().split(/\s+/)[0];
  return first || null;
}

export function percentChange(current: number, previous: number) {
  if (previous === 0) return current === 0 ? 0 : null;
  return ((current - previous) / Math.abs(previous)) * 100;
}
