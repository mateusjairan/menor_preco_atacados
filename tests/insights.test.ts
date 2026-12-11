import { describe, expect, it } from "vitest";

import type { Ranking } from "../shared/types";
import {
  buildMarketSummary,
  chainComparison,
  formatBRL,
  formatPct,
  marketInsights,
  referenceGroup,
} from "../src/insights";
import { groupProducts } from "../src/matching";
import { makeProduct } from "./helpers";

describe("insights", () => {
  it("formata BRL e percentual", () => {
    expect(formatBRL(4.5)).toBe("R$ 4,50");
    expect(formatBRL(null)).toBe("—");
    expect(formatPct(0.53)).toBe("53%");
    expect(formatPct(null)).toBe("—");
  });

  it("resume a cobertura da busca", () => {
    const products = [
      makeProduct({ price: 5 }),
      makeProduct({
        name: "Sem tamanho",
        packageSize: null,
        packageUnit: null,
      }),
    ];
    const summary = buildMarketSummary(
      [
        {
          chain: "GBarbosa",
          slug: "gbarbosa",
          products,
          error: null,
          elapsedMs: 0,
        },
        {
          chain: "Atacadão",
          slug: "atacadao",
          products: [],
          error: "tempo esgotado",
          elapsedMs: 0,
        },
      ],
      products,
      groupProducts(products),
    );

    expect(summary.totalProducts).toBe(2);
    expect(summary.comparableProducts).toBe(1);
    expect(summary.missingSize).toBe(1);
    expect(summary.chainsWithResults).toBe(1);
    expect(summary.chainsTotal).toBe(2);
    expect(summary.errors).toBe(1);
    expect(summary.collectedAt).not.toBeNull();
  });

  it("compara apenas a melhor oferta de cada rede", () => {
    const cheap = makeProduct({
      chain: "GBarbosa",
      chainSlug: "gbarbosa",
      ean: "123",
      price: 5,
    });
    const expensive = makeProduct({
      chain: "Atacadão",
      chainSlug: "atacadao",
      ean: "123",
      price: 10,
    });
    const duplicate = makeProduct({
      chain: "Atacadão",
      chainSlug: "atacadao",
      ean: "123",
      price: 8,
    });
    const groups = groupProducts([cheap, expensive, duplicate]);
    const group = referenceGroup(groups, cheap);
    expect(group).not.toBeNull();

    const comparison = chainComparison(group);
    expect(comparison.map((offer) => offer.chain)).toEqual([
      "GBarbosa",
      "Atacadão",
    ]);
    expect(comparison[0]?.unitPrice).toBe(5);
    expect(comparison[1]?.unitPrice).toBe(8);
  });

  it("gera leitura do mercado a partir dos dados", () => {
    const best = makeProduct({
      chain: "GBarbosa",
      chainSlug: "gbarbosa",
      ean: "123",
      price: 5,
    });
    const worst = makeProduct({
      chain: "Atacadão",
      chainSlug: "atacadao",
      ean: "123",
      price: 10,
    });
    const groups = groupProducts([best, worst]);
    const group = referenceGroup(groups, best);
    const comparison = chainComparison(group);
    const summary = buildMarketSummary(
      [
        {
          chain: "GBarbosa",
          slug: "gbarbosa",
          products: [best],
          error: null,
          elapsedMs: 0,
        },
        {
          chain: "Atacadão",
          slug: "atacadao",
          products: [worst],
          error: null,
          elapsedMs: 0,
        },
      ],
      [best, worst],
      groups,
    );
    const ranking: Ranking = {
      bestByChain: { GBarbosa: best, Atacadão: worst },
      bestOverall: best,
      worstOverall: worst,
      savingsPct: 0.5,
      comparableWorst: worst,
      comparableSavingsPct: 0.5,
    };

    const insights = marketInsights(ranking, summary, comparison);

    expect(insights.some((line) => line.includes("GBarbosa lidera"))).toBe(
      true,
    );
    expect(
      insights.some(
        (line) => line.includes("Atacadão") && line.includes("50%"),
      ),
    ).toBe(true);
    expect(insights.some((line) => line.includes("2 itens coletados"))).toBe(
      true,
    );
  });

  it("sinaliza quando não há preço unitário", () => {
    const product = makeProduct({
      name: "Sem tamanho",
      packageSize: null,
      packageUnit: null,
    });
    const summary = buildMarketSummary(
      [
        {
          chain: "GBarbosa",
          slug: "gbarbosa",
          products: [product],
          error: null,
          elapsedMs: 0,
        },
      ],
      [product],
      groupProducts([product]),
    );
    const ranking: Ranking = {
      bestByChain: {},
      bestOverall: null,
      worstOverall: null,
      savingsPct: null,
      comparableWorst: null,
      comparableSavingsPct: null,
    };

    const insights = marketInsights(ranking, summary, []);
    expect(
      insights.some((line) => line.includes("não pôde ser calculado")),
    ).toBe(true);
    expect(insights.some((line) => line.includes("1 item"))).toBe(true);
  });
});
