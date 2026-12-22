import { beforeEach, describe, expect, it } from "vitest";

import {
  clearMercadappTokens,
  MercadappAdapter,
  resolveMercadappOrigin,
} from "../../src/adapters/mercadapp";
import { type ChainConfig, TIER_B } from "../../src/config";
import {
  type HttpClientLike,
  HttpError,
  type QueryParams,
} from "../../src/http";
import { makeConfig } from "../helpers";

const CHAIN = TIER_B.find((chain) => chain.slug === "saoluiz")!;

class FakeClient implements HttpClientLike {
  headers: Record<string, string> = {};
  getCalls: Array<[string, QueryParams | undefined]> = [];
  postCalls: Array<[string, unknown, QueryParams | undefined]> = [];
  closed = false;

  constructor(
    private readonly handler: (url: string, params?: QueryParams) => unknown,
    private readonly tokenHandler?: () => unknown,
  ) {}

  async getJson(url: string, params?: QueryParams): Promise<unknown> {
    this.getCalls.push([url, params]);
    return this.handler(url, params);
  }

  async postJson(
    url: string,
    body: unknown,
    params?: QueryParams,
  ): Promise<unknown> {
    this.postCalls.push([url, body, params]);
    if (this.tokenHandler) return this.tokenHandler();
    return { access_token: "token-mercadapp", expires_in: 3600 };
  }

  close(): void {
    this.closed = true;
  }
}

function item(overrides: Record<string, unknown> = {}) {
  return {
    id: 11,
    product_id: 654071,
    market_id: 386,
    section_id: 123,
    slug: "arroz-tipo-1-5kg",
    description: "ARROZ TIPO 1 5KG",
    brand: "Camil",
    bar_code: "7896006716112",
    price: 25.9,
    original_price: 29.9,
    stock: 10,
    image:
      "https://cdn.mercadapp.services/uploads/products/7896006716112-min.png",
    ...overrides,
  };
}

function makeClientHandler() {
  return () => ({
    mixes: [
      {
        id: 1,
        items: [
          item(),
          item({
            id: 12,
            description: "FEIJAO CARIOCA 1KG",
            slug: "feijao-carioca-1kg",
            bar_code: "123",
            price: 8.5,
            stock: 0,
          }),
          item({
            id: 13,
            description: "PRODUTO SEM PRECO 1KG",
            slug: "sem-preco-1kg",
            price: null,
            stock: 3,
          }),
          item({
            id: 14,
            description: "MACARRAO ESPAGUETE 500G",
            slug: "macarrao-espaguete-500g",
            bar_code: "7890000000001",
            price: "4.99",
            original_price: 4.99,
            stock: 2,
            image: null,
          }),
        ],
      },
    ],
    has_next_page: false,
  });
}

function makeClient(): FakeClient {
  return new FakeClient(makeClientHandler());
}

beforeEach(() => {
  clearMercadappTokens();
});

