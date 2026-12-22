/**
 * Configuração central: redes, flags e limites do Radar de Preço CE.
 *
 * Escopo: redes com operação no Ceará. Redes nacionais entram quando têm loja
 * no estado (Atacadão); redes de outros estados sem operação cearense ficam
 * fora do pool (ex.: Atacadão Treichel/RS e Villefort/MG-GO).
 */

import type { Access, ChainInfo, Platform, Tier } from "../shared/types";
import type { SubrequestBudget } from "./budget";

export interface ChainConfig {
  name: string;
  slug: string;
  baseUrl: string | null;
  access: Access;
  region: string;
  platform: Platform;
  implemented: boolean;
  tier: Tier;
  /** Cidade da loja de referência (usada no filtro da cesta). */
  city?: string;
  /** Nome público da loja de referência (ex.: "Miguel Dias"). */
  marketName?: string;
  /** Tenant público do Instabuy, quando a plataforma for `instabuy`. */
  subdomain?: string;
  customDomain?: string;
  /** ID público da loja no Instabuy; evita a resolução por domínio. */
  storeId?: string;
  /** Brand ID público no Mercadapp/Merconnect. */
  brandId?: number;
  /** ID público da loja de referência no Mercadapp/Merconnect. */
  marketId?: number;
  /** Motivo exibido na UI quando a rede fica fora do pool (Tier C). */
  reason?: string;
}

export interface Bindings {
  ASSETS: Fetcher;
  DB?: D1Database;
  RATE_LIMITER?: RateLimit;
  UPSTREAM_RATE_LIMITER?: RateLimit;
  ENABLE_REVERSE_API?: string;
  RATE_LIMIT_ENABLED?: string;
  HTTP_TIMEOUT?: string;
  BASKET_TIMEOUT?: string;
  MAX_PAGES?: string;
  CACHE_TTL?: string;
  CONTACT_EMAIL?: string;
  MATEUS_CITY_CODE?: string;
  MATEUS_LATITUDE?: string;
  MATEUS_LONGITUDE?: string;
  MATEUS_MARKET_ID?: string;
  VIPCOMMERCE_LOJA_KEY?: string;
  MERCADAPP_CLIENT_ID?: string;
  MERCADAPP_ORIGIN?: string;
  SEARCH_LIVE_FALLBACK?: string;
  CAPTURE_BATCH_SIZE?: string;
  CAPTURE_RETENTION_DAYS?: string;
  CAPTURE_MAX_ATTEMPTS?: string;
  CAPTURE_MAX_SUBREQUESTS?: string;
  CAPTURE_MAX_PRODUCTS_PER_TERM?: string;
  CAPTURE_STALE_MINUTES?: string;
}

export type Env = Bindings & Record<string, unknown>;

export interface AppConfig {
  enableReverseApi: boolean;
  rateLimitEnabled: boolean;
  httpTimeout: number;
  basketTimeout: number;
  maxPages: number;
  cacheTtl: number;
  contactEmail: string;
  userAgent: string;
  mateusCityCode: string;
  mateusLatitude: number;
  mateusLongitude: number;
  mateusMarketId: string;
  vipCommerceLojaKey: string;
  mercadappClientId: string;
  mercadappOrigin: string;
  searchLiveFallback: boolean;
  captureBatchSize: number;
  captureRetentionDays: number;
  captureMaxAttempts: number;
  /** Orçamento TOTAL por tick (HTTP + retries/auth + chamadas D1). */
  captureMaxSubrequests: number;
  captureMaxProductsPerTerm: number;
  captureStaleMinutes: number;
  /** Injetado apenas durante a captura para contabilizar HTTP real. */
  subrequestBudget?: SubrequestBudget;
  pageSize: number;
  rateLimitPerSecond: number;
  globalTimeout: number;
  upstreamRateLimiter?: RateLimit;
}

