import { beforeEach, describe, expect, it, vi } from "vitest";

import type { BasketResponse, SearchResponse } from "../shared/types";
import { clearCache } from "../src/cache";
import { resetMemoryRateLimiter } from "../src/rate-limit";
import { clearSingleFlight } from "../src/single-flight";

const { mockBasketResponse, mockSearchResponse } = vi.hoisted(() => {
  const basketResponse = {
    generatedAt: "2026-01-01T00:00:00.000Z",
    quantityRule: "regra de teste",
    city: null,
    chains: ["atacadao"],
    composition: [],
    ranking: [],
    partial: [],
    best: null,
    savingsVsNext: null,
    savingsVsWorst: null,
    partialOnly: false,
    message: null,
  } as BasketResponse;

  const response = {
    term: "leite",
    chains: ["saoluiz"],
    includeReverse: true,
    generatedAt: "2026-01-01T00:00:00.000Z",
    results: [
      {
        chain: "São Luiz",
        slug: "saoluiz",
        products: [],
        error: null,
        elapsedMs: 10,
      },
    ],
    products: [],
    rows: [],
    sources: [
      {
        chain: "São Luiz",
        slug: "saoluiz",
        items: 0,
        elapsedMs: 10,
        status: "OK",
      },
    ],
    ranking: {
      bestByChain: {},
      bestOverall: null,
      worstOverall: null,
      savingsPct: null,
      comparableWorst: null,
      comparableSavingsPct: null,
    },
    summary: {
      totalProducts: 0,
      comparableProducts: 0,
      missingSize: 0,
      chainsWithResults: 0,
      chainsTotal: 1,
      errors: 0,
      similarGroups: 0,
      collectedAt: null,
    },
    insights: [],
    reference: null,
    groupCount: 0,
    similarGroups: 0,
  };
  return {
    mockBasketResponse: basketResponse,
    mockSearchResponse: response as SearchResponse,
  };
});

vi.mock("../src/service", () => ({
  buildSearchResponse: vi.fn(async () => mockSearchResponse),
}));

vi.mock("../src/basket", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/basket")>();
  return {
    ...actual,
    buildBasketResponse: vi.fn(async () => mockBasketResponse),
  };
});

const { buildSearchResponse } = await import("../src/service");
const { buildBasketResponse } = await import("../src/basket");
const { app } = await import("../src/app");

const env = {
  ENABLE_REVERSE_API: "true",
  MERCADAPP_CLIENT_ID: "client-teste",
  ASSETS: {
    // Simula `not_found_handling: "single-page-application"`: qualquer rota
    // desconhecida devolve o index.html com 200.
    fetch: async () =>
      new Response("<html>spa</html>", {
        status: 200,
        headers: { "Content-Type": "text/html" },
      }),
  },
} as never;

beforeEach(() => {
  clearCache();
  clearSingleFlight();
  resetMemoryRateLimiter();
  vi.mocked(buildSearchResponse).mockClear();
  vi.mocked(buildBasketResponse).mockClear();
});

