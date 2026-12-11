/**
 * Tipos compartilhados entre o Worker (API) e a SPA React.
 *
 * Datas trafegam como string ISO para manter o contrato JSON estável entre
 * o runtime da Cloudflare e o navegador.
 */

export type PackageUnit = "kg" | "l" | "un";
export type Access = "public" | "reverse" | "unsupported";
export type Platform = "vtex" | "mateus" | "vipcommerce" | "instabuy" | "assai";
export type Tier = "A" | "B" | "C";

export interface Product {
  chain: string;
  chainSlug: string;
  name: string;
  brand: string | null;
  ean: string | null;
  /** Preço efetivo em BRL. */
  price: number;
  /** Preço de etiqueta em BRL, quando maior que o preço efetivo. */
  listPrice: number | null;
  /** Conteúdo total da embalagem na unidade base. */
  packageSize: number | null;
  packageUnit: PackageUnit | null;
  /** Preço por kg, litro ou unidade. */
  unitPrice: number | null;
  url: string;
  imageUrl: string | null;
  collectedAt: string;
  access: "public" | "reverse";
}

export interface ChainResult {
  chain: string;
  slug: string;
  products: Product[];
  error: string | null;
  elapsedMs: number;
}

export interface ChainInfo {
  name: string;
  slug: string;
  region: string;
  access: Access;
  platform: Platform;
  tier: Tier;
  implemented: boolean;
  available: boolean;
  reason: string | null;
  requiresKey: boolean;
}

export interface Ranking {
  bestByChain: Record<string, Product | null>;
  bestOverall: Product | null;
  worstOverall: Product | null;
  savingsPct: number | null;
  comparableWorst: Product | null;
  comparableSavingsPct: number | null;
}

export interface MarketSummary {
  totalProducts: number;
  comparableProducts: number;
  missingSize: number;
  chainsWithResults: number;
  chainsTotal: number;
  errors: number;
  similarGroups: number;
  collectedAt: string | null;
}

export interface ChainOffer {
  chain: string;
  product: Product;
  unitPrice: number;
}

export interface TableRow {
  key: string;
  product: string;
  chain: string;
  chainSlug: string;
  price: number;
  size: string;
  discount: string;
  url: string;
  highlight: "" | "Menor geral" | "Menor do grupo";
}

export interface SourceRow {
  chain: string;
  slug: string;
  items: number;
  elapsedMs: number;
  status: string;
}

export interface SearchResponse {
  term: string;
  chains: string[];
  includeReverse: boolean;
  generatedAt: string;
  /** True quando a resposta veio do cache de busca. */
  cached?: boolean;
  results: ChainResult[];
  products: Product[];
  rows: TableRow[];
  sources: SourceRow[];
  ranking: Ranking;
  summary: MarketSummary;
  insights: string[];
  reference: {
    product: Product;
    comparison: ChainOffer[];
  } | null;
  groupCount: number;
  similarGroups: number;
}

export interface ChainsResponse {
  chains: ChainInfo[];
  reverseEnabled: boolean;
  vipCommerceKeyConfigured: boolean;
  defaultMaxPages: number;
  generatedAt: string;
}

export interface ApiError {
  error: string;
  message: string;
}