// --- Tier A: API pública VTEX ------------------------------------------------
export const TIER_A: ChainConfig[] = [
  {
    name: "Atacadão",
    slug: "atacadao",
    baseUrl: "https://www.atacadao.com.br",
    access: "public",
    region: "CE (rede nacional)",
    platform: "vtex",
    implemented: true,
    tier: "A",
  },
];

// --- Tier B: API reversa/experimental ---------------------------------------
export const TIER_B: ChainConfig[] = [
  // Mercadapp/Merconnect — Grupo São Luiz e regionais cearenses.
  {
    name: "São Luiz",
    slug: "saoluiz",
    baseUrl: "https://mercadinhossaoluiz.com.br",
    access: "reverse",
    region: "Fortaleza/CE",
    city: "Fortaleza",
    marketName: "Miguel Dias",
    platform: "mercadapp",
    implemented: true,
    tier: "B",
    brandId: 221,
    marketId: 386,
  },
  {
    name: "Super Lagoa",
    slug: "superlagoa",
    baseUrl: "https://comprasonline.superlagoa.com.br",
    access: "reverse",
    region: "Fortaleza/CE",
    city: "Fortaleza",
    marketName: "Parangaba",
    platform: "mercadapp",
    implemented: true,
    tier: "B",
    brandId: 25,
    marketId: 181,
  },
  {
    name: "Carnaúba",
    slug: "carnauba",
    baseUrl: "https://carnaubasupermercados.com.br",
    access: "reverse",
    region: "Fortaleza/CE",
    city: "Fortaleza",
    marketName: "Aldeota",
    platform: "mercadapp",
    implemented: true,
    tier: "B",
    brandId: 27,
    marketId: 65,
  },
  {
    name: "Araripe",
    slug: "araripe",
    baseUrl: "https://supermercadoararipe.com.br",
    access: "reverse",
    region: "Fortaleza/CE",
    city: "Fortaleza",
    marketName: "Bom Jardim",
    platform: "mercadapp",
    implemented: true,
    tier: "B",
    brandId: 35,
    marketId: 138,
  },
  {
    name: "Moranguinho",
    slug: "moranguinho",
    baseUrl: "https://loja.supermercadomoranguinho.com.br",
    access: "reverse",
    region: "Horizonte/CE",
    city: "Horizonte",
    marketName: "Horizonte",
    platform: "mercadapp",
    implemented: true,
    tier: "B",
    brandId: 39,
    marketId: 45,
  },
  {
    name: "Super MiniBox",
    slug: "minibox",
    baseUrl: "https://lojaonline.superminibox.com",
    access: "reverse",
    region: "Aracati/CE",
    city: "Aracati",
    marketName: "Aracati Centro",
    platform: "mercadapp",
    implemented: true,
    tier: "B",
    brandId: 69,
    marketId: 53,
  },
  {
    name: "Armazém Fortali",
    slug: "fortali",
    baseUrl: "https://armazemfortali.com.br",
    access: "reverse",
    region: "Fortaleza/CE",
    city: "Fortaleza",
    marketName: "Messejana",
    platform: "mercadapp",
    implemented: true,
    tier: "B",
    brandId: 8,
    marketId: 71,
  },
  {
    name: "Super Cumbuco",
    slug: "cumbuco",
    baseUrl: "https://comprasonline.supercumbuco.com",
    access: "reverse",
    region: "Caucaia/CE",
    city: "Caucaia",
    marketName: "Caucaia",
    platform: "mercadapp",
    implemented: true,
    tier: "B",
    brandId: 245,
    marketId: 391,
  },
  {
    name: "R Center Supermercados",
    slug: "rcenter",
    baseUrl: "https://messejana.rcentersupermercado.com.br",
    access: "reverse",
    region: "Fortaleza/CE",
    city: "Fortaleza",
    marketName: "Messejana",
    platform: "instabuy",
    implemented: true,
    tier: "B",
    subdomain: "messejana",
    customDomain: "messejana.rcentersupermercado.com.br",
    storeId: "6997527b384557fd9a27d83a",
  },
  {
    name: "Pinheiro (Bom Vizinho)",
    slug: "pinheiro",
    baseUrl: "https://www.lojaonline.pinheirosupermercado.com.br",
    access: "reverse",
    region: "CE",
    platform: "vipcommerce",
    implemented: true,
    tier: "B",
  },
  {
    name: "Diniz",
    slug: "diniz",
    baseUrl: "https://www.dinizsupermercados.com.br",
    access: "reverse",
    region: "CE",
    platform: "vipcommerce",
    implemented: true,
    tier: "B",
  },
  {
    name: "Grupo Mateus",
    slug: "mateus",
    baseUrl: "https://www.mateusmais.com.br",
    access: "reverse",
    region: "CE",
    platform: "mateus",
    implemented: true,
    tier: "B",
  },
];

