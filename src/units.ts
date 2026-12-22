/**
 * Parse de tamanho de embalagem e cálculo de preço unitário.
 *
 * O tamanho considerado é o **conteúdo total** da embalagem. Exemplos:
 *
 * - `Coca-Cola 2L` -> 2 L
 * - `Coca-Cola 6 x 350ml` -> 2,1 L
 * - `Pack c/ 6 Unid de 350ml` -> 2,1 L
 * - `Kit Coca-Cola 2L + Fanta 2L` -> 4 L
 */

import type { PackageUnit } from "../shared/types";

type Size = [value: number, unit: PackageUnit];
type Component = [value: number, unit: PackageUnit];
type ContentSize = [
  value: number,
  unit: PackageUnit,
  start: number,
  end: number,
];
type CountMatch = [count: number, start: number, end: number];

const WORD = String.raw`[\p{L}\p{N}_]`;
const NOT_WORD_BEFORE = `(?<!${WORD})`;

const UNIT_TOKEN = `kg|quilogramas?|quilos?|g|gramas?|gr|mg|mll|ml|mililitros?|l|litros?|lts?|un|unid(?:ade)?s?|pct|pacote|caps`;
const CONTENT_UNIT_TOKEN = `(?:kg|quilogramas?|quilos?|g|gramas?|gr|mg|mll|ml|mililitros?|l|litros?|lts?)`;
const COUNT_NOUN = `(?:unidades?|unid(?:ade)?s?|un|garrafas?|latas?|caixas?|pacotes?|fardos?|rolos?|pct)`;

// `6x350ml`, `2 x 2L`, `12×1 L`, `6*350ml`.
const MULTIPLIER_RE = new RegExp(
  String.raw`${NOT_WORD_BEFORE}(\d+)\s*[xX×*]\s*(\d+(?:[.,]\d+)?)\s*(${UNIT_TOKEN})\b`,
  "giu",
);

// Tamanho isolado: `1kg`, `500g`, `900ml`, `1,5l`, `30un`, `1 litro`.
const SIZE_RE = new RegExp(
  String.raw`${NOT_WORD_BEFORE}(\d+(?:[.,]\d+)?)\s*(${UNIT_TOKEN})\b`,
  "giu",
);

// `Pack 6`, `Pack c/ 6`, `Pack C6`. O lookahead evita ler `Pack 2L` como 2 un.
const PACK_RE = new RegExp(
  String.raw`${NOT_WORD_BEFORE}pack\s*(?:c\s*/?\s*|com\s+|de\s+)?(\d+)(?!\d)(?!\s*${CONTENT_UNIT_TOKEN}\b)`,
  "giu",
);

// `6-pack`, `12 pack`.
const N_PACK_RE = new RegExp(
  String.raw`${NOT_WORD_BEFORE}(\d+)(?!\d)\s*[- ]?\s*pack\b(?!\s*${CONTENT_UNIT_TOKEN}\b)`,
  "giu",
);

// "Multipack 350ml", "Pack 2L", "Fardo 350ml": sem quantidade explícita,
// o total é desconhecido. Melhor ficar sem preço unitário do que chutar.
// "Stand Pack" é formato de embalagem, não multiplicador.
const AMBIGUOUS_PACK_RE = /\b(?:multipack|pack|fardo)\b/iu;
const STAND_PACK_RE = /stand\s*pack/iu;

// `6 unidades`, `6 latas`, `12un`.
const COUNT_NOUN_RE = new RegExp(
  String.raw`${NOT_WORD_BEFORE}(\d+)(?!\d)\s*${COUNT_NOUN}\b`,
  "giu",
);

// `fardo 12`, `caixa com 6`, `pacote de 12`.
const CONTAINER_RE = new RegExp(
  String.raw`${NOT_WORD_BEFORE}(?:fardo|caixa|pacote)\s*(?:com\s+|c\s*/?\s*|de\s+)?(\d+)(?!\d)(?!\s*${CONTENT_UNIT_TOKEN}\b)`,
  "giu",
);

// `leve 6 pague 5`, `leve3pague 2` e `leve 6`.
// O lookahead evita ler `Leve 1l`/`Leve 500ml` como contagem.
const LEVE_PAGUE_RE = new RegExp(
  String.raw`${NOT_WORD_BEFORE}(?:leve|lv)\s*(\d+)(?!\d)(?!\s*${CONTENT_UNIT_TOKEN}\b)\s*(?:pague|pg)\s*\d+`,
  "giu",
);
const LEVE_RE = new RegExp(
  String.raw`${NOT_WORD_BEFORE}(?:leve|lv)\s*(\d+)(?!\d)(?!\s*${CONTENT_UNIT_TOKEN}\b)`,
  "giu",
);

