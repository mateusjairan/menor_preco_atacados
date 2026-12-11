/** Matching cross-chain por EAN exato + fallback fuzzy, sem cruzar tamanhos. */

import { token_set_ratio } from "fuzzball";

import type { PackageUnit, Product } from "../shared/types";
import { stripSize } from "./units";

export const GROUP_THRESHOLD = 85;
export const SIMILAR_THRESHOLD = 60;

const NON_ALNUM_RE = /[^a-z0-9]+/g;
const SPACES_RE = /\s+/g;

/** Minúsculas, sem acento, pontuação trocada por espaço. */
export function normalizeName(text: string | null | undefined): string {
  const decomposed = (text ?? "").normalize("NFKD");
  const withoutAccents = decomposed.replace(/\p{M}/gu, "");
  const lowered = withoutAccents.toLowerCase();
  return lowered.replace(NON_ALNUM_RE, " ").replace(SPACES_RE, " ").trim();
}

export function nameWithoutSize(text: string | null | undefined): string {
  return normalizeName(stripSize(text ?? ""));
}

type SizeKey = [PackageUnit | null, number | null];

function sizeKey(product: Product): SizeKey {
  if (!product.packageUnit || product.packageSize === null) return [null, null];
  return [
    product.packageUnit,
    Math.round(product.packageSize * 1_000_000) / 1_000_000,
  ];
}

function bucketKey(product: Product): string {
  const [unit, size] = sizeKey(product);
  return `${unit ?? "none"}:${size === null ? "none" : size.toFixed(6)}`;
}

function sameSize(left: Product, right: Product): boolean {
  const [leftUnit, leftSize] = sizeKey(left);
  const [rightUnit, rightSize] = sizeKey(right);
  if (leftUnit === null && rightUnit === null) return true;
  if (leftUnit === null || rightUnit === null) return false;
  return leftUnit === rightUnit && leftSize === rightSize;
}

/** 100 para EAN igual; 0 para EAN diferente/tamanho incompatível. */
export function matchScore(left: Product, right: Product): number {
  if (left.ean && right.ean) {
    return left.ean === right.ean ? 100 : 0;
  }
  if (!sameSize(left, right)) return 0;

  const leftName = nameWithoutSize(left.name);
  const rightName = nameWithoutSize(right.name);
  if (!leftName || !rightName) return 0;
  return token_set_ratio(leftName, rightName);
}

export interface ProductGroup {
  key: string;
  products: Product[];
  score: number;
  similar: boolean;
}

export function groupDisplayName(group: ProductGroup): string {
  return group.products[0]?.name ?? "";
}

/** Agrupa por EAN e, para itens sem EAN, por nome + mesmo tamanho/unidade. */
export function groupProducts(products: Product[]): ProductGroup[] {
  const groups: ProductGroup[] = [];
  const eanIndex = new Map<string, ProductGroup>();
  const buckets = new Map<string, ProductGroup[]>();

  const addToBucket = (product: Product, group: ProductGroup): void => {
    const key = bucketKey(product);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(group);
    else buckets.set(key, [group]);
  };

  for (const product of products) {
    if (!product.ean) continue;
    const key = `ean:${product.ean}`;
    const existing = eanIndex.get(key);
    if (existing) {
      existing.products.push(product);
    } else {
      const group: ProductGroup = {
        key,
        products: [product],
        score: 100,
        similar: false,
      };
      eanIndex.set(key, group);
      groups.push(group);
      addToBucket(product, group);
    }
  }

  for (const product of products) {
    if (product.ean) continue;

    const bucket = buckets.get(bucketKey(product)) ?? [];
    let bestScore = -1;
    let bestGroup: ProductGroup | null = null;
    for (const group of bucket) {
      const reference = group.products[0];
      if (!reference) continue;
      const score = matchScore(product, reference);
      if (score > bestScore) {
        bestScore = score;
        bestGroup = group;
      }
    }

    if (bestGroup !== null && bestScore >= SIMILAR_THRESHOLD) {
      bestGroup.products.push(product);
      if (bestScore < GROUP_THRESHOLD) bestGroup.similar = true;
      bestGroup.score = Math.min(bestGroup.score, bestScore);
      continue;
    }

    const [unit, size] = sizeKey(product);
    const group: ProductGroup = {
      key: `name:${nameWithoutSize(product.name)}|${unit ?? "none"}|${size ?? "none"}`,
      products: [product],
      score: 100,
      similar: false,
    };
    groups.push(group);
    addToBucket(product, group);
  }

  return groups;
}

/** Menor preço unitário; se o grupo não tem unidade, cai para preço. */
export function bestInGroup(group: ProductGroup): Product | null {
  if (group.products.length === 0) return null;
  const withUnit = group.products.filter(
    (product) => product.unitPrice !== null,
  );
  const pool = withUnit.length > 0 ? withUnit : group.products;
  return pool.reduce((best, product) => {
    const bestKey = [best.unitPrice ?? 0, best.price] as const;
    const productKey = [product.unitPrice ?? 0, product.price] as const;
    return productKey[0] < bestKey[0] ||
      (productKey[0] === bestKey[0] && productKey[1] < bestKey[1])
      ? product
      : best;
  });
}

export function similarGroupCount(groups: ProductGroup[]): number {
  return groups.filter((group) => group.similar && group.products.length > 1)
    .length;
}
