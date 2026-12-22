import { describe, expect, it } from "vitest";

import type { ChainResult, Product } from "../shared/types";
import { AdapterError, BaseAdapter } from "../src/adapters/base";
import {
  backfillPackageSizes,
  buildAdapters,
  rank,
  search,
  sortProducts,
} from "../src/aggregator";
import type { ChainConfig } from "../src/config";
import { makeConfig, makeProduct } from "./helpers";

class FakeAdapter extends BaseAdapter {
  closed = false;
  private readonly products: Product[];
  private readonly error: string | null;

  constructor(
    name: string,
    slug: string,
    products: Product[] = [],
    error: string | null = null,
  ) {
    const chain: ChainConfig = {
      name,
      slug,
      baseUrl: "https://example.test",
      access: "public",
      region: "NE",
      platform: "vtex",
      implemented: true,
      tier: "A",
    };
    super(chain);
    this.products = products;
    this.error = error;
  }

  async fetch(): Promise<Product[]> {
    if (this.error) throw new AdapterError(this.error);
    return this.products;
  }

  close(): void {
    this.closed = true;
  }
}

describe("search", () => {
  it("uma falha não derruba as demais redes", async () => {
    const good = new FakeAdapter("GBarbosa", "gbarbosa", [makeProduct()]);
    const bad = new FakeAdapter(
      "Atacadão",
      "atacadao",
      [],
      "bloqueio temporário",
    );

    const results = await search("leite", {
      config: makeConfig(),
      adapters: [good, bad],
    });

    expect(results.map((result) => result.chain)).toEqual([
      "GBarbosa",
      "Atacadão",
    ]);
    expect(results[0]?.error).toBeNull();
    expect(results[0]?.products).toHaveLength(1);
    expect(results[1]?.error).toBe("bloqueio temporário");
    expect(good.closed).toBe(true);
    expect(bad.closed).toBe(true);
  });

  it("exceção inesperada vira mensagem amigável", async () => {
    class Exploding extends FakeAdapter {
      async fetch(): Promise<Product[]> {
        throw new Error("boom");
      }
    }
    const results = await search("leite", {
      config: makeConfig(),
      adapters: [new Exploding("Diniz", "diniz")],
    });
    expect(results[0]?.error).toBe("resposta inesperada");
  });

  it("termo vazio retorna vazio", async () => {
    expect(await search("   ", { config: makeConfig(), adapters: [] })).toEqual(
      [],
    );
  });
});

describe("buildAdapters", () => {
  it("padrão é apenas Tier A", () => {
    const adapters = buildAdapters(makeConfig());
    expect(adapters).toHaveLength(1);
    expect(adapters.every((adapter) => adapter.chain.access === "public")).toBe(
      true,
    );
  });

  it("inclui Tier B somente com flag ligada", () => {
    const config = makeConfig({ ENABLE_REVERSE_API: "true" });
    const adapters = buildAdapters(config, null, true);
    expect(adapters).toHaveLength(13);
    expect(adapters.slice(-12).map((adapter) => adapter.slug)).toEqual([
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
    ]);
    expect(adapters.some((adapter) => adapter.slug === "saoluiz")).toBe(true);
    expect(adapters.some((adapter) => adapter.slug === "rcenter")).toBe(true);
    expect(adapters.some((adapter) => adapter.slug === "treichel")).toBe(false);
    expect(adapters.some((adapter) => adapter.slug === "villefort")).toBe(
      false,
    );
    expect(adapters.some((adapter) => adapter.slug === "nordestao")).toBe(
      false,
    );
    expect(adapters.some((adapter) => adapter.slug === "gbarbosa")).toBe(false);
  });

  it("não inclui Tier B quando a flag está desligada", () => {
    const adapters = buildAdapters(
      makeConfig({ ENABLE_REVERSE_API: "false" }),
      null,
      true,
    );
    expect(adapters).toHaveLength(1);
  });

  it("filtra por slug", () => {
    const adapters = buildAdapters(makeConfig(), ["atacadao", "saoluiz"], true);
    expect(adapters.map((adapter) => adapter.slug)).toEqual([
      "atacadao",
      "saoluiz",
    ]);
  });

  it("redes Tier C continuam fora do pool", () => {
    expect(buildAdapters(makeConfig(), ["assai"])).toEqual([]);
    expect(buildAdapters(makeConfig(), ["cometa"])).toEqual([]);
    expect(buildAdapters(makeConfig(), ["centerbox"])).toEqual([]);
  });
});