// `Leve 500 Pague 350ml`: o volume/unidade após "pague" define o tamanho.
const LEVE_PAGUE_SIZE_RE = new RegExp(
  String.raw`${NOT_WORD_BEFORE}(?:leve|lv)\s*(\d+)\s*(?:pague|pg)\s*(\d+(?:[.,]\d+)?)\s*(${CONTENT_UNIT_TOKEN})\b`,
  "giu",
);

// `c/6` e `c6`.
const C_SLASH_RE = new RegExp(
  String.raw`${NOT_WORD_BEFORE}c\s*/\s*(\d+)\b`,
  "giu",
);
const C_NUM_RE = new RegExp(String.raw`${NOT_WORD_BEFORE}c(\d+)\b`, "giu");

// `dúzia`, `duzia`, `dz`, `meia dúzia` e múltiplos (`2 dúzias`, `3 dz`).
const DOZEN_MULTIPLIER_RE =
  /(?<![\p{L}\p{N}_])(\d+(?:[.,]\d+)?)\s*(?:d[uú]zias?|dz)\b/iu;
const HALF_DOZEN_RE = /\bmeia\s+(?:d[uú]zia|dz)\b/iu;
const DOZEN_RE = /\b(?:d[uú]zias?|dz)\b/iu;
const SOLD_BY_KG_RE = /\bkg\b/iu;
// Ovos com contagem solta no nome (`Ovos 12`), sem un/dz.
const EGG_STANDALONE_COUNT_RE =
  /\bovos?\b[^\d]{0,40}\b(\d{1,3})(?!\d)(?!\s*(?:g|kg|ml|l|litros?|graos?|dias?)\b)/iu;

const COUNT_PATTERNS: RegExp[] = [
  PACK_RE,
  N_PACK_RE,
  LEVE_PAGUE_RE,
  LEVE_RE,
  CONTAINER_RE,
  COUNT_NOUN_RE,
  C_SLASH_RE,
  C_NUM_RE,
];

const MASS_UNITS = new Map<string, Size>([
  ["kg", [1, "kg"]],
  ["quilo", [1, "kg"]],
  ["quilos", [1, "kg"]],
  ["quilograma", [1, "kg"]],
  ["quilogramas", [1, "kg"]],
  ["g", [0.001, "kg"]],
  ["grama", [0.001, "kg"]],
  ["gramas", [0.001, "kg"]],
  ["gr", [0.001, "kg"]],
  ["mg", [0.000001, "kg"]],
]);

const VOLUME_UNITS = new Map<string, Size>([
  ["l", [1, "l"]],
  ["litro", [1, "l"]],
  ["litros", [1, "l"]],
  ["lt", [1, "l"]],
  ["lts", [1, "l"]],
  ["ml", [0.001, "l"]],
  ["mll", [0.001, "l"]],
  ["mililitro", [0.001, "l"]],
  ["mililitros", [0.001, "l"]],
]);

const COUNT_UNITS = new Map<string, PackageUnit>([
  ["un", "un"],
  ["unid", "un"],
  ["unidade", "un"],
  ["unidades", "un"],
  ["pct", "un"],
  ["pacote", "un"],
  ["caps", "un"],
]);

const CAMEL_RE = /(?<=[a-z])(?=[A-Z])/g;
const LETTER_DIGIT_RE = /(?<=[A-Za-z])(?=\d)/g;
const DIGIT_LETTER_RE = /(?<=\d)(?=[A-Za-z])/g;
const NUMBER_COMMA_RE = /(?<=\d)\s+([.,])\s*(?=\d)/g;
const L_P_SHORTHAND_RE = new RegExp(
  String.raw`${NOT_WORD_BEFORE}l\s+(\d+)\s+p\s+(\d+(?:[.,]\d+)?)\s+(${CONTENT_UNIT_TOKEN})\b`,
  "giu",
);

/** Separa tamanho grudado em palavra: `Vidro250ml`, `360mlOferta`, `1 ,15Kg`. */
function prepare(text: string): string {
  let prepared = text.replace(CAMEL_RE, " ");
  prepared = prepared.replace(LETTER_DIGIT_RE, " ");
  prepared = prepared.replace(DIGIT_LETTER_RE, " ");
  prepared = prepared.replace(NUMBER_COMMA_RE, "$1");
  prepared = prepared.replace(/\s+/g, " ").trim();

  // `L500P350ml`/`L 500 P 350 ml` é a forma curta de Leve/Pague.
  return prepared.replace(
    L_P_SHORTHAND_RE,
    (_match, count: string, size: string, unit: string) =>
      `Leve ${count} Pague ${size} ${unit}`,
  );
}

