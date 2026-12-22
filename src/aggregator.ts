/** Orquestra as redes em paralelo e calcula o ranking justo. */

import type { ChainResult, Product, Ranking } from "../shared/types";
import { type Adapter, AdapterError } from "./adapters/base";
import { InstabuyAdapter } from "./adapters/instabuy";
import { MateusAdapter } from "./adapters/mateus";
import { MercadappAdapter } from "./adapters/mercadapp";
import { VipCommerceAdapter } from "./adapters/vipcommerce";
import { VtexAdapter } from "./adapters/vtex";
import {
  type AppConfig,
  CHAINS,
  type ChainConfig,
  TIER_A,
  TIER_B,
} from "./config";
import { HttpError } from "./http";
import { log } from "./logger";
import { groupProducts } from "./matching";
import { computeUnitPrice } from "./units";

export type { Ranking };

export function buildAdapters(
  config: AppConfig,
  chainSlugs?: string[] | null,
  includeReverse = false,
): Adapter[] {
  let configs: ChainConfig[] = [...TIER_A];
  if (includeReverse && config.enableReverseApi) {
    configs = configs.concat(TIER_B);
  }

  if (chainSlugs && chainSlugs.length > 0) {
    const wanted = new Set(chainSlugs);
    configs = configs.filter((chain) => wanted.has(chain.slug));
  }

  const adapterClasses: Record<
    string,
    new (
      chain: ChainConfig,
      config: AppConfig,
    ) => Adapter
  > = {
    vtex: VtexAdapter,
    instabuy: InstabuyAdapter,
    mateus: MateusAdapter,
    mercadapp: MercadappAdapter,
    vipcommerce: VipCommerceAdapter,
  };

  const adapters: Adapter[] = [];
  for (const chain of configs) {
    if (!chain.implemented) continue;
    const AdapterClass = adapterClasses[chain.platform];
    if (!AdapterClass) {
      console.error(
        `Plataforma desconhecida para ${chain.slug}: ${chain.platform}`,
      );
      continue;
    }
    adapters.push(new AdapterClass(chain, config));
  }
  return adapters;
}

async function fetchOne(
  adapter: Adapter,
  term: string,
  maxPages: number | undefined,
): Promise<ChainResult> {
  const started = performance.now();
  let products: Product[] = [];
  let error: string | null = null;

  try {
    products = await adapter.fetch(term, maxPages);
  } catch (caught) {
    if (caught instanceof HttpError || caught instanceof AdapterError) {
      error = caught.message;
    } else {
      log("error", "adapter_unexpected_error", {
        chain: adapter.slug,
        error: caught instanceof Error ? caught.message : String(caught),
      });
      error = "resposta inesperada";
    }
  } finally {
    try {
      adapter.close();
    } catch {
      // fechamento best effort
    }
  }

  const elapsedMs = Math.round(performance.now() - started);
  log("info", "chain_search", {
    chain: adapter.slug,
    termLength: term.length,
    status: error ?? "ok",
    items: products.length,
    elapsedMs,
  });

  return {
    chain: adapter.name,
    slug: adapter.slug,
    products,
    error,
    elapsedMs,
  };
}

