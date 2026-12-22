/**
 * Serviço da cesta básica: coleta cada item por rede, escolhe a embalagem de
 * menor custo para a quantidade-alvo pelo preço por unidade-base e ranqueia
 * somente cestas 100% completas.
 *
 * Embalagens equivalentes do mesmo tipo são aceitas (ex.: 5 × 1 kg para
 * arroz 5 kg; 2 × 250 g para café 500 g; 0,4 × 500 g para manteiga 200 g),
 * sempre com custo proporcional ao conteúdo e a escolha explícita no payload.
 *
 * Custo: são 12 termos principais por rede e, somente quando um item não casa
 * na primeira tentativa, termos alternativos do mesmo item são consultados.
 * O endpoint usa cache + single-flight e o serviço executa os itens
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
  PackageUnit,
  Product,
  SearchSource,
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
import { computeUnitPrice, formatSize, parsePackage } from "./units";
import { safeHttpUrl } from "./utils";

export const QUANTITY_RULE =
  "Cada item representa a quantidade-alvo pelo preço por unidade-base (kg, L ou un). Quando não há a embalagem exata, a cesta aceita a embalagem equivalente proporcional (ex.: 5 × 1 kg para arroz 5 kg) e informa a quantidade/embalagem escolhida em cada item.";

export const BASKET_CITY_MAX_LENGTH = 80;
const MAX_FALLBACK_TERMS = 2;

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function roundQuantity(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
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

/**
 * Contagem de ovos em variações de catálogo: "12 unidades", "COM 20",
 * "C/10UND", "BDJ C 10", "dúzia", "dz".
 */
export function parseEggCount(name: string): number | null {
  const normalized = normalizeName(name);
  const dozenMultiplier = normalized.match(
    /\b(\d+(?:[.,]\d+)?)\s*(?:duzias?|dz)\b/,
  );
  if (dozenMultiplier) {
    const amount = Number(dozenMultiplier[1]?.replace(",", "."));
    const count = Math.round(amount * 12);
    if (
      Number.isFinite(amount) &&
      Math.abs(amount * 12 - count) < 1e-6 &&
      count > 0 &&
      count <= 1200
    ) {
      return count;
    }
  }
  if (/\bmeia\s+(?:duzia|dz)\b/.test(normalized)) return 6;
  if (/\b(?:duzias?|dz)\b/.test(normalized)) return 12;

  const patterns = [
    /\b(?:com|cx|caixa|bandeja|bdj)\s*(?:com\s+)?(\d{1,3})(?!\d)/,
    /\bc\s+(\d{1,3})(?!\d)/,
    /\bc(\d{1,3})(?:un|und|uni|unidades?)?(?!\d)/,
    /(?:^|\s)(\d{1,3})\s*(?:un|und|uni|unid|unidades?)\b/,
  ];
  for (const pattern of patterns) {
    const match = normalized.match(pattern);
    if (!match) continue;
    const count = Number(match[1]);
    if (Number.isInteger(count) && count > 0 && count <= 1200) return count;
  }

  const eggStandalone = normalized.match(
    /\bovos?\b[^\d]{0,40}\b(\d{1,3})(?!\d)(?!\s*(?:g|kg|ml|l|litros?|graos?|dias?)\b)/,
  );
  if (eggStandalone) {
    const count = Number(eggStandalone[1]);
    if (Number.isInteger(count) && count > 0 && count <= 1200) return count;
  }
  return null;
}

function effectivePackage(
  item: BasketItemSpec,
  product: Product,
): [number | null, PackageUnit | null] {
  if (product.packageSize !== null && product.packageUnit !== null) {
    return [product.packageSize, product.packageUnit];
  }
  const parsed = parsePackage(product.name);
  if (parsed[0] !== null && parsed[1] !== null) return parsed;
  if (item.id === "ovos") {
    const count = parseEggCount(product.name);
    if (count !== null) return [count, "un"];
  }
  return parsed;
}

/** Aceita qualquer embalagem do mesmo tipo/unidade que passe pelos termos. */
export function matchesBasketItem(
  item: BasketItemSpec,
  product: Product,
): boolean {
  const [size, unit] = effectivePackage(item, product);
  if (size === null || size <= 0 || unit !== item.targetUnit) return false;

  const tokens = tokenize(product.name);
  if (!tokens.length) return false;
  if (item.excludedTokens.some((term) => tokenIn(tokens, [term]))) {
    return false;
  }
  return item.requiredTokens.every((group) => tokenIn(tokens, group));
}

