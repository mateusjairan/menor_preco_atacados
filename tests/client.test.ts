import { afterEach, describe, expect, it, vi } from "vitest";

import type { BasketChainResult, BasketResponse } from "../shared/types";
import {
  BASKET_BATCH_SIZE,
  chunkBasketChains,
  fetchBasketBatched,
  mergeBasketResponses,
} from "../web/client";

const COMPOSITION = Array.from({ length: 12 }, (_, index) => ({
  id: `item-${index}`,
  label: `Item ${index}`,
  sizeLabel: "1 kg",
  targetSize: 1,
  targetUnit: "kg" as const,
}));

function chainResult(
  slug: string,
  total: number | null,
  overrides: Partial<BasketChainResult> = {},
): BasketChainResult {
  const complete = total !== null;
  const found = overrides.found ?? (complete ? 12 : 10);
  return {
    chain: slug.charAt(0).toUpperCase() + slug.slice(1),
    chainSlug: slug,
    city: "Fortaleza",
    marketName: "Centro",
    total,
    found,
    totalItems: 12,
    coverage: found / 12,
    complete,
    items: [],
    missing: complete
      ? []
      : [
          {
            itemId: "pao",
            label: "Pão",
            targetSize: 0.5,
            targetUnit: "kg",
            sizeLabel: "500 g",
          },
        ],
    error: null,
    elapsedMs: 10,
    ...overrides,
  };
}

