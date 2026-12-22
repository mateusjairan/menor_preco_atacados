/** Leitura/assemblagem dos snapshots publicados no D1 (sem chamadas upstream). */

import type {
  BasketChainResult,
  BasketResponse,
  ChainResult,
  Product,
  SearchResponse,
} from "../shared/types";
import { assembleBasketResponse, normalizeBasketCity } from "./basket";
import { CHAINS_BY_SLUG } from "./config";
import { normalizeName } from "./matching";
import { buildSearchResponseFromResults } from "./service";
import type { PublishedSnapshot } from "./snapshot-store";

export function filterSnapshotChains(
  snapshot: PublishedSnapshot,
  options: { chainSlugs?: string[] | null; city?: string | null } = {},
): BasketChainResult[] {
  // Snapshots antigos podem conter redes removidas ou fora do pool atual.
  let chains = snapshot.chains.filter(
    (chain) => CHAINS_BY_SLUG.get(chain.chainSlug)?.implemented === true,
  );
  if (options.chainSlugs && options.chainSlugs.length > 0) {
    const wanted = new Set(options.chainSlugs);
    chains = chains.filter((chain) => wanted.has(chain.chainSlug));
  }
  if (options.city?.trim()) {
    const validation = normalizeBasketCity(options.city);
    if (!validation.valid || !validation.city) return [];
    const normalized = normalizeName(validation.city);
    chains = chains.filter(
      (chain) => !chain.city || normalizeName(chain.city) === normalized,
    );
  }
  return chains;
}

export function buildBasketResponseFromSnapshot(
  snapshot: PublishedSnapshot,
  options: {
    chainSlugs?: string[] | null;
    city?: string | null;
    generatedAt?: string;
  } = {},
): BasketResponse {
  const chains = filterSnapshotChains(snapshot, {
    chainSlugs: options.chainSlugs,
    city: options.city,
  });
  const cityValidation = normalizeBasketCity(options.city ?? null);
  const city = cityValidation.valid ? cityValidation.city : null;
  return assembleBasketResponse(chains, {
    city,
    chains: chains.map((chain) => chain.chainSlug),
    generatedAt:
      options.generatedAt ?? snapshot.publishedAt ?? snapshot.capturedAt,
    source: "snapshot",
    capturedAt: snapshot.capturedAt,
    snapshotRunId: snapshot.runId,
  });
}

export function buildSearchResponseFromSnapshot(input: {
  snapshot: PublishedSnapshot;
  term: string;
  chains: string[];
  includeReverse: boolean;
  products: Product[];
  errors: Record<string, string>;
  capturedChains?: string[];
  generatedAt?: string;
}): SearchResponse {
  const grouped = new Map<string, Product[]>();
  for (const product of input.products) {
    const bucket = grouped.get(product.chainSlug) ?? [];
    bucket.push(product);
    grouped.set(product.chainSlug, bucket);
  }
  const captured =
    input.capturedChains !== undefined
      ? new Set(input.capturedChains)
      : new Set(input.chains);
  const results: ChainResult[] = input.chains.map((slug) => ({
    chain: CHAINS_BY_SLUG.get(slug)?.name ?? slug,
    slug,
    products: grouped.get(slug) ?? [],
    error: captured.has(slug)
      ? (input.errors[slug] ?? null)
      : "termo não capturado no snapshot",
    elapsedMs: 0,
  }));
  return buildSearchResponseFromResults({
    term: input.term,
    chains: input.chains,
    includeReverse: input.includeReverse,
    results,
    source: "snapshot",
    capturedAt: input.snapshot.capturedAt,
    snapshotRunId: input.snapshot.runId,
    generatedAt:
      input.generatedAt ??
      input.snapshot.publishedAt ??
      input.snapshot.capturedAt,
  });
}
