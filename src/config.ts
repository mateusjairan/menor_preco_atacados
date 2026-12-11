/**
 * Configuração central: redes, flags e limites do Radar de Preço CE.
 *
 * Escopo: redes com operação no Ceará. Redes nacionais entram quando têm loja
 * no estado (Atacadão); redes de outros estados sem operação cearense ficam
 * fora do pool.
 */

import type { Access, ChainInfo, Platform, Tier } from "../shared/types";

export interface ChainConfig {
  name: string;
  slug: string;
  baseUrl: string | null;
  access: Access;
  region: string;
  platform: Platform;
  implemented: boolean;
  tier: Tier;
  /** Tenant público do Instabuy, quando a plataforma for `instabuy`. */
  subdomain?: string;
  customDomain?: string;
  /** ID público da loja no Instabuy; evita a resolução por domínio. */
  storeId?: string;
}

export interface Bindings {
  ASSETS: Fetcher;
  RATE_LIMITER?: RateLimit;
  UPSTREAM_RATE_LIMITER?: RateLimit;
  ENABLE_REVERSE_API?: string;
  RATE_LIMIT_ENABLED?: string;
  HTTP_TIMEOUT?: string;
  MAX_PAGES?: string;
  CACHE_TTL?: string;
  CONTACT_EMAIL?: string;
  MATEUS_CITY_CODE?: string;
  MATEUS_LATITUDE?: string;
  MATEUS_LONGITUDE?: string;
  MATEUS_MARKET_ID?: string;
  VIPCOMMERCE_LOJA_KEY?: string;
}

export type Env = Bindings & Record<string, unknown>;

export interface AppConfig {
  enableReverseApi: boolean;
  rateLimitEnabled: boolean;
  httpTimeout: number;
  maxPages: number;
  cacheTtl: number;
  contactEmail: string;
  userAgent: string;
  mateusCityCode: string;
  mateusLatitude: number;
  mateusLongitude: number;
  mateusMarketId: string;
  vipCommerceLojaKey: string;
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
  {
    name: "Atacadão Treichel",
    slug: "treichel",
    baseUrl: "https://delivery.atacadotreichel.com.br",
    access: "public",
    region: "CE",
    platform: "vtex",
    implemented: true,
    tier: "A",
  },
];

// --- Tier B: API reversa/experimental ---------------------------------------
export const TIER_B: ChainConfig[] = [
  {
    name: "São Luiz Supermercado",
    slug: "saoluiz",
    baseUrl: "https://supermercadosaoluiz.instabuy.com.br",
    access: "public",
    region: "CE",
    platform: "instabuy",
    implemented: true,
    tier: "B",
    subdomain: "supermercadosaoluiz",
    customDomain: "supermercadosaoluizdf.com.br",
    storeId: "62e14cdf304c2fd7d2f8e005",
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
  {
    name: "Villefort",
    slug: "villefort",
    baseUrl: "https://www.villefortentrega.com.br",
    access: "reverse",
    region: "CE",
    platform: "vipcommerce",
    implemented: true,
    tier: "B",
  },
];

// --- Tier C: sem catálogo público (documentado, fora do pool de busca) -------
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
  maxPages: 2,
  cacheTtl: 300,
  contactEmail: "contato@seudominio.com.br",
  mateusCityCode: "2304400",
  mateusLatitude: -3.7319,
  mateusLongitude: -38.5267,
  mateusMarketId: "",
  vipCommerceLojaKey: "",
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
    pageSize: DEFAULTS.pageSize,
    rateLimitPerSecond: DEFAULTS.rateLimitPerSecond,
    globalTimeout: DEFAULTS.globalTimeout,
    upstreamRateLimiter: env.UPSTREAM_RATE_LIMITER as RateLimit | undefined,
  };
}

export function chainAvailability(
  chain: ChainConfig,
  config: AppConfig,
): { available: boolean; reason: string | null; requiresKey: boolean } {
  const requiresKey = chain.platform === "vipcommerce";

  if (!chain.implemented || chain.access === "unsupported") {
    const reason =
      chain.slug === "assai"
        ? "Sem catálogo público de produtos; compra online via app/parceiros."
        : "Fonte sem catálogo público homologado.";
    return { available: false, reason, requiresKey };
  }

  if (chain.tier === "B" && !config.enableReverseApi) {
    return {
      available: false,
      reason: "Ative ENABLE_REVERSE_API para usar esta fonte.",
      requiresKey,
    };
  }

  if (requiresKey && !config.vipCommerceLojaKey) {
    return {
      available: false,
      reason: "Configure VIPCOMMERCE_LOJA_KEY para usar esta fonte.",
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