function withTimeout(
  promise: Promise<ChainResult>,
  ms: number,
  fallback: ChainResult,
  onTimeout: () => void,
): Promise<ChainResult> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<ChainResult>((resolve) => {
    timer = setTimeout(() => {
      try {
        onTimeout();
      } catch {
        // Abortar o upstream é best effort.
      }
      resolve(fallback);
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

export interface SearchOptions {
  config: AppConfig;
  chainSlugs?: string[] | null;
  includeReverse?: boolean;
  adapters?: Adapter[];
  maxPages?: number;
}

/** Busca em paralelo. Uma falha não derruba as demais redes. */
export async function search(
  term: string,
  options: SearchOptions,
): Promise<ChainResult[]> {
  const query = (term ?? "").trim();
  if (!query) return [];

  const selected =
    options.adapters ??
    buildAdapters(
      options.config,
      options.chainSlugs ?? null,
      options.includeReverse ?? false,
    );
  if (selected.length === 0) return [];

  const deadlineMs = options.config.globalTimeout * 1000;
  const results = await Promise.all(
    selected.map((adapter) =>
      withTimeout(
        fetchOne(adapter, query, options.maxPages),
        deadlineMs,
        {
          chain: adapter.name,
          slug: adapter.slug,
          products: [],
          error: "tempo esgotado",
          elapsedMs: Math.round(deadlineMs),
        },
        () => adapter.close(),
      ),
    ),
  );

  return backfillPackageSizes(results);
}

/**
 * Completa tamanho ausente usando o mesmo EAN de outra rede.
 *
 * Ex.: "Budweiser Multipack 350ml" não diz a quantidade, mas o mesmo EAN
 * aparece em outra rede como "350ml com 12 Unidades" -> 4,2 L.
 */
export function backfillPackageSizes(results: ChainResult[]): ChainResult[] {
  const known = new Map<string, [number, Product["packageUnit"]]>();
  for (const result of results) {
    for (const product of result.products) {
      if (
        product.ean &&
        product.packageSize !== null &&
        product.packageUnit !== null
      ) {
        if (!known.has(product.ean)) {
          known.set(product.ean, [product.packageSize, product.packageUnit]);
        }
      }
    }
  }

  if (known.size === 0) return results;

  for (const result of results) {
    for (const product of result.products) {
      const knownSize = product.ean ? known.get(product.ean) : undefined;
      if (product.packageSize === null && knownSize) {
        const [size, unit] = knownSize;
        product.packageSize = size;
        product.packageUnit = unit;
        product.unitPrice = computeUnitPrice(product.price, size);
      }
    }
  }

  return results;
}

function unitSortKey(product: Product): [boolean, number, number] {
  return [
    product.unitPrice === null,
    product.unitPrice ?? product.price,
    product.price,
  ];
}

function compareProducts(left: Product, right: Product): number {
  const leftKey = unitSortKey(left);
  const rightKey = unitSortKey(right);
  if (leftKey[0] !== rightKey[0]) return leftKey[0] ? 1 : -1;
  if (leftKey[1] !== rightKey[1]) return leftKey[1] - rightKey[1];
  return leftKey[2] - rightKey[2];
}

/** Preço unitário asc; sem unidade vai para o fim, desempatado por preço. */
export function sortProducts(products: Product[]): Product[] {
  return [...products].sort(compareProducts);
}

export function rank(results: ChainResult[]): Ranking {
  const products = results.flatMap((result) => result.products);

  const bestByChain: Record<string, Product | null> = {};
  for (const result of results) {
    if (result.products.length > 0) {
      bestByChain[result.chain] =
        [...result.products].sort(compareProducts)[0] ?? null;
    } else {
      bestByChain[result.chain] = null;
    }
  }

  const withUnit = products.filter((product) => product.unitPrice !== null);
  if (withUnit.length === 0) {
    return {
      bestByChain,
      bestOverall: null,
      worstOverall: null,
      savingsPct: null,
      comparableWorst: null,
      comparableSavingsPct: null,
    };
  }

  const sorted = [...withUnit].sort(compareProducts);
  const bestOverall = sorted[0] ?? null;
  const worstOverall = sorted[sorted.length - 1] ?? null;
  let savingsPct: number | null = null;
  if (bestOverall?.unitPrice && worstOverall?.unitPrice) {
    savingsPct = 1 - bestOverall.unitPrice / worstOverall.unitPrice;
  }

  let comparableWorst: Product | null = null;
  let comparableSavings: number | null = null;
  const bestGroup = groupProducts(products).find((group) =>
    group.products.includes(bestOverall as Product),
  );
  if (bestGroup) {
    const groupPrices = bestGroup.products.filter(
      (product) => product.unitPrice !== null,
    );
    if (groupPrices.length >= 2) {
      comparableWorst =
        [...groupPrices].sort(compareProducts)[groupPrices.length - 1] ?? null;
      if (bestOverall?.unitPrice && comparableWorst?.unitPrice) {
        comparableSavings =
          1 - bestOverall.unitPrice / comparableWorst.unitPrice;
      }
    }
  }

  return {
    bestByChain,
    bestOverall,
    worstOverall,
    savingsPct,
    comparableWorst,
    comparableSavingsPct: comparableSavings,
  };
}

/** Lista de slugs com adapter implementado, útil para validação da API. */
export function implementedSlugs(): string[] {
  return CHAINS.filter((chain) => chain.implemented).map((chain) => chain.slug);
}

/** Exposto para testes de contrato. */
export function adapterPlatforms(): string[] {
  return [...new Set(CHAINS.map((chain) => chain.platform))];
}
