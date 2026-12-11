/** Utilidades numéricas, EAN e de tempo compartilhadas pelos adapters. */

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function finiteFloat(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function localizedFloat(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed =
    typeof value === "number" ? value : Number(String(value).replace(",", "."));
  return Number.isFinite(parsed) ? parsed : null;
}

export function positiveFloat(value: unknown): number | null {
  const parsed = finiteFloat(value);
  return parsed !== null && parsed > 0 ? parsed : null;
}

export function positiveLocalizedFloat(value: unknown): number | null {
  const parsed = localizedFloat(value);
  return parsed !== null && parsed > 0 ? parsed : null;
}

export function positiveInt(value: unknown): number | null {
  const parsed = finiteFloat(value);
  if (parsed === null) return null;
  const integer = Math.trunc(parsed);
  return integer > 0 ? integer : null;
}

export function cleanEan(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const ean = String(value).trim();
  if (!ean || !/^\d+$/.test(ean) || /^0+$/.test(ean)) return null;
  return ean;
}

export function clampInt(
  raw: string | null | undefined,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(maximum, Math.max(minimum, Math.trunc(parsed)));
}

/**
 * Aceita apenas URLs HTTP(S). Também resolve caminhos relativos quando uma
 * base confiável é informada. Evita que um payload de catálogo injete
 * `javascript:`, `data:` ou esquemas equivalentes na UI/CSV.
 */
export function safeHttpUrl(value: unknown, base?: string): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  try {
    const parsed = base ? new URL(trimmed, base) : new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return base ? parsed.toString() : trimmed;
  } catch {
    return null;
  }
}
