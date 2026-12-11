import { beforeEach, describe, expect, it } from "vitest";
import { AdapterError } from "../../src/adapters/base";
import {
  clearMateusMarkets,
  MateusAdapter,
  measurePackage,
} from "../../src/adapters/mateus";
import { TIER_B } from "../../src/config";
import type { HttpClientLike, QueryParams } from "../../src/http";
import { makeConfig } from "../helpers";

const CHAIN = TIER_B.find((chain) => chain.slug === "mateus")!;

beforeEach(() => {
  clearMateusMarkets();
});

class FakeClient implements HttpClientLike {
  headers: Record<string, string> = {};
  getCalls: Array<[string, QueryParams | undefined]> = [];
  postCalls: Array<[string, unknown, QueryParams | undefined]> = [];
  closed = false;

  constructor(
    public markets: unknown,
    public search: unknown,
  ) {}

  async getJson(url: string, params?: QueryParams): Promise<unknown> {
    this.getCalls.push([url, params]);
    return this.markets;
  }

  async postJson(
    url: string,
    body: unknown,
    params?: QueryParams,
  ): Promise<unknown> {
    this.postCalls.push([url, body, params]);
    return this.search;
  }

  close(): void {
    this.closed = true;
  }
}

function makeClient(): FakeClient {
  return new FakeClient(
    [
      {
        name: "Mercado",
        markets: [
          { id: "market-closed", online_sell: false },
          { id: "market-1", online_sell: true },
        ],
      },
    ],
    {
      hits: [
        {
          name: "Leite em Pó Integral Piracanjuba 200g",
          sale_price: 6.79,
          price: 7.39,
          barcode: "7898215152330",
          measure: 200,
          measure_type: "G",
          objectID: "produto-1",
          image: "https://cdn.test/leite-em-po.png",
          brand: "Piracanjuba",
          amount_in_stock: 10,
          for_sale: true,
        },
        {
          name: "Leite Longa Vida Natville Integral 1L",
          sale_price: 4.99,
          price: 4.99,
          barcode: "7898215152331",
          measure: 1,
          measure_type: "L",
          objectID: "produto-2",
          amount_in_stock: 5,
          for_sale: true,
        },
        {
          name: "Refrigerante Coca-Cola 2L",
          sale_price: 8.49,
          price: 9.99,
          barcode: "7898215152332",
          objectID: "produto-3",
          amount_in_stock: 1,
          for_sale: true,
        },
        {
          name: "Produto esgotado",
          sale_price: 1,
          price: 1,
          amount_in_stock: 0,
          for_sale: true,
        },
        {
          name: "Produto fora de venda",
          sale_price: 1,
          price: 1,
          amount_in_stock: 3,
          for_sale: false,
        },
      ],
      nbPages: 1,
    },
  );
}

describe("MateusAdapter", () => {
  it("resolve a primeira loja online e parseia produtos", async () => {
    const client = makeClient();
    const adapter = new MateusAdapter(CHAIN, makeConfig(), client);
    const products = await adapter.fetch("leite", 1);

    expect(client.getCalls).toHaveLength(1);
    expect(client.postCalls).toHaveLength(1);
    expect(products).toHaveLength(3);
    expect(new Set(products.map((product) => product.name))).toEqual(
      new Set([
        "Leite em Pó Integral Piracanjuba 200g",
        "Leite Longa Vida Natville Integral 1L",
        "Refrigerante Coca-Cola 2L",
      ]),
    );

    const leitePo = products.find((product) => product.ean === "7898215152330");
    expect(leitePo?.chain).toBe("Grupo Mateus");
    expect(leitePo?.price).toBe(6.79);
    expect(leitePo?.listPrice).toBe(7.39);
    expect(leitePo?.packageSize).toBe(0.2);
    expect(leitePo?.packageUnit).toBe("kg");
    expect(leitePo?.unitPrice).toBeCloseTo(33.95, 6);
    expect(leitePo?.url).toBe(
      "https://www.mateusmais.com.br/produtos/market-1/produto-1",
    );
    expect(leitePo?.imageUrl?.endsWith("leite-em-po.png")).toBe(true);

    const refrigerante = products.find((product) =>
      product.name.startsWith("Refrigerante"),
    );
    expect(refrigerante?.packageSize).toBe(2);
    expect(refrigerante?.packageUnit).toBe("l");
    expect(refrigerante?.listPrice).toBe(9.99);
  });

  it("envia filtros de loja e disponibilidade", async () => {
    const client = makeClient();
    const adapter = new MateusAdapter(CHAIN, makeConfig(), client);
    await adapter.fetch("leite", 1);

    const [url, body] = client.postCalls[0]!;
    expect(url.endsWith("/api/products/internal/v1/service/priority")).toBe(
      true,
    );
    expect((body as Record<string, unknown>).service).toBe("meilisearch");
    expect((body as Record<string, unknown>).market_priority).toEqual({
      market_ids: ["market-1"],
    });
    expect((body as Record<string, unknown>).params).toContain(
      "market_id%3Amarket-1",
    );
    expect((body as Record<string, unknown>).params).toContain(
      "for_sale%3Atrue",
    );
  });

  it("loja explícita dispensa lookup", async () => {
    const client = makeClient();
    const adapter = new MateusAdapter(CHAIN, makeConfig(), client, "market-1");
    const products = await adapter.fetch("leite", 1);
    expect(client.getCalls).toHaveLength(0);
    expect(products).toHaveLength(3);
  });

  it("termo vazio não faz request", async () => {
    const client = makeClient();
    const adapter = new MateusAdapter(CHAIN, makeConfig(), client);
    expect(await adapter.fetch("   ", 1)).toEqual([]);
    expect(client.getCalls).toHaveLength(0);
    expect(client.postCalls).toHaveLength(0);
  });

  it("payload inválido vira AdapterError", async () => {
    const client = makeClient();
    client.search = { not: "hits" };
    const adapter = new MateusAdapter(CHAIN, makeConfig(), client, "market-1");
    await expect(adapter.fetch("leite", 1)).rejects.toThrow(
      "resposta inesperada",
    );
  });

  it.each([
    [200, "G", [0.2, "kg"]],
    [1, "KG", [1, "kg"]],
    [500, "ML", [0.5, "l"]],
    [2, "L", [2, "l"]],
    [30, "UN", [30, "un"]],
    [null, "G", [null, null]],
  ])("converte measure %s %s", (measure, measureType, expected) => {
    expect(measurePackage(measure, measureType)).toEqual(expected);
  });

  it("propaga erro de resolução da loja", async () => {
    const client = new FakeClient([], {});
    client.getJson = async () => {
      throw new AdapterError("falha");
    };
    const adapter = new MateusAdapter(CHAIN, makeConfig(), client);
    await expect(adapter.fetch("leite", 1)).rejects.toThrow(
      "não foi possível resolver a loja Mateus",
    );
  });

  it("close fecha o cliente", () => {
    const client = makeClient();
    const adapter = new MateusAdapter(CHAIN, makeConfig(), client);
    adapter.close();
    expect(client.closed).toBe(true);
  });
});
