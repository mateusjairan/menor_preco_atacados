import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { SearchResponse } from "../shared/types";
import { App } from "../web/App";
import { PriceBars } from "../web/components/PriceBars";
import { ResultsDashboard } from "../web/components/ResultsDashboard";

const data: SearchResponse = {
  term: "leite",
  chains: ["saoluiz"],
  includeReverse: true,
  generatedAt: "2026-01-01T00:00:00.000Z",
  cached: true,
  results: [
    {
      chain: "São Luiz Supermercado",
      slug: "saoluiz",
      products: [],
      error: null,
      elapsedMs: 10,
    },
  ],
  products: [],
  rows: [
    {
      key: "1",
      product: "Leite Integral 1L",
      chain: "São Luiz Supermercado",
      chainSlug: "saoluiz",
      price: 5.49,
      size: "1 L",
      discount: "10%",
      url: "https://example.test/produto",
      highlight: "Menor geral",
    },
  ],
  sources: [
    {
      chain: "São Luiz Supermercado",
      slug: "saoluiz",
      items: 1,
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
    totalProducts: 1,
    comparableProducts: 1,
    missingSize: 0,
    chainsWithResults: 1,
    chainsTotal: 1,
    errors: 0,
    similarGroups: 0,
    collectedAt: "2026-01-01T00:00:00.000Z",
  },
  insights: [],
  reference: null,
  groupCount: 0,
  similarGroups: 0,
};

describe("renderização da SPA", () => {
  it("renderiza a introdução com busca", () => {
    const html = renderToStaticMarkup(createElement(App));

    expect(html).toContain("Radar de Preço CE");
    expect(html).toContain("Compare o preço que realmente importa.");
    expect(html).toContain("Comparar preços");
    expect(html).toContain("O que você precisa comprar?");
    expect(html).toContain("Transparência");
  });

  it("renderiza o comparador na rota /comparar", () => {
    const html = renderToStaticMarkup(
      createElement(App, { initialRoute: "compare" }),
    );

    expect(html).toContain("Redes consultadas");
    expect(html).toContain("Buscar");
  });

  it("renderiza a tabela com filtros estilo Excel", () => {
    const html = renderToStaticMarkup(
      createElement(ResultsDashboard, { data }),
    );

    expect(html).toContain("Filtrar produto");
    expect(html).toContain("Exportar CSV");
    expect(html).toContain("1 de 1 linhas");
    expect(html).toContain("Menor geral");
    expect(html).toContain("Resposta do cache");
    expect(html).toContain('id="menor-preco"');
    expect(html).toContain('tabindex="-1"');
  });

  it("renderiza barras sem style inline (compatível com CSP estrita)", () => {
    const product = {
      chain: "Atacadão",
      chainSlug: "atacadao",
      name: "Leite Integral 1L",
      brand: null,
      ean: null,
      price: 5.49,
      listPrice: null,
      packageSize: 1,
      packageUnit: "l" as const,
      unitPrice: 5.49,
      url: "https://example.test/produto",
      imageUrl: null,
      collectedAt: "2026-01-01T00:00:00.000Z",
      access: "public" as const,
    };

    const html = renderToStaticMarkup(
      createElement(PriceBars, {
        comparison: [
          { chain: "Atacadão", product, unitPrice: 5.49 },
          {
            chain: "São Luiz Supermercado",
            product: { ...product, chain: "São Luiz Supermercado", price: 6 },
            unitPrice: 6,
          },
        ],
      }),
    );

    expect(html).toContain("bar-fill--");
    expect(html).not.toContain("style=");
  });
});
