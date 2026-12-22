import { beforeEach, describe, expect, it } from "vitest";

import {
  clearVipCommerceSessions,
  VipCommerceAdapter,
} from "../../src/adapters/vipcommerce";
import { type ChainConfig, TIER_B } from "../../src/config";
import type { HttpClientLike, QueryParams } from "../../src/http";
import { makeConfig } from "../helpers";

const CHAIN = TIER_B.find((chain) => chain.slug === "pinheiro")!;

beforeEach(() => {
  clearVipCommerceSessions();
});

class FakeClient implements HttpClientLike {
  headers: Record<string, string> = {};
  getCalls: Array<[string, QueryParams | undefined]> = [];
  postCalls: Array<[string, unknown, QueryParams | undefined]> = [];
  closed = false;

  constructor(
    public domain: unknown,
    public login: unknown,
    public search: unknown,
  ) {}

  async getJson(url: string, params?: QueryParams): Promise<unknown> {
    this.getCalls.push([url, params]);
    if (url.includes("organizacoes/filiais/dominio")) return this.domain;
    return this.search;
  }

  async postJson(
    url: string,
    body: unknown,
    params?: QueryParams,
  ): Promise<unknown> {
    this.postCalls.push([url, body, params]);
    return this.login;
  }

  close(): void {
    this.closed = true;
  }
}

function makeClient(): FakeClient {
  return new FakeClient(
    {
      success: true,
      data: {
        id: 78,
        nome: "Pinheiro",
        ativo: true,
        organizacao: {
          id: 180,
          nome: "Pinheiro",
          enderecoServidor: "lojaonline.pinheirosupermercado.com.br",
        },
      },
    },
    { data: "token-fake" },
    {
      data: {
        produtos: [
          {
            descricao: "Leite Integral Longa Vida Porto Alegre 1L",
            preco: 4.58,
            preco_original: 5.29,
            codigo_barras: "7896122305207",
            produto_id: 1255,
            link: "leite-integral-longa-vida-porto-alegre-1l",
            imagem: "99beb9b6-f45b-4f90-a88a-ca1a04e5d555.jpg",
            marca: "Porto Alegre",
            disponivel: true,
          },
          {
            descricao: "Queijo Mussarela Fatiado 450g",
            preco: 12,
            preco_original: 12,
            codigo_barras: "7896122305208",
            produto_id: 1300,
            link: "queijo-mussarela-fatiado-450g",
            imagem: "queijo.jpg",
            marca: "ITAMBÉ",
            disponivel: true,
          },
          {
            descricao: "Produto indisponível 1L",
            preco: 1,
            disponivel: false,
          },
        ],
      },
      paginator: { total_pages: 1 },
    },
  );
}

describe("VipCommerceAdapter", () => {
  it("resolve domínio, faz login e parseia produtos", async () => {
    const client = makeClient();
    const adapter = new VipCommerceAdapter(
      CHAIN,
      makeConfig({ VIPCOMMERCE_LOJA_KEY: "chave-de-teste" }),
      client,
    );
    const products = await adapter.fetch("leite", 1);

    expect(products).toHaveLength(2);
    expect(client.getCalls).toHaveLength(2);
    expect(client.postCalls).toHaveLength(1);
    const loginCall = client.postCalls[0];
    if (!loginCall) throw new Error("login da loja não foi chamado");
    expect((loginCall[1] as { domain: string }).domain).toBe(
      "lojaonline.pinheirosupermercado.com.br",
    );
    expect(client.headers.OrganizationId).toBe("180");
    expect(client.headers.DomainKey).toBe(
      "lojaonline.pinheirosupermercado.com.br",
    );
    expect(client.headers.Authorization?.startsWith("Bearer ")).toBe(true);

    const leite = products.find((product) => product.packageUnit === "l");
    expect(leite?.price).toBe(4.58);
    expect(leite?.unitPrice).toBe(4.58);
    expect(leite?.ean).toBe("7896122305207");
    expect(
      leite?.url.endsWith(
        "/produto/1255/leite-integral-longa-vida-porto-alegre-1l",
      ),
    ).toBe(true);

    const queijo = products.find((product) => product.packageUnit === "kg");
    expect(queijo?.packageSize).toBe(0.45);
    expect(queijo?.price).toBe(12);
    expect(queijo?.unitPrice).toBeCloseTo(26.6667, 3);
    expect(queijo?.brand).toBe("ITAMBÉ");
    expect(queijo?.imageUrl?.endsWith("queijo.jpg")).toBe(true);
  });

  it("exige VIPCOMMERCE_LOJA_KEY", async () => {
    const adapter = new VipCommerceAdapter(
      CHAIN,
      makeConfig({ VIPCOMMERCE_LOJA_KEY: "" }),
      makeClient(),
    );
    await expect(adapter.fetch("leite", 1)).rejects.toThrow(
      "VIPCOMMERCE_LOJA_KEY",
    );
  });

  it("login usa o enderecoServidor quando difere da vitrine", async () => {
    const client = makeClient();
    client.domain = {
      success: true,
      data: {
        id: 78,
        nome: "Loja teste",
        ativo: true,
        organizacao: {
          id: 180,
          nome: "Loja teste",
          enderecoServidor: "servidor-interno.example",
        },
      },
    };
    const adapter = new VipCommerceAdapter(
      CHAIN,
      makeConfig({ VIPCOMMERCE_LOJA_KEY: "chave-de-teste" }),
      client,
    );

    await adapter.fetch("leite", 1);

    const firstGet = client.getCalls[0];
    if (!firstGet) throw new Error("resolução de domínio não foi chamada");
    expect(
      firstGet[0].endsWith("/dominio/lojaonline.pinheirosupermercado.com.br"),
    ).toBe(true);

    const loginCall = client.postCalls[0];
    if (!loginCall) throw new Error("login da loja não foi chamado");
    expect((loginCall[1] as { domain: string }).domain).toBe(
      "servidor-interno.example",
    );
    expect(client.headers.DomainKey).toBe("servidor-interno.example");
  });

  it("não faz request com termo vazio", async () => {
    const client = makeClient();
    const adapter = new VipCommerceAdapter(
      CHAIN,
      makeConfig({ VIPCOMMERCE_LOJA_KEY: "chave-de-teste" }),
      client,
    );
    expect(await adapter.fetch("   ", 1)).toEqual([]);
    expect(client.getCalls).toHaveLength(0);
    expect(client.postCalls).toHaveLength(0);
  });

  it("rede sem base URL falha com mensagem clara", async () => {
    const semCatalogo: ChainConfig = {
      name: "Sem catálogo",
      slug: "sem-catalogo",
      baseUrl: null,
      access: "reverse",
      region: "CE",
      platform: "vipcommerce",
      implemented: true,
      tier: "B",
    };
    const adapter = new VipCommerceAdapter(
      semCatalogo,
      makeConfig({ VIPCOMMERCE_LOJA_KEY: "chave-de-teste" }),
      makeClient(),
    );
    await expect(adapter.fetch("leite", 1)).rejects.toThrow("sem catálogo");
  });

  it("close fecha o cliente", () => {
    const client = makeClient();
    const adapter = new VipCommerceAdapter(
      CHAIN,
      makeConfig({ VIPCOMMERCE_LOJA_KEY: "chave-de-teste" }),
      client,
    );
    adapter.close();
    expect(client.closed).toBe(true);
  });
});