// --- Tier C: sem catálogo público viável (documentado, fora do pool) ---------
export const TIER_C: ChainConfig[] = [
  {
    name: "Assaí",
    slug: "assai",
    baseUrl: "https://www.assai.com.br",
    access: "unsupported",
    region: "CE (rede nacional)",
    platform: "assai",
    implemented: false,
    tier: "C",
    reason:
      "Sem catálogo público de produtos; compra online via app/parceiros.",
  },
  {
    name: "Carrefour",
    slug: "carrefour",
    baseUrl: "https://mercado.carrefour.com.br",
    access: "unsupported",
    region: "CE (rede nacional)",
    platform: "assai",
    implemented: false,
    tier: "C",
    reason: "API de catálogo responde 403/503; sem fonte pública estável.",
  },
  {
    name: "GPA / Pão de Açúcar",
    slug: "gpa",
    baseUrl: "https://www.paodeacucar.com",
    access: "unsupported",
    region: "CE (rede nacional)",
    platform: "assai",
    implemented: false,
    tier: "C",
    reason: "API privada (Next.js) com preço por CEP e catálogo por loja.",
  },
  {
    name: "Sam's Club",
    slug: "samsclub",
    baseUrl: "https://www.samsclub.com.br",
    access: "unsupported",
    region: "CE (rede nacional)",
    platform: "assai",
    implemented: false,
    tier: "C",
    reason: "Catálogo online exige login de sócio/CEP e API privada.",
  },
  {
    name: "Cometa",
    slug: "cometa",
    baseUrl: "https://www.cometa.com.br",
    access: "unsupported",
    region: "CE",
    platform: "assai",
    implemented: false,
    tier: "C",
    reason: "Delivery em Flutter/Firebase com backend custom sem API pública.",
  },
  {
    name: "Frangolândia",
    slug: "frangolandia",
    baseUrl: "https://www.frangolandia.com.br",
    access: "unsupported",
    region: "CE",
    platform: "assai",
    implemented: false,
    tier: "C",
    reason: "Só divulga encartes/ofertas, sem catálogo de preços consultável.",
  },
  {
    name: "Centerbox",
    slug: "centerbox",
    baseUrl: "https://centerbox.app.instabuy.com.br",
    access: "unsupported",
    region: "CE",
    platform: "assai",
    implemented: false,
    tier: "C",
    reason:
      "App Instabuy sem storeId público resolvido e egress local bloqueia instabuy.app.br.",
  },
];

export const CHAINS: ChainConfig[] = [...TIER_A, ...TIER_B, ...TIER_C];
export const CHAINS_BY_SLUG = new Map(
  CHAINS.map((chain) => [chain.slug, chain] as const),
);

