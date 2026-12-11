import { describe, expect, it } from "vitest";

import { VtexAdapter } from "../../src/adapters/vtex";
import { TIER_A } from "../../src/config";
import {
  type HttpClientLike,
  HttpError,
  type QueryParams,
} from "../../src/http";
import { makeConfig } from "../helpers";

class FakeClient implements HttpClientLike {
  headers: Record<string, string> = {};
  calls: Array<[string, QueryParams | undefined]> = [];
  closed = false;

  constructor(private readonly handler: (url: string) => unknown) {}

  async getJson(url: string, params?: QueryParams): Promise<unknown> {
    this.calls.push([url, params]);
    return this.handler(url);
  }

  async postJson(): Promise<unknown> {
    return null;
  }

  close(): void {
    this.closed = true;
  }
}

function makePayload() {
  return [
    {
      productName: "Leite Integral 1L",
      brand: "Marca",
      linkText: "leite-integral-1l",
      items: [
        {
          name: "Leite Integral 1L",
          ean: "7898939247015",
          images: [{ imageUrl: "https://cdn.test/leite.jpg" }],
          sellers: [
            {
              commertialOffer: {
                Price: 5,
                ListPrice: 9,
                AvailableQuantity: 0,
              },
            },
            {
              commertialOffer: {
                Price: 7.5,
                ListPrice: 9,
                AvailableQuantity: 3,
              },
            },
          ],
        },
      ],
    },
    {
      productName: "Café Esgotado",
      items: [
        {
          ean: "7891111111111",
          sellers: [{ commertialOffer: { Price: 10, AvailableQuantity: 0 } }],
        },
      ],
    },
    {
      productName: "Detergente Neutro",
      items: [
        {
          ean: "0000000000000",
          sellers: [{ commertialOffer: { Price: 2.5, AvailableQuantity: 10 } }],
        },
      ],
    },
    {
      productName: "Arroz Branco Tipo 1 5kg",
      brand: "Marca",
      linkText: "arroz-branco-tipo-1-5kg-5721",
      items: [
        {
          ean: "7892222222222",
          sellers: [{ commertialOffer: { Price: 24.9, AvailableQuantity: 4 } }],
        },
      ],
    },
  ];
}

function adapter(handler: (url: string) => unknown) {
  const client = new FakeClient(handler);
  return {
    client,
    instance: new VtexAdapter(TIER_A[0]!, makeConfig(), client),
  };
}

describe("VtexAdapter", () => {
  it("parseia produtos disponíveis e monta a URL", async () => {
    const { instance, client } = adapter(() => makePayload());
    const products = await instance.fetch("leite integral", 1);

    expect(products).toHaveLength(3);
    expect(client.calls).toHaveLength(1);
    const [url, params] = client.calls[0]!;
    expect(url.endsWith("/api/catalog_system/pub/products/search")).toBe(true);
    expect(params).toEqual({ ft: "leite integral", _from: 0, _to: 49 });
  });

  it("escolhe o seller mais barato com estoque", async () => {
    const { instance } = adapter(() => makePayload());
    const products = await instance.fetch("leite", 1);
    const leite = products.find((product) => product.ean === "7898939247015");

    expect(leite?.price).toBe(7.5);
    expect(leite?.listPrice).toBe(9);
    expect(leite?.unitPrice).toBe(7.5);
    expect(leite?.packageUnit).toBe("l");
    expect(leite?.imageUrl?.endsWith("leite.jpg")).toBe(true);
  });

  it("EAN vazio ou zerado vira null", async () => {
    const { instance } = adapter(() => makePayload());
    const products = await instance.fetch("detergente", 1);
    const detergente = products.find((product) =>
      product.name.startsWith("Detergente"),
    );
    expect(detergente?.ean).toBeNull();
  });

  it("usa linkText quando link não vem no payload", async () => {
    const { instance } = adapter(() => makePayload());
    const products = await instance.fetch("arroz", 1);
    const arroz = products.find((product) => product.name.startsWith("Arroz"));
    expect(arroz?.url).toBe(
      `${TIER_A[0]!.baseUrl}/arroz-branco-tipo-1-5kg-5721/p`,
    );
  });

  it("descarta link perigoso vindo do catálogo", async () => {
    const { instance } = adapter(() => [
      {
        productName: "Produto Malicioso",
        link: "javascript:alert(1)",
        items: [
          {
            name: "Produto Malicioso 1L",
            sellers: [{ commertialOffer: { Price: 5, AvailableQuantity: 1 } }],
          },
        ],
      },
    ]);

    const products = await instance.fetch("produto", 1);
    expect(products[0]?.url).toBe(TIER_A[0]!.baseUrl);
  });

  it("ignora produto sem seller disponível", async () => {
    const { instance } = adapter(() => makePayload());
    const products = await instance.fetch("cafe", 1);
    expect(products.some((product) => product.name.startsWith("Café"))).toBe(
      false,
    );
  });

  it("não faz request com termo vazio", async () => {
    const { instance, client } = adapter(() => makePayload());
    expect(await instance.fetch("   ", 1)).toEqual([]);
    expect(client.calls).toHaveLength(0);
  });

  it("propaga HttpError", async () => {
    const { instance } = adapter(() => {
      throw new HttpError("bloqueio temporário");
    });
    await expect(instance.fetch("leite", 1)).rejects.toThrow(
      "bloqueio temporário",
    );
  });

  it("payload inválido vira AdapterError", async () => {
    const { instance } = adapter(() => ({ not: "a list" }));
    await expect(instance.fetch("leite", 1)).rejects.toThrow(
      "resposta inesperada",
    );
  });

  it("close fecha o cliente", () => {
    const { instance, client } = adapter(() => makePayload());
    instance.close();
    expect(client.closed).toBe(true);
  });
});
