/** Leitura/assemblagem dos snapshots publicados no D1 (sem chamadas upstream). */

import type { BasketChainResult, BasketResponse } from "../shared/types";
import { assembleBasketResponse, normalizeBasketCity } from "./basket";
import { CHAINS_BY_SLUG } from "./config";
import { normalizeName } from "./matching";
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