export interface BasketItemChoice {
  product: Product;
  packageSize: number;
  packageUnit: PackageUnit;
  packagePrice: number;
  packageLabel: string;
  unitPrice: number;
  quantity: number;
  packagesLabel: string;
  /** Custo do item na quantidade-alvo (embalagem exata ou equivalente). */
  price: number;
  equivalent: boolean;
}

function formatQuantity(value: number): string {
  if (Math.abs(value - Math.round(value)) < 1e-6) {
    return String(Math.round(value));
  }
  return value
    .toFixed(2)
    .replace(/0+$/, "")
    .replace(/\.$/, "")
    .replace(".", ",");
}

function buildChoice(
  item: BasketItemSpec,
  product: Product,
  packageSize: number,
  packageUnit: PackageUnit,
): BasketItemChoice | null {
  const unitPrice = computeUnitPrice(product.price, packageSize);
  if (unitPrice === null) return null;

  const quantity = roundQuantity(item.targetSize / packageSize);
  if (!Number.isFinite(quantity) || quantity <= 0) return null;

  const packageLabel = formatSize(packageSize, packageUnit);
  const packagesLabel = `${formatQuantity(quantity)} × ${packageLabel}`;
  const price = round2(unitPrice * item.targetSize);
  const equivalent =
    Math.abs(packageSize - item.targetSize) > 1e-6 ||
    Math.abs(quantity - 1) > 1e-6;

  return {
    product,
    packageSize,
    packageUnit,
    packagePrice: product.price,
    packageLabel,
    unitPrice,
    quantity,
    packagesLabel,
    price,
    equivalent,
  };
}

/**
 * Calcula o custo de cada produto compatível para a quantidade-alvo usando o
 * preço por unidade-base. Em empate de custo, prefere a embalagem exata e
 * depois nome/URL como critério determinístico.
 */
export function selectBasketMatch(
  item: BasketItemSpec,
  products: Product[],
): BasketItemChoice | null {
  const choices: BasketItemChoice[] = [];
  for (const product of products) {
    if (!matchesBasketItem(item, product)) continue;
    const [size, unit] = effectivePackage(item, product);
    if (size === null || unit === null) continue;
    const choice = buildChoice(item, product, size, unit);
    if (choice) choices.push(choice);
  }
  if (choices.length === 0) return null;

  choices.sort((left, right) => {
    if (Math.abs(left.price - right.price) > 1e-6) {
      return left.price - right.price;
    }
    if (left.equivalent !== right.equivalent) {
      return left.equivalent ? 1 : -1;
    }
    const nameCompare = normalizeName(left.product.name).localeCompare(
      normalizeName(right.product.name),
      "pt-BR",
    );
    if (nameCompare !== 0) return nameCompare;
    return left.product.url.localeCompare(right.product.url);
  });
  return choices[0] ?? null;
}

/** Compatibilidade: retorna o produto escolhido para o item. */
export function selectBasketProduct(
  item: BasketItemSpec,
  products: Product[],
): Product | null {
  return selectBasketMatch(item, products)?.product ?? null;
}

export function toBasketItemMatch(
  item: BasketItemSpec,
  choice: BasketItemChoice,
): BasketItemMatch {
  const clean = sanitizeProduct(choice.product);
  return {
    itemId: item.id,
    label: item.label,
    targetSize: item.targetSize,
    targetUnit: item.targetUnit,
    sizeLabel: formatSize(item.targetSize, item.targetUnit),
    product: clean,
    price: choice.price,
    packagePrice: choice.packagePrice,
    packageSize: choice.packageSize,
    packageUnit: choice.packageUnit,
    packageLabel: choice.packageLabel,
    quantity: choice.quantity,
    packagesLabel: choice.packagesLabel,
    unitPrice: choice.unitPrice,
    equivalent: choice.equivalent,
    url: clean.url,
  };
}

