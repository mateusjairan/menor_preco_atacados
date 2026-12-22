import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { BasketResponse, SearchResponse } from "../shared/types";
import { App } from "../web/App";
import { buildBasketQuery } from "../web/client";
import { BasketDashboard, BasketPage } from "../web/components/BasketPage";
import { PriceBars } from "../web/components/PriceBars";
import { ResultsDashboard } from "../web/components/ResultsDashboard";

const data: SearchResponse = {
  term: "leite",
  chains: ["saoluiz"],
  includeReverse: true,
  generatedAt: "2026-01-01T00:00:00.000Z",
  source: "snapshot",
  capturedAt: "2026-01-01T00:00:00.000Z",
  snapshotRunId: 1,
  cached: true,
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
  rows: [
    {
      key: "1",
      product: "Leite Integral 1L",
      chain: "São Luiz",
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
      chain: "São Luiz",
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
    expect(html).toContain("Sugestões de busca");
    expect(html).not.toContain("termos monitorados");
    expect(html).not.toContain("captura diária");
    expect(html).not.toContain("Termos monitorados");
  });

  it("renderiza o comparador na rota /comparar", () => {
    const html = renderToStaticMarkup(
      createElement(App, { initialRoute: "compare" }),
    );

    expect(html).toContain("Redes consultadas");
    expect(html).toContain("Buscar");
    expect(html).toContain('href="/cesta"');
    expect(html).not.toContain("Termos monitorados");
    expect(html).not.toContain("captura diária");
  });

  it("apresenta resultados de busca ao vivo sem nota de snapshot", () => {
    const liveData: SearchResponse = {
      ...data,
      source: "live",
      capturedAt: null,
      snapshotRunId: null,
      cached: false,
    };
    const html = renderToStaticMarkup(
      createElement(ResultsDashboard, { data: liveData }),
    );

    expect(html).toContain("Busca ao vivo nos catálogos das redes.");
    expect(html).not.toContain("Preços capturados em");
    expect(html).not.toContain("snapshot #");
    expect(html).not.toContain("Resposta do cache");
  });

  it("renderiza a cesta básica na rota /cesta com composição e carregamento", () => {
    const html = renderToStaticMarkup(
      createElement(App, { initialRoute: "basket" }),
    );

    expect(html).toContain("Cesta básica");
    expect(html).toContain("Composição da cesta");
    expect(html).toContain("Arroz");
    expect(html).toContain("5 kg");
    expect(html).toContain("embalagens equivalentes");
    expect(html).toContain("Leite integral");
    expect(html).toContain("Manteiga");
    expect(html).toContain("200 g");
    expect(html).toContain("snapshot");
    expect(html).toContain("Carregando preços capturados da cesta");
    expect(html).not.toContain("lotes de até 3 redes");
    expect(html).toContain('href="/comparar"');
  });

  it("renderiza o dashboard da cesta com melhor rede, ranking e parciais", () => {
    const basketData: BasketResponse = {
      generatedAt: "2026-01-01T00:00:00.000Z",
      source: "snapshot",
      capturedAt: "2026-01-01T03:00:00.000Z",
      snapshotRunId: 7,
      quantityRule:
        "Cada item representa a quantidade-alvo pelo preço por unidade-base.",
      city: null,
      chains: ["saoluiz", "superlagoa"],
      composition: [
        {
          id: "arroz",
          label: "Arroz",
          sizeLabel: "5 kg",
          targetSize: 5,
          targetUnit: "kg",
        },
      ],
      ranking: [
        {
          chain: "São Luiz",
          chainSlug: "saoluiz",
          city: "Fortaleza",
          marketName: "Miguel Dias",
          total: 120.5,
          found: 12,
          totalItems: 12,
          coverage: 1,
          complete: true,
          items: [
            {
              itemId: "arroz",
              label: "Arroz",
              targetSize: 5,
              targetUnit: "kg",
              sizeLabel: "5 kg",
              price: 24.9,
              packagePrice: 4.98,
              packageSize: 1,
              packageUnit: "kg",
              packageLabel: "1 kg",
              quantity: 5,
              packagesLabel: "5 × 1 kg",
              unitPrice: 4.98,
              equivalent: true,
              url: "https://example.test/arroz",
              product: {
                chain: "São Luiz",
                chainSlug: "saoluiz",
                name: "Arroz Tipo 1 5kg",
                brand: null,
                ean: null,
                price: 24.9,
                listPrice: null,
                packageSize: 5,
                packageUnit: "kg",
                unitPrice: 4.98,
                url: "https://example.test/arroz",
                imageUrl: null,
                collectedAt: "2026-01-01T00:00:00.000Z",
                access: "reverse",
              },
            },
          ],
          missing: [],
          error: null,
          elapsedMs: 10,
        },
        {
          chain: "Super Lagoa",
          chainSlug: "superlagoa",
          city: "Fortaleza",
          marketName: "Parangaba",
          total: 140,
          found: 12,
          totalItems: 12,
          coverage: 1,
          complete: true,
          items: [],
          missing: [],
          error: null,
          elapsedMs: 10,
        },
      ],
      partial: [
        {
          chain: "Moranguinho",
          chainSlug: "moranguinho",
          city: "Horizonte",
          marketName: "Horizonte",
          total: null,
          found: 10,
          totalItems: 12,
          coverage: 10 / 12,
          complete: false,
          items: [],
          missing: [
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
        },
      ],
      best: {
        chain: "São Luiz",
        chainSlug: "saoluiz",
        city: "Fortaleza",
        marketName: "Miguel Dias",
        total: 120.5,
      },
      savingsVsNext: {
        chain: "Super Lagoa",
        chainSlug: "superlagoa",
        total: 140,
        brl: 19.5,
        pct: 19.5 / 140,
      },
      savingsVsWorst: {
        chain: "Super Lagoa",
        chainSlug: "superlagoa",
        total: 140,
        brl: 19.5,
        pct: 19.5 / 140,
      },
      partialOnly: false,
      message:
        "Redes com cobertura parcial ou erro ficaram fora do ranking da cesta.",
    };

    const html = renderToStaticMarkup(
      createElement(BasketDashboard, { data: basketData }),
    );

    expect(html).toContain("Menor cesta completa");
    expect(html).toContain("São Luiz");
    expect(html).toContain("R$ 120,50");
    expect(html).toContain("R$ 19,50");
    expect(html).toContain("Ranking das cestas completas");
    expect(html).toContain("Super Lagoa");
    expect(html).toContain("Fora do ranking");
    expect(html).toContain("Moranguinho");
    expect(html).toContain("Pão (500 g)");
    expect(html).toContain("https://example.test/arroz");
    expect(html).toContain("equivale a 5 × 1 kg");
    expect(html).toContain("R$ 4,98/kg");
    expect(html).toContain("Preços capturados em");
    expect(html).toContain("snapshot #7");
    expect(html).toContain(
      "Cada item representa a quantidade-alvo pelo preço por unidade-base.",
    );
  });

  it("renderiza aviso quando nenhuma rede completa a cesta", () => {
    const html = renderToStaticMarkup(
      createElement(BasketDashboard, {
        data: {
          generatedAt: "2026-01-01T00:00:00.000Z",
          source: "snapshot",
          capturedAt: null,
          snapshotRunId: null,
          quantityRule: "regra",
          city: null,
          chains: [],
          composition: [],
          ranking: [],
          partial: [],
          best: null,
          savingsVsNext: null,
          savingsVsWorst: null,
          partialOnly: true,
          message:
            "Nenhuma rede encontrou os 12 itens da cesta; os resultados parciais estão ordenados por cobertura e não têm total fechado.",
        } as BasketResponse,
      }),
    );

    expect(html).toContain("Nenhuma rede completou a cesta");
    expect(html).toContain("cobertura");
  });

  it("monta a query da cesta no client", () => {
    expect(buildBasketQuery()).toBe("/api/basket");
    expect(buildBasketQuery({ city: "Fortaleza" })).toBe(
      "/api/basket?city=Fortaleza",
    );
    expect(
      buildBasketQuery({ chains: ["atacadao", "pinheiro"], city: "Fortaleza" }),
    ).toBe("/api/basket?chains=atacadao%2Cpinheiro&city=Fortaleza");
  });

  it("renderiza BasketPage isoladamente", () => {
    const html = renderToStaticMarkup(createElement(BasketPage));
    expect(html).toContain("Cesta básica");
    expect(html).toContain("Todas as cidades");
    expect(html).toContain("Arroz");
  });

  it("mostra na cesta os hints de chaves/redes desativadas", () => {
    const noKeys = renderToStaticMarkup(
      createElement(BasketPage, {
        reverseEnabled: true,
        vipKeyConfigured: false,
        mercappKeyConfigured: false,
      }),
    );
    expect(noKeys).toContain("Pinheiro e Diniz");
    expect(noKeys).toContain("redes Mercadapp");

    const reverseOff = renderToStaticMarkup(
      createElement(BasketPage, {
        reverseEnabled: false,
        vipKeyConfigured: false,
        mercappKeyConfigured: false,
      }),
    );
    expect(reverseOff).toContain("redes regionais estão desativadas");
  });

  it("copy do cabeçalho da cesta fala em quantidade-alvo/embalagens equivalentes", () => {
    const html = renderToStaticMarkup(
      createElement(App, { initialRoute: "basket" }),
    );
    expect(html).toContain("quantidade-alvo");
    expect(html).toContain("embalagens equivalentes");
    expect(html).not.toContain("no tamanho exato");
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
            chain: "São Luiz",
            product: { ...product, chain: "São Luiz", price: 6 },
            unitPrice: 6,
          },
        ],
      }),
    );

    expect(html).toContain("bar-fill--");
    expect(html).not.toContain("style=");
  });
});
