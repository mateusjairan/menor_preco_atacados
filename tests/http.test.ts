import { describe, expect, it, vi } from "vitest";

import { SubrequestCounter } from "../src/budget";
import { HttpClient } from "../src/http";
import { makeConfig } from "./helpers";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("HttpClient", () => {
  it("codifica espaços como %20, não +", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ ok: true }),
    ) as unknown as typeof fetch;
    const client = new HttpClient("gbarbosa", makeConfig(), {
      fetchImpl,
      minInterval: 0,
    });

    await client.getJson("https://example.test/search", {
      ft: "leite integral",
      _from: 0,
      _to: 49,
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url] = fetchImpl.mock.calls[0]!;
    expect(url).toBe(
      "https://example.test/search?ft=leite%20integral&_from=0&_to=49",
    );
  });

  it("chama fetch com this = globalThis (exigência do Workers)", async () => {
    let capturedThis: unknown;
    const fetchImpl = function (this: unknown) {
      capturedThis = this;
      return Promise.resolve(jsonResponse({ ok: true }));
    } as unknown as typeof fetch;
    const client = new HttpClient("gbarbosa", makeConfig(), {
      fetchImpl,
      minInterval: 0,
    });

    await client.getJson("https://example.test/");
    expect(capturedThis).toBe(globalThis);
  });

  it("inclui User-Agent e Accept-Language", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ ok: true }),
    ) as unknown as typeof fetch;
    const client = new HttpClient("gbarbosa", makeConfig(), {
      fetchImpl,
      minInterval: 0,
    });

    await client.getJson("https://example.test/");

    const [, init] = fetchImpl.mock.calls[0]!;
    const headers = init?.headers as Record<string, string>;
    expect(headers["User-Agent"]).toContain("RadarPrecoCE/2.0");
    expect(headers["Accept-Language"]).toBe("pt-BR");
  });

  it("faz retry em 5xx e devolve o JSON", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ error: "boom" }, 503))
      .mockResolvedValueOnce(
        jsonResponse({ ok: true }),
      ) as unknown as typeof fetch;
    const client = new HttpClient("gbarbosa", makeConfig(), {
      fetchImpl,
      minInterval: 0,
      backoff: [0],
    });

    await expect(client.getJson("https://example.test/")).resolves.toEqual({
      ok: true,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("429 vira bloqueio temporário", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ error: "rate" }, 429),
    ) as unknown as typeof fetch;
    const client = new HttpClient("gbarbosa", makeConfig(), {
      fetchImpl,
      minInterval: 0,
      maxRetries: 1,
      backoff: [0],
    });

    await expect(client.getJson("https://example.test/")).rejects.toThrow(
      "bloqueio temporário",
    );
  });

  it("403 vira acesso bloqueado", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ error: "forbidden" }, 403),
    ) as unknown as typeof fetch;
    const client = new HttpClient("cometa", makeConfig(), {
      fetchImpl,
      minInterval: 0,
    });

    await expect(client.getJson("https://example.test/")).rejects.toThrow(
      "acesso bloqueado",
    );
  });

  it("4xx vira resposta inesperada", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ error: "bad" }, 400),
    ) as unknown as typeof fetch;
    const client = new HttpClient("gbarbosa", makeConfig(), {
      fetchImpl,
      minInterval: 0,
    });

    await expect(client.getJson("https://example.test/")).rejects.toThrow(
      "resposta inesperada",
    );
  });

  it("timeout vira tempo esgotado", async () => {
    const fetchImpl = vi.fn(async () => {
      const error = new Error("timeout");
      error.name = "TimeoutError";
      throw error;
    }) as unknown as typeof fetch;
    const client = new HttpClient("gbarbosa", makeConfig(), {
      fetchImpl,
      minInterval: 0,
    });

    await expect(client.getJson("https://example.test/")).rejects.toThrow(
      "tempo esgotado",
    );
  });

  it("JSON inválido vira resposta inesperada", async () => {
    const fetchImpl = vi.fn(
      async () => new Response("not json", { status: 200 }),
    ) as unknown as typeof fetch;
    const client = new HttpClient("gbarbosa", makeConfig(), {
      fetchImpl,
      minInterval: 0,
    });

    await expect(client.getJson("https://example.test/")).rejects.toThrow(
      "resposta inesperada",
    );
  });

  it("respeita o rate limit upstream compartilhado", async () => {
    const limit = vi.fn(async () => ({ success: false }));
    const client = new HttpClient(
      "atacadao",
      makeConfig({
        UPSTREAM_RATE_LIMITER: { limit },
      }),
      { fetchImpl: vi.fn() as unknown as typeof fetch, minInterval: 0 },
    );

    await expect(client.getJson("https://example.test/")).rejects.toThrow(
      "limite de requisições atingido",
    );
    expect(limit).toHaveBeenCalledWith({ key: "atacadao" });
  });

  it("close cancela request em andamento", async () => {
    let aborted = false;
    const fetchImpl = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            aborted = true;
            const error = new Error("aborted");
            error.name = "AbortError";
            reject(error);
          });
        }),
    ) as unknown as typeof fetch;
    const client = new HttpClient("atacadao", makeConfig(), {
      fetchImpl,
      minInterval: 0,
    });

    const pending = client.getJson("https://example.test/");
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(1));
    client.close();

    await expect(pending).rejects.toThrow("cancelado");
    expect(aborted).toBe(true);
  });

  it("conta cada tentativa HTTP, inclusive retry interno, no orçamento", async () => {
    const budget = new SubrequestCounter(1);
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ error: "boom" }, 503))
      .mockResolvedValueOnce(
        jsonResponse({ ok: true }),
      ) as unknown as typeof fetch;
    const client = new HttpClient(
      "gbarbosa",
      makeConfig({ subrequestBudget: budget }),
      { fetchImpl, minInterval: 0, backoff: [0] },
    );

    await expect(client.getJson("https://example.test/")).rejects.toThrow(
      "orçamento de subrequests esgotado",
    );
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(budget.used).toBe(1);
  });

  it("nega a requisição quando o orçamento já acabou", async () => {
    const budget = new SubrequestCounter(2);
    expect(budget.consume(2)).toBe(true);
    const fetchImpl = vi.fn() as unknown as typeof fetch;
    const client = new HttpClient(
      "gbarbosa",
      makeConfig({ subrequestBudget: budget }),
      { fetchImpl, minInterval: 0 },
    );

    await expect(client.getJson("https://example.test/")).rejects.toThrow(
      "orçamento de subrequests esgotado",
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("POST envia JSON e Content-Type", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ ok: true }),
    ) as unknown as typeof fetch;
    const client = new HttpClient("mateus", makeConfig(), {
      fetchImpl,
      minInterval: 0,
    });

    await client.postJson("https://example.test/search", { hello: "world" });

    const [, init] = fetchImpl.mock.calls[0]!;
    const headers = init?.headers as Record<string, string> | undefined;
    expect(init?.method).toBe("POST");
    expect(init?.body).toBe(JSON.stringify({ hello: "world" }));
    expect(headers?.["Content-Type"]).toBe("application/json");
  });
});