describe("MercadappAdapter", () => {
  it("autentica com client_credentials e normaliza os produtos", async () => {
    const client = makeClient();
    const adapter = new MercadappAdapter(CHAIN, makeConfig(), client);
    const products = await adapter.fetch("arroz", 1);

    expect(client.postCalls).toHaveLength(1);
    expect(client.postCalls[0]?.[0]).toBe(
      "https://merconnect.mercadapp.com.br/oauth/token",
    );
    expect(client.postCalls[0]?.[1]).toEqual({
      client_id: "client-de-teste",
      grant_type: "client_credentials",
    });
    expect(client.headers.Origin).toBe("https://mercadinhossaoluiz.com.br");
    expect(client.headers.Referer).toBe("https://mercadinhossaoluiz.com.br/");
    expect(client.headers.Authorization).toBe("Bearer token-mercadapp");

    expect(client.getCalls).toHaveLength(1);
    expect(client.getCalls[0]?.[0]).toBe(
      "https://merconnect.mercadapp.com.br/mapp/v3/markets/386/items/search",
    );
    expect(client.getCalls[0]?.[1]).toEqual({ page: 1, query: "arroz" });

    expect(products).toHaveLength(2);
    const arroz = products[0]!;
    expect(arroz.name).toBe("ARROZ TIPO 1 5KG");
    expect(arroz.chain).toBe("São Luiz");
    expect(arroz.chainSlug).toBe("saoluiz");
    expect(arroz.brand).toBe("Camil");
    expect(arroz.ean).toBe("7896006716112");
    expect(arroz.price).toBe(25.9);
    expect(arroz.listPrice).toBe(29.9);
    expect(arroz.packageSize).toBe(5);
    expect(arroz.packageUnit).toBe("kg");
    expect(arroz.unitPrice).toBeCloseTo(25.9 / 5, 6);
    expect(arroz.url).toBe(
      "https://mercadinhossaoluiz.com.br/loja/386/categoria/123/produto/arroz-tipo-1-5kg",
    );
    expect(arroz.imageUrl).toBe(
      "https://cdn.mercadapp.services/uploads/products/7896006716112-min.png",
    );
    expect(arroz.access).toBe("reverse");

    const macarrao = products[1]!;
    expect(macarrao.name).toBe("MACARRAO ESPAGUETE 500G");
    expect(macarrao.price).toBe(4.99);
    expect(macarrao.listPrice).toBeNull();
    expect(macarrao.packageSize).toBe(0.5);
    expect(macarrao.packageUnit).toBe("kg");
    expect(macarrao.imageUrl).toBeNull();
  });

  it("pagina enquanto has_next_page e respeita maxPages", async () => {
    const pages: number[] = [];
    const client = new FakeClient((_url, params) => {
      const page = Number(params?.page ?? 1);
      pages.push(page);
      return {
        mixes: [
          {
            id: page,
            items: [
              item({
                id: page,
                slug: `arroz-pagina-${page}`,
                description: `ARROZ PAGINA ${page} 5KG`,
              }),
            ],
          },
        ],
        has_next_page: page < 3,
      };
    });
    const adapter = new MercadappAdapter(CHAIN, makeConfig(), client);

    const firstPageOnly = await adapter.fetch("arroz", 1);
    expect(firstPageOnly).toHaveLength(1);
    expect(pages).toEqual([1]);

    pages.length = 0;
    const twoPages = await adapter.fetch("arroz", 2);
    expect(twoPages).toHaveLength(2);
    expect(pages).toEqual([1, 2]);

    pages.length = 0;
    const allPages = await adapter.fetch("arroz", 5);
    expect(allPages).toHaveLength(3);
    expect(pages).toEqual([1, 2, 3]);
  });

  it("para quando a página vem vazia", async () => {
    const client = new FakeClient(() => ({ mixes: [], has_next_page: true }));
    const adapter = new MercadappAdapter(CHAIN, makeConfig(), client);
    expect(await adapter.fetch("arroz", 3)).toEqual([]);
    expect(client.getCalls).toHaveLength(1);
  });

  it("deriva Origin/Referer do baseUrl de cada rede Mercadapp", async () => {
    const superlagoa = TIER_B.find((chain) => chain.slug === "superlagoa")!;
    const client = makeClient();
    const adapter = new MercadappAdapter(superlagoa, makeConfig(), client);
    await adapter.fetch("arroz", 1);

    expect(client.headers.Origin).toBe(
      "https://comprasonline.superlagoa.com.br",
    );
    expect(client.headers.Referer).toBe(
      "https://comprasonline.superlagoa.com.br/",
    );
    expect(client.getCalls[0]?.[0]).toContain("/markets/181/items/search");
  });

  it("usa MERCADAPP_ORIGIN como override explícito", async () => {
    const superlagoa = TIER_B.find((chain) => chain.slug === "superlagoa")!;
    const client = makeClient();
    const adapter = new MercadappAdapter(
      superlagoa,
      makeConfig({ MERCADAPP_ORIGIN: "https://mercadinhossaoluiz.com.br/" }),
      client,
    );
    await adapter.fetch("arroz", 1);

    expect(client.headers.Origin).toBe("https://mercadinhossaoluiz.com.br");
    expect(client.headers.Referer).toBe("https://mercadinhossaoluiz.com.br/");
  });

  it("usa o origin fallback quando a rede não tem baseUrl válido", () => {
    const chain: ChainConfig = { ...CHAIN, baseUrl: null };
    expect(resolveMercadappOrigin(chain, makeConfig())).toBe(
      "https://mercadinhossaoluiz.com.br",
    );
  });

  it("cold start concorrente das 8 marcas faz um único POST /oauth/token", async () => {
    const chains = TIER_B.filter((chain) => chain.platform === "mercadapp");
    expect(chains).toHaveLength(8);
    const config = makeConfig();
    const clients = chains.map(
      () =>
        new FakeClient(makeClientHandler(), async () => {
          await new Promise((resolve) => setTimeout(resolve, 25));
          return { access_token: "token-compartilhado", expires_in: 3600 };
        }),
    );

    await Promise.all(
      chains.map((chain, index) =>
        new MercadappAdapter(chain, config, clients[index]).fetch("arroz", 1),
      ),
    );

    const tokenPosts = clients.flatMap((client) =>
      client.postCalls.filter(([url]) => url.endsWith("/oauth/token")),
    );
    expect(tokenPosts).toHaveLength(1);
    for (const [index, chain] of chains.entries()) {
      const client = clients[index]!;
      const origin = new URL(chain.baseUrl!).origin;
      expect(client.headers.Authorization).toBe("Bearer token-compartilhado");
      expect(client.headers.Origin).toBe(origin);
      expect(client.headers.Referer).toBe(`${origin}/`);
      expect(client.getCalls).toHaveLength(1);
    }
  });

  it("limpa o single-flight quando o token falha e permite tentar de novo", async () => {
    const config = makeConfig();
    const failingHandler = () => {
      throw new HttpError("acesso bloqueado", 403);
    };
    const failA = new FakeClient(makeClientHandler(), failingHandler);
    const failB = new FakeClient(makeClientHandler(), failingHandler);
    const results = await Promise.allSettled([
      new MercadappAdapter(CHAIN, config, failA).fetch("arroz", 1),
      new MercadappAdapter(CHAIN, config, failB).fetch("arroz", 1),
    ]);
    expect(results.every((result) => result.status === "rejected")).toBe(true);
    const totalFailedPosts = failA.postCalls.length + failB.postCalls.length;
    expect(totalFailedPosts).toBe(1);

    const retryClient = makeClient();
    const products = await new MercadappAdapter(
      CHAIN,
      config,
      retryClient,
    ).fetch("arroz", 1);
    expect(products).toHaveLength(2);
    expect(retryClient.postCalls).toHaveLength(1);
  });

  it("reutiliza o token em cache entre chamadas e adapters", async () => {
    const config = makeConfig();
    const first = makeClient();
    await new MercadappAdapter(CHAIN, config, first).fetch("arroz", 1);

    const second = makeClient();
    const products = await new MercadappAdapter(CHAIN, config, second).fetch(
      "arroz",
      1,
    );
    expect(products).toHaveLength(2);
    expect(second.postCalls).toHaveLength(0);
    expect(second.headers.Authorization).toBe("Bearer token-mercadapp");
    expect(second.headers.Origin).toBe("https://mercadinhossaoluiz.com.br");
  });

  it("isola erro HTTP da busca como AdapterError", async () => {
    const client = new FakeClient(() => {
      throw new HttpError("bloqueio temporário", 429);
    });
    const adapter = new MercadappAdapter(CHAIN, makeConfig(), client);
    await expect(adapter.fetch("arroz", 1)).rejects.toThrow(
      "Mercadapp: bloqueio temporário (HTTP 429)",
    );
  });

  it("isola erro HTTP do token como AdapterError", async () => {
    const client = new FakeClient(
      () => ({ mixes: [], has_next_page: false }),
      () => {
        throw new HttpError("acesso bloqueado", 403);
      },
    );
    const adapter = new MercadappAdapter(CHAIN, makeConfig(), client);
    await expect(adapter.fetch("arroz", 1)).rejects.toThrow(
      "Mercadapp: acesso bloqueado (HTTP 403)",
    );
  });

  it("rejeita resposta sem mixes e token ausente", async () => {
    const badPayload = new FakeClient(() => ({ data: [] }));
    const adapter = new MercadappAdapter(CHAIN, makeConfig(), badPayload);
    await expect(adapter.fetch("arroz", 1)).rejects.toThrow(
      "resposta inesperada",
    );

    clearMercadappTokens();
    const noToken = new FakeClient(
      () => ({ mixes: [], has_next_page: false }),
      () => ({ expires_in: 3600 }),
    );
    const adapterNoToken = new MercadappAdapter(CHAIN, makeConfig(), noToken);
    await expect(adapterNoToken.fetch("arroz", 1)).rejects.toThrow(
      "Mercadapp: token OAuth não retornado",
    );
  });

  it("exige MERCADAPP_CLIENT_ID configurada", async () => {
    const client = makeClient();
    const adapter = new MercadappAdapter(
      CHAIN,
      makeConfig({ MERCADAPP_CLIENT_ID: "" }),
      client,
    );
    await expect(adapter.fetch("arroz", 1)).rejects.toThrow(
      "MERCADAPP_CLIENT_ID não configurada",
    );
    expect(client.postCalls).toHaveLength(0);
    expect(client.getCalls).toHaveLength(0);
  });

  it("exige brandId/marketId no ChainConfig", async () => {
    const broken: ChainConfig = { ...CHAIN, marketId: undefined };
    const client = makeClient();
    const adapter = new MercadappAdapter(broken, makeConfig(), client);
    await expect(adapter.fetch("arroz", 1)).rejects.toThrow("brandId/marketId");
  });

  it("não faz request com termo vazio e fecha o cliente", async () => {
    const client = makeClient();
    const adapter = new MercadappAdapter(CHAIN, makeConfig(), client);
    expect(await adapter.fetch("   ", 1)).toEqual([]);
    expect(client.getCalls).toHaveLength(0);
    expect(client.postCalls).toHaveLength(0);

    adapter.close();
    expect(client.closed).toBe(true);
  });
});
