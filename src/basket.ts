/**
 * Serviço da cesta básica: coleta cada item por rede, casa o melhor produto
 * do tamanho exato e ranqueia somente cestas 100% completas.
 *
 * Custo: são 12 buscas por rede (uma por item). Para limitar o impacto nos
 * catálogos, o endpoint usa cache + single-flight e o serviço executa os itens
 * sequencialmente em cada adapter (reaproveitando throttle, sessão e token),
 * enquanto as redes rodam em paralelo. Itens ausentes nunca entram como zero.
 */

import { BASKET_ITEMS } from "../shared/basket";
import type {
  BasketChainResult,
  BasketItemMatch,
  BasketItemSpec,
  BasketMissingItem,
  BasketResponse,
  BasketSavings,
  Product,
} from "../shared/types";
import { type Adapter, AdapterError } from "./adapters/base";
import { buildAdapters } from "./aggregator";
import {
  type AppConfig,
  CHAINS,
  type ChainConfig,
  searchableChains,
} from "./config";
import { HttpError } from "./http";
import { log } from "./logger";
import { normalizeName } from "./matching";
import { formatSize, parsePackage } from "./units";
import { safeHttpUrl } from "./utils";

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function sanitizeProduct(product: Product): Product {
  return {
    ...product,
    url: safeHttpUrl(product.url) ?? "",
    imageUrl: safeHttpUrl(product.imageUrl),
  };
}

function tokenize(text: string): string[] {
  return normalizeName(text).split(" ").filter(Boolean);
}

function tokenIn(tokens: string[], variants: string[]): boolean {
  return tokens.some((token) =>
    variants.some(
      (variant) =>
        token === variant ||
        token === `${variant}s` ||
        token === `${variant}es`,
    ),
  );
}

function effectivePackage(
  product: Product,
): [number | null, Product["packageUnit"]] {
  if (product.packageSize !== null && product.packageUnit !== null) {
    return [product.packageSize, product.packageUnit];
  }
  return parsePackage(product.name);
}

/** O produto precisa ter o mesmo tamanho/unidade alvo e passar pelos termos. */
export function matchesBasketItem(
  item: BasketItemSpec,
  product: Product,
): boolean {
  const [size, unit] = effectivePackage(product);
  if (size === null || unit !== item.targetUnit) return false;
  if (Math.abs(size - item.targetSize) > 1e-6) return false;

  const tokens = tokenize(product.name);
  if (!tokens.length) return false;
  if (item.excludedTokens.some((term) => tokenIn(tokens, [term]))) {
    return false;
  }
  return item.requiredTokens.every((group) => tokenIn(tokens, group));
}

/**
 * Escolhe o menor preço entre os produtos compatíveis. Em empate, usa nome
 * normalizado e URL como critério determinístico.
 */
export function selectBasketProduct(
  item: BasketItemSpec,
  products: Product[],
): Product | null {
  const candidates = products.filter((product) =>
    matchesBasketItem(item, product),
  );
  if (candidates.length === 0) return null;

  candidates.sort((left, right) => {
    if (left.price !== right.price) return left.price - right.price;
    const nameCompare = normalizeName(left.name).localeCompare(
      normalizeName(right.name),
      "pt-BR",
    );
    if (nameCompare !== 0) return nameCompare;
    return left.url.localeCompare(right.url);
  });
  return candidates[0] ?? null;
}

/**
 * Redes elegíveis para a cesta. Sem `chains`, usa todas as implementadas e
 * disponíveis na configuração. Com `city`, mantém redes daquela cidade e as
 * redes sem loja fixa (nacionais/estaduais), que atendem qualquer praça.
 */
