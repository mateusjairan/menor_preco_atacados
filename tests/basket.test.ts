import { describe, expect, it } from "vitest";

import { BASKET_ITEMS } from "../shared/basket";
import type { Product } from "../shared/types";
import { AdapterError, BaseAdapter } from "../src/adapters/base";
import {
  BASKET_CITY_MAX_LENGTH,
  buildBasketResponse,
  knownBasketCities,
  matchesBasketItem,
  normalizeBasketCity,
  parseEggCount,
  QUANTITY_RULE,
  resolveBasketChains,
  selectBasketMatch,
  selectBasketProduct,
} from "../src/basket";
import type { ChainConfig } from "../src/config";
import { makeConfig, makeProduct } from "./helpers";

interface CatalogEntry {
  name: string;
  packageSize: number;
  packageUnit: "kg" | "l" | "un";
  price: number;
}

const BASE_CATALOG: Record<string, CatalogEntry> = {
  arroz: {
    name: "Arroz Tipo 1 5kg",
    packageSize: 5,
    packageUnit: "kg",
    price: 25,
  },
  feijao: {
    name: "Feijão Carioca 1kg",
    packageSize: 1,
    packageUnit: "kg",
    price: 8,
  },
  oleo: {
    name: "Óleo de Soja 900ml",
    packageSize: 0.9,
    packageUnit: "l",
    price: 6,
  },
  acucar: {
    name: "Açúcar Refinado 5kg",
    packageSize: 5,
    packageUnit: "kg",
    price: 18,
  },
  cafe: {
    name: "Café Torrado e Moído 500g",
    packageSize: 0.5,
    packageUnit: "kg",
    price: 16,
  },
  leite: {
    name: "Leite Integral UHT 1L",
    packageSize: 1,
    packageUnit: "l",
    price: 5,
  },
  macarrao: {
    name: "Macarrão Espaguete 500g",
    packageSize: 0.5,
    packageUnit: "kg",
    price: 4,
  },
  farinha: {
    name: "Farinha de Trigo 1kg",
    packageSize: 1,
    packageUnit: "kg",
    price: 5,
  },
  ovos: {
    name: "Ovos Brancos 12 Unidades",
    packageSize: 12,
    packageUnit: "un",
    price: 12,
  },
  pao: {
    name: "Pão Francês 500g",
    packageSize: 0.5,
    packageUnit: "kg",
    price: 7,
  },
  sal: {
    name: "Sal Refinado Iodado 1kg",
    packageSize: 1,
    packageUnit: "kg",
    price: 3,
  },
  manteiga: {
    name: "Manteiga com Sal 200g",
    packageSize: 0.2,
    packageUnit: "kg",
    price: 10,
  },
};

function chainConfig(
  name: string,
  slug: string,
  overrides: Partial<ChainConfig> = {},
): ChainConfig {
  return {
    name,
    slug,
    baseUrl: "https://example.test",
    access: "reverse",
    region: "Fortaleza/CE",
    city: "Fortaleza",
    marketName: "Centro",
    platform: "mercadapp",
    implemented: true,
    tier: "B",
    ...overrides,
  };
}

function catalogFor(
  chain: ChainConfig,
  options: {
    priceFactor?: number;
    missing?: string[];
    fragile?: string[];
    failTerm?: string;
  } = {},
): Record<string, Product[]> {
  const factor = options.priceFactor ?? 1;
  const missing = new Set(options.missing ?? []);
  const fragile = new Set(options.fragile ?? []);
  const catalog: Record<string, Product[]> = {};

  for (const item of BASKET_ITEMS) {
    const entry = BASE_CATALOG[item.id]!;
    const products: Product[] = [];
    if (!missing.has(item.id)) {
      products.push(
        makeProduct({
          chain: chain.name,
          chainSlug: chain.slug,
          name: entry.name,
          price: Math.round(entry.price * factor * 100) / 100,
          packageSize: entry.packageSize,
          packageUnit: entry.packageUnit,
          url: `https://example.test/${chain.slug}/${item.id}`,
          access: "reverse",
        }),
      );
    }
    if (fragile.has(item.id)) {
      products.push(
        makeProduct({
          chain: chain.name,
          chainSlug: chain.slug,
          name: entry.name,
          price: 1,
          packageSize: entry.packageSize,
          packageUnit: entry.packageUnit,
          url: `https://example.test/${chain.slug}/${item.id}-barato`,
          access: "reverse",
        }),
      );
    }
    catalog[item.searchTerm] = products;
  }
  return catalog;
}