const DEFAULTS = {
  enableReverseApi: true,
  rateLimitEnabled: true,
  httpTimeout: 10,
  basketTimeout: 25,
  maxPages: 2,
  cacheTtl: 300,
  contactEmail: "contato@seudominio.com.br",
  mateusCityCode: "2304400",
  mateusLatitude: -3.7319,
  mateusLongitude: -38.5267,
  mateusMarketId: "",
  vipCommerceLojaKey: "",
  mercadappClientId: "",
  // Vazio = deriva o origin do baseUrl de cada rede; MERCADAPP_ORIGIN é override.
  mercadappOrigin: "",
  searchLiveFallback: false,
  captureBatchSize: 1,
  captureRetentionDays: 45,
  captureMaxAttempts: 2,
  // Total conservador para o Worker Free (50 subrequests/invocação):
  // inclui HTTP (retries/auth) + chamadas D1. No Paid pode subir via env.
  captureMaxSubrequests: 42,
  captureMaxProductsPerTerm: 6,
  captureStaleMinutes: 30,
  pageSize: 50,
  rateLimitPerSecond: 2,
  globalTimeout: 20,
} as const;

function envString(
  env: Record<string, unknown>,
  name: string,
): string | undefined {
  const value = env[name];
  return typeof value === "string" ? value.trim() : undefined;
}

export function envBool(
  env: Record<string, unknown>,
  name: string,
  fallback: boolean,
): boolean {
  const raw = envString(env, name);
  if (raw === undefined || raw === "") return fallback;
  return ["1", "true", "yes", "on"].includes(raw.toLowerCase());
}

export function envNumber(
  env: Record<string, unknown>,
  name: string,
  fallback: number,
  minimum = 0.1,
  maximum = Number.POSITIVE_INFINITY,
): number {
  const raw = envString(env, name);
  if (raw === undefined || raw === "") return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(maximum, Math.max(minimum, parsed));
}

export function createConfig(env: Record<string, unknown> = {}): AppConfig {
  const contactEmail = envString(env, "CONTACT_EMAIL") ?? DEFAULTS.contactEmail;
  return {
    enableReverseApi: envBool(
      env,
      "ENABLE_REVERSE_API",
      DEFAULTS.enableReverseApi,
    ),
    rateLimitEnabled: envBool(
      env,
      "RATE_LIMIT_ENABLED",
      DEFAULTS.rateLimitEnabled,
    ),
    httpTimeout: envNumber(env, "HTTP_TIMEOUT", DEFAULTS.httpTimeout, 1, 60),
    basketTimeout: envNumber(
      env,
      "BASKET_TIMEOUT",
      DEFAULTS.basketTimeout,
      5,
      60,
    ),
    maxPages: Math.trunc(envNumber(env, "MAX_PAGES", DEFAULTS.maxPages, 1, 5)),
    cacheTtl: Math.trunc(
      envNumber(env, "CACHE_TTL", DEFAULTS.cacheTtl, 0, 3600),
    ),
    contactEmail,
    userAgent: `RadarPrecoCE/2.0 (+${contactEmail})`,
    mateusCityCode:
      envString(env, "MATEUS_CITY_CODE") ?? DEFAULTS.mateusCityCode,
    mateusLatitude: envNumber(
      env,
      "MATEUS_LATITUDE",
      DEFAULTS.mateusLatitude,
      -90,
      90,
    ),
    mateusLongitude: envNumber(
      env,
      "MATEUS_LONGITUDE",
      DEFAULTS.mateusLongitude,
      -180,
      180,
    ),
    mateusMarketId:
      envString(env, "MATEUS_MARKET_ID") ?? DEFAULTS.mateusMarketId,
    vipCommerceLojaKey:
      envString(env, "VIPCOMMERCE_LOJA_KEY") ?? DEFAULTS.vipCommerceLojaKey,
    mercadappClientId:
      envString(env, "MERCADAPP_CLIENT_ID") ?? DEFAULTS.mercadappClientId,
    mercadappOrigin: (
      envString(env, "MERCADAPP_ORIGIN") ?? DEFAULTS.mercadappOrigin
    ).replace(/\/+$/, ""),
    searchLiveFallback: envBool(
      env,
      "SEARCH_LIVE_FALLBACK",
      DEFAULTS.searchLiveFallback,
    ),
    captureBatchSize: Math.trunc(
      envNumber(env, "CAPTURE_BATCH_SIZE", DEFAULTS.captureBatchSize, 1, 2),
    ),
    captureRetentionDays: Math.trunc(
      envNumber(
        env,
        "CAPTURE_RETENTION_DAYS",
        DEFAULTS.captureRetentionDays,
        1,
        365,
      ),
    ),
    captureMaxAttempts: Math.trunc(
      envNumber(env, "CAPTURE_MAX_ATTEMPTS", DEFAULTS.captureMaxAttempts, 1, 4),
    ),
    captureMaxSubrequests: Math.trunc(
      envNumber(
        env,
        "CAPTURE_MAX_SUBREQUESTS",
        DEFAULTS.captureMaxSubrequests,
        12,
        1000,
      ),
    ),
    captureMaxProductsPerTerm: Math.trunc(
      envNumber(
        env,
        "CAPTURE_MAX_PRODUCTS_PER_TERM",
        DEFAULTS.captureMaxProductsPerTerm,
        1,
        20,
      ),
    ),
    captureStaleMinutes: Math.trunc(
      envNumber(
        env,
        "CAPTURE_STALE_MINUTES",
        DEFAULTS.captureStaleMinutes,
        5,
        720,
      ),
    ),
    pageSize: DEFAULTS.pageSize,
    rateLimitPerSecond: DEFAULTS.rateLimitPerSecond,
    globalTimeout: DEFAULTS.globalTimeout,
    upstreamRateLimiter: env.UPSTREAM_RATE_LIMITER as RateLimit | undefined,
    subrequestBudget:
      typeof env.subrequestBudget === "object" && env.subrequestBudget !== null
        ? (env.subrequestBudget as SubrequestBudget)
        : undefined,
  };
}

