import { describe, expect, it } from "vitest";

import {
  CHAINS_BY_SLUG,
  createConfig,
  getChainInfos,
  searchableChains,
  TIER_A,
  TIER_B,
  TIER_C,
} from "../src/config";
import { makeConfig } from "./helpers";

describe("escopo Ceará", () => {
  it("mantém apenas redes com operação no CE", () => {
    expect(TIER_A.map((chain) => chain.slug)).toEqual(["atacadao"]);
    expect(TIER_B.map((chain) => chain.slug)).toEqual([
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
    expect(TIER_C.map((chain) => chain.slug)).toEqual([
      "assai",
      "carrefour",
      "gpa",
      "samsclub",
      "cometa",
      "frangolandia",
      "centerbox",
    ]);
  });

  it("remove GBarbosa, Treichel (RS), Villefort (MG/GO) e redes de outros estados", () => {
    expect(CHAINS_BY_SLUG.has("gbarbosa")).toBe(false);
    expect(CHAINS_BY_SLUG.has("treichel")).toBe(false);
    expect(CHAINS_BY_SLUG.has("villefort")).toBe(false);
    expect(CHAINS_BY_SLUG.has("mercantil")).toBe(false);
    expect(CHAINS_BY_SLUG.has("hiperideal")).toBe(false);
    expect(CHAINS_BY_SLUG.has("nordestao")).toBe(false);
  });

  it("corrige o São Luiz para a rede cearense no Mercadapp", () => {
    const saoLuiz = CHAINS_BY_SLUG.get("saoluiz");
    expect(saoLuiz).toBeDefined();
    expect(saoLuiz?.name).toBe("São Luiz");
    expect(saoLuiz?.implemented).toBe(true);
    expect(saoLuiz?.platform).toBe("mercadapp");
    expect(saoLuiz?.baseUrl).toBe("https://mercadinhossaoluiz.com.br");
    expect(saoLuiz?.brandId).toBe(221);
    expect(saoLuiz?.marketId).toBe(386);
    expect(saoLuiz?.city).toBe("Fortaleza");
    expect(saoLuiz?.marketName).toBe("Miguel Dias");
    expect(saoLuiz?.access).toBe("reverse");
    expect(saoLuiz?.storeId).toBeUndefined();
  });

  it("configura todas as redes Mercadapp com brand e loja de referência", () => {
    const expected: Record<string, [number, number, string]> = {
      saoluiz: [221, 386, "Fortaleza"],
      superlagoa: [25, 181, "Fortaleza"],
      carnauba: [27, 65, "Fortaleza"],
      araripe: [35, 138, "Fortaleza"],
      moranguinho: [39, 45, "Horizonte"],
      minibox: [69, 53, "Aracati"],
      fortali: [8, 71, "Fortaleza"],
      cumbuco: [245, 391, "Caucaia"],
    };

    for (const [slug, [brandId, marketId, city]] of Object.entries(expected)) {
      const chain = CHAINS_BY_SLUG.get(slug);
      expect(chain, slug).toBeDefined();
      expect(chain?.platform, slug).toBe("mercadapp");
      expect(chain?.implemented, slug).toBe(true);
      expect(chain?.brandId, slug).toBe(brandId);
      expect(chain?.marketId, slug).toBe(marketId);
      expect(chain?.city, slug).toBe(city);
      expect(chain?.baseUrl, slug).toMatch(/^https:\/\//);
    }
  });

  it("inclui R Center no Instabuy com a loja de referência Messejana", () => {
    const rcenter = CHAINS_BY_SLUG.get("rcenter");
    expect(rcenter).toBeDefined();
    expect(rcenter?.name).toBe("R Center Supermercados");
    expect(rcenter?.platform).toBe("instabuy");
    expect(rcenter?.implemented).toBe(true);
    expect(rcenter?.storeId).toBe("6997527b384557fd9a27d83a");
    expect(rcenter?.baseUrl).toBe(
      "https://messejana.rcentersupermercado.com.br",
    );
    expect(rcenter?.city).toBe("Fortaleza");
    expect(rcenter?.marketName).toBe("Messejana");
  });

  it("habilita a Diniz no VipCommerce", () => {
    const diniz = CHAINS_BY_SLUG.get("diniz");
    expect(diniz).toBeDefined();
    expect(diniz?.implemented).toBe(true);
    expect(diniz?.platform).toBe("vipcommerce");
    expect(diniz?.baseUrl).toBe("https://www.dinizsupermercados.com.br");
  });

  it("sem chaves, mantém Atacadão, R Center e Mateus disponíveis", () => {
    const chains = searchableChains(
      makeConfig({ VIPCOMMERCE_LOJA_KEY: "", MERCADAPP_CLIENT_ID: "" }),
    );
    expect(chains.map((chain) => chain.slug)).toEqual([
      "atacadao",
      "rcenter",
      "mateus",
    ]);
  });

  it("com chave Mercadapp e sem VipCommerce, disponibiliza 11 redes", () => {
    const chains = searchableChains(
      makeConfig({
        VIPCOMMERCE_LOJA_KEY: "",
        MERCADAPP_CLIENT_ID: "client-de-teste",
      }),
    );
    expect(chains.map((chain) => chain.slug)).toEqual([
      "atacadao",
      "saoluiz",
      "superlagoa",
      "carnauba",
      "araripe",
      "moranguinho",
      "minibox",
      "fortali",
      "cumbuco",
      "rcenter",
      "mateus",
    ]);
  });

  it("com as duas chaves, disponibiliza as 13 redes implementadas", () => {
    const chains = searchableChains(
      makeConfig({
        VIPCOMMERCE_LOJA_KEY: "chave-de-teste",
        MERCADAPP_CLIENT_ID: "client-de-teste",
      }),
    );
    expect(chains.map((chain) => chain.slug)).toEqual([
      "atacadao",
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
  });

  it("com Tier B desligado, sobra apenas o Atacadão", () => {
    const chains = searchableChains(
      makeConfig({
        ENABLE_REVERSE_API: "false",
        VIPCOMMERCE_LOJA_KEY: "chave-de-teste",
      }),
    );
    expect(chains.map((chain) => chain.slug)).toEqual(["atacadao"]);
  });

  it("explica por que cada rede Tier C fica fora do pool", () => {
    const infos = getChainInfos(makeConfig());
    for (const chain of TIER_C) {
      const info = infos.find((entry) => entry.slug === chain.slug);
      expect(info, chain.slug).toBeDefined();
      expect(info?.available, chain.slug).toBe(false);
      expect(info?.implemented, chain.slug).toBe(false);
      expect(info?.access, chain.slug).toBe("unsupported");
      expect(info?.reason, chain.slug).toBeTruthy();
      expect(info?.reason?.length, chain.slug).toBeGreaterThan(10);
    }

    expect(infos.find((chain) => chain.slug === "assai")?.reason).toContain(
      "catálogo",
    );
    expect(infos.find((chain) => chain.slug === "cometa")?.reason).toContain(
      "Flutter",
    );
    expect(infos.find((chain) => chain.slug === "centerbox")?.reason).toContain(
      "Instabuy",
    );
  });

  it("marca redes Mercadapp e VipCommerce como dependentes de chave", () => {
    const infos = getChainInfos(
      makeConfig({ MERCADAPP_CLIENT_ID: "", VIPCOMMERCE_LOJA_KEY: "" }),
    );
    const saoLuiz = infos.find((chain) => chain.slug === "saoluiz");
    expect(saoLuiz?.available).toBe(false);
    expect(saoLuiz?.requiresKey).toBe(true);
    expect(saoLuiz?.reason).toContain("MERCADAPP_CLIENT_ID");

    const rcenter = infos.find((chain) => chain.slug === "rcenter");
    expect(rcenter?.available).toBe(true);
    expect(rcenter?.requiresKey).toBe(false);

    const pinheiro = infos.find((chain) => chain.slug === "pinheiro");
    expect(pinheiro?.requiresKey).toBe(true);
    expect(pinheiro?.reason).toContain("VIPCOMMERCE_LOJA_KEY");
  });

  it("configura o pipeline de captura e o fallback da busca", () => {
    const config = createConfig({});
    expect(config.searchLiveFallback).toBe(false);
    expect(config.captureBatchSize).toBe(1);
    expect(config.captureRetentionDays).toBe(45);
    expect(config.captureMaxAttempts).toBe(2);
    expect(config.captureMaxSubrequests).toBe(42);
    expect(config.captureMaxProductsPerTerm).toBe(6);
    expect(config.captureStaleMinutes).toBe(30);
    expect(
      createConfig({
        SEARCH_LIVE_FALLBACK: "true",
        CAPTURE_BATCH_SIZE: "99",
        CAPTURE_RETENTION_DAYS: "9999",
        CAPTURE_MAX_SUBREQUESTS: "9999",
        CAPTURE_MAX_PRODUCTS_PER_TERM: "99",
        CAPTURE_STALE_MINUTES: "1",
      }),
    ).toMatchObject({
      searchLiveFallback: true,
      captureBatchSize: 2,
      captureRetentionDays: 365,
      captureMaxSubrequests: 1000,
      captureMaxProductsPerTerm: 20,
      captureStaleMinutes: 5,
    });
  });

  it("usa Fortaleza/CE como praça padrão do Mateus", () => {
    const config = createConfig({});
    expect(config.mateusCityCode).toBe("2304400");
    expect(config.mateusLatitude).toBeCloseTo(-3.7319);
    expect(config.mateusLongitude).toBeCloseTo(-38.5267);
  });

  it("deixa o origin Mercadapp vazio por padrão e aceita override por ambiente", () => {
    expect(createConfig({}).mercadappOrigin).toBe("");
    expect(
      createConfig({
        MERCADAPP_CLIENT_ID: "client-publico",
        MERCADAPP_ORIGIN: "https://mercadinhossaoluiz.com.br/",
      }),
    ).toMatchObject({
      mercadappClientId: "client-publico",
      mercadappOrigin: "https://mercadinhossaoluiz.com.br",
    });
  });

  it("usa deadline próprio da cesta maior que o global e limitado por ambiente", () => {
    expect(createConfig({}).basketTimeout).toBe(25);
    expect(createConfig({}).globalTimeout).toBe(20);
    expect(createConfig({ BASKET_TIMEOUT: "999" }).basketTimeout).toBe(60);
    expect(createConfig({ BASKET_TIMEOUT: "1" }).basketTimeout).toBe(5);
  });

  it("usa o User-Agent do Radar de Preço CE", () => {
    expect(createConfig({}).userAgent).toContain("RadarPrecoCE/2.0");
  });

  it("limita variáveis numéricas a faixas seguras", () => {
    const config = createConfig({
      HTTP_TIMEOUT: "999",
      MAX_PAGES: "999",
      CACHE_TTL: "-10",
      MATEUS_LATITUDE: "200",
      MATEUS_LONGITUDE: "-500",
    });

    expect(config.httpTimeout).toBe(60);
    expect(config.maxPages).toBe(5);
    expect(config.cacheTtl).toBe(0);
    expect(config.mateusLatitude).toBe(90);
    expect(config.mateusLongitude).toBe(-180);
  });

  it("liga o rate limit por padrão e permite desligar", () => {
    expect(createConfig({}).rateLimitEnabled).toBe(true);
    expect(createConfig({ RATE_LIMIT_ENABLED: "false" }).rateLimitEnabled).toBe(
      false,
    );
  });
});