class FakeBasketAdapter extends BaseAdapter {
  closed = false;
  readonly terms: string[] = [];

  constructor(
    chain: ChainConfig,
    private readonly catalog: Record<string, Product[]> = {},
    private readonly options: {
      failTerm?: string;
      error?: Error;
      delayMs?: number;
    } = {},
  ) {
    super(chain);
  }

  async fetch(term: string): Promise<Product[]> {
    this.terms.push(term);
    if (this.options.delayMs) {
      await new Promise((resolve) => setTimeout(resolve, this.options.delayMs));
    }
    if (this.options.failTerm === term) {
      throw this.options.error ?? new AdapterError("bloqueio temporário");
    }
    return this.catalog[term] ?? [];
  }

  close(): void {
    this.closed = true;
  }
}

function totalOf(catalog: Record<string, Product[]>): number {
  const total = BASKET_ITEMS.reduce(
    (sum, item) => sum + (catalog[item.searchTerm]?.[0]?.price ?? 0),
    0,
  );
  return Math.round(total * 100) / 100;
}

describe("composição da cesta padrão", () => {
  it("tem os 12 itens e alvos de tamanho/unidade combinados", () => {
    expect(
      BASKET_ITEMS.map((item) => [item.id, item.targetSize, item.targetUnit]),
    ).toEqual([
      ["arroz", 5, "kg"],
      ["feijao", 1, "kg"],
      ["oleo", 0.9, "l"],
      ["acucar", 5, "kg"],
      ["cafe", 0.5, "kg"],
      ["leite", 1, "l"],
      ["macarrao", 0.5, "kg"],
      ["farinha", 1, "kg"],
      ["ovos", 12, "un"],
      ["pao", 0.5, "kg"],
      ["sal", 1, "kg"],
      ["manteiga", 0.2, "kg"],
    ]);
  });
});