export function chainAvailability(
  chain: ChainConfig,
  config: AppConfig,
): { available: boolean; reason: string | null; requiresKey: boolean } {
  const requiresKey =
    chain.platform === "vipcommerce" || chain.platform === "mercadapp";

  if (!chain.implemented || chain.access === "unsupported") {
    const reason = chain.reason ?? "Fonte sem catálogo público homologado.";
    return { available: false, reason, requiresKey };
  }

  if (chain.tier === "B" && !config.enableReverseApi) {
    return {
      available: false,
      reason: "Ative ENABLE_REVERSE_API para usar esta fonte.",
      requiresKey,
    };
  }

  if (chain.platform === "vipcommerce" && !config.vipCommerceLojaKey) {
    return {
      available: false,
      reason: "Configure VIPCOMMERCE_LOJA_KEY para usar esta fonte.",
      requiresKey,
    };
  }

  if (chain.platform === "mercadapp" && !config.mercadappClientId) {
    return {
      available: false,
      reason:
        "Configure MERCADAPP_CLIENT_ID para usar esta fonte (veja docs/api/mercadapp.md).",
      requiresKey,
    };
  }

  return { available: true, reason: null, requiresKey };
}

export function getChainInfos(config: AppConfig): ChainInfo[] {
  return CHAINS.map((chain) => {
    const { available, reason, requiresKey } = chainAvailability(chain, config);
    return {
      name: chain.name,
      slug: chain.slug,
      region: chain.region,
      city: chain.city ?? null,
      marketName: chain.marketName ?? null,
      access: chain.access,
      platform: chain.platform,
      tier: chain.tier,
      implemented: chain.implemented,
      available,
      reason,
      requiresKey,
    };
  });
}

/** Redes que podem entrar no pool de busca (implementadas e habilitadas). */
export function searchableChains(config: AppConfig): ChainConfig[] {
  return CHAINS.filter(
    (chain) => chain.implemented && chainAvailability(chain, config).available,
  );
}
