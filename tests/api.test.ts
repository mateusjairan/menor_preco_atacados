import { beforeEach, describe, expect, it, vi } from "vitest";

import type { BasketChainResult, SearchResponse } from "../shared/types";
import { clearCache } from "../src/cache";
import { resetMemoryRateLimiter } from "../src/rate-limit";
import { clearSingleFlight } from "../src/single-flight";
import type { CaptureTermInput } from "../src/snapshot-store";
import { makeProduct } from "./helpers";
import { MemorySnapshotStore } from "./memory-store";

const { mockSearchResponse } = vi.hoisted(() => {
  const response = {
    term: "leite",
    chains: ["saoluiz"],
    includeReverse: true,
    generatedAt: "2026-01-01T00:00:00.000Z",
    source: "live",
    capturedAt: null,
    snapshotRunId: null,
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
  return { mockSearchResponse: response as SearchResponse };
});

vi.mock("../src/service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/service")>();
  return {
    ...actual,
    buildSearchResponse: vi.fn(async () => mockSearchResponse),
  };
});

const { buildSearchResponse } = await import("../src/service");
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

const liveEnv = {
  ...(env as Record<string, unknown>),
  SEARCH_LIVE_FALLBACK: "true",
} as never;

const NOW = "2026-12-22T06:00:00.000Z";

function chainResult(
  slug: string,
  total: number | null,
  overrides: Partial<BasketChainResult> = {},
): BasketChainResult {
  const complete = total !== null;
  return {
    chain: slug === "atacadao" ? "Atacadão" : "São Luiz",
    chainSlug: slug,
    city: slug === "saoluiz" ? "Fortaleza" : null,
    marketName: slug === "saoluiz" ? "Miguel Dias" : null,
    total,
    found: complete ? 12 : 0,
    totalItems: 12,
    coverage: complete ? 1 : 0,
    complete,
    items: [],
    missing: [],
    error: null,
    elapsedMs: 10,
    ...overrides,
  };
}

async function seedPublishedSnapshot(
  store: MemorySnapshotStore,
  chains: BasketChainResult[],
  terms: CaptureTermInput[] = [],
): Promise<void> {
  const run = await store.getOrCreateDailyRun(
    "2026-12-22",
    NOW,
    chains.map((chain) => ({
      slug: chain.chainSlug,
      name: chain.chain,
      city: chain.city,
      marketName: chain.marketName,
    })),
  );
  await store.claimPendingChains(run.id, Math.max(1, chains.length), NOW);
  for (const chain of chains) {
    await store.saveChainCapture({
      runId: run.id,
      nowIso: NOW,
      result: chain,
      terms,
      attempts: 1,
    });
  }
  await store.finalizeRunIfComplete(run.id, NOW);
}

