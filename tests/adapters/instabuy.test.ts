import { describe, expect, it } from "vitest";

import { InstabuyAdapter } from "../../src/adapters/instabuy";
import type { ChainConfig } from "../../src/config";
import {
  type HttpClientLike,
  HttpError,
  type QueryParams,
} from "../../src/http";
import { makeConfig } from "../helpers";

const CHAIN: ChainConfig = {
  name: "Loja Teste",
  slug: "loja-teste",
  baseUrl: "https://messejana.loja-teste.test",
  access: "reverse",
  region: "Fortaleza/CE",
  city: "Fortaleza",
  marketName: "Messejana",
  platform: "instabuy",
  implemented: true,
  tier: "B",
  subdomain: "messejana",
  customDomain: "messejana.loja-teste.test",
  storeId: "6997527b384557fd9a27d83a",
};
const NO_STORE_ID: ChainConfig = { ...CHAIN, storeId: undefined };

class FakeClient implements HttpClientLike {
  headers: Record<string, string> = {};
  getCalls: Array<[string, QueryParams | undefined]> = [];
  closed = false;

  constructor(
    private readonly handler: (url: string, params?: QueryParams) => unknown,
  ) {}

  async getJson(url: string, params?: QueryParams): Promise<unknown> {
    this.getCalls.push([url, params]);
    return this.handler(url, params);
  }

  async postJson(): Promise<unknown> {
    return null;
  }

  close(): void {
    this.closed = true;
  }
}

function product(overrides: Record<string, unknown> = {}) {
  return {
    id: 123,
    item_type: "PRODUCT",
    name: "Leite Integral Itambé 1L",
    slug: "leite-integral-itambe-1l",
    brand: "ITAMBÉ",
    unit_type: "UNI",
    price_config: {
      price: 6.99,
      price_discount: { promo_price: 5.49 },
    },
    min_price_valid: 5.49,
    stock: { has_available_stock: true },
    image: "abc.jpg",
    ...overrides,
  };
}

function makeClient(): FakeClient {
  return new FakeClient((url) => {
    if (url.includes("/stores")) {
      return {
        data: [
          {
            id: "6997527b384557fd9a27d83a",
            subdomain: "messejana",
          },
        ],
      };
    }
    return {
      data: [
        product(),
        product({
          id: 456,
          name: "Sabão em Pó Omo 1kg",
          slug: "sabao-em-po-omo-1kg",
          brand: "OMO",
          price_config: { price: 12 },
          min_price_valid: undefined,
          image: null,
        }),
        product({
          id: 789,
          name: "Produto esgotado 1L",
          stock: { has_available_stock: false },
        }),
      ],
      meta: { last_page: 1, total: 2 },
    };
  });
}

describe("InstabuyAdapter", () => {
  it("usa o storeId configurado e parseia produtos", async () => {
    const client = makeClient();
    const adapter = new InstabuyAdapter(CHAIN, makeConfig(), client);
    const products = await adapter.fetch("leite", 1);

    expect(products).toHaveLength(2);
    expect(client.getCalls).toHaveLength(1);
    expect(client.getCalls[0]?.[0]).toContain("/api_ecommerce/v5/search");
    expect(client.getCalls[0]?.[1]).toEqual({
      search: "leite",
      page: 1,
      N: 50,
    });
    expect(client.headers["X-IB-Store-Id"]).toBe("6997527b384557fd9a27d83a");
    expect(client.headers.Origin).toBe("https://messejana.loja-teste.test");
    expect(client.headers.Referer).toBe("https://messejana.loja-teste.test/");

    const leite = products[0]!;
    expect(leite.name).toBe("Leite Integral Itambé 1L");
    expect(leite.price).toBe(5.49);
    expect(leite.listPrice).toBe(6.99);
    expect(leite.packageSize).toBe(1);
    expect(leite.packageUnit).toBe("l");
    expect(leite.unitPrice).toBe(5.49);
    expect(leite.url).toBe(
      "https://messejana.loja-teste.test/p/leite-integral-itambe-1l",
    );
    expect(leite.imageUrl).toBe(
      "https://assets.ibecom.com.br/ib.item.image.medium/m-abc.jpg",
    );

    const sabao = products[1]!;
    expect(sabao.price).toBe(12);
    expect(sabao.listPrice).toBeNull();
    expect(sabao.packageSize).toBe(1);
    expect(sabao.packageUnit).toBe("kg");
    expect(sabao.unitPrice).toBe(12);
  });

  it("resolve a loja por subdomínio/custom_domain quando não há storeId", async () => {
    let storeCalls = 0;
    const client = new FakeClient((url, params) => {
      if (url.includes("/stores")) {
        storeCalls += 1;
        if (params && "custom_domain" in params) {
          return {
            data: [
              {
                id: "6997527b384557fd9a27d83a",
                custom_domain: "messejana.loja-teste.test",
              },
            ],
          };
        }
        return { data: [] };
      }
      return { data: [], meta: { last_page: 1, total: 0 } };
    });
    const adapter = new InstabuyAdapter(NO_STORE_ID, makeConfig(), client);
    await adapter.fetch("leite", 1);

    expect(storeCalls).toBe(2);
    expect(client.headers["X-IB-Store-Id"]).toBe("6997527b384557fd9a27d83a");
  });

  it("falha com mensagem clara quando a loja não é encontrada", async () => {
    const client = new FakeClient(() => ({ data: [] }));
    const adapter = new InstabuyAdapter(NO_STORE_ID, makeConfig(), client);
    await expect(adapter.fetch("leite", 1)).rejects.toThrow(
      "loja Loja Teste não encontrada",
    );
  });

  it("propaga bloqueio da plataforma como AdapterError", async () => {
    const client = new FakeClient(() => {
      throw new HttpError("bloqueio temporário");
    });
    const adapter = new InstabuyAdapter(NO_STORE_ID, makeConfig(), client);
    await expect(adapter.fetch("leite", 1)).rejects.toThrow(
      "Instabuy indisponível",
    );
  });

  it("não faz request com termo vazio", async () => {
    const client = makeClient();
    const adapter = new InstabuyAdapter(CHAIN, makeConfig(), client);
    expect(await adapter.fetch("   ", 1)).toEqual([]);
    expect(client.getCalls).toHaveLength(0);
  });

  it("close fecha o cliente", () => {
    const client = makeClient();
    const adapter = new InstabuyAdapter(CHAIN, makeConfig(), client);
    adapter.close();
    expect(client.closed).toBe(true);
  });
});