describe("API Hono", () => {
  it("health responde ok", async () => {
    const response = await app.request("/api/health", {}, env);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { ok: boolean };
    expect(body.ok).toBe(true);
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("X-Frame-Options")).toBe("DENY");
    expect(response.headers.get("Content-Security-Policy")).toContain(
      "default-src 'self'",
    );
    expect(response.headers.get("Strict-Transport-Security")).toContain(
      "max-age=31536000",
    );
    expect(response.headers.get("Cross-Origin-Opener-Policy")).toBe(
      "same-origin",
    );
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("X-Request-Id")).toBeTruthy();
  });

  it("lista todas as redes e marca as indisponíveis", async () => {
    const response = await app.request("/api/chains", {}, env);
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      chains: Array<{
        slug: string;
        implemented: boolean;
        available: boolean;
        reason: string | null;
      }>;
      reverseEnabled: boolean;
      vipCommerceKeyConfigured: boolean;
      mercappClientIdConfigured: boolean;
      mercappKeyConfigured: boolean;
    };

    expect(body.chains).toHaveLength(22);
    expect(body.reverseEnabled).toBe(true);
    expect(body.vipCommerceKeyConfigured).toBe(false);
    expect(body.mercappClientIdConfigured).toBe(true);
    expect(body.mercappKeyConfigured).toBe(true);
    expect(
      body.chains.find((chain) => chain.slug === "assai")?.implemented,
    ).toBe(false);
    expect(
      body.chains.find((chain) => chain.slug === "villefort")?.available,
    ).toBe(false);
    expect(
      body.chains.find((chain) => chain.slug === "villefort")?.reason,
    ).toContain("VIPCOMMERCE_LOJA_KEY");
    expect(
      body.chains.find((chain) => chain.slug === "mateus")?.available,
    ).toBe(true);
    expect(body.chains.some((chain) => chain.slug === "diniz")).toBe(true);
    expect(body.chains.some((chain) => chain.slug === "saoluiz")).toBe(true);
    expect(
      body.chains.find((chain) => chain.slug === "saoluiz")?.available,
    ).toBe(true);
    expect(
      body.chains.find((chain) => chain.slug === "saoluiz")?.platform,
    ).toBe("mercadapp");
    expect(
      body.chains.find((chain) => chain.slug === "rcenter")?.available,
    ).toBe(true);
    expect(
      body.chains.find((chain) => chain.slug === "superlagoa")?.available,
    ).toBe(true);
    expect(
      body.chains.find((chain) => chain.slug === "cometa")?.implemented,
    ).toBe(false);
    expect(body.chains.some((chain) => chain.slug === "gbarbosa")).toBe(false);
    expect(body.chains.some((chain) => chain.slug === "mercantil")).toBe(false);
    expect(body.chains.some((chain) => chain.slug === "hiperideal")).toBe(
      false,
    );
    expect(body.chains.some((chain) => chain.slug === "nordestao")).toBe(false);
  });

  it("rejeita busca sem termo", async () => {
    const response = await app.request("/api/search", {}, env);
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("invalid_query");
  });

  it("rejeita busca sem redes", async () => {
    const response = await app.request("/api/search?q=leite", {}, env);
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("no_chains");
  });

  it("rejeita rede fora do pool", async () => {
    const response = await app.request(
      "/api/search?q=leite&chains=assai",
      {},
      env,
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("no_chains");
  });

  it("executa a busca e cacheia a resposta", async () => {
    const first = await app.request(
      "/api/search?q=leite&chains=saoluiz&reverse=1",
      {},
      env,
    );
    expect(first.status).toBe(200);
    expect(first.headers.get("X-Radar-Cache")).toBe("MISS");
    expect(await first.json()).toEqual({
      ...mockSearchResponse,
      cached: false,
    });

    const second = await app.request(
      "/api/search?q=leite&chains=saoluiz&reverse=1",
      {},
      env,
    );
    expect(second.status).toBe(200);
    expect(second.headers.get("X-Radar-Cache")).toBe("HIT");
    expect(await second.json()).toEqual({
      ...mockSearchResponse,
      cached: true,
    });
    expect(buildSearchResponse).toHaveBeenCalledTimes(1);
  });

  it("coalesce buscas idênticas concorrentes", async () => {
    vi.mocked(buildSearchResponse).mockImplementationOnce(async () => {
      await new Promise((resolve) => setTimeout(resolve, 25));
      return mockSearchResponse;
    });

    const url = "/api/search?q=concorrente&chains=saoluiz&reverse=1";
    const [first, second] = await Promise.all([
      app.request(url, {}, env),
      app.request(url, {}, env),
    ]);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(buildSearchResponse).toHaveBeenCalledTimes(1);
  });

  it("responde 304 quando o ETag bate", async () => {
    const url = "/api/search?q=etag&chains=saoluiz&reverse=1";
    const first = await app.request(url, {}, env);
    expect(first.status).toBe(200);
    const etag = first.headers.get("ETag");
    if (!etag) throw new Error("ETag ausente");

    const second = await app.request(
      url,
      { headers: { "If-None-Match": etag } },
      env,
    );
    expect(second.status).toBe(304);
    expect(second.headers.get("ETag")).toBe(etag);
    expect(second.headers.get("X-Radar-Cache")).toBe("HIT");
    expect(await second.text()).toBe("");
    expect(buildSearchResponse).toHaveBeenCalledTimes(1);
  });

  it("devolve 429 quando o rate limiter nega a busca", async () => {
    const limit = vi.fn(async () => ({ success: false }));
    const rateEnv = {
      ...(env as Record<string, unknown>),
      RATE_LIMITER: { limit },
    } as never;

    const response = await app.request(
      "/api/search?q=leite&chains=saoluiz&reverse=1",
      { headers: { "CF-Connecting-IP": "203.0.113.10" } },
      rateEnv,
    );

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("60");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Content-Security-Policy")).toContain(
      "default-src 'self'",
    );
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("rate_limited");
    expect(limit).toHaveBeenCalledWith({
      key: "203.0.113.10",
      delta: 5,
    });
    expect(buildSearchResponse).not.toHaveBeenCalled();
  });

  it("permite desligar o rate limit por configuração", async () => {
    const limit = vi.fn(async () => ({ success: false }));
    const rateEnv = {
      ...(env as Record<string, unknown>),
      RATE_LIMIT_ENABLED: "false",
      RATE_LIMITER: { limit },
    } as never;

    const response = await app.request(
      "/api/search?q=desligado&chains=saoluiz&reverse=1",
      {},
      rateEnv,
    );

    expect(response.status).toBe(200);
    expect(limit).not.toHaveBeenCalled();
  });

  it("converte erro inesperado em 500 JSON", async () => {
    vi.mocked(buildSearchResponse).mockRejectedValueOnce(new Error("boom"));

    const response = await app.request(
      "/api/search?q=erro&chains=saoluiz&reverse=1",
      {},
      env,
    );

    expect(response.status).toBe(500);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("internal_error");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });

  it("executa a cesta, cacheia e aceita filtros de cidade/redes", async () => {
    const first = await app.request(
      "/api/basket?chains=atacadao&city=Fortaleza",
      {},
      env,
    );
    expect(first.status).toBe(200);
    expect(first.headers.get("X-Radar-Cache")).toBe("MISS");
    expect(await first.json()).toEqual({
      ...mockBasketResponse,
      cached: false,
    });
    expect(buildBasketResponse).toHaveBeenCalledWith(
      expect.objectContaining({
        chainSlugs: ["atacadao"],
        city: "Fortaleza",
        maxPages: 1,
      }),
    );

    const second = await app.request(
      "/api/basket?chains=atacadao&city=Fortaleza",
      {},
      env,
    );
    expect(second.status).toBe(200);
    expect(second.headers.get("X-Radar-Cache")).toBe("HIT");
    expect(await second.json()).toEqual({
      ...mockBasketResponse,
      cached: true,
    });
    expect(buildBasketResponse).toHaveBeenCalledTimes(1);
  });

  it("cesta padrão consulta todas as redes disponíveis", async () => {
    const response = await app.request("/api/basket", {}, env);
    expect(response.status).toBe(200);
    const call = vi.mocked(buildBasketResponse).mock.calls[0]?.[0];
    expect(call?.chainSlugs).toContain("saoluiz");
    expect(call?.chainSlugs).toContain("rcenter");
    expect(call?.city).toBeNull();
  });

  it("rejeita cesta sem redes válidas, slugs desconhecidos mistos e cidade inválida", async () => {
    const invalid = await app.request("/api/basket?chains=assai", {}, env);
    expect(invalid.status).toBe(400);
    expect(((await invalid.json()) as { error: string }).error).toBe(
      "no_chains",
    );

    const mixedUnknown = await app.request(
      "/api/basket?chains=atacadao,desconhecida",
      {},
      env,
    );
    expect(mixedUnknown.status).toBe(400);
    const mixedBody = (await mixedUnknown.json()) as {
      error: string;
      message: string;
    };
    expect(mixedBody.error).toBe("no_chains");
    expect(mixedBody.message).toContain("desconhecida");

    const mixedDisabled = await app.request(
      "/api/basket?chains=atacadao,assai",
      {},
      env,
    );
    expect(mixedDisabled.status).toBe(400);
    expect(
      ((await mixedDisabled.json()) as { message: string }).message,
    ).toContain("assai");

    const unknownCity = await app.request("/api/basket?city=Atlantis", {}, env);
    expect(unknownCity.status).toBe(400);
    const unknownCityBody = (await unknownCity.json()) as {
      error: string;
      message: string;
    };
    expect(unknownCityBody.error).toBe("invalid_city");
    expect(unknownCityBody.message).toContain("Fortaleza");

    const longCity = await app.request(
      `/api/basket?city=${"x".repeat(81)}`,
      {},
      env,
    );
    expect(longCity.status).toBe(400);
    const longCityBody = (await longCity.json()) as {
      error: string;
      message: string;
    };
    expect(longCityBody.error).toBe("invalid_city");
    expect(longCityBody.message).toContain("80");
    expect(buildBasketResponse).not.toHaveBeenCalled();

    const limit = vi.fn(async () => ({ success: false }));
    const rateEnv = {
      ...(env as Record<string, unknown>),
      RATE_LIMITER: { limit },
    } as never;
    const limited = await app.request("/api/basket", {}, rateEnv);
    expect(limited.status).toBe(429);
    expect(limit).toHaveBeenCalledWith({ key: "local", delta: 10 });
  });

  it("normaliza city na cache key, força pages=1 e aceita grafia minúscula", async () => {
    const first = await app.request(
      "/api/basket?chains=atacadao&city=fortaleza&pages=2",
      {},
      env,
    );
    expect(first.status).toBe(200);
    expect(first.headers.get("X-Radar-Cache")).toBe("MISS");
    expect(buildBasketResponse).toHaveBeenCalledWith(
      expect.objectContaining({
        chainSlugs: ["atacadao"],
        city: "Fortaleza",
        maxPages: 1,
      }),
    );

    const second = await app.request(
      "/api/basket?chains=atacadao&city=Fortaleza",
      {},
      env,
    );
    expect(second.status).toBe(200);
    expect(second.headers.get("X-Radar-Cache")).toBe("HIT");
    expect(buildBasketResponse).toHaveBeenCalledTimes(1);
  });

  it("rota de API inexistente devolve 404 JSON", async () => {
    const response = await app.request("/api/desconhecida", {}, env);
    expect(response.status).toBe(404);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("not_found");
  });

  it("não devolve HTML para um asset ausente", async () => {
    const response = await app.request("/assets/missing.js", {}, env);
    expect(response.status).toBe(404);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("not_found");
  });

  it("serve a SPA para rotas do cliente", async () => {
    const response = await app.request("/produto/123", {}, env);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("spa");
  });
});