beforeEach(() => {
  clearCache();
  clearSingleFlight();
  resetMemoryRateLimiter();
  vi.mocked(buildSearchResponse).mockClear();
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

  it("lista todas as redes do CE e marca as indisponíveis", async () => {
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

    expect(body.chains).toHaveLength(19);
    expect(body.reverseEnabled).toBe(true);
    expect(body.vipCommerceKeyConfigured).toBe(false);
    expect(body.mercappClientIdConfigured).toBe(true);
    expect(body.mercappKeyConfigured).toBe(true);
    expect(
      body.chains.find((chain) => chain.slug === "assai")?.implemented,
    ).toBe(false);
    expect(
      body.chains.find((chain) => chain.slug === "pinheiro")?.available,
    ).toBe(false);
    expect(
      body.chains.find((chain) => chain.slug === "pinheiro")?.reason,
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
    expect(body.chains.some((chain) => chain.slug === "rcenter")).toBe(false);
    expect(body.chains.some((chain) => chain.slug === "cometa")).toBe(true);
    expect(body.chains.some((chain) => chain.slug === "treichel")).toBe(false);
    expect(body.chains.some((chain) => chain.slug === "villefort")).toBe(false);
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

  it("executa a busca ao vivo (fallback) e cacheia a resposta", async () => {
    const first = await app.request(
      "/api/search?q=leite&chains=saoluiz&reverse=1",
      {},
      liveEnv,
    );
    expect(first.status).toBe(200);
    expect(first.headers.get("X-Radar-Cache")).toBe("MISS");
    expect(await first.json()).toEqual({
      ...mockSearchResponse,
      source: "live",
      capturedAt: null,
      snapshotRunId: null,
      cached: false,
    });

    const second = await app.request(
      "/api/search?q=leite&chains=saoluiz&reverse=1",
      {},
      liveEnv,
    );
    expect(second.status).toBe(200);
    expect(second.headers.get("X-Radar-Cache")).toBe("HIT");
    expect(await second.json()).toEqual({
      ...mockSearchResponse,
      source: "live",
      capturedAt: null,
      snapshotRunId: null,
      cached: true,
    });
    expect(buildSearchResponse).toHaveBeenCalledTimes(1);
  });

  it("normaliza o termo na chave do cache live e devolve o termo atual", async () => {
    const first = await app.request(
      "/api/search?q=Caf%C3%A9&chains=saoluiz&reverse=1",
      {},
      liveEnv,
    );
    expect(first.status).toBe(200);
    const second = await app.request(
      "/api/search?q=cafe&chains=saoluiz&reverse=1",
      {},
      liveEnv,
    );
    expect(second.status).toBe(200);
    expect(second.headers.get("X-Radar-Cache")).toBe("HIT");
    const body = (await second.json()) as SearchResponse;
    expect(body.term).toBe("cafe");
    expect(buildSearchResponse).toHaveBeenCalledTimes(1);
  });

  it("mantém o fallback live desligado por padrão", async () => {
    const response = await app.request(
      "/api/search?q=leite&chains=saoluiz&reverse=1",
      {},
      env,
    );
    expect(response.status).toBe(503);
    const body = (await response.json()) as { error: string; message: string };
    expect(body.error).toBe("snapshot_unavailable");
    expect(body.message).toContain("Termos monitorados");
    expect(body.message).toContain("arroz");
    expect(buildSearchResponse).not.toHaveBeenCalled();
  });

  it("serve /api/search pelo snapshot quando o termo foi capturado", async () => {
    const store = new MemorySnapshotStore();
    const product = makeProduct({
      chain: "São Luiz",
      chainSlug: "saoluiz",
      name: "Arroz Tipo 1 5kg",
      price: 25.9,
      packageSize: 5,
      packageUnit: "kg",
      url: "https://example.test/arroz",
    });
    await seedPublishedSnapshot(
      store,
      [chainResult("saoluiz", 119)],
      [
        {
          term: "arroz",
          products: [product],
          error: null,
          elapsedMs: 5,
        },
      ],
    );
    const storeEnv = {
      ...(env as Record<string, unknown>),
      SNAPSHOT_STORE: store,
    } as never;

    const response = await app.request(
      "/api/search?q=ARROZ&chains=saoluiz&reverse=1",
      {},
      storeEnv,
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as SearchResponse;
    expect(body.term).toBe("ARROZ");
    expect(body.source).toBe("snapshot");
    expect(body.capturedAt).toBe(NOW);
    expect(body.snapshotRunId).toBe(1);
    expect(body.results[0]?.products[0]?.name).toBe("Arroz Tipo 1 5kg");
    expect(buildSearchResponse).not.toHaveBeenCalled();

    const cached = await app.request(
      "/api/search?q=arroz&chains=saoluiz&reverse=1",
      {},
      storeEnv,
    );
    expect(cached.headers.get("X-Radar-Cache")).toBe("HIT");
    const cachedBody = (await cached.json()) as SearchResponse;
    expect(cachedBody.term).toBe("arroz");
    expect(cachedBody.source).toBe("snapshot");
  });

  it("marca rede sem linha em capture_terms como termo não capturado", async () => {
    const store = new MemorySnapshotStore();
    const product = makeProduct({
      chain: "São Luiz",
      chainSlug: "saoluiz",
      name: "Arroz Tipo 1 5kg",
      price: 25.9,
      packageSize: 5,
      packageUnit: "kg",
      url: "https://example.test/arroz",
    });
    const run = await store.getOrCreateDailyRun("2026-12-22", NOW, [
      {
        slug: "saoluiz",
        name: "São Luiz",
        city: "Fortaleza",
        marketName: "Miguel Dias",
      },
      { slug: "mateus", name: "Grupo Mateus", city: null, marketName: null },
    ]);
    await store.claimPendingChains(run.id, 2, NOW);
    await store.saveChainCapture({
      runId: run.id,
      nowIso: NOW,
      result: chainResult("saoluiz", 119),
      terms: [
        {
          term: "arroz",
          products: [product],
          error: null,
          elapsedMs: 5,
        },
      ],
      attempts: 1,
    });
    await store.saveChainCapture({
      runId: run.id,
      nowIso: NOW,
      result: chainResult("mateus", 100, {
        chain: "Grupo Mateus",
        city: null,
        marketName: null,
      }),
      terms: [],
      attempts: 1,
    });
    await store.finalizeRunIfComplete(run.id, NOW);
    const storeEnv = {
      ...(env as Record<string, unknown>),
      SNAPSHOT_STORE: store,
    } as never;

    const response = await app.request(
      "/api/search?q=arroz&chains=saoluiz,mateus&reverse=1",
      {},
      storeEnv,
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as SearchResponse;
    const saoLuiz = body.results.find((result) => result.slug === "saoluiz");
    const mateus = body.results.find((result) => result.slug === "mateus");
    expect(saoLuiz?.products).toHaveLength(1);
    expect(saoLuiz?.error).toBeNull();
    expect(mateus?.products).toEqual([]);
    expect(mateus?.error).toBe("termo não capturado no snapshot");
    expect(body.summary.errors).toBe(1);
  });

  it("busca termo não capturado ao vivo quando fallback está ligado e rejeita quando desligado", async () => {
    const store = new MemorySnapshotStore();
    await seedPublishedSnapshot(store, [chainResult("saoluiz", 119)], []);
    const storeEnv = {
      ...(env as Record<string, unknown>),
      SNAPSHOT_STORE: store,
    } as never;

    const defaultBlocked = await app.request(
      "/api/search?q=termo-nao-capturado&chains=saoluiz&reverse=1",
      {},
      storeEnv,
    );
    expect(defaultBlocked.status).toBe(503);

    const live = await app.request(
      "/api/search?q=termo-nao-capturado&chains=saoluiz&reverse=1",
      {},
      {
        ...(storeEnv as Record<string, unknown>),
        SEARCH_LIVE_FALLBACK: "true",
      } as never,
    );
    expect(live.status).toBe(200);
    expect(((await live.json()) as SearchResponse).source).toBe("live");
    expect(buildSearchResponse).toHaveBeenCalledTimes(1);

    const offEnv = {
      ...(env as Record<string, unknown>),
      SNAPSHOT_STORE: store,
      SEARCH_LIVE_FALLBACK: "false",
    } as never;
    const blocked = await app.request(
      "/api/search?q=outro-termo&chains=saoluiz&reverse=1",
      {},
      offEnv,
    );
    expect(blocked.status).toBe(503);
    expect(((await blocked.json()) as { error: string }).error).toBe(
      "snapshot_unavailable",
    );
  });

  it("coalesce buscas idênticas concorrentes", async () => {
    vi.mocked(buildSearchResponse).mockImplementationOnce(async () => {
      await new Promise((resolve) => setTimeout(resolve, 25));
      return mockSearchResponse;
    });

    const url = "/api/search?q=concorrente&chains=saoluiz&reverse=1";
    const [first, second] = await Promise.all([
      app.request(url, {}, liveEnv),
      app.request(url, {}, liveEnv),
    ]);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(buildSearchResponse).toHaveBeenCalledTimes(1);
  });

  it("responde 304 quando o ETag bate", async () => {
    const url = "/api/search?q=etag&chains=saoluiz&reverse=1";
    const first = await app.request(url, {}, liveEnv);
    expect(first.status).toBe(200);
    const etag = first.headers.get("ETag");
    if (!etag) throw new Error("ETag ausente");

    const second = await app.request(
      url,
      { headers: { "If-None-Match": etag } },
      liveEnv,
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
      ...(liveEnv as Record<string, unknown>),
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
      liveEnv,
    );

    expect(response.status).toBe(500);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("internal_error");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });

  it("responde 503 snapshot_unavailable no /api/basket sem DB", async () => {
    const response = await app.request("/api/basket", {}, env);
    expect(response.status).toBe(503);
    expect(((await response.json()) as { error: string }).error).toBe(
      "snapshot_unavailable",
    );
  });

  it("responde 503 snapshot_unavailable quando ainda não há snapshot publicado", async () => {
    const store = new MemorySnapshotStore();
    const storeEnv = {
      ...(env as Record<string, unknown>),
      SNAPSHOT_STORE: store,
    } as never;
    const response = await app.request("/api/basket", {}, storeEnv);
    expect(response.status).toBe(503);
    expect(((await response.json()) as { error: string }).error).toBe(
      "snapshot_unavailable",
    );
  });

  it("/api/basket lê o snapshot sem chamadas externas, filtra e recalcula", async () => {
    const store = new MemorySnapshotStore();
    await seedPublishedSnapshot(store, [
      chainResult("saoluiz", 120),
      chainResult("atacadao", 100),
      chainResult("moranguinho", 110, {
        chain: "Moranguinho",
        city: "Horizonte",
        marketName: "Horizonte",
      }),
    ]);
    const storeEnv = {
      ...(env as Record<string, unknown>),
      SNAPSHOT_STORE: store,
    } as never;
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    try {
      const all = await app.request("/api/basket", {}, storeEnv);
      expect(all.status).toBe(200);
      const body = (await all.json()) as {
        source: string;
        capturedAt: string;
        snapshotRunId: number;
        ranking: Array<{ chainSlug: string; total: number }>;
        best: { chainSlug: string; total: number };
        savingsVsNext: { brl: number };
      };
      expect(body.source).toBe("snapshot");
      expect(body.capturedAt).toBe(NOW);
      expect(body.snapshotRunId).toBe(1);
      expect(body.ranking.map((entry) => entry.chainSlug)).toEqual([
        "atacadao",
        "moranguinho",
        "saoluiz",
      ]);
      expect(body.best).toMatchObject({ chainSlug: "atacadao", total: 100 });
      expect(body.savingsVsNext.brl).toBe(10);

      const fortaleza = await app.request(
        "/api/basket?city=fortaleza",
        {},
        storeEnv,
      );
      expect(fortaleza.status).toBe(200);
      const fortalezaBody = (await fortaleza.json()) as {
        ranking: Array<{ chainSlug: string }>;
        chains: string[];
      };
      expect(fortalezaBody.chains).toEqual(["saoluiz", "atacadao"]);
      expect(fortalezaBody.ranking.map((entry) => entry.chainSlug)).toEqual([
        "atacadao",
        "saoluiz",
      ]);

      const filtered = await app.request(
        "/api/basket?chains=saoluiz",
        {},
        storeEnv,
      );
      expect(filtered.status).toBe(200);
      const filteredBody = (await filtered.json()) as {
        ranking: Array<{ chainSlug: string }>;
      };
      expect(filteredBody.ranking.map((entry) => entry.chainSlug)).toEqual([
        "saoluiz",
      ]);

      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("/api/basket ignora rede removida presente em snapshot antigo", async () => {
    const store = new MemorySnapshotStore();
    await seedPublishedSnapshot(store, [
      chainResult("saoluiz", 120),
      chainResult("rcenter", 110),
    ]);
    const storeEnv = {
      ...(env as Record<string, unknown>),
      SNAPSHOT_STORE: store,
    } as never;

    const response = await app.request("/api/basket", {}, storeEnv);
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      chains: string[];
      ranking: Array<{ chainSlug: string }>;
      partial: Array<{ chainSlug: string }>;
    };
    expect(body.chains).toEqual(["saoluiz"]);
    expect(body.ranking.map((entry) => entry.chainSlug)).toEqual(["saoluiz"]);
    expect(body.partial.some((entry) => entry.chainSlug === "rcenter")).toBe(
      false,
    );
  });

  it("/api/basket usa cache curto e evita nova leitura do snapshot no HIT", async () => {
    const store = new MemorySnapshotStore();
    await seedPublishedSnapshot(store, [chainResult("saoluiz", 120)]);
    const readSpy = vi.spyOn(store, "getLatestPublishedSnapshot");
    const storeEnv = {
      ...(env as Record<string, unknown>),
      SNAPSHOT_STORE: store,
    } as never;

    const first = await app.request("/api/basket?city=Fortaleza", {}, storeEnv);
    expect(first.status).toBe(200);
    expect(first.headers.get("X-Radar-Cache")).toBe("MISS");
    expect(first.headers.get("Cache-Control")).toContain("max-age=30");
    const firstBody = (await first.json()) as { cached?: boolean };
    expect(firstBody.cached).toBe(false);
    expect(readSpy).toHaveBeenCalledTimes(1);

    const second = await app.request(
      "/api/basket?city=fortaleza",
      {},
      storeEnv,
    );
    expect(second.status).toBe(200);
    expect(second.headers.get("X-Radar-Cache")).toBe("HIT");
    const secondBody = (await second.json()) as { cached?: boolean };
    expect(secondBody.cached).toBe(true);
    expect(readSpy).toHaveBeenCalledTimes(1);

    const other = await app.request("/api/basket", {}, storeEnv);
    expect(other.status).toBe(200);
    expect(other.headers.get("X-Radar-Cache")).toBe("MISS");
    expect(readSpy).toHaveBeenCalledTimes(2);
  });

  it("valida chains e city no /api/basket com snapshot", async () => {
    const store = new MemorySnapshotStore();
    await seedPublishedSnapshot(store, [chainResult("saoluiz", 120)]);
    const storeEnv = {
      ...(env as Record<string, unknown>),
      SNAPSHOT_STORE: store,
    } as never;

    const unknownChain = await app.request(
      "/api/basket?chains=saoluiz,desconhecida",
      {},
      storeEnv,
    );
    expect(unknownChain.status).toBe(400);
    expect(((await unknownChain.json()) as { error: string }).error).toBe(
      "no_chains",
    );

    const supportedTierC = await app.request(
      "/api/basket?chains=saoluiz,assai",
      {},
      storeEnv,
    );
    expect(supportedTierC.status).toBe(400);

    const unknownCity = await app.request(
      "/api/basket?city=Atlantis",
      {},
      storeEnv,
    );
    expect(unknownCity.status).toBe(400);
    expect(((await unknownCity.json()) as { error: string }).error).toBe(
      "invalid_city",
    );

    const longCity = await app.request(
      `/api/basket?city=${"x".repeat(81)}`,
      {},
      storeEnv,
    );
    expect(longCity.status).toBe(400);

    const missingFromSnapshot = await app.request(
      "/api/basket?chains=mateus",
      {},
      storeEnv,
    );
    expect(missingFromSnapshot.status).toBe(400);
    expect(
      ((await missingFromSnapshot.json()) as { error: string }).error,
    ).toBe("no_chains");
  });

  it("aplica custo maior de rate limit no /api/basket", async () => {
    const limit = vi.fn(async () => ({ success: false }));
    const rateEnv = {
      ...(env as Record<string, unknown>),
      RATE_LIMITER: { limit },
    } as never;
    const limited = await app.request("/api/basket", {}, rateEnv);
    expect(limited.status).toBe(429);
    expect(limit).toHaveBeenCalledWith({ key: "local", delta: 10 });
  });

  it("/api/snapshot expõe estado sem e com store", async () => {
    const noDb = await app.request("/api/snapshot", {}, env);
    expect(noDb.status).toBe(200);
    expect(await noDb.json()).toMatchObject({
      databaseAvailable: false,
      available: false,
      snapshotRunId: null,
      lastRun: null,
    });

    const store = new MemorySnapshotStore();
    await seedPublishedSnapshot(store, [chainResult("saoluiz", 120)]);
    const storeEnv = {
      ...(env as Record<string, unknown>),
      SNAPSHOT_STORE: store,
    } as never;
    const response = await app.request("/api/snapshot", {}, storeEnv);
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      databaseAvailable: boolean;
      available: boolean;
      snapshotRunId: number;
      capturedAt: string;
      lastRun: {
        status: string;
        chainsDone: number;
        chainsPending: number;
        chainsError: number;
      };
    };
    expect(body).toMatchObject({
      databaseAvailable: true,
      available: true,
      snapshotRunId: 1,
      capturedAt: NOW,
    });
    expect(body.lastRun).toMatchObject({
      status: "completed",
      chainsDone: 1,
      chainsPending: 0,
      chainsError: 0,
    });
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