function basketResponse(
  overrides: Partial<BasketResponse> = {},
): BasketResponse {
  return {
    generatedAt: "2026-01-01T00:00:00.000Z",
    quantityRule: "regra da cesta",
    city: "Fortaleza",
    chains: [],
    composition: COMPOSITION,
    ranking: [],
    partial: [],
    best: null,
    savingsVsNext: null,
    savingsVsWorst: null,
    partialOnly: false,
    message: null,
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("chunkBasketChains", () => {
  it("divide em lotes de até 3 redes, sem duplicatas e preservando a ordem", () => {
    const nine = [
      "atacadao",
      "treichel",
      "saoluiz",
      "superlagoa",
      "carnauba",
      "araripe",
      "fortali",
      "rcenter",
      "mateus",
    ];
    expect(BASKET_BATCH_SIZE).toBe(3);
    expect(chunkBasketChains(nine)).toEqual([
      ["atacadao", "treichel", "saoluiz"],
      ["superlagoa", "carnauba", "araripe"],
      ["fortali", "rcenter", "mateus"],
    ]);

    const fifteen = Array.from({ length: 15 }, (_, index) => `rede-${index}`);
    const batches = chunkBasketChains(fifteen);
    expect(batches).toHaveLength(5);
    expect(batches.every((batch) => batch.length <= 3)).toBe(true);
    expect(chunkBasketChains(["a", "a", " b ", ""])).toEqual([["a", "b"]]);
  });
});

describe("mergeBasketResponses", () => {
  it("mescla ranking, parciais e economia global de vários lotes", () => {
    const batchA = basketResponse({
      generatedAt: "2026-01-01T00:00:00.000Z",
      cached: true,
      chains: ["saoluiz", "mateus", "treichel"],
      ranking: [chainResult("saoluiz", 120)],
      partial: [
        chainResult("mateus", null, {
          found: 8,
          coverage: 8 / 12,
          error: "tempo esgotado",
        }),
      ],
    });
    const batchB = basketResponse({
      generatedAt: "2026-01-01T00:00:01.000Z",
      cached: false,
      chains: ["atacadao", "fortali", "rcenter"],
      ranking: [chainResult("treichel", 150), chainResult("atacadao", 100)],
      partial: [chainResult("fortali", null, { found: 11, coverage: 11 / 12 })],
    });

    const merged = mergeBasketResponses([batchA, batchB]);

    expect(merged.ranking.map((entry) => entry.chainSlug)).toEqual([
      "atacadao",
      "saoluiz",
      "treichel",
    ]);
    expect(merged.best).toMatchObject({
      chainSlug: "atacadao",
      total: 100,
    });
    expect(merged.savingsVsNext).toMatchObject({
      chainSlug: "saoluiz",
      total: 120,
      brl: 20,
    });
    expect(merged.savingsVsNext?.pct).toBeCloseTo(20 / 120, 6);
    expect(merged.savingsVsWorst).toMatchObject({
      chainSlug: "treichel",
      total: 150,
      brl: 50,
    });
    expect(merged.savingsVsWorst?.pct).toBeCloseTo(50 / 150, 6);
    expect(merged.chains).toEqual([
      "saoluiz",
      "mateus",
      "treichel",
      "atacadao",
      "fortali",
      "rcenter",
    ]);
    expect(merged.partial.map((entry) => entry.chainSlug)).toEqual([
      "fortali",
      "mateus",
    ]);
    expect(merged.partialOnly).toBe(false);
    expect(merged.message).toContain("cobertura parcial");
    expect(merged.generatedAt).toBe("2026-01-01T00:00:01.000Z");
    expect(merged.cached).toBe(false);
    expect(merged.quantityRule).toBe("regra da cesta");
    expect(merged.city).toBe("Fortaleza");
    expect(merged.composition).toHaveLength(12);
  });

  it("calcula economia vs próxima e vs mais cara com três cestas completas", () => {
    const merged = mergeBasketResponses([
      basketResponse({ ranking: [chainResult("cara", 150)] }),
      basketResponse({ ranking: [chainResult("barata", 100)] }),
      basketResponse({ ranking: [chainResult("meio", 120)] }),
    ]);

    expect(merged.ranking.map((entry) => entry.chainSlug)).toEqual([
      "barata",
      "meio",
      "cara",
    ]);
    expect(merged.best?.total).toBe(100);
    expect(merged.savingsVsNext?.brl).toBe(20);
    expect(merged.savingsVsWorst?.brl).toBe(50);
    expect(merged.message).toBeNull();
  });

  it("quando nenhum lote tem cesta completa marca partialOnly", () => {
    const merged = mergeBasketResponses([
      basketResponse({
        ranking: [],
        partial: [chainResult("saoluiz", null, { found: 10 })],
      }),
      basketResponse({
        ranking: [],
        partial: [chainResult("mateus", null, { found: 9 })],
      }),
    ]);

    expect(merged.ranking).toEqual([]);
    expect(merged.best).toBeNull();
    expect(merged.savingsVsNext).toBeNull();
    expect(merged.savingsVsWorst).toBeNull();
    expect(merged.partialOnly).toBe(true);
    expect(merged.message).toContain("Nenhuma rede encontrou os 12 itens");
    expect(merged.partial.map((entry) => entry.chainSlug)).toEqual([
      "saoluiz",
      "mateus",
    ]);
  });

  it("mantém a resposta intacta quando há um único lote e rejeita lista vazia", () => {
    const single = basketResponse({ ranking: [chainResult("saoluiz", 100)] });
    expect(mergeBasketResponses([single])).toBe(single);
    expect(() => mergeBasketResponses([])).toThrow(
      "Nenhuma resposta da cesta para mesclar.",
    );
  });
});

describe("fetchBasketBatched", () => {
  it("faz uma chamada por lote de até 3 redes e mescla as respostas", async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      const response = url.includes("chains=atacadao%2Ctreichel%2Csaoluiz")
        ? basketResponse({
            chains: ["atacadao", "treichel", "saoluiz"],
            ranking: [chainResult("saoluiz", 120)],
          })
        : basketResponse({
            chains: ["mateus", "rcenter"],
            ranking: [chainResult("mateus", 100)],
          });
      return new Response(JSON.stringify(response), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchBasketBatched({
      chains: ["atacadao", "treichel", "saoluiz", "mateus", "rcenter"],
      city: "Fortaleza",
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const urls = fetchMock.mock.calls.map(([input]) => String(input));
    expect(urls).toEqual([
      "/api/basket?chains=atacadao%2Ctreichel%2Csaoluiz&city=Fortaleza",
      "/api/basket?chains=mateus%2Crcenter&city=Fortaleza",
    ]);
    expect(result.chains).toEqual([
      "atacadao",
      "treichel",
      "saoluiz",
      "mateus",
      "rcenter",
    ]);
    expect(result.ranking.map((entry) => entry.chainSlug)).toEqual([
      "mateus",
      "saoluiz",
    ]);
    expect(result.best?.chainSlug).toBe("mateus");
    expect(result.savingsVsNext?.brl).toBe(20);
  });

  it("com até 3 redes mantém uma única chamada", async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify(
          basketResponse({
            chains: ["saoluiz", "mateus", "treichel"],
            ranking: [chainResult("saoluiz", 100)],
          }),
        ),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchBasketBatched({
      chains: ["saoluiz", "mateus", "treichel"],
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.ranking[0]?.chainSlug).toBe("saoluiz");
  });

  it("sem chains mantém a chamada única compatível", async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify(basketResponse({ city: "Fortaleza" })),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    await fetchBasketBatched({ city: "Fortaleza" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      "/api/basket?city=Fortaleza",
    );
  });

  it("propaga erro de um lote com a mensagem da API", async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("mateus")) {
        return new Response(
          JSON.stringify({
            error: "rate_limited",
            message: "Muitas consultas em pouco tempo.",
          }),
          { status: 429, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify(basketResponse()), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      fetchBasketBatched({
        chains: ["saoluiz", "treichel", "atacadao", "mateus"],
      }),
    ).rejects.toThrow("Muitas consultas em pouco tempo.");
  });
});