describe("selectBasketProduct", () => {
  const arroz = BASKET_ITEMS.find((item) => item.id === "arroz")!;

  it("rejeita nome de outro produto e aceita equivalente do mesmo tipo", () => {
    const small = makeProduct({
      name: "Arroz Tipo 1 1kg",
      packageSize: 1,
      packageUnit: "kg",
      price: 5,
    });
    const farinhaDeArroz = makeProduct({
      name: "Farinha de Arroz 5kg",
      packageSize: 5,
      packageUnit: "kg",
      price: 10,
    });
    const right = makeProduct({
      name: "Arroz Tipo 1 5kg",
      packageSize: 5,
      packageUnit: "kg",
      price: 25,
    });
    expect(matchesBasketItem(arroz, small)).toBe(true);
    expect(matchesBasketItem(arroz, farinhaDeArroz)).toBe(false);
    expect(matchesBasketItem(arroz, right)).toBe(true);
    // Empatados no custo-alvo (R$ 25), prefere a embalagem exata de 5 kg.
    expect(selectBasketProduct(arroz, [small, farinhaDeArroz, right])).toBe(
      right,
    );
  });

  it("calcula 5 × 1 kg pelo preço por kg e escolhe o menor custo-alvo", () => {
    const pack1kg = makeProduct({
      name: "Arroz Tipo 1 1kg",
      packageSize: 1,
      packageUnit: "kg",
      price: 4.5,
    });
    const pack5kg = makeProduct({
      name: "Arroz Tipo 1 5kg",
      packageSize: 5,
      packageUnit: "kg",
      price: 25,
    });
    const choice = selectBasketMatch(arroz, [pack5kg, pack1kg]);
    expect(choice?.product).toBe(pack1kg);
    expect(choice?.packageSize).toBe(1);
    expect(choice?.packagePrice).toBe(4.5);
    expect(choice?.quantity).toBe(5);
    expect(choice?.packagesLabel).toBe("5 × 1 kg");
    expect(choice?.unitPrice).toBe(4.5);
    expect(choice?.price).toBe(22.5);
    expect(choice?.equivalent).toBe(true);
  });

  it("calcula equivalentes fracionários e múltiplos (manteiga, café, açúcar)", () => {
    const manteiga = BASKET_ITEMS.find((item) => item.id === "manteiga")!;
    const manteiga500 = makeProduct({
      name: "Manteiga com Sal 500g",
      packageSize: 0.5,
      packageUnit: "kg",
      price: 22.64,
    });
    const manteigaChoice = selectBasketMatch(manteiga, [manteiga500]);
    expect(manteigaChoice?.quantity).toBe(0.4);
    expect(manteigaChoice?.packagesLabel).toBe("0,4 × 500 g");
    expect(manteigaChoice?.price).toBe(9.06);
    expect(manteigaChoice?.equivalent).toBe(true);

    const cafe = BASKET_ITEMS.find((item) => item.id === "cafe")!;
    const cafe250 = makeProduct({
      name: "Café Torrado e Moído 250g",
      packageSize: 0.25,
      packageUnit: "kg",
      price: 10,
    });
    const cafeChoice = selectBasketMatch(cafe, [cafe250]);
    expect(cafeChoice?.packagesLabel).toBe("2 × 250 g");
    expect(cafeChoice?.price).toBe(20);

    const acucar = BASKET_ITEMS.find((item) => item.id === "acucar")!;
    const acucar500 = makeProduct({
      name: "Açúcar Refinado 500g",
      packageSize: 0.5,
      packageUnit: "kg",
      price: 2.5,
    });
    const acucarChoice = selectBasketMatch(acucar, [acucar500]);
    expect(acucarChoice?.packagesLabel).toBe("10 × 500 g");
    expect(acucarChoice?.price).toBe(25);
  });

  it("trata ovos dúzia/dz (inclusive múltiplos), Ovos 12 e contagens (COM 20, C10)", () => {
    expect(parseEggCount("Ovos Dúzia")).toBe(12);
    expect(parseEggCount("Ovos DZ")).toBe(12);
    expect(parseEggCount("Meia dúzia de ovos")).toBe(6);
    expect(parseEggCount("Ovos 2 Dúzias")).toBe(24);
    expect(parseEggCount("Ovos 3 dz")).toBe(36);
    expect(parseEggCount("Ovos 12")).toBe(12);
    expect(parseEggCount("Ovos Avine Branco Extra COM 20")).toBe(20);
    expect(parseEggCount("Ovos Caipira Sertão Emape Extra C10")).toBe(10);
    expect(parseEggCount("Ovos Caipira Extra Tijuca Vermelho C/10UND")).toBe(
      10,
    );

    const ovosSemUnidade = makeProduct({
      name: "Ovos 12",
      packageSize: null,
      packageUnit: null,
      price: 9,
      unitPrice: null,
    });
    const ovosItem = BASKET_ITEMS.find((item) => item.id === "ovos")!;
    expect(matchesBasketItem(ovosItem, ovosSemUnidade)).toBe(true);
    expect(selectBasketMatch(ovosItem, [ovosSemUnidade])?.packagesLabel).toBe(
      "1 × 12 un",
    );

    const ovos = BASKET_ITEMS.find((item) => item.id === "ovos")!;
    const duzia = makeProduct({
      name: "Ovos Brancos Dúzia",
      packageSize: null,
      packageUnit: null,
      price: 9,
      unitPrice: null,
    });
    const com20 = makeProduct({
      name: "Ovos Brancos Extra COM 20",
      packageSize: null,
      packageUnit: null,
      price: 8,
      unitPrice: null,
    });
    expect(matchesBasketItem(ovos, duzia)).toBe(true);
    expect(matchesBasketItem(ovos, com20)).toBe(true);
    const choice = selectBasketMatch(ovos, [duzia, com20]);
    expect(choice?.product).toBe(com20);
    expect(choice?.packagesLabel).toBe("0,6 × 20 un");
    expect(choice?.price).toBe(4.8);
    expect(choice?.quantity).toBe(0.6);
    expect(choice?.equivalent).toBe(true);
  });

  it("trata pão vendido por kg e aceita 500 g equivalentes", () => {
    const pao = BASKET_ITEMS.find((item) => item.id === "pao")!;
    const porKg = makeProduct({
      name: "Pão Francês KG",
      packageSize: null,
      packageUnit: null,
      price: 8,
      unitPrice: null,
    });
    const pacote = makeProduct({
      name: "Pão Francês 500g",
      packageSize: 0.5,
      packageUnit: "kg",
      price: 5,
    });
    expect(matchesBasketItem(pao, porKg)).toBe(true);
    const choice = selectBasketMatch(pao, [pacote, porKg]);
    expect(choice?.product).toBe(porKg);
    expect(choice?.packagesLabel).toBe("0,5 × 1 kg");
    expect(choice?.price).toBe(4);
    expect(choice?.equivalent).toBe(true);
  });

  it("usa o nome para inferir tamanho quando o produto não trouxe o campo", () => {
    const product = makeProduct({
      name: "Arroz Parboilizado 5 kg",
      packageSize: null,
      packageUnit: null,
      price: 22,
      unitPrice: null,
    });
    expect(matchesBasketItem(arroz, product)).toBe(true);
  });

  it("desempata pelo menor preço e depois por nome/URL determinísticos", () => {
    const cheap = makeProduct({
      name: "Arroz Tipo 1 5kg",
      packageSize: 5,
      packageUnit: "kg",
      price: 20,
    });
    const equalA = makeProduct({
      name: "Arroz A 5kg",
      packageSize: 5,
      packageUnit: "kg",
      price: 22,
      url: "https://example.test/a",
    });
    const equalB = makeProduct({
      name: "Arroz B 5kg",
      packageSize: 5,
      packageUnit: "kg",
      price: 22,
      url: "https://example.test/b",
    });
    expect(selectBasketProduct(arroz, [equalB, cheap, equalA])).toBe(cheap);
    expect(selectBasketProduct(arroz, [equalB, equalA])).toBe(equalA);
  });

  it("aplica os termos de exclusão por item (ex.: farinha x arroz)", () => {
    const farinha = BASKET_ITEMS.find((item) => item.id === "farinha")!;
    const farinhaArroz = makeProduct({
      name: "Farinha de Arroz 1kg",
      packageSize: 1,
      packageUnit: "kg",
      price: 8,
    });
    const trigo = makeProduct({
      name: "Farinha de Trigo 1kg",
      packageSize: 1,
      packageUnit: "kg",
      price: 5,
    });
    expect(matchesBasketItem(farinha, farinhaArroz)).toBe(false);
    expect(selectBasketProduct(farinha, [farinhaArroz, trigo])).toBe(trigo);
  });
});

