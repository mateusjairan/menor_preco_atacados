import { afterEach, describe, expect, it, vi } from "vitest";

import type { BasketResponse } from "../shared/types";
import { buildBasketQuery, fetchBasket } from "../web/client";

function basketResponse(
  overrides: Partial<BasketResponse> = {},
): BasketResponse {
  return {
    generatedAt: "2026-01-01T00:00:00.000Z",
    source: "snapshot",
    capturedAt: "2026-01-01T03:00:00.000Z",
    snapshotRunId: 1,
    quantityRule: "regra da cesta",
    city: "Fortaleza",
    chains: ["saoluiz", "mateus"],
    composition: [],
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

describe("client da cesta", () => {
  it("monta a query com filtros opcionais", () => {
    expect(buildBasketQuery()).toBe("/api/basket");
    expect(buildBasketQuery({ city: "Fortaleza" })).toBe(
      "/api/basket?city=Fortaleza",
    );
    expect(
      buildBasketQuery({ chains: ["saoluiz", "mateus"], city: "Fortaleza" }),
    ).toBe("/api/basket?chains=saoluiz%2Cmateus&city=Fortaleza");
  });

  it("busca o snapshot em uma única chamada (sem lotes)", async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(JSON.stringify(basketResponse()), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchBasket({ city: "Fortaleza" });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      "/api/basket?city=Fortaleza",
    );
    expect(result.source).toBe("snapshot");
    expect(result.capturedAt).toBe("2026-01-01T03:00:00.000Z");
    expect(result.snapshotRunId).toBe(1);
  });

  it("propaga a mensagem de erro da API (ex.: snapshot indisponível)", async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          error: "snapshot_unavailable",
          message: "Nenhum snapshot publicado ainda.",
        }),
        { status: 503, headers: { "Content-Type": "application/json" } },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchBasket()).rejects.toThrow(
      "Nenhum snapshot publicado ainda.",
    );
  });
});
