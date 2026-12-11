import { describe, expect, it, vi } from "vitest";

import {
  CloudflareRateLimiter,
  clientKey,
  MemoryRateLimiter,
  RATE_LIMIT_MAX_REQUESTS,
  SEARCH_RATE_LIMIT_COST,
} from "../src/rate-limit";

describe("MemoryRateLimiter", () => {
  it("permite até o limite e bloqueia a próxima chamada", async () => {
    let now = 0;
    const limiter = new MemoryRateLimiter(3, 1_000, () => now);

    await expect(limiter.limit({ key: "a" })).resolves.toEqual({
      success: true,
    });
    await expect(limiter.limit({ key: "a" })).resolves.toEqual({
      success: true,
    });
    await expect(limiter.limit({ key: "a" })).resolves.toEqual({
      success: true,
    });
    await expect(limiter.limit({ key: "a" })).resolves.toEqual({
      success: false,
    });

    now = 1_001;
    await expect(limiter.limit({ key: "a" })).resolves.toEqual({
      success: true,
    });
  });

  it("isola clientes diferentes", async () => {
    const limiter = new MemoryRateLimiter(1, 60_000, () => 0);

    await expect(limiter.limit({ key: "a" })).resolves.toEqual({
      success: true,
    });
    await expect(limiter.limit({ key: "a" })).resolves.toEqual({
      success: false,
    });
    await expect(limiter.limit({ key: "b" })).resolves.toEqual({
      success: true,
    });
  });

  it("respeita delta ponderado", async () => {
    const limiter = new MemoryRateLimiter(10, 60_000, () => 0);

    await expect(
      limiter.limit({ key: "a", delta: SEARCH_RATE_LIMIT_COST }),
    ).resolves.toEqual({ success: true });
    await expect(
      limiter.limit({ key: "a", delta: SEARCH_RATE_LIMIT_COST }),
    ).resolves.toEqual({ success: true });
    await expect(
      limiter.limit({ key: "a", delta: SEARCH_RATE_LIMIT_COST }),
    ).resolves.toEqual({ success: false });
  });

  it("ignora delta não positivo", async () => {
    const limiter = new MemoryRateLimiter(1, 60_000, () => 0);

    await expect(limiter.limit({ key: "a", delta: 0 })).resolves.toEqual({
      success: true,
    });
    await expect(limiter.limit({ key: "a" })).resolves.toEqual({
      success: true,
    });
    await expect(limiter.limit({ key: "a" })).resolves.toEqual({
      success: false,
    });
  });

  it("mantém o padrão documentado", () => {
    expect(RATE_LIMIT_MAX_REQUESTS).toBe(60);
    expect(SEARCH_RATE_LIMIT_COST).toBe(5);
  });
});

describe("CloudflareRateLimiter", () => {
  it("repassa chave e delta ao binding", async () => {
    const limit = vi.fn(async () => ({ success: true }));
    const limiter = new CloudflareRateLimiter({ limit } as never);

    await expect(
      limiter.limit({ key: "203.0.113.10", delta: 2 }),
    ).resolves.toEqual({ success: true });
    expect(limit).toHaveBeenCalledWith({ key: "203.0.113.10", delta: 2 });
  });
});

describe("clientKey", () => {
  it("prioriza o header injetado pela Cloudflare", () => {
    const headers = new Headers({
      "cf-connecting-ip": "203.0.113.10",
      "x-real-ip": "198.51.100.20",
      "x-forwarded-for": "192.0.2.30, 192.0.2.31",
    });
    expect(clientKey(headers)).toBe("203.0.113.10");
  });

  it("usa fallbacks locais", () => {
    expect(clientKey(new Headers({ "x-real-ip": "198.51.100.20" }))).toBe(
      "198.51.100.20",
    );
    expect(
      clientKey(new Headers({ "x-forwarded-for": "192.0.2.30, 192.0.2.31" })),
    ).toBe("192.0.2.30");
    expect(clientKey(new Headers())).toBe("local");
  });
});