describe("buildBasketResponse", () => {
  it("ranqueia só cestas completas e calcula economia vs. próxima e mais cara", async () => {
    const cheapChain = chainConfig("Rede Barata", "barata");
    const expensiveChain = chainConfig("Rede Cara", "cara");
    const partialChain = chainConfig("Rede Parcial", "parcial");

    const cheapCatalog = catalogFor(cheapChain);
    const expensiveCatalog = catalogFor(expensiveChain, { priceFactor: 1.4 });
    const partialCatalog = catalogFor(partialChain, { missing: ["manteiga"] });

    const cheapAdapter = new FakeBasketAdapter(cheapChain, cheapCatalog);
    const expensiveAdapter = new FakeBasketAdapter(
      expensiveChain,
      expensiveCatalog,
    );
    const partialAdapter = new FakeBasketAdapter(partialChain, partialCatalog);

    const response = await buildBasketResponse({
      config: makeConfig(),
      adapters: [expensiveAdapter, partialAdapter, cheapAdapter],
    });

    expect(response.composition).toHaveLength(12);
    expect(response.quantityRule).toBe(QUANTITY_RULE);
    expect(response.chains).toEqual(["cara", "parcial", "barata"]);
    expect(response.ranking.map((entry) => entry.chainSlug)).toEqual([
      "barata",
      "cara",
    ]);

    const best = response.ranking[0]!;
    const second = response.ranking[1]!;
    expect(best.complete).toBe(true);
    expect(best.found).toBe(12);
    expect(best.totalItems).toBe(12);
    expect(best.coverage).toBe(1);
    expect(best.total).toBe(totalOf(cheapCatalog));
    expect(best.items).toHaveLength(12);
    expect(best.missing).toEqual([]);
    expect(best.items[0]?.url).toContain("/barata/arroz");
    expect(best.items[0]?.price).toBe(25);
    expect(best.items[0]?.packagesLabel).toBe("1 × 5 kg");
    expect(best.items[0]?.packagePrice).toBe(25);
    expect(best.items[0]?.packageSize).toBe(5);
    expect(best.items[0]?.packageUnit).toBe("kg");
    expect(best.items[0]?.equivalent).toBe(false);

    expect(response.best).toMatchObject({
      chain: "Rede Barata",
      chainSlug: "barata",
      total: totalOf(cheapCatalog),
    });
    const expectedSavings =
      Math.round((second.total! - best.total!) * 100) / 100;
    expect(response.savingsVsNext).toMatchObject({
      chain: "Rede Cara",
      chainSlug: "cara",
      brl: expectedSavings,
    });
    expect(response.savingsVsNext?.pct).toBeCloseTo(
      expectedSavings / second.total!,
      6,
    );
    expect(response.savingsVsWorst?.brl).toBe(expectedSavings);
    expect(response.partialOnly).toBe(false);
    expect(response.message).toContain("cobertura parcial");

    expect(response.partial).toHaveLength(1);
    const partial = response.partial[0]!;
    expect(partial.chainSlug).toBe("parcial");
    expect(partial.complete).toBe(false);
    expect(partial.found).toBe(11);
    expect(partial.total).toBeNull();
    expect(partial.missing.map((item) => item.itemId)).toEqual(["manteiga"]);
    expect(partial.error).toBeNull();

    expect(cheapAdapter.closed).toBe(true);
    expect(expensiveAdapter.closed).toBe(true);
    expect(partialAdapter.closed).toBe(true);
    expect(cheapAdapter.terms).toEqual(
      BASKET_ITEMS.map((item) => item.searchTerm),
    );
  });

  it("mantém rede com erro isolada sem derrubar as demais", async () => {
    const goodChain = chainConfig("Rede Boa", "boa");
    const badChain = chainConfig("Rede Ruim", "ruim");
    const goodAdapter = new FakeBasketAdapter(goodChain, catalogFor(goodChain));
    const badAdapter = new FakeBasketAdapter(
      badChain,
      {},
      {
        failTerm: "arroz",
        error: new AdapterError("bloqueio temporário"),
      },
    );

    const response = await buildBasketResponse({
      config: makeConfig(),
      adapters: [badAdapter, goodAdapter],
    });

    expect(response.ranking.map((entry) => entry.chainSlug)).toEqual(["boa"]);
    expect(response.best?.chainSlug).toBe("boa");
    expect(response.partial).toHaveLength(1);
    const bad = response.partial[0]!;
    expect(bad.chainSlug).toBe("ruim");
    expect(bad.error).toBe("bloqueio temporário");
    expect(bad.found).toBe(0);
    expect(bad.total).toBeNull();
    expect(bad.missing).toHaveLength(12);
    expect(badAdapter.closed).toBe(true);
  });

  it("quando nenhuma rede completa, explicita parcial e ordena por cobertura", async () => {
    const lowChain = chainConfig("Rede Baixa", "baixa");
    const highChain = chainConfig("Rede Alta", "alta");
    const lowAdapter = new FakeBasketAdapter(
      lowChain,
      catalogFor(lowChain, { missing: ["arroz", "feijao", "oleo"] }),
    );
    const highAdapter = new FakeBasketAdapter(
      highChain,
      catalogFor(highChain, { missing: ["manteiga"] }),
    );

    const response = await buildBasketResponse({
      config: makeConfig(),
      adapters: [lowAdapter, highAdapter],
    });

    expect(response.ranking).toEqual([]);
    expect(response.best).toBeNull();
    expect(response.savingsVsNext).toBeNull();
    expect(response.savingsVsWorst).toBeNull();
    expect(response.partialOnly).toBe(true);
    expect(response.message).toContain("Nenhuma rede encontrou os 12 itens");
    expect(response.partial.map((entry) => entry.chainSlug)).toEqual([
      "alta",
      "baixa",
    ]);
    expect(response.partial.map((entry) => entry.total)).toEqual([null, null]);
    expect(response.partial.map((entry) => entry.coverage)).toEqual([
      11 / 12,
      9 / 12,
    ]);
  });

  it("consulta termos alternativos somente quando o termo principal não casa", async () => {
    const chain = chainConfig("Rede Fallback", "fallback");
    const item = BASKET_ITEMS.find((entry) => entry.id === "arroz")!;
    const product = makeProduct({
      chain: chain.name,
      chainSlug: chain.slug,
      name: "Arroz Tipo 1 1kg",
      packageSize: 1,
      packageUnit: "kg",
      price: 4,
      access: "reverse",
    });
    const adapter = new FakeBasketAdapter(chain, {
      "arroz tipo 1": [product],
    });
    const response = await buildBasketResponse({
      config: makeConfig(),
      adapters: [adapter],
      items: [item],
    });
    expect(adapter.terms).toEqual(["arroz", "arroz tipo 1"]);
    expect(response.ranking).toHaveLength(1);
    expect(response.ranking[0]?.total).toBe(20);
    expect(response.ranking[0]?.items[0]?.packagesLabel).toBe("5 × 1 kg");
    expect(response.ranking[0]?.items[0]?.equivalent).toBe(true);
  });

  it("não consulta fallback quando o termo principal já encontra o item", async () => {
    const chain = chainConfig("Rede Direta", "direta");
    const item = BASKET_ITEMS.find((entry) => entry.id === "arroz")!;
    const adapter = new FakeBasketAdapter(chain, catalogFor(chain));
    await buildBasketResponse({
      config: makeConfig(),
      adapters: [adapter],
      items: [item],
    });
    expect(adapter.terms).toEqual(["arroz"]);
  });

  it("limita fallback a 2 termos extras por item", async () => {
    const chain = chainConfig("Rede Limite", "limite");
    const item = {
      ...BASKET_ITEMS.find((entry) => entry.id === "arroz")!,
      searchTerm: "arroz",
      fallbackTerms: ["termo 1", "termo 2", "termo 3", "termo 4"],
    };
    const adapter = new FakeBasketAdapter(chain, {});
    const response = await buildBasketResponse({
      config: makeConfig(),
      adapters: [adapter],
      items: [item],
    });
    expect(adapter.terms).toEqual(["arroz", "termo 1", "termo 2"]);
    expect(response.partial[0]?.missing[0]?.itemId).toBe("arroz");
  });

  it("usa deadline próprio da cesta em vez do timeout global de busca", async () => {
    const chain = chainConfig("Rede Deadline", "deadline");
    const item = BASKET_ITEMS.find((entry) => entry.id === "arroz")!;
    const adapter = new FakeBasketAdapter(chain, catalogFor(chain), {
      delayMs: 40,
    });
    const response = await buildBasketResponse({
      config: {
        ...makeConfig(),
        globalTimeout: 0.005,
        basketTimeout: 0.5,
      },
      adapters: [adapter],
      items: [item],
    });
    expect(response.ranking).toHaveLength(1);
    expect(response.ranking[0]?.error).toBeNull();
  });

  it("escolhe o item mais barato entre equivalentes e ignora nome excluído", async () => {
    const chain = chainConfig("Rede Mista", "mista");
    const catalog = catalogFor(chain, { fragile: ["arroz"] });
    const response = await buildBasketResponse({
      config: makeConfig(),
      adapters: [new FakeBasketAdapter(chain, catalog)],
    });
    const arroz = response.ranking[0]?.items.find(
      (entry) => entry.itemId === "arroz",
    );
    expect(arroz?.price).toBe(1);
    expect(arroz?.product.url).toContain("arroz-barato");
  });

  it("desempata totais iguais de forma determinística pelo nome da rede", async () => {
    const chainB = chainConfig("Zeta", "zeta");
    const chainA = chainConfig("Alfa", "alfa");
    const response = await buildBasketResponse({
      config: makeConfig(),
      adapters: [
        new FakeBasketAdapter(chainB, catalogFor(chainB)),
        new FakeBasketAdapter(chainA, catalogFor(chainA)),
      ],
    });
    expect(response.ranking.map((entry) => entry.chainSlug)).toEqual([
      "alfa",
      "zeta",
    ]);
  });

  it("filtra por cidade mantendo redes sem loja fixa", async () => {
    const fortaleza = chainConfig("Fortaleza", "fortaleza");
    const horizonte = chainConfig("Horizonte", "horizonte", {
      city: "Horizonte",
      marketName: "Horizonte",
      region: "Horizonte/CE",
    });
    const nacional = chainConfig("Nacional", "nacional", {
      city: undefined,
      marketName: undefined,
      region: "CE (rede nacional)",
      platform: "vtex",
    });

    const adapters = [
      new FakeBasketAdapter(fortaleza, catalogFor(fortaleza)),
      new FakeBasketAdapter(horizonte, catalogFor(horizonte)),
      new FakeBasketAdapter(nacional, catalogFor(nacional)),
    ];

    const campinas = await buildBasketResponse({
      config: makeConfig(),
      adapters,
      city: "Fortaleza",
    });
    expect(campinas.chains).toEqual(["fortaleza", "nacional"]);
    expect(campinas.city).toBe("Fortaleza");

    const horizonteOnly = await buildBasketResponse({
      config: makeConfig(),
      adapters,
      city: "Horizonte",
    });
    expect(horizonteOnly.chains).toEqual(["horizonte", "nacional"]);
  });

  it("isola timeout por rede e fecha o adapter", async () => {
    const slowChain = chainConfig("Rede Lenta", "lenta");
    const fastChain = chainConfig("Rede Rápida", "rapida");
    const slowAdapter = new FakeBasketAdapter(
      slowChain,
      catalogFor(slowChain),
      {
        delayMs: 60,
      },
    );
    const fastAdapter = new FakeBasketAdapter(fastChain, catalogFor(fastChain));
    const config = {
      ...makeConfig(),
      globalTimeout: 0.01,
      basketTimeout: 0.01,
    };

    const response = await buildBasketResponse({
      config,
      adapters: [slowAdapter, fastAdapter],
    });

    expect(response.ranking.map((entry) => entry.chainSlug)).toEqual([
      "rapida",
    ]);
    const slow = response.partial.find((entry) => entry.chainSlug === "lenta");
    expect(slow?.error).toBe("tempo esgotado");
    expect(slow?.total).toBeNull();
    expect(slowAdapter.closed).toBe(true);
  });
});

