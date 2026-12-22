/**
 * Tipos compartilhados entre o Worker (API) e a SPA React.
 *
 * Datas trafegam como string ISO para manter o contrato JSON estável entre
 * o runtime da Cloudflare e o navegador.
 */

export type PackageUnit = "kg" | "l" | "un";
export type SearchSource = "snapshot" | "live";
export type CaptureRunStatus = "queued" | "running" | "completed" | "failed";
export type Access = "public" | "reverse" | "unsupported";
export type Platform =
  | "vtex"
  | "mateus"
  | "vipcommerce"
  | "instabuy"
  | "mercadapp"
  | "assai";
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
  /** Cidade da loja de referência, quando a rede usa uma loja fixa. */
  city: string | null;
  /** Nome público da loja de referência (ex.: unidade Messejana). */
  marketName: string | null;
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
  /** De onde vieram os preços: snapshot publicado no D1 ou busca ao vivo. */
  source: SearchSource;
  capturedAt: string | null;
  snapshotRunId: number | null;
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
  mercappClientIdConfigured: boolean;
  /** Alias explícito para hints de UI (mesmo valor de mercappClientIdConfigured). */
  mercappKeyConfigured: boolean;
  defaultMaxPages: number;
  generatedAt: string;
}

/** Item que compõe a cesta básica padrão. */
export interface BasketItemSpec {
  id: string;
  label: string;
  searchTerm: string;
  /** Conteúdo alvo da embalagem na unidade base (kg, l ou un). */
  targetSize: number;
  targetUnit: PackageUnit;
  /** Grupos de tokens: cada grupo exige ao menos um token no nome. */
  requiredTokens: string[][];
  /** Tokens que descartam o produto (ex.: "farinha arroz" para arroz). */
  excludedTokens: string[];
  /** Termos alternativos usados somente quando o termo principal não casa. */
  fallbackTerms?: string[];
}

export interface BasketItemMatch {
  itemId: string;
  label: string;
  targetSize: number;
  targetUnit: PackageUnit;
  sizeLabel: string;
  product: Product;
  /** Custo do item na quantidade-alvo (embalagem exata ou equivalente). */
  price: number;
  /** Preço da embalagem escolhida no catálogo. */
  packagePrice: number;
  packageSize: number;
  packageUnit: PackageUnit;
  packageLabel: string;
  /** Quantidade de embalagens equivalente à quantidade-alvo (pode ser fracionária). */
  quantity: number;
  /** Ex.: "5 × 1 kg" ou "0,4 × 500 g". */
  packagesLabel: string;
  unitPrice: number;
  /** True quando a embalagem escolhida difere do alvo (custo proporcional). */
  equivalent: boolean;
  url: string;
}

export interface BasketMissingItem {
  itemId: string;
  label: string;
  targetSize: number;
  targetUnit: PackageUnit;
  sizeLabel: string;
}

export interface BasketChainResult {
  chain: string;
  chainSlug: string;
  city: string | null;
  marketName: string | null;
  /** Total da cesta, apenas quando completa (found === totalItems). */
  total: number | null;
  found: number;
  totalItems: number;
  /** Fração de itens encontrados (0..1). */
  coverage: number;
  complete: boolean;
  items: BasketItemMatch[];
  missing: BasketMissingItem[];
  error: string | null;
  elapsedMs: number;
}

export interface BasketSavings {
  chain: string;
  chainSlug: string;
  total: number;
  brl: number;
  /** Fração (0.12 = 12%). */
  pct: number;
}

export interface BasketBest {
  chain: string;
  chainSlug: string;
  city: string | null;
  marketName: string | null;
  total: number;
}

export interface BasketResponse {
  /** Regra de quantidade/embalagem usada para montar cada item. */
  quantityRule: string;
  generatedAt: string;
  /** De onde vieram os preços: snapshot publicado no D1 ou coleta ao vivo. */
  source: SearchSource;
  capturedAt: string | null;
  snapshotRunId: number | null;
  /** True quando a resposta veio do cache da API. */
  cached?: boolean;
  city: string | null;
  chains: string[];
  composition: Array<{
    id: string;
    label: string;
    sizeLabel: string;
    targetSize: number;
    targetUnit: PackageUnit;
  }>;
  /** Redes com cesta completa (100%), ordenadas do menor para o maior total. */
  ranking: BasketChainResult[];
  /** Redes com cobertura parcial ou erro, fora do ranking. */
  partial: BasketChainResult[];
  best: BasketBest | null;
  /** Economia da melhor cesta vs. a 2ª colocada (quando há ao menos 2). */
  savingsVsNext: BasketSavings | null;
  /** Economia da melhor cesta vs. a mais cara completa (quando há ao menos 2). */
  savingsVsWorst: BasketSavings | null;
  /** True quando nenhuma rede completou os 12 itens. */
  partialOnly: boolean;
  message: string | null;
}

export interface SnapshotRunSummary {
  id: number;
  runDate: string;
  status: CaptureRunStatus;
  startedAt: string;
  completedAt: string | null;
  publishedAt: string | null;
  totalChains: number;
  chainsDone: number;
  chainsError: number;
  chainsPending: number;
  chainsRunning: number;
  lastError: string | null;
}

export interface SnapshotStatusResponse {
  databaseAvailable: boolean;
  /** True quando existe snapshot concluído e publicado. */
  available: boolean;
  snapshotRunId: number | null;
  runDate: string | null;
  capturedAt: string | null;
  publishedAt: string | null;
  lastRun: SnapshotRunSummary | null;
  generatedAt: string;
}

export interface ApiError {
  error: string;
  message: string;
}