export function resolveBasketChains(
  config: AppConfig,
  chainSlugs?: string[] | null,
  city?: string | null,
): ChainConfig[] {
  let candidates: ChainConfig[];
  if (chainSlugs && chainSlugs.length > 0) {
    const wanted = new Set(chainSlugs);
    // Mantém fontes Tier B sem chave no pool para registrar o erro isolado da
    // rede (mesma semântica de /api/search); Tier C e flag desligada ficam fora.
    candidates = CHAINS.filter(
      (chain) =>
        wanted.has(chain.slug) &&
        chain.implemented &&
        chain.access !== "unsupported" &&
        (chain.tier !== "B" || config.enableReverseApi),
    );
  } else {
    candidates = searchableChains(config);
  }

  const normalizedCity = normalizeName(city ?? "");
  if (normalizedCity) {
    candidates = candidates.filter(
      (chain) => !chain.city || normalizeName(chain.city) === normalizedCity,
    );
  }
  return candidates;
}

interface ChainRunState {
  matches: Map<string, Product>;
  error: string | null;
  timedOut: boolean;
}

async function runChain(
  adapter: Adapter,
  items: BasketItemSpec[],
  maxPages: number | undefined,
  deadlineMs: number,
): Promise<ChainRunState> {
  const state: ChainRunState = {
    matches: new Map(),
    error: null,
    timedOut: false,
  };

  const task = (async () => {
    try {
      for (const item of items) {
        if (state.timedOut) break;
        const products = await adapter.fetch(item.searchTerm, maxPages);
        if (state.timedOut) break;
        const best = selectBasketProduct(item, products);
        if (best) state.matches.set(item.id, best);
      }
    } catch (caught) {
      if (state.timedOut) return;
      if (caught instanceof HttpError || caught instanceof AdapterError) {
        state.error = caught.message;
      } else {
        log("error", "basket_adapter_unexpected_error", {
          chain: adapter.slug,
          error: caught instanceof Error ? caught.message : String(caught),
        });
        state.error = "resposta inesperada";
      }
    } finally {
      try {
        adapter.close();
      } catch {
        // fechamento best effort
      }
    }
  })();

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      state.timedOut = true;
      state.error = "tempo esgotado";
      try {
        adapter.close();
      } catch {
        // Abortar o upstream é best effort.
      }
      resolve();
    }, deadlineMs);
  });

  await Promise.race([task, timeout]);
  if (timer !== undefined) clearTimeout(timer);
  return state;
}

function buildChainResult(
  chain: ChainConfig,
  state: ChainRunState,
  items: BasketItemSpec[],
  elapsedMs: number,
): BasketChainResult {
  const matches: BasketItemMatch[] = [];
  const missing: BasketMissingItem[] = [];

  for (const item of items) {
    const product = state.matches.get(item.id);
    const sizeLabel = formatSize(item.targetSize, item.targetUnit);
    if (product) {
      const clean = sanitizeProduct(product);
      matches.push({
        itemId: item.id,
        label: item.label,
        targetSize: item.targetSize,
        targetUnit: item.targetUnit,
        sizeLabel,
        product: clean,
        price: clean.price,
        url: clean.url,
      });
    } else {
      missing.push({
        itemId: item.id,
        label: item.label,
        targetSize: item.targetSize,
        targetUnit: item.targetUnit,
        sizeLabel,
      });
    }
  }

  const totalItems = items.length;
  const found = matches.length;
  const complete = totalItems > 0 && found === totalItems;
  const total = complete
    ? round2(matches.reduce((sum, match) => sum + match.price, 0))
    : null;

  return {
    chain: chain.name,
    chainSlug: chain.slug,
    city: chain.city ?? null,
    marketName: chain.marketName ?? null,
    total,
    found,
    totalItems,
    coverage: totalItems > 0 ? found / totalItems : 0,
    complete,
    items: matches,
    missing,
    error: state.error,
    elapsedMs,
  };
}

function savingsAgainst(
  bestTotal: number,
  other: BasketChainResult,
): BasketSavings | null {
  if (other.total === null || other.total <= 0) return null;
  return {
    chain: other.chain,
    chainSlug: other.chainSlug,
    total: other.total,
    brl: round2(other.total - bestTotal),
    pct: (other.total - bestTotal) / other.total,
  };
}

