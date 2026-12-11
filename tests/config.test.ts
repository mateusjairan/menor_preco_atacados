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
    expect(TIER_A.map((chain) => chain.slug)).toEqual(["atacadao", "treichel"]);
    expect(TIER_B.map((chain) => chain.slug)).toEqual([
      "saoluiz",
      "pinheiro",
      "diniz",
      "mateus",
      "villefort",
    ]);
    expect(TIER_C.map((chain) => chain.slug)).toEqual(["assai"]);
  });

  it("removeu GBarbosa, Cometa, Mercantil, Hiperideal e Nordestão", () => {
    expect(CHAINS_BY_SLUG.has("gbarbosa")).toBe(false);
    expect(CHAINS_BY_SLUG.has("cometa")).toBe(false);
    expect(CHAINS_BY_SLUG.has("mercantil")).toBe(false);
    expect(CHAINS_BY_SLUG.has("hiperideal")).toBe(false);
    expect(CHAINS_BY_SLUG.has("nordestao")).toBe(false);
  });

  it("substituiu GBarbosa pelo São Luiz via Instabuy", () => {
    const saoLuiz = CHAINS_BY_SLUG.get("saoluiz");
    expect(saoLuiz).toBeDefined();
    expect(saoLuiz?.implemented).toBe(true);
    expect(saoLuiz?.platform).toBe("instabuy");
    expect(saoLuiz?.baseUrl).toBe(
      "https://supermercadosaoluiz.instabuy.com.br",
    );
    expect(saoLuiz?.subdomain).toBe("supermercadosaoluiz");
    expect(saoLuiz?.storeId).toBe("62e14cdf304c2fd7d2f8e005");
  });

  it("habilita a Diniz no VipCommerce", () => {
    const diniz = CHAINS_BY_SLUG.get("diniz");
    expect(diniz).toBeDefined();
    expect(diniz?.implemented).toBe(true);
    expect(diniz?.platform).toBe("vipcommerce");
    expect(diniz?.baseUrl).toBe("https://www.dinizsupermercados.com.br");
  });

  it("sem chave, mantém 4 redes disponíveis", () => {
    const chains = searchableChains(makeConfig({ VIPCOMMERCE_LOJA_KEY: "" }));
    expect(chains.map((chain) => chain.slug)).toEqual([
      "atacadao",
      "treichel",
      "saoluiz",
      "mateus",
    ]);
  });

  it("com chave, disponibiliza as 7 redes implementadas", () => {
    const chains = searchableChains(
      makeConfig({ VIPCOMMERCE_LOJA_KEY: "chave-de-teste" }),
    );
    expect(chains.map((chain) => chain.slug)).toEqual([
      "atacadao",
      "treichel",
      "saoluiz",
      "pinheiro",
      "diniz",
      "mateus",
      "villefort",
    ]);
  });

  it("com Tier B desligado, sobram apenas as 2 redes de atacado", () => {
    const chains = searchableChains(
      makeConfig({
        ENABLE_REVERSE_API: "false",
        VIPCOMMERCE_LOJA_KEY: "chave-de-teste",
      }),
    );
    expect(chains.map((chain) => chain.slug)).toEqual(["atacadao", "treichel"]);
  });

  it("explica por que o Assaí fica fora", () => {
    const assai = getChainInfos(makeConfig()).find(
      (chain) => chain.slug === "assai",
    );
    expect(assai?.available).toBe(false);
    expect(assai?.reason).toContain("catálogo");
  });

  it("usa Fortaleza/CE como praça padrão do Mateus", () => {
    const config = createConfig({});
    expect(config.mateusCityCode).toBe("2304400");
    expect(config.mateusLatitude).toBeCloseTo(-3.7319);
    expect(config.mateusLongitude).toBeCloseTo(-38.5267);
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