describe("resolveBasketChains", () => {
  it("usa todas as redes disponíveis por padrão e aplica filtro de cidade", () => {
    const config = makeConfig({ VIPCOMMERCE_LOJA_KEY: "chave" });
    const all = resolveBasketChains(config);
    expect(all.map((chain) => chain.slug)).toEqual([
      "atacadao",
      "treichel",
      "saoluiz",
      "superlagoa",
      "carnauba",
      "araripe",
      "moranguinho",
      "minibox",
      "fortali",
      "cumbuco",
      "rcenter",
      "pinheiro",
      "diniz",
      "mateus",
      "villefort",
    ]);

    const fortaleza = resolveBasketChains(config, null, "Fortaleza");
    expect(fortaleza.map((chain) => chain.slug)).toEqual([
      "atacadao",
      "treichel",
      "saoluiz",
      "superlagoa",
      "carnauba",
      "araripe",
      "fortali",
      "rcenter",
      "pinheiro",
      "diniz",
      "mateus",
      "villefort",
    ]);

    expect(
      resolveBasketChains(config, ["assai", "cometa"]).map(
        (chain) => chain.slug,
      ),
    ).toEqual([]);
  });

  it("sem MERCADAPP_CLIENT_ID deixa as redes Mercadapp fora do padrão", () => {
    const config = makeConfig({ MERCADAPP_CLIENT_ID: "" });
    const chains = resolveBasketChains(config).map((chain) => chain.slug);
    expect(chains).not.toContain("saoluiz");
    expect(chains).not.toContain("superlagoa");
    expect(chains).toContain("rcenter");
    expect(chains).toContain("mateus");
  });
});

