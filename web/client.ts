import type {
  BasketResponse,
  ChainsResponse,
  SearchResponse,
} from "../shared/types";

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

/**
 * Leitura do snapshot publicado no D1: uma única chamada rápida, sem lotes e
 * sem disparar catálogos externos. `chains`/`city` apenas filtram o snapshot.
 */
export function fetchBasket(
  params: BasketParams = {},
  signal?: AbortSignal,
): Promise<BasketResponse> {
  return getJson<BasketResponse>(buildBasketQuery(params), signal);
}
