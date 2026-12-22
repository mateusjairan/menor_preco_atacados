import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SearchResponse } from "../shared/types";
import { clearCache } from "../src/cache";
import { resetMemoryRateLimiter } from "../src/rate-limit";
import { clearSingleFlight } from "../src/single-flight";

const { app } = await import("../src/app");

const env = {
  ENABLE_REVERSE_API: "false",
  RATE_LIMIT_ENABLED: "false",
  ASSETS: {
    fetch: async () =>
      new Response("<html>spa</html>", {
        status: 200,
        headers: { "Content-Type": "text/html" },
      }),
  },
} as never;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function vtexPayload(name: string, price: number) {
  return [
    {
      productName: name,
      brand: "Marca",
      linkText: name.toLowerCase().replace(/\s+/g, "-"),
      items: [
        {
          name,
          ean: "7891234567890",
          images: [],
          sellers: [
            {
              commertialOffer: {
                Price: price,
                ListPrice: price,
                AvailableQuantity: 12,
              },
            },
          ],
        },
      ],
    },
  ];
}

beforeEach(() => {
  clearCache();
  clearSingleFlight();
  resetMemoryRateLimiter();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("/api/search ao vivo", () => {
  it("consulta o catálogo via fetch para qualquer termo e devolve produtos", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      const ft = url.searchParams.get("ft") ?? "";
      if (ft === "detergente") {
        return jsonResponse(vtexPayload("Detergente Neutro 500ml", 2.49));
      }
      if (ft === "coca cola 2l") {
        return jsonResponse(vtexPayload("Coca-Cola 2L", 9.99));
      }
      return jsonResponse([]);
    });
    vi.stubGlobal("fetch", fetchMock);

    const detergente = await app.request(
      "/api/search?q=detergente&chains=atacadao&reverse=0",
      {},
      env,
    );
    expect(detergente.status).toBe(200);
    const detergenteBody = (await detergente.json()) as SearchResponse;
    expect(detergenteBody.source).toBe("live");
    expect(detergenteBody.capturedAt).toBeNull();
    expect(detergenteBody.snapshotRunId).toBeNull();
    expect(detergenteBody.products).toHaveLength(1);
    expect(detergenteBody.products[0]?.name).toBe("Detergente Neutro 500ml");
    expect(detergenteBody.rows).toHaveLength(1);

    const coca = await app.request(
      "/api/search?q=coca%20cola%202l&chains=atacadao&reverse=0",
      {},
      env,
    );
    expect(coca.status).toBe(200);
    const cocaBody = (await coca.json()) as SearchResponse;
    expect(cocaBody.source).toBe("live");
    expect(cocaBody.products[0]?.name).toBe("Coca-Cola 2L");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const urls = fetchMock.mock.calls.map(([input]) => String(input));
    expect(urls.some((url) => url.includes("ft=detergente"))).toBe(true);
    expect(urls.some((url) => url.includes("ft=coca%20cola%202l"))).toBe(true);
  });

  it("não bloqueia termo fora dos monitorados com erro de captura", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(vtexPayload("Produto Raro 1L", 12.5)),
    );
    vi.stubGlobal("fetch", fetchMock);

    const response = await app.request(
      "/api/search?q=produto%20raro%20xyz&chains=atacadao&reverse=0",
      {},
      env,
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as SearchResponse & {
      error?: string;
      message?: string;
    };
    expect(body.source).toBe("live");
    expect(body.error).toBeUndefined();
    expect(body.message).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain("captura diária");
    expect(JSON.stringify(body)).not.toContain("Termos monitorados");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("reaproveita o cache de busca sem novo fetch", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(vtexPayload("Detergente Neutro 500ml", 2.49)),
    );
    vi.stubGlobal("fetch", fetchMock);

    const first = await app.request(
      "/api/search?q=detergente&chains=atacadao&reverse=0",
      {},
      env,
    );
    expect(first.status).toBe(200);
    expect(first.headers.get("X-Radar-Cache")).toBe("MISS");

    const second = await app.request(
      "/api/search?q=DETERGENTE&chains=atacadao&reverse=0",
      {},
      env,
    );
    expect(second.status).toBe(200);
    expect(second.headers.get("X-Radar-Cache")).toBe("HIT");
    const body = (await second.json()) as SearchResponse;
    expect(body.term).toBe("DETERGENTE");
    expect(body.cached).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("isola erro por fonte e continua respondendo com as demais", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ error: "forbidden" }, 403)),
    );

    const response = await app.request(
      "/api/search?q=detergente&chains=atacadao&reverse=0",
      {},
      env,
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as SearchResponse;
    expect(body.source).toBe("live");
    expect(body.products).toEqual([]);
    expect(body.results[0]?.error).toBe("acesso bloqueado");
    expect(body.sources[0]?.status).toBe("acesso bloqueado");
    expect(body.summary.errors).toBe(1);
  });

  it("transforma falha de rede em erro por fonte sem 500", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("ECONNREFUSED");
      }),
    );

    const response = await app.request(
      "/api/search?q=detergente&chains=atacadao&reverse=0",
      {},
      env,
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as SearchResponse;
    expect(body.source).toBe("live");
    expect(body.results[0]?.error).toBe("falha de conexão");
    expect(body.summary.errors).toBe(1);
  });
});