function toFloat(raw: string): number | null {
  const value = Number(raw.replace(",", "."));
  return Number.isFinite(value) && value > 0 ? value : null;
}

function normalizeUnit(raw: string): Size | null {
  const token = raw.trim().toLowerCase();
  const mass = MASS_UNITS.get(token);
  if (mass) return mass;
  const volume = VOLUME_UNITS.get(token);
  if (volume) return volume;
  const count = COUNT_UNITS.get(token);
  if (count) return [1, count];
  return null;
}

function combine(components: Component[]): [number | null, PackageUnit | null] {
  if (components.length === 0) return [null, null];
  const units = new Set(components.map(([, unit]) => unit));
  if (units.size !== 1) return [null, null];
  const total = components.reduce((sum, [value]) => sum + value, 0);
  return [total, [...units][0] ?? null];
}

function extractCount(text: string): CountMatch | null {
  for (const pattern of COUNT_PATTERNS) {
    pattern.lastIndex = 0;
    const match = pattern.exec(text);
    if (match === null) continue;
    const count = toFloat(match[1] ?? "");
    if (count !== null && Number.isInteger(count)) {
      return [count, match.index, match.index + match[0].length];
    }
  }
  return null;
}

function contentSizes(text: string): ContentSize[] {
  const sizes: ContentSize[] = [];
  for (const match of text.matchAll(SIZE_RE)) {
    const value = toFloat(match[1] ?? "");
    const normalized = normalizeUnit(match[2] ?? "");
    if (value === null || normalized === null) continue;
    const [factor, unit] = normalized;
    // Só massa e volume entram como conteúdo; unidades ficam para a contagem.
    if (unit === "kg" || unit === "l") {
      const start = match.index;
      sizes.push([value * factor, unit, start, start + match[0].length]);
    }
  }
  return sizes;
}

function hasKitSeparator(text: string): boolean {
  const lowered = text.toLowerCase();
  return (
    text.includes("+") ||
    lowered.includes("kit") ||
    /(?<=\s)e(?=\s)/.test(lowered)
  );
}

function isAmbiguousPack(text: string): boolean {
  if (STAND_PACK_RE.test(text)) return false;
  return AMBIGUOUS_PACK_RE.test(text);
}