export function buildBasketChainResultFromChoices(
  chain: ChainConfig,
  choices: Map<string, BasketItemChoice>,
  items: BasketItemSpec[],
  error: string | null,
  elapsedMs: number,
): BasketChainResult {
  const matches: BasketItemMatch[] = [];
  const missing: BasketMissingItem[] = [];

  for (const item of items) {
    const choice = choices.get(item.id);
    if (choice) {
      matches.push(toBasketItemMatch(item, choice));
    } else {
      missing.push({
        itemId: item.id,
        label: item.label,
        targetSize: item.targetSize,
        targetUnit: item.targetUnit,
        sizeLabel: formatSize(item.targetSize, item.targetUnit),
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
    error,
    elapsedMs,
  };
}

/** Cidades atendidas pelas redes com loja de referência configurada. */
export function knownBasketCities(): string[] {
  const seen = new Map<string, string>();
  for (const chain of CHAINS) {
    if (!chain.city) continue;
    const key = normalizeName(chain.city);
    if (!seen.has(key)) seen.set(key, chain.city);
  }
  return [...seen.values()].sort((left, right) =>
    left.localeCompare(right, "pt-BR"),
  );
}

export interface BasketCityValidation {
  valid: boolean;
  city: string | null;
}

/**
 * Normaliza a cidade para a grafia canônica das redes (ex.: "fortaleza" ->
 * "Fortaleza") e rejeita valores longos demais ou fora das cidades atendidas.
 */
export function normalizeBasketCity(
  raw: string | null | undefined,
): BasketCityValidation {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return { valid: true, city: null };
  if (trimmed.length > BASKET_CITY_MAX_LENGTH) {
    return { valid: false, city: null };
  }
  const normalized = normalizeName(trimmed);
  const match = knownBasketCities().find(
    (city) => normalizeName(city) === normalized,
  );
  return match ? { valid: true, city: match } : { valid: false, city: null };
}

/**
 * Redes elegíveis para a cesta. Sem `chains`, usa todas as implementadas e
 * disponíveis na configuração. Com `city`, mantém redes daquela cidade e as
 * redes sem loja fixa (nacionais/estaduais), que atendem qualquer praça;
 * cidade desconhecida ou longa demais não retorna redes.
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

  if (city?.trim()) {
    const validation = normalizeBasketCity(city);
    if (!validation.valid || !validation.city) return [];
    const normalizedCity = normalizeName(validation.city);
    candidates = candidates.filter(
      (chain) => !chain.city || normalizeName(chain.city) === normalizedCity,
    );
  }
  return candidates;
}

interface ChainRunState {
  matches: Map<string, BasketItemChoice>;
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
        const fallbacks = (item.fallbackTerms ?? [])
          .filter((term) => term !== item.searchTerm)
          .slice(0, MAX_FALLBACK_TERMS);
        const terms = [item.searchTerm, ...fallbacks];
        let best: BasketItemChoice | null = null;
        for (const term of terms) {
          if (state.timedOut) break;
          const products = await adapter.fetch(term, maxPages);
          if (state.timedOut) break;
          best = selectBasketMatch(item, products);
          if (best) break;
        }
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
  return buildBasketChainResultFromChoices(
    chain,
    state.matches,
    items,
    state.error,
    elapsedMs,
  );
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

export interface AssembleBasketOptions {
  items?: BasketItemSpec[];
  city: string | null;
  chains: string[];
  generatedAt?: string;
  source: SearchSource;
  capturedAt: string | null;
  snapshotRunId: number | null;
}

/** Monta o payload final (ranking, parciais, melhor rede e economia). */
export function assembleBasketResponse(
  chainResults: BasketChainResult[],
  options: AssembleBasketOptions,
): BasketResponse {
  const items = options.items ?? BASKET_ITEMS;
  const ranking = chainResults
    .filter((result) => result.complete && result.total !== null)
    .sort(
      (left, right) =>
        (left.total ?? 0) - (right.total ?? 0) ||
        left.chain.localeCompare(right.chain, "pt-BR") ||
        left.chainSlug.localeCompare(right.chainSlug, "pt-BR"),
    );

  const partial = chainResults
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
    generatedAt: options.generatedAt ?? new Date().toISOString(),
    source: options.source,
    capturedAt: options.capturedAt,
    snapshotRunId: options.snapshotRunId,
    quantityRule: QUANTITY_RULE,
    city: options.city,
    chains: options.chains,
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
  const rawCity = request.city?.trim() ? request.city.trim() : null;
  const cityValidation = normalizeBasketCity(rawCity);
  const city = cityValidation.valid ? cityValidation.city : rawCity;
  const timeoutSeconds =
    request.config.basketTimeout > 0
      ? request.config.basketTimeout
      : request.config.globalTimeout;
  const deadlineMs = timeoutSeconds * 1000;

  let adapters: Adapter[];
  let selectedChains: ChainConfig[];
  if (request.adapters) {
    const normalizedCity = normalizeName(city ?? "");
    const invalidCity = city !== null && !cityValidation.valid;
    adapters = invalidCity
      ? []
      : request.adapters.filter(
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

  return assembleBasketResponse(runs, {
    items,
    city,
    chains: selectedChains.map((chain) => chain.slug),
    generatedAt: new Date().toISOString(),
    source: "live",
    capturedAt: null,
    snapshotRunId: null,
  });
}
