import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ChainResult } from "../shared/types";
import { search } from "../src/aggregator";
import { buildSearchResponse } from "../src/service";
import { makeConfig, makeProduct } from "./helpers";

const { mockResults } = vi.hoisted(() => ({
  mockResults: [] as ChainResult[],
}));

vi.mock("../src/aggregator", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/aggregator")>();
  return {
    ...actual,
    search: vi.fn(async () => mockResults),
  };
});

beforeEach(() => {
  vi.mocked(search).mockClear();
});

describe("buildSearchResponse", () => {
  it("monta tabela, destaques, referência e fontes", async () => {
    const leiteCheap = makeProduct({
      chain: "GBarbosa",
      chainSlug: "gbarbosa",
      name: "Leite Integral 1L",
      ean: "123",
      price: 5,
      listPrice: 6,
      packageSize: 1,
      packageUnit: "l",
    });
    const leiteExpensive = makeProduct({
      chain: "Atacadão",
      chainSlug: "atacadao",
      name: "Leite Integral 1L",
      ean: "123",
      price: 10,
      packageSize: 1,
      packageUnit: "l",
    });
    const arrozCheap = makeProduct({
      chain: "GBarbosa",
      chainSlug: "gbarbosa",
      name: "Arroz Tipo 1 5kg",
      ean: "456",
      price: 30,
      packageSize: 5,
      packageUnit: "kg",
    });
    const arrozExpensive = makeProduct({
      chain: "Atacadão",
      chainSlug: "atacadao",
      name: "Arroz Tipo 1 5kg",
      ean: "456",
      price: 40,
      packageSize: 5,
      packageUnit: "kg",
    });

    mockResults.length = 0;
    mockResults.push(
      {
        chain: "GBarbosa",
        slug: "gbarbosa",
        products: [leiteCheap, arrozCheap],
        error: null,
        elapsedMs: 12,
      },
      {
        chain: "Atacadão",
        slug: "atacadao",
        products: [leiteExpensive, arrozExpensive],
        error: null,
        elapsedMs: 18,
      },
    );

    const response = await buildSearchResponse({
      term: "leite",
      chains: ["gbarbosa", "atacadao"],
      includeReverse: false,
      config: makeConfig(),
    });

    expect(search).toHaveBeenCalledTimes(1);

    // Ordem por preço unitário: leite 5/L, arroz 6/kg, arroz 8/kg, leite 10/L.
    expect(response.rows.map((row) => [row.product, row.highlight])).toEqual([
      ["Leite Integral 1L", "Menor geral"],
      ["Arroz Tipo 1 5kg", "Menor do grupo"],
      ["Arroz Tipo 1 5kg", ""],
      ["Leite Integral 1L", ""],
    ]);
    expect(response.rows[0]?.size).toBe("1 L");
    expect(response.rows[0]?.discount).toBe("17%");

    expect(response.summary.totalProducts).toBe(4);
    expect(response.summary.comparableProducts).toBe(4);
    expect(response.summary.chainsWithResults).toBe(2);
    expect(response.sources.map((source) => source.status)).toEqual([
      "OK",
      "OK",
    ]);
    expect(response.reference?.product.name).toBe("Leite Integral 1L");
    expect(response.reference?.comparison).toHaveLength(2);
    expect(response.insights.length).toBeGreaterThan(0);
    expect(response.groupCount).toBe(2);
  });

  it("gera chaves únicas mesmo com produtos duplicados", async () => {
    const duplicated = makeProduct({
      chain: "Atacadão",
      chainSlug: "atacadao",
      name: "Arroz Tipo 1 1kg",
      ean: "999",
      price: 5,
      packageSize: 1,
      packageUnit: "kg",
    });

    mockResults.length = 0;
    mockResults.push({
      chain: "Atacadão",
      slug: "atacadao",
      products: [duplicated, duplicated],
      error: null,
      elapsedMs: 0,
    });

    const response = await buildSearchResponse({
      term: "arroz",
      chains: ["atacadao"],
      includeReverse: false,
      config: makeConfig(),
    });

    expect(response.rows).toHaveLength(2);
    expect(new Set(response.rows.map((row) => row.key)).size).toBe(2);
  });

  it("remove URLs com esquema perigoso do payload", async () => {
    const unsafe = makeProduct({
      url: "javascript:alert(1)",
      imageUrl: "data:text/html,<script>alert(1)</script>",
    });

    mockResults.length = 0;
    mockResults.push({
      chain: "Atacadão",
      slug: "atacadao",
      products: [unsafe],
      error: null,
      elapsedMs: 0,
    });

    const response = await buildSearchResponse({
      term: "seguranca",
      chains: ["atacadao"],
      includeReverse: false,
      config: makeConfig(),
    });

    expect(response.products[0]?.url).toBe("");
    expect(response.products[0]?.imageUrl).toBeNull();
    expect(response.rows[0]?.url).toBe("");
    expect(response.results[0]?.products[0]?.url).toBe("");
  });

  it("lida com busca sem produtos", async () => {
    mockResults.length = 0;
    mockResults.push({
      chain: "GBarbosa",
      slug: "gbarbosa",
      products: [],
      error: "tempo esgotado",
      elapsedMs: 20000,
    });

    const response = await buildSearchResponse({
      term: "inexistente",
      chains: ["gbarbosa"],
      includeReverse: false,
      config: makeConfig(),
    });

    expect(response.rows).toEqual([]);
    expect(response.reference).toBeNull();
    expect(response.summary.errors).toBe(1);
    expect(response.sources[0]?.status).toBe("tempo esgotado");
  });
});
