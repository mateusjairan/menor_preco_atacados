/** Monta o payload de busca consumido pela SPA. */

import type {
  ChainResult,
  Product,
  SearchResponse,
  SourceRow,
  TableRow,
} from "../shared/types";
import { rank, search, sortProducts } from "./aggregator";
import type { AppConfig } from "./config";
import {
  buildMarketSummary,
  chainComparison,
  marketInsights,
  referenceGroup,
} from "./insights";
import { bestInGroup, groupProducts } from "./matching";
import { formatSize } from "./units";
import { safeHttpUrl } from "./utils";

/**
 * Defesa em profundidade: os adapters já montam URLs a partir de bases
 * conhecidas, mas um payload de catálogo nunca deve chegar à UI com um
 * esquema inesperado (`javascript:`, `data:`, ...).
 */
function sanitizeProduct(product: Product): Product {
  return {
    ...product,
    url: safeHttpUrl(product.url) ?? "",
    imageUrl: safeHttpUrl(product.imageUrl),
  };
}

function productKey(product: Product): string {
  return JSON.stringify([
    product.chainSlug,
    product.url,
    product.price,
    product.name,
  ]);
}

function buildRows(
  products: Product[],
  bestOverall: Product | null,
): TableRow[] {
  const groups = groupProducts(products);
  const overallKey = bestOverall ? productKey(bestOverall) : null;

  const groupBests = new Set<string>();
  for (const group of groups) {
    const chains = new Set(group.products.map((product) => product.chain));
    if (chains.size < 2) continue;
    const groupBest = bestInGroup(group);
    if (groupBest && groupBest.unitPrice !== null) {
      groupBests.add(productKey(groupBest));
    }
  }

  return sortProducts(products).map((product, index) => {
    const identity = productKey(product);
    let highlight: TableRow["highlight"] = "";
    if (identity === overallKey) highlight = "Menor geral";
    else if (groupBests.has(identity)) highlight = "Menor do grupo";

    const discount =
      product.listPrice !== null && product.listPrice > product.price
        ? `${Math.round((1 - product.price / product.listPrice) * 100)}%`
        : "";

    return {
      key: `${identity}#${index}`,
      product: product.name,
      chain: product.chain,
      chainSlug: product.chainSlug,
      price: product.price,
      size: formatSize(product.packageSize, product.packageUnit),
      discount,
      url: product.url,
      highlight,
    };
  });
}

function buildSources(results: ChainResult[]): SourceRow[] {
  return results.map((result) => ({
    chain: result.chain,
    slug: result.slug,
    items: result.products.length,
    elapsedMs: result.elapsedMs,
    status: result.error ?? "OK",
  }));
}

export interface SearchRequest {
  term: string;
  chains: string[];
  includeReverse: boolean;
  config: AppConfig;
  maxPages?: number;
}

export interface SearchResponseFromResultsRequest {
  term: string;
  chains: string[];
  includeReverse: boolean;
  results: ChainResult[];
  source: "snapshot" | "live";
  capturedAt: string | null;
  snapshotRunId: number | null;
  generatedAt?: string;
}

export function buildSearchResponseFromResults(
  request: SearchResponseFromResultsRequest,
): SearchResponse {
  const results = request.results.map((result) => ({
    ...result,
    products: result.products.map(sanitizeProduct),
  }));

  const products = results.flatMap((result) => result.products);
  const groups = groupProducts(products);
  const summary = buildMarketSummary(results, products, groups);
  const ranking = rank(results);
  const group = referenceGroup(groups, ranking.bestOverall);
  const comparison = chainComparison(group);
  const insights = marketInsights(ranking, summary, comparison);

  return {
    term: request.term,
    chains: request.chains,
    includeReverse: request.includeReverse,
    generatedAt: request.generatedAt ?? new Date().toISOString(),
    source: request.source,
    capturedAt: request.capturedAt,
    snapshotRunId: request.snapshotRunId,
    results,
    products,
    rows: buildRows(products, ranking.bestOverall),
    sources: buildSources(results),
    ranking,
    summary,
    insights,
    reference:
      ranking.bestOverall === null
        ? null
        : { product: ranking.bestOverall, comparison },
    groupCount: groups.length,
    similarGroups: summary.similarGroups,
  };
}

export async function buildSearchResponse(
  request: SearchRequest,
): Promise<SearchResponse> {
  const results = await search(request.term, {
    config: request.config,
    chainSlugs: request.chains,
    includeReverse: request.includeReverse,
    maxPages: request.maxPages,
  });
  return buildSearchResponseFromResults({
    term: request.term,
    chains: request.chains,
    includeReverse: request.includeReverse,
    results,
    source: "live",
    capturedAt: null,
    snapshotRunId: null,
  });
}