describe("cidades da cesta", () => {
  it("conhece as cidades das lojas de referência e normaliza a grafia", () => {
    expect(knownBasketCities()).toEqual([
      "Aracati",
      "Caucaia",
      "Fortaleza",
      "Horizonte",
    ]);
    expect(normalizeBasketCity("fortaleza")).toEqual({
      valid: true,
      city: "Fortaleza",
    });
    expect(normalizeBasketCity("  FORTALEZA  ")).toEqual({
      valid: true,
      city: "Fortaleza",
    });
    expect(normalizeBasketCity("")).toEqual({ valid: true, city: null });
    expect(normalizeBasketCity("Atlantis")).toEqual({
      valid: false,
      city: null,
    });
    expect(
      normalizeBasketCity("x".repeat(BASKET_CITY_MAX_LENGTH + 1)).valid,
    ).toBe(false);
  });

  it("resolveBasketChains rejeita cidade desconhecida", () => {
    const config = makeConfig({ VIPCOMMERCE_LOJA_KEY: "chave" });
    expect(resolveBasketChains(config, null, "Atlantis")).toEqual([]);
    expect(resolveBasketChains(config, null, "fortaleza")).toEqual(
      resolveBasketChains(config, null, "Fortaleza"),
    );
  });

  it("buildBasketResponse ignora adapters quando a cidade é inválida", async () => {
    const chain = chainConfig("Rede Cidade", "cidade");
    const response = await buildBasketResponse({
      config: makeConfig(),
      adapters: [new FakeBasketAdapter(chain, catalogFor(chain))],
      city: "Atlantis",
    });
    expect(response.chains).toEqual([]);
    expect(response.ranking).toEqual([]);
  });
});
