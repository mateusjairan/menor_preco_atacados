import type {
  BasketChainResult,
  BasketResponse,
  BasketSavings,
  ChainsResponse,
  SearchResponse,
} from "../shared/types";

/** Até 3 redes por invocação: 3×12 ≈ 36 subrequests, sob o limite Free (50). */
export const BASKET_BATCH_SIZE = 3;

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal,
  });

  if (!response.ok) {
    let message = `Falha na consulta (HTTP ${response.status}).`;
    try {
      const body = (await response.json()) as {
        message?: string;
        error?: string;
      };
      message = body.message ?? body.error ?? message;
    } catch {
      // resposta não JSON: mantém a mensagem padrão
    }
    throw new Error(message);
  }

  return (await response.json()) as T;
}

export function fetchChains(signal?: AbortSignal): Promise<ChainsResponse> {
  return getJson<ChainsResponse>("/api/chains", signal);
}

export interface SearchParams {
  term: string;
  chains: string[];
  reverse: boolean;
  pages?: number;
}

export function fetchSearch(
  params: SearchParams,
  signal?: AbortSignal,
): Promise<SearchResponse> {
  const query = new URLSearchParams({
    q: params.term,
    chains: params.chains.join(","),
    reverse: params.reverse ? "1" : "0",
  });
  if (params.pages) query.set("pages", String(params.pages));
  return getJson<SearchResponse>(`/api/search?${query.toString()}`, signal);
}

export interface BasketParams {
  chains?: string[];
  city?: string;
}

export function buildBasketQuery(params: BasketParams = {}): string {
  const query = new URLSearchParams();
  if (params.chains && params.chains.length > 0) {
    query.set("chains", params.chains.join(","));
  }
  if (params.city) query.set("city", params.city);
  const text = query.toString();
  return text ? `/api/basket?${text}` : "/api/basket";
}

export function fetchBasket(
  params: BasketParams = {},
  signal?: AbortSignal,
): Promise<BasketResponse> {
  return getJson<BasketResponse>(buildBasketQuery(params), signal);
}

/** Divide as redes em lotes estáveis de até `size` (padrão 3), sem duplicatas. */
export function chunkBasketChains(
  chains: string[],
  size = BASKET_BATCH_SIZE,
): string[][] {
  const unique = [
    ...new Set(chains.map((slug) => slug.trim()).filter(Boolean)),
  ];
  const batchSize = Math.max(1, Math.trunc(size));
  const batches: string[][] = [];
  for (let index = 0; index < unique.length; index += batchSize) {
    batches.push(unique.slice(index, index + batchSize));
  }
  return batches;
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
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

function dedupeByChain<T extends { chainSlug: string }>(items: T[]): T[] {
  const seen = new Map<string, T>();
  for (const item of items) {
    if (!seen.has(item.chainSlug)) seen.set(item.chainSlug, item);
  }
  return [...seen.values()];
}

/**
 * Mescla respostas de lotes como se fossem uma única resposta do servidor:
 * ranking global, parciais, melhor cesta e economia vs. próxima/mais cara.
 */
export function mergeBasketResponses(
  responses: BasketResponse[],
): BasketResponse {
  if (responses.length === 0) {
    throw new Error("Nenhuma resposta da cesta para mesclar.");
  }
  const [only] = responses;
  if (responses.length === 1 && only) return only;

  const ranking = dedupeByChain(
    responses.flatMap((response) => response.ranking),
  ).sort(
    (left, right) =>
      (left.total ?? 0) - (right.total ?? 0) ||
      left.chain.localeCompare(right.chain, "pt-BR") ||
      left.chainSlug.localeCompare(right.chainSlug, "pt-BR"),
  );

  const partial = dedupeByChain(
    responses.flatMap((response) => response.partial),
  ).sort((left, right) => {
    const coverageDelta = right.coverage - left.coverage;
    if (coverageDelta !== 0) return coverageDelta;
    const errorDelta =
      Number(left.error !== null) - Number(right.error !== null);
    if (errorDelta !== 0) return errorDelta;
    return (
      left.chain.localeCompare(right.chain, "pt-BR") ||
      left.chainSlug.localeCompare(right.chainSlug, "pt-BR")
    );
  });

  const composition =
    responses.find((response) => response.composition.length > 0)
      ?.composition ?? [];
  const chains = [...new Set(responses.flatMap((response) => response.chains))];
  const bestResult = ranking[0] ?? null;
  const best =
    bestResult && bestResult.total !== null
      ? {
          chain: bestResult.chain,
          chainSlug: bestResult.chainSlug,
          city: bestResult.city,
          marketName: bestResult.marketName,
          total: bestResult.total,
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
  const totalItems =
    composition.length || ranking[0]?.totalItems || partial[0]?.totalItems || 0;
  let message: string | null = null;
  if (partialOnly) {
    message = `Nenhuma rede encontrou os ${totalItems} itens da cesta; os resultados parciais estão ordenados por cobertura e não têm total fechado.`;
  } else if (partial.length > 0) {
    message =
      "Redes com cobertura parcial ou erro ficaram fora do ranking da cesta.";
  }
  const cachedFlags = responses
    .map((response) => response.cached)
    .filter((value): value is boolean => typeof value === "boolean");
  const cached =
    cachedFlags.length > 0 ? cachedFlags.every(Boolean) : undefined;

  return {
    generatedAt:
      responses
        .map((response) => response.generatedAt)
        .filter(Boolean)
        .sort()
        .at(-1) ?? new Date().toISOString(),
    ...(cached !== undefined ? { cached } : {}),
    quantityRule:
      responses.find((response) => response.quantityRule)?.quantityRule ?? "",
    city: responses.find((response) => response.city !== null)?.city ?? null,
    chains,
    composition,
    ranking,
    partial,
    best,
    savingsVsNext,
    savingsVsWorst,
    partialOnly,
    message,
  };
}

/**
 * Busca a cesta em lotes de até 3 redes por invocação (o Worker Free limita
 * a 50 subrequests por request). Com 15 redes são 5 lotes = 50 unidades de
 * rate limit, dentro da cota de 60/min por cliente. Sem `chains`, mantém a
 * chamada única compatível com o endpoint (adequada só a poucas redes/pago).
 */
export async function fetchBasketBatched(
  params: BasketParams = {},
  signal?: AbortSignal,
): Promise<BasketResponse> {
  const chains = params.chains
    ? [...new Set(params.chains.map((slug) => slug.trim()).filter(Boolean))]
    : [];
  if (chains.length === 0) return fetchBasket(params, signal);

  const batches = chunkBasketChains(chains);
  const responses = await Promise.all(
    batches.map((batch) =>
      fetchBasket({ chains: batch, city: params.city }, signal),
    ),
  );
  return mergeBasketResponses(responses);
}
