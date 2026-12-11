import type { PackageUnit, TableRow } from "../../shared/types";

function groupThousands(value: number): string {
  const [integer, fraction] = value.toFixed(2).split(".");
  const grouped = (integer ?? "0").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${grouped},${fraction ?? "00"}`;
}

export function formatBRL(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value))
    return "—";
  return `R$ ${groupThousands(value)}`;
}

export function formatPct(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value))
    return "—";
  return `${Math.round(value * 100)}%`;
}

export function formatUnitPrice(
  unitPrice: number | null | undefined,
  packageUnit: PackageUnit | null | undefined,
): string {
  if (unitPrice === null || unitPrice === undefined || !packageUnit) return "—";
  const symbol = packageUnit === "l" ? "L" : packageUnit;
  return `R$ ${groupThousands(unitPrice)}/${symbol}`;
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat("pt-BR").format(value);
}

function decimal(value: number): string {
  return value
    .toFixed(2)
    .replace(/0+$/, "")
    .replace(/\.$/, "")
    .replace(".", ",");
}

export function formatSize(
  packageSize: number | null | undefined,
  packageUnit: PackageUnit | null | undefined,
): string {
  if (packageSize === null || packageSize === undefined || !packageUnit) {
    return "—";
  }
  if (packageUnit === "kg" && packageSize < 1) {
    const grams = packageSize * 1000;
    if (grams < 1) return `${decimal(grams * 1000)} mg`;
    return `${decimal(grams)} g`;
  }
  if (packageUnit === "l" && packageSize < 1) {
    return `${decimal(packageSize * 1000)} ml`;
  }
  const displayUnit = packageUnit === "l" ? "L" : packageUnit;
  return `${decimal(packageSize)} ${displayUnit}`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

function csvEscape(value: string | number): string {
  let text = String(value);

  // Neutraliza injeção de fórmula no Excel/LibreOffice. Nomes de produtos vêm
  // de catálogos de terceiros e podem começar com `=`, `+`, `-` ou `@`.
  if (typeof value === "string" && /^[=+\-@\t\r\n]/.test(text)) {
    text = `'${text}`;
  }

  if (/[;"\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function toCsv(rows: TableRow[]): string {
  const header = [
    "Produto",
    "Rede",
    "Preço",
    "Tamanho",
    "Desconto",
    "Link",
    "Destaque",
  ];
  const lines = rows.map((row) =>
    [
      row.product,
      row.chain,
      row.price.toFixed(2).replace(".", ","),
      row.size,
      row.discount,
      row.url,
      row.highlight,
    ]
      .map(csvEscape)
      .join(";"),
  );
  return [header.join(";"), ...lines].join("\r\n");
}

export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob([`\uFEFF${csv}`], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function safeFilename(term: string): string {
  const slug = term
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  return `radar-preco-${slug || "busca"}-${date}.csv`;
}