/** Extrai o conteúdo total e a unidade base de um nome/descrição. */
export function parsePackage(
  text: string | null | undefined,
): Size | [null, null] {
  if (!text) return [null, null];

  const prepared = prepare(text);
  const components: Component[] = [];
  let working = prepared;

  // 1) Multiplicadores explícitos: 6x350ml, 2x2L, 12 x 1 L.
  for (const match of prepared.matchAll(MULTIPLIER_RE)) {
    const count = toFloat(match[1] ?? "");
    const value = toFloat(match[2] ?? "");
    const normalized = normalizeUnit(match[3] ?? "");
    if (count === null || value === null || normalized === null) continue;
    const [factor, unit] = normalized;
    components.push([count * value * factor, unit]);
    const start = match.index;
    const end = start + match[0].length;
    working =
      working.slice(0, start) + " ".repeat(end - start) + working.slice(end);
  }

  const lowered = prepared.toLowerCase();
  const isPaper =
    lowered.includes("papel higi") || lowered.includes("papel toalha");

  // 2) Oferta "Leve 500 Pague 350ml": entrega 500 ml, sem contar 500 un.
  // Papel não entra aqui: o peso é do produto, não volume multiplicável.
  let leveSizeMatched = false;
  if (!isPaper) {
    for (const match of prepared.matchAll(LEVE_PAGUE_SIZE_RE)) {
      const first = toFloat(match[1] ?? "");
      const second = toFloat(match[2] ?? "");
      const normalized = normalizeUnit(match[3] ?? "");
      if (first === null || second === null || normalized === null) continue;
      // Em "Leve X Pague Y", X deve ser maior que Y. Evita lixo como
      // "Leve 16 Pague 1596g" (nome concatenado).
      if (first <= second) continue;
      const [factor, unit] = normalized;
      components.push([first * factor, unit]);
      const start = match.index;
      const end = start + match[0].length;
      working =
        working.slice(0, start) + " ".repeat(end - start) + working.slice(end);
      leveSizeMatched = true;
    }
  }

  // 3) Tamanhos isolados (já sem os trechos de multiplicador/oferta).
  let content = contentSizes(working);
  const countMatch = leveSizeMatched ? null : extractCount(prepared);
  const used = new Set<number>();

  if (countMatch !== null) {
    const [count, countStart, countEnd] = countMatch;
    // Nome malformado tipo "Pague 1596g": o tamanho se sobrepõe à contagem.
    content = content.filter(
      (size) => !(size[2] < countEnd && size[3] > countStart),
    );

    // Papel higiênico/toalha é vendido por rolo. O peso em gramas é do
    // produto, não conteúdo multiplicável; preço/unidade é o justo.
    const hasRoll = prepared
      .slice(countStart, countEnd)
      .toLowerCase()
      .includes("rolo");
    if (isPaper || hasRoll) {
      return [count, "un"];
    }
  }

  // 4) "6 unidades de 350ml": associa a contagem ao tamanho mais próximo.
  if (components.length === 0 && countMatch !== null && content.length > 0) {
    const [count, countStart, countEnd] = countMatch;
    const after = content
      .map((size, index) => (size[2] >= countEnd ? index : -1))
      .filter((index) => index >= 0);
    const before = content
      .map((size, index) => (size[3] <= countStart ? index : -1))
      .filter((index) => index >= 0);
    const chosen =
      after.length > 0
        ? after[0]
        : before.length > 0
          ? before[before.length - 1]
          : null;
    if (chosen !== null && chosen !== undefined) {
      const [value, unit] = content[chosen];
      components.push([count * value, unit]);
      used.add(chosen);
    }
  }

  // 5) Pack/fardo sem quantidade: não dá para saber o conteúdo total.
  if (
    components.length === 0 &&
    content.length > 0 &&
    !hasKitSeparator(prepared) &&
    isAmbiguousPack(prepared)
  ) {
    return [null, null];
  }

  // 6) Kit com mais de um item: soma os conteúdos do mesmo tipo.
  const extra = content.filter((_, index) => !used.has(index));
  if (components.length > 0 && extra.length > 0 && hasKitSeparator(prepared)) {
    for (const [value, unit] of extra) components.push([value, unit]);
  } else if (components.length === 0) {
    if (content.length > 1 && hasKitSeparator(prepared)) {
      for (const [value, unit] of content) components.push([value, unit]);
    } else if (content.length > 0) {
      const [value, unit] = content[0];
      components.push([value, unit]);
    }
  }

  const [total, totalUnit] = combine(components);
  if (total !== null && totalUnit !== null) return [total, totalUnit];

  // 7) Sem volume/massa: `6 unidades` ou `30un` são a própria embalagem.
  if (countMatch !== null) return [countMatch[0], "un"];
  if (content.length > 0) return [content[0][0], content[0][1]];

  // 8) Ovos (dúzia, dz, múltiplos e contagem solta) e produtos vendidos por kg.
  const dozenMatch = prepared.match(DOZEN_MULTIPLIER_RE);
  if (dozenMatch) {
    const amount = toFloat(dozenMatch[1] ?? "");
    if (amount !== null) {
      const count = Math.round(amount * 12);
      if (count > 0 && Math.abs(amount * 12 - count) < 1e-6) {
        return [count, "un"];
      }
    }
  }
  if (HALF_DOZEN_RE.test(prepared)) return [6, "un"];
  if (DOZEN_RE.test(prepared)) return [12, "un"];
  const eggStandalone = prepared.match(EGG_STANDALONE_COUNT_RE);
  if (eggStandalone) {
    const count = Number(eggStandalone[1]);
    if (Number.isInteger(count) && count > 0 && count <= 1200) {
      return [count, "un"];
    }
  }
  if (SOLD_BY_KG_RE.test(prepared)) return [1, "kg"];

  return [null, null];
}

/** Preço por kg/l/un. Sem tamanho confiável, não há ranking justo. */
export function computeUnitPrice(
  price: number | null | undefined,
  packageSize: number | null | undefined,
): number | null {
  if (price === null || price === undefined || price <= 0) return null;
  if (packageSize === null || packageSize === undefined || packageSize <= 0) {
    return null;
  }
  return price / packageSize;
}

/** Remove tamanhos e contagens para comparar nomes entre redes. */
export function stripSize(text: string | null | undefined): string {
  if (!text) return "";
  let cleaned = prepare(text);
  cleaned = cleaned.replace(MULTIPLIER_RE, " ");
  cleaned = cleaned.replace(SIZE_RE, " ");
  for (const pattern of COUNT_PATTERNS) {
    cleaned = cleaned.replace(pattern, " ");
  }
  return cleaned;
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
  if (packageSize === null || packageSize === undefined) return "—";
  if (!packageUnit) return "—";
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

export function formatUnitPrice(
  unitPrice: number | null | undefined,
  packageUnit: PackageUnit | null | undefined,
): string {
  if (unitPrice === null || unitPrice === undefined || !packageUnit) return "—";
  const symbol = packageUnit === "l" ? "L" : packageUnit;
  return `R$ ${groupThousands(unitPrice)}/${symbol}`;
}

export function formatPct(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value))
    return "—";
  return `${Math.round(value * 100)}%`;
}