describe("ranking", () => {
  it("escolhe o melhor preço unitário", () => {
    const cheapSmall = makeProduct({
      name: "Leite 500ml",
      price: 4,
      packageSize: 0.5,
    });
    const expensiveBig = makeProduct({
      name: "Leite 1l",
      price: 10,
      packageSize: 1,
      chain: "Atacadão",
      chainSlug: "atacadao",
    });
    const ranking = rank([
      {
        chain: "GBarbosa",
        slug: "gbarbosa",
        products: [cheapSmall],
        error: null,
        elapsedMs: 0,
      },
      {
        chain: "Atacadão",
        slug: "atacadao",
        products: [expensiveBig],
        error: null,
        elapsedMs: 0,
      },
    ]);

    expect(ranking.bestOverall).toBe(cheapSmall);
    expect(ranking.worstOverall).toBe(expensiveBig);
    expect(ranking.bestByChain.GBarbosa).toBe(cheapSmall);
    expect(ranking.bestByChain.Atacadão).toBe(expensiveBig);
    expect(ranking.savingsPct).toBeCloseTo(0.2, 6);
    expect(ranking.comparableSavingsPct).toBeNull();
  });

  it("calcula economia justa no mesmo produto", () => {
    const cheap = makeProduct({ price: 5 });
    const expensive = makeProduct({
      price: 10,
      chain: "Atacadão",
      chainSlug: "atacadao",
    });
    const ranking = rank([
      {
        chain: "GBarbosa",
        slug: "gbarbosa",
        products: [cheap],
        error: null,
        elapsedMs: 0,
      },
      {
        chain: "Atacadão",
        slug: "atacadao",
        products: [expensive],
        error: null,
        elapsedMs: 0,
      },
    ]);

    expect(ranking.bestOverall).toBe(cheap);
    expect(ranking.comparableWorst).toBe(expensive);
    expect(ranking.comparableSavingsPct).toBeCloseTo(0.5, 6);
  });

  it("sem unidade não há vencedor geral", () => {
    const product = makeProduct({ packageSize: null, packageUnit: null });
    const ranking = rank([
      {
        chain: "GBarbosa",
        slug: "gbarbosa",
        products: [product],
        error: null,
        elapsedMs: 0,
      },
    ]);
    expect(ranking.bestOverall).toBeNull();
    expect(ranking.savingsPct).toBeNull();
    expect(ranking.bestByChain.GBarbosa).toBe(product);
  });

  it("ordena itens sem unidade no fim", () => {
    const unitless = makeProduct({
      name: "Sem tamanho",
      packageSize: null,
      packageUnit: null,
      price: 1,
    });
    const expensive = makeProduct({ name: "Leite 1l", price: 10 });
    const cheap = makeProduct({
      name: "Leite 500ml",
      price: 3,
      packageSize: 0.5,
    });

    expect(sortProducts([unitless, expensive, cheap])).toEqual([
      cheap,
      expensive,
      unitless,
    ]);
  });
});

describe("backfill de tamanho por EAN", () => {
  it("preenche tamanho ausente pelo mesmo EAN", () => {
    const unknown = makeProduct({
      chain: "Diniz",
      chainSlug: "diniz",
      name: "Cerveja Budweiser Multipack LT 350ml",
      ean: "7891991308670",
      price: 38.28,
      packageSize: null,
      packageUnit: null,
    });
    const known = makeProduct({
      chain: "GBarbosa",
      chainSlug: "gbarbosa",
      name: "Cerveja Budweiser Lata 350ml com 12 Unidades",
      ean: "7891991308670",
      price: 44.28,
      packageSize: 4.2,
      packageUnit: "l",
    });

    const results: ChainResult[] = [
      {
        chain: "GBarbosa",
        slug: "gbarbosa",
        products: [known],
        error: null,
        elapsedMs: 0,
      },
      {
        chain: "Diniz",
        slug: "diniz",
        products: [unknown],
        error: null,
        elapsedMs: 0,
      },
    ];
    const fixed = backfillPackageSizes(results)[1]?.products[0];

    expect(fixed?.packageSize).toBe(4.2);
    expect(fixed?.packageUnit).toBe("l");
    expect(fixed?.unitPrice).toBeCloseTo(38.28 / 4.2, 6);
  });

  it("nunca sobrescreve tamanho já conhecido", () => {
    const left = makeProduct({ ean: "123", packageSize: 4.2 });
    const right = makeProduct({
      chainSlug: "atacadao",
      ean: "123",
      packageSize: 0.35,
    });
    const results = backfillPackageSizes([
      {
        chain: "GBarbosa",
        slug: "gbarbosa",
        products: [left],
        error: null,
        elapsedMs: 0,
      },
      {
        chain: "Atacadão",
        slug: "atacadao",
        products: [right],
        error: null,
        elapsedMs: 0,
      },
    ]);
    expect(results[0]?.products[0]?.packageSize).toBe(4.2);
    expect(results[1]?.products[0]?.packageSize).toBe(0.35);
  });
});
