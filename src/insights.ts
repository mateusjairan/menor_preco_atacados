/** Leitura de mercado derivada dos dados da busca, sem números inventados. */

import type {
  ChainOffer,
  ChainResult,
  MarketSummary,
  Product,
} from "../shared/types";
import type { ProductGroup } from "./matching";
import { similarGroupCount } from "./matching";
import { formatBRL, formatPct } from "./units";

export type { ChainOffer };
export { formatBRL, formatPct };

export function buildMarketSummary(
  results: ChainResult[],
  products: Product[],
  groups: ProductGroup[],
): MarketSummary {
  const collected = products
    .map((product) => product.collectedAt)
    .filter((value) => Boolean(value));
  const collectedAt =
    collected.length > 0
      ? collected.reduce((latest, value) =>
          value.localeCompare(latest) > 0 ? value : latest,
        )
      : null;

  return {
    totalProducts: products.length,
    comparableProducts: products.filter((product) => product.unitPrice !== null)
      .length,
    missingSize: products.filter((product) => product.unitPrice === null)
      .length,
    chainsWithResults: results.filter((result) => result.products.length > 0)
      .length,
    chainsTotal: results.length,
    errors: results.filter((result) => result.error !== null).length,
    similarGroups: similarGroupCount(groups),
    collectedAt,
  };
}

export function referenceGroup(
  groups: ProductGroup[],
  best: Product | null,
): ProductGroup | null {
  if (best === null) return null;
  return groups.find((group) => group.products.includes(best)) ?? null;
}

/** Melhor oferta de cada rede dentro do mesmo grupo, ordenada por preço/un. */
export function chainComparison(group: ProductGroup | null): ChainOffer[] {
  if (group === null) return [];

  const byChain = new Map<string, ChainOffer>();
  for (const product of group.products) {
    if (product.unitPrice === null) continue;
    const offer: ChainOffer = {
      chain: product.chain,
      product,
      unitPrice: product.unitPrice,
    };
    const current = byChain.get(product.chain);
    if (
      !current ||
      offer.unitPrice < current.unitPrice ||
      (offer.unitPrice === current.unitPrice &&
        offer.product.price < current.product.price)
    ) {
      byChain.set(product.chain, offer);
    }
  }

  return [...byChain.values()].sort(
    (left, right) =>
      left.unitPrice - right.unitPrice ||
      left.product.price - right.product.price,
  );
}

export interface RankingLike {
  bestOverall: Product | null;
}

export function marketInsights(
  ranking: RankingLike,
  summary: MarketSummary,
  comparison: ChainOffer[],
): string[] {
  const insights: string[] = [];
  const best = ranking.bestOverall;

  if (best === null) {
    insights.push(
      "Nenhum item desta busca teve tamanho identificado; o ranking por unidade não pôde ser calculado.",
    );
  } else {
    insights.push(
      `${best.chain} lidera em ${best.name} com ${formatBRL(best.price)}.`,
    );
    if (comparison.length >= 2) {
      const first = comparison[0];
      const second = comparison[1];
      if (first && second && second.product.price > 0) {
        const gap = 1 - first.product.price / second.product.price;
        insights.push(
          `O segundo colocado, ${second.chain}, está ${formatPct(gap)} acima no mesmo produto/tamanho.`,
        );
      }
    } else {
      insights.push(
        "Não há outro preço comparável do mesmo produto/tamanho nesta busca.",
      );
    }
  }

  const count = summary.totalProducts;
  const noun = count === 1 ? "item" : "itens";
  const verb = count === 1 ? "coletado" : "coletados";
  let coverage = `${count} ${noun} ${verb} em ${summary.chainsWithResults} de ${summary.chainsTotal} redes`;
  if (summary.errors) {
    const failure = summary.errors === 1 ? "falhou" : "falharam";
    coverage += `; ${summary.errors} ${failure}`;
  }
  insights.push(`${coverage}.`);

  const quality: string[] = [];
  if (summary.missingSize) {
    quality.push(`${summary.missingSize} sem tamanho identificado`);
  }
  if (summary.similarGroups) {
    quality.push(`${summary.similarGroups} com nome aproximado`);
  }
  if (quality.length > 0) {
    insights.push(`Qualidade dos dados: ${quality.join(" e ")}.`);
  }

  return insights;
}