export interface BasketRequest {
  config: AppConfig;
  chainSlugs?: string[] | null;
  city?: string | null;
  maxPages?: number;
  /** Injetado em testes; em produção é montado a partir da configuração. */
  adapters?: Adapter[];
  /** Itens alternativos (testes); padrão é a cesta oficial de 12 itens. */
  items?: BasketItemSpec[];
}

export async function buildBasketResponse(
  request: BasketRequest,
): Promise<BasketResponse> {
  const items = request.items ?? BASKET_ITEMS;
  const city = request.city?.trim() ? request.city.trim() : null;
  const deadlineMs = request.config.globalTimeout * 1000;

  let adapters: Adapter[];
  let selectedChains: ChainConfig[];
  if (request.adapters) {
    const normalizedCity = normalizeName(city ?? "");
    adapters = request.adapters.filter(
      (adapter) =>
        !normalizedCity ||
        !adapter.chain.city ||
        normalizeName(adapter.chain.city) === normalizedCity,
    );
    selectedChains = adapters.map((adapter) => adapter.chain);
  } else {
    selectedChains = resolveBasketChains(
      request.config,
      request.chainSlugs,
      city,
    );
    adapters = buildAdapters(
      request.config,
      selectedChains.map((chain) => chain.slug),
      true,
    );
  }

  const runs = await Promise.all(
    adapters.map(async (adapter) => {
      const started = performance.now();
      const state = await runChain(
        adapter,
        items,
        request.maxPages,
        deadlineMs,
      );
      const elapsedMs = Math.round(performance.now() - started);
      log("info", "basket_chain_search", {
        chain: adapter.slug,
        status: state.error ?? "ok",
        found: state.matches.size,
        items: items.length,
        elapsedMs,
      });
      return buildChainResult(adapter.chain, state, items, elapsedMs);
    }),
  );

  const ranking = runs
    .filter((result) => result.complete && result.total !== null)
    .sort(
      (left, right) =>
        (left.total ?? 0) - (right.total ?? 0) ||
        left.chain.localeCompare(right.chain, "pt-BR") ||
        left.chainSlug.localeCompare(right.chainSlug, "pt-BR"),
    );

  const partial = runs
    .filter((result) => !result.complete)
    .sort((a, b) => {
      const coverageDelta = b.coverage - a.coverage;
      if (coverageDelta !== 0) return coverageDelta;
      const errorDelta = Number(a.error !== null) - Number(b.error !== null);
      if (errorDelta !== 0) return errorDelta;
      return (
        a.chain.localeCompare(b.chain, "pt-BR") ||
        a.chainSlug.localeCompare(b.chainSlug, "pt-BR")
      );
    });

  const bestResult = ranking[0] ?? null;
  const best = bestResult
    ? {
        chain: bestResult.chain,
        chainSlug: bestResult.chainSlug,
        city: bestResult.city,
        marketName: bestResult.marketName,
        total: bestResult.total ?? 0,
      }
    : null;

  const savingsVsNext =
    bestResult && bestResult.total !== null && ranking[1]
      ? savingsAgainst(bestResult.total, ranking[1])
      : null;
  const last = ranking[ranking.length - 1];
  const savingsVsWorst =
    bestResult && bestResult.total !== null && ranking.length >= 2 && last
      ? savingsAgainst(bestResult.total, last)
      : null;

  const partialOnly = ranking.length === 0;
  let message: string | null = null;
  if (partialOnly) {
    message = `Nenhuma rede encontrou os ${items.length} itens da cesta; os resultados parciais estão ordenados por cobertura e não têm total fechado.`;
  } else if (partial.length > 0) {
    message =
      "Redes com cobertura parcial ou erro ficaram fora do ranking da cesta.";
  }

  return {
    generatedAt: new Date().toISOString(),
    city,
    chains: selectedChains.map((chain) => chain.slug),
    composition: items.map((item) => ({
      id: item.id,
      label: item.label,
      sizeLabel: formatSize(item.targetSize, item.targetUnit),
      targetSize: item.targetSize,
      targetUnit: item.targetUnit,
    })),
    ranking,
    partial,
    best,
    savingsVsNext,
    savingsVsWorst,
    partialOnly,
    message,
  };
}
