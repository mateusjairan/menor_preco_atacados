/**
 * Persistência do pipeline de captura e dos snapshots no Cloudflare D1.
 *
 * O pipeline e os endpoints falam apenas com a interface `SnapshotStore`;
 * `D1SnapshotStore` implementa o SQL e os testes usam um fake em memória.
 */

import type {
  BasketChainResult,
  CaptureRunStatus,
  PackageUnit,
  Product,
  SnapshotRunSummary,
} from "../shared/types";
import type { SubrequestBudget } from "./budget";
import { normalizeName } from "./matching";
import { safeHttpUrl } from "./utils";

export interface ChainSeed {
  slug: string;
  name: string;
  city: string | null;
  marketName: string | null;
}

export interface CaptureRunRecord {
  id: number;
  runDate: string;
  status: CaptureRunStatus;
  startedAt: string;
  completedAt: string | null;
  publishedAt: string | null;
  totalChains: number;
  chainsDone: number;
  chainsError: number;
  lastError: string | null;
}

export interface CaptureRunChainRecord {
  id: number;
  runId: number;
  chainSlug: string;
  chainName: string;
  city: string | null;
  marketName: string | null;
  status: "pending" | "running" | "done" | "error";
  attempts: number;
  error: string | null;
  elapsedMs: number;
}

export interface CaptureTermInput {
  term: string;
  products: Product[];
  error: string | null;
  elapsedMs: number;
}

export interface ChainCaptureInput {
  runId: number;
  nowIso: string;
  result: BasketChainResult;
  terms: CaptureTermInput[];
  attempts: number;
}

export interface ProductUpsertStats {
  inserted: number;
  updated: number;
  unchanged: number;
  priceChanges: number;
  historyWrites: number;
}

export interface PublishedSnapshot {
  runId: number;
  runDate: string;
  capturedAt: string;
  publishedAt: string;
  chains: BasketChainResult[];
}

export interface SnapshotSearchData {
  captured: boolean;
  /** Redes que têm linha em capture_terms para este termo/execução. */
  capturedChains: string[];
  products: Product[];
  errors: Record<string, string>;
}

export interface StaleRecoveryResult {
  requeued: number;
  failed: number;
}

export interface SnapshotStoreStatus {
  snapshot: {
    available: boolean;
    runId: number | null;
    runDate: string | null;
    capturedAt: string | null;
    publishedAt: string | null;
  };
  lastRun: SnapshotRunSummary | null;
}

export interface SnapshotStore {
  getOrCreateDailyRun(
    runDate: string,
    nowIso: string,
    chains: ChainSeed[],
  ): Promise<CaptureRunRecord>;
  claimPendingChains(
    runId: number,
    limit: number,
    nowIso: string,
  ): Promise<CaptureRunChainRecord[]>;
  saveChainCapture(input: ChainCaptureInput): Promise<ProductUpsertStats>;
  markChainError(
    runId: number,
    chainSlug: string,
    error: string,
    nowIso: string,
    elapsedMs: number,
    attempts: number,
    snapshot?: BasketChainResult,
  ): Promise<void>;
  recoverStaleChains(
    runId: number,
    staleBeforeIso: string,
    nowIso: string,
    maxAttempts: number,
  ): Promise<StaleRecoveryResult>;
  finalizeRunIfComplete(
    runId: number,
    nowIso: string,
  ): Promise<CaptureRunRecord | null>;
  getPendingCount(runId: number): Promise<number>;
  setRunStatus(
    runId: number,
    status: CaptureRunStatus,
    nowIso: string,
    lastError?: string | null,
  ): Promise<void>;
  getLatestPublishedSnapshot(): Promise<PublishedSnapshot | null>;
  getSnapshotSearch(
    runId: number,
    termKey: string,
    chainSlugs: string[],
  ): Promise<SnapshotSearchData>;
  getStatus(): Promise<SnapshotStoreStatus>;
  purgeOldData(cutoffIso: string): Promise<{ runs: number; history: number }>;
}

export function productKey(product: Product): string {
  if (product.ean) return `ean:${product.ean}`;
  if (product.url) return `url:${product.url}`;
  return `name:${normalizeName(product.name)}|${product.packageSize ?? ""}|${
    product.packageUnit ?? ""
  }`;
}

export function termKey(term: string): string {
  return normalizeName(term);
}

function roundUnitPrice(price: number, size: number | null): number | null {
  if (size === null || size <= 0) return null;
  return price / size;
}

function asNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string" || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

interface RunRow {
  id: number;
  run_date: string;
  status: CaptureRunStatus;
  started_at: string;
  completed_at: string | null;
  published_at: string | null;
  total_chains: number;
  chains_done: number;
  chains_error: number;
  last_error: string | null;
}

interface ChainRow {
  id: number;
  run_id: number;
  chain_slug: string;
  chain_name: string;
  city: string | null;
  market_name: string | null;
  status: "pending" | "running" | "done" | "error";
  attempts: number;
  total: number | null;
  found: number;
  total_items: number;
  coverage: number;
  complete: number;
  missing_json: string;
  snapshot_json: string | null;
  error: string | null;
  started_at: string | null;
  finished_at: string | null;
  elapsed_ms: number;
}

interface ProductRow {
  id: number;
  chain_slug: string;
  chain_name: string;
  product_key: string;
  name: string;
  brand: string | null;
  ean: string | null;
  price: number;
  list_price: number | null;
  package_size: number | null;
  package_unit: string | null;
  unit_price: number | null;
  url: string;
  image_url: string | null;
  access: string;
  collected_at: string;
  first_seen_at: string;
  last_seen_at: string;
  updated_at: string;
}

function mapRun(row: RunRow): CaptureRunRecord {
  return {
    id: Number(row.id),
    runDate: row.run_date,
    status: row.status,
    startedAt: row.started_at,
    completedAt: row.completed_at ?? null,
    publishedAt: row.published_at ?? null,
    totalChains: Number(row.total_chains ?? 0),
    chainsDone: Number(row.chains_done ?? 0),
    chainsError: Number(row.chains_error ?? 0),
    lastError: row.last_error ?? null,
  };
}

function mapChainRow(row: ChainRow): CaptureRunChainRecord {
  return {
    id: Number(row.id),
    runId: Number(row.run_id),
    chainSlug: row.chain_slug,
    chainName: row.chain_name,
    city: row.city ?? null,
    marketName: row.market_name ?? null,
    status: row.status,
    attempts: Number(row.attempts ?? 0),
    error: row.error ?? null,
    elapsedMs: Number(row.elapsed_ms ?? 0),
  };
}

function mapProductRow(row: ProductRow): Product {
  const unit = row.package_unit;
  const packageUnit =
    unit === "kg" || unit === "l" || unit === "un"
      ? (unit as PackageUnit)
      : null;
  return {
    chain: row.chain_name,
    chainSlug: row.chain_slug,
    name: row.name,
    brand: row.brand ?? null,
    ean: row.ean ?? null,
    price: Number(row.price),
    listPrice: row.list_price === null ? null : Number(row.list_price),
    packageSize: asNumber(row.package_size),
    packageUnit,
    unitPrice: asNumber(row.unit_price),
    url: row.url,
    imageUrl: row.image_url ?? null,
    collectedAt: row.collected_at,
    access: row.access === "reverse" ? "reverse" : "public",
  };
}

function runSummary(row: RunRow, chainRows: ChainRow[]): SnapshotRunSummary {
  const counts = { pending: 0, running: 0, done: 0, error: 0 };
  for (const chain of chainRows) counts[chain.status] += 1;
  return {
    id: Number(row.id),
    runDate: row.run_date,
    status: row.status,
    startedAt: row.started_at,
    completedAt: row.completed_at ?? null,
    publishedAt: row.published_at ?? null,
    totalChains: Number(row.total_chains ?? 0),
    chainsDone: counts.done,
    chainsError: counts.error,
    chainsPending: counts.pending,
    chainsRunning: counts.running,
    lastError: row.last_error ?? null,
  };
}

interface NormalizedProductSnapshot {
  key: string;
  name: string;
  brand: string | null;
  ean: string | null;
  price: number;
  listPrice: number | null;
  packageSize: number | null;
  packageUnit: string | null;
  unitPrice: number | null;
  url: string;
  imageUrl: string | null;
  access: string;
  collectedAt: string;
}

interface ExistingProduct extends NormalizedProductSnapshot {
  id: number;
}

function normalizeProduct(product: Product): NormalizedProductSnapshot {
  const url = safeHttpUrl(product.url) ?? "";
  const imageUrl = safeHttpUrl(product.imageUrl);
  return {
    key: productKey({ ...product, url }),
    name: product.name,
    brand: product.brand,
    ean: product.ean,
    price: product.price,
    listPrice: product.listPrice,
    packageSize: product.packageSize,
    packageUnit: product.packageUnit,
    unitPrice:
      product.unitPrice ?? roundUnitPrice(product.price, product.packageSize),
    url,
    imageUrl,
    access: product.access,
    collectedAt: product.collectedAt,
  };
}

function productChanged(
  existing: ExistingProduct,
  next: NormalizedProductSnapshot,
): { changed: boolean; priceChanged: boolean } {
  const priceChanged =
    existing.price !== next.price ||
    existing.listPrice !== next.listPrice ||
    existing.unitPrice !== next.unitPrice;
  const changed =
    priceChanged ||
    existing.name !== next.name ||
    existing.brand !== next.brand ||
    existing.ean !== next.ean ||
    existing.packageSize !== next.packageSize ||
    existing.packageUnit !== next.packageUnit ||
    existing.url !== next.url ||
    existing.imageUrl !== next.imageUrl ||
    existing.access !== next.access;
  return { changed, priceChanged };
}

const CHAIN_SELECT =
  "SELECT id, run_id, chain_slug, chain_name, city, market_name, status, attempts, total, found, total_items, coverage, complete, missing_json, snapshot_json, error, started_at, finished_at, elapsed_ms FROM capture_run_chains";

const RUN_SELECT =
  "SELECT id, run_date, status, started_at, completed_at, published_at, total_chains, chains_done, chains_error, last_error FROM capture_runs";

const PRODUCT_SELECT =
  "SELECT id, chain_slug, chain_name, product_key, name, brand, ean, price, list_price, package_size, package_unit, unit_price, url, image_url, access, collected_at, first_seen_at, last_seen_at, updated_at FROM products";

/**
 * Resolve o store de snapshot: em produção usa o binding D1 `DB`; em testes
 * pode ser injetado `SNAPSHOT_STORE` no ambiente.
 */
export function getSnapshotStore(
  env: unknown,
  budget?: SubrequestBudget,
): SnapshotStore | null {
  const record = env as {
    DB?: D1Database;
    SNAPSHOT_STORE?: SnapshotStore;
  } | null;
  if (!record) return null;
  if (record.SNAPSHOT_STORE) return record.SNAPSHOT_STORE;
  if (record.DB) {
    return new D1SnapshotStore(
      budget ? withD1SubrequestBudget(record.DB, budget) : record.DB,
    );
  }
  return null;
}

const RAW_STATEMENT = Symbol("raw-d1-statement");

interface WrappedStatement extends D1PreparedStatement {
  [RAW_STATEMENT]?: D1PreparedStatement;
}

/**
 * Contabiliza cada chamada D1 (first/all/run/batch) no orçamento do tick.
 * Um `batch` consolidado conta como uma chamada; por isso o store monta um
 * único batch por captura em vez de vários blocos de 50.
 */
export function withD1SubrequestBudget(
  db: D1Database,
  budget: SubrequestBudget,
): D1Database {
  const wrap = (statement: D1PreparedStatement): WrappedStatement => {
    const wrapped: WrappedStatement = {
      [RAW_STATEMENT]: statement,
      bind(...values: unknown[]) {
        return wrap(statement.bind(...values));
      },
      async first<T = unknown>(columnName?: string): Promise<T | null> {
        budget.consume(1);
        return columnName === undefined
          ? statement.first<T>()
          : statement.first<T>(columnName);
      },
      async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        budget.consume(1);
        return statement.all<T>();
      },
      async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        budget.consume(1);
        return statement.run<T>();
      },
      async raw<T = unknown[]>(options?: {
        columnNames?: boolean;
      }): Promise<T[]> {
        budget.consume(1);
        const rawFn = statement.raw.bind(statement) as (options?: {
          columnNames?: boolean;
        }) => Promise<T[]>;
        return rawFn(options);
      },
    } as unknown as WrappedStatement;
    return wrapped;
  };

  const proxy = {
    prepare(query: string) {
      return wrap(db.prepare(query));
    },
    async batch<T = unknown>(
      statements: D1PreparedStatement[],
    ): Promise<D1Result<T>[]> {
      budget.consume(1);
      return db.batch<T>(
        statements.map(
          (statement) =>
            (statement as WrappedStatement)[RAW_STATEMENT] ?? statement,
        ),
      );
    },
    async exec(query: string) {
      budget.consume(1);
      return db.exec(query);
    },
    async dump() {
      budget.consume(1);
      return db.dump();
    },
    async withSession() {
      return proxy;
    },
  };
  return proxy as unknown as D1Database;
}

export class D1SnapshotStore implements SnapshotStore {
  constructor(private readonly db: D1Database) {}

  async getOrCreateDailyRun(
    runDate: string,
    nowIso: string,
    chains: ChainSeed[],
  ): Promise<CaptureRunRecord> {
    const existing = await this.db
      .prepare(`${RUN_SELECT} WHERE run_date = ? LIMIT 1`)
      .bind(runDate)
      .first<RunRow>();
    if (existing) {
      const countRow = await this.db
        .prepare(
          "SELECT COUNT(*) as count FROM capture_run_chains WHERE run_id = ?",
        )
        .bind(existing.id)
        .first<{ count: number }>();
      if (Number(countRow?.count ?? 0) === 0 && chains.length > 0) {
        const reseedStatements: D1PreparedStatement[] = chains.map((chain) =>
          this.db
            .prepare(
              "INSERT OR IGNORE INTO capture_run_chains (run_id, chain_slug, chain_name, city, market_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            )
            .bind(
              existing.id,
              chain.slug,
              chain.name,
              chain.city,
              chain.marketName,
              nowIso,
              nowIso,
            ),
        );
        reseedStatements.push(
          this.db
            .prepare(
              "UPDATE capture_runs SET total_chains = ?, updated_at = ? WHERE id = ?",
            )
            .bind(chains.length, nowIso, existing.id),
        );
        await this.db.batch(reseedStatements);
        return mapRun({
          ...existing,
          total_chains: chains.length,
        });
      }
      return mapRun(existing);
    }

    await this.db
      .prepare(
        "INSERT OR IGNORE INTO capture_runs (run_date, status, started_at, total_chains, created_at, updated_at) VALUES (?, 'running', ?, ?, ?, ?)",
      )
      .bind(runDate, nowIso, chains.length, nowIso, nowIso)
      .run();

    const created = await this.db
      .prepare(`${RUN_SELECT} WHERE run_date = ? LIMIT 1`)
      .bind(runDate)
      .first<RunRow>();
    if (!created) throw new Error("não foi possível criar a execução diária");

    if (chains.length > 0) {
      await this.db.batch(
        chains.map((chain) =>
          this.db
            .prepare(
              "INSERT OR IGNORE INTO capture_run_chains (run_id, chain_slug, chain_name, city, market_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            )
            .bind(
              created.id,
              chain.slug,
              chain.name,
              chain.city,
              chain.marketName,
              nowIso,
              nowIso,
            ),
        ),
      );
    }
    return mapRun(created);
  }

  async claimPendingChains(
    runId: number,
    limit: number,
    nowIso: string,
  ): Promise<CaptureRunChainRecord[]> {
    const pending = await this.db
      .prepare(
        `${CHAIN_SELECT} WHERE run_id = ? AND status = 'pending' ORDER BY id LIMIT ?`,
      )
      .bind(runId, Math.max(1, limit))
      .all<ChainRow>();
    const claimed: CaptureRunChainRecord[] = [];
    for (const row of pending.results ?? []) {
      const result = await this.db
        .prepare(
          "UPDATE capture_run_chains SET status = 'running', attempts = attempts + 1, started_at = ?, updated_at = ? WHERE id = ? AND status = 'pending'",
        )
        .bind(nowIso, nowIso, row.id)
        .run();
      if (Number(result.meta?.changes ?? 0) > 0) {
        claimed.push(
          mapChainRow({
            ...row,
            status: "running",
            attempts: Number(row.attempts ?? 0) + 1,
          }),
        );
      }
    }
    return claimed;
  }

  async saveChainCapture(
    input: ChainCaptureInput,
  ): Promise<ProductUpsertStats> {
    const { runId, nowIso, result, terms, attempts } = input;
    const stats: ProductUpsertStats = {
      inserted: 0,
      updated: 0,
      unchanged: 0,
      priceChanges: 0,
      historyWrites: 0,
    };

    const existingRows = await this.db
      .prepare(`${PRODUCT_SELECT} WHERE chain_slug = ?`)
      .bind(result.chainSlug)
      .all<ProductRow>();
    const existing = new Map<string, ExistingProduct>();
    for (const row of existingRows.results ?? []) {
      existing.set(row.product_key, {
        id: Number(row.id),
        key: row.product_key,
        name: row.name,
        brand: row.brand ?? null,
        ean: row.ean ?? null,
        price: Number(row.price),
        listPrice: row.list_price === null ? null : Number(row.list_price),
        packageSize: asNumber(row.package_size),
        packageUnit: row.package_unit ?? null,
        unitPrice: asNumber(row.unit_price),
        url: row.url,
        imageUrl: row.image_url ?? null,
        access: row.access,
        collectedAt: row.collected_at,
      });
    }

    const uniqueProducts = new Map<string, NormalizedProductSnapshot>();
    for (const term of terms) {
      for (const product of term.products) {
        const normalized = normalizeProduct(product);
        if (!normalized.key || !uniqueProducts.has(normalized.key)) {
          uniqueProducts.set(normalized.key, normalized);
        }
      }
    }

    const statements: D1PreparedStatement[] = [];
    for (const next of uniqueProducts.values()) {
      const current = existing.get(next.key);
      if (!current) {
        stats.inserted += 1;
        stats.historyWrites += 1;
        statements.push(
          this.db
            .prepare(
              "INSERT INTO products (chain_slug, chain_name, product_key, name, brand, ean, price, list_price, package_size, package_unit, unit_price, url, image_url, access, collected_at, first_seen_at, last_seen_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            )
            .bind(
              result.chainSlug,
              result.chain,
              next.key,
              next.name,
              next.brand,
              next.ean,
              next.price,
              next.listPrice,
              next.packageSize,
              next.packageUnit,
              next.unitPrice,
              next.url,
              next.imageUrl,
              next.access,
              next.collectedAt,
              nowIso,
              nowIso,
              nowIso,
            ),
        );
        statements.push(
          this.historyStatement(
            runId,
            result.chainSlug,
            next.key,
            next,
            nowIso,
          ),
        );
        continue;
      }

      const { changed, priceChanged } = productChanged(current, next);
      if (!changed) {
        stats.unchanged += 1;
        // Produto sem mudança de dados: mantém preço/histórico intactos, mas
        // atualiza quando foi visto pela última vez (ex.: collected_at na UI).
        statements.push(
          this.db
            .prepare(
              "UPDATE products SET collected_at = ?, last_seen_at = ?, updated_at = ? WHERE chain_slug = ? AND product_key = ?",
            )
            .bind(next.collectedAt, nowIso, nowIso, result.chainSlug, next.key),
        );
        continue;
      }
      stats.updated += 1;
      statements.push(
        this.db
          .prepare(
            "UPDATE products SET chain_name = ?, name = ?, brand = ?, ean = ?, price = ?, list_price = ?, package_size = ?, package_unit = ?, unit_price = ?, url = ?, image_url = ?, access = ?, collected_at = ?, last_seen_at = ?, updated_at = ? WHERE chain_slug = ? AND product_key = ?",
          )
          .bind(
            result.chain,
            next.name,
            next.brand,
            next.ean,
            next.price,
            next.listPrice,
            next.packageSize,
            next.packageUnit,
            next.unitPrice,
            next.url,
            next.imageUrl,
            next.access,
            next.collectedAt,
            nowIso,
            nowIso,
            result.chainSlug,
            next.key,
          ),
      );
      if (priceChanged) {
        stats.priceChanges += 1;
        stats.historyWrites += 1;
        statements.push(
          this.historyStatement(
            runId,
            result.chainSlug,
            next.key,
            next,
            nowIso,
          ),
        );
      }
    }

    for (const term of terms) {
      const key = termKey(term.term);
      statements.push(
        this.db
          .prepare(
            "INSERT INTO capture_terms (run_id, chain_slug, term_key, term, status, error, elapsed_ms, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(run_id, chain_slug, term_key) DO UPDATE SET term = excluded.term, status = excluded.status, error = excluded.error, elapsed_ms = excluded.elapsed_ms, updated_at = excluded.updated_at",
          )
          .bind(
            runId,
            result.chainSlug,
            key,
            term.term,
            term.error ? "error" : "done",
            term.error,
            Math.round(term.elapsedMs),
            nowIso,
          ),
      );
      statements.push(
        this.db
          .prepare(
            "DELETE FROM capture_term_products WHERE run_id = ? AND chain_slug = ? AND term_key = ?",
          )
          .bind(runId, result.chainSlug, key),
      );
      const productKeys = new Set(
        term.products.map((product) => normalizeProduct(product).key),
      );
      for (const productKeyValue of productKeys) {
        statements.push(
          this.db
            .prepare(
              "INSERT OR IGNORE INTO capture_term_products (run_id, chain_slug, term_key, product_id, product_key) SELECT ?, ?, ?, id, product_key FROM products WHERE chain_slug = ? AND product_key = ?",
            )
            .bind(
              runId,
              result.chainSlug,
              key,
              result.chainSlug,
              productKeyValue,
            ),
        );
      }
    }

    statements.push(
      this.db
        .prepare(
          "UPDATE capture_run_chains SET status = ?, attempts = CASE WHEN attempts > ? THEN attempts ELSE ? END, total = ?, found = ?, total_items = ?, coverage = ?, complete = ?, missing_json = ?, snapshot_json = ?, error = ?, finished_at = ?, elapsed_ms = ?, updated_at = ? WHERE run_id = ? AND chain_slug = ?",
        )
        .bind(
          result.error ? "error" : "done",
          attempts,
          attempts,
          result.total,
          result.found,
          result.totalItems,
          result.coverage,
          result.complete ? 1 : 0,
          JSON.stringify(result.missing),
          JSON.stringify(result),
          result.error,
          nowIso,
          Math.round(result.elapsedMs),
          nowIso,
          runId,
          result.chainSlug,
        ),
    );
    statements.push(
      this.db
        .prepare("UPDATE capture_runs SET updated_at = ? WHERE id = ?")
        .bind(nowIso, runId),
    );

    // Um único batch transacional: evita snapshot parcial se algo falhar.
    if (statements.length > 0) await this.db.batch(statements);
    return stats;
  }

  private historyStatement(
    runId: number,
    chainSlug: string,
    key: string,
    product: NormalizedProductSnapshot,
    nowIso: string,
  ): D1PreparedStatement {
    return this.db
      .prepare(
        "INSERT OR IGNORE INTO price_history (run_id, product_id, chain_slug, product_key, price, list_price, unit_price, recorded_at) SELECT ?, id, ?, ?, ?, ?, ?, ? FROM products WHERE chain_slug = ? AND product_key = ?",
      )
      .bind(
        runId,
        chainSlug,
        key,
        product.price,
        product.listPrice,
        product.unitPrice,
        nowIso,
        chainSlug,
        key,
      );
  }

  async markChainError(
    runId: number,
    chainSlug: string,
    error: string,
    nowIso: string,
    elapsedMs: number,
    attempts: number,
    snapshot?: BasketChainResult,
  ): Promise<void> {
    const hasSnapshot = snapshot ? 1 : 0;
    await this.db
      .prepare(
        "UPDATE capture_run_chains SET status = 'error', attempts = CASE WHEN attempts > ? THEN attempts ELSE ? END, total = CASE WHEN ? THEN ? ELSE total END, found = CASE WHEN ? THEN ? ELSE found END, total_items = CASE WHEN ? THEN ? ELSE total_items END, coverage = CASE WHEN ? THEN ? ELSE coverage END, complete = CASE WHEN ? THEN ? ELSE complete END, missing_json = CASE WHEN ? THEN ? ELSE missing_json END, snapshot_json = CASE WHEN ? THEN ? ELSE snapshot_json END, error = ?, finished_at = ?, elapsed_ms = ?, updated_at = ? WHERE run_id = ? AND chain_slug = ?",
      )
      .bind(
        attempts,
        attempts,
        hasSnapshot,
        snapshot ? snapshot.total : null,
        hasSnapshot,
        snapshot ? snapshot.found : null,
        hasSnapshot,
        snapshot ? snapshot.totalItems : null,
        hasSnapshot,
        snapshot ? snapshot.coverage : null,
        hasSnapshot,
        snapshot ? (snapshot.complete ? 1 : 0) : null,
        hasSnapshot,
        snapshot ? JSON.stringify(snapshot.missing) : null,
        hasSnapshot,
        snapshot ? JSON.stringify(snapshot) : null,
        error,
        nowIso,
        Math.round(elapsedMs),
        nowIso,
        runId,
        chainSlug,
      )
      .run();
  }

  async recoverStaleChains(
    runId: number,
    staleBeforeIso: string,
    nowIso: string,
    maxAttempts: number,
  ): Promise<StaleRecoveryResult> {
    const rows = await this.db
      .prepare(
        "SELECT id, attempts FROM capture_run_chains WHERE run_id = ? AND status = 'running' AND COALESCE(updated_at, started_at) <= ?",
      )
      .bind(runId, staleBeforeIso)
      .all<{ id: number; attempts: number }>();
    const result: StaleRecoveryResult = { requeued: 0, failed: 0 };
    const statements: D1PreparedStatement[] = [];
    for (const row of rows.results ?? []) {
      const attempts = Number(row.attempts ?? 0);
      if (attempts >= maxAttempts) {
        result.failed += 1;
        statements.push(
          this.db
            .prepare(
              "UPDATE capture_run_chains SET status = 'error', error = COALESCE(error, 'captura interrompida (running stale)'), finished_at = ?, updated_at = ? WHERE id = ? AND status = 'running'",
            )
            .bind(nowIso, nowIso, row.id),
        );
      } else {
        result.requeued += 1;
        statements.push(
          this.db
            .prepare(
              "UPDATE capture_run_chains SET status = 'pending', error = NULL, started_at = NULL, updated_at = ? WHERE id = ? AND status = 'running'",
            )
            .bind(nowIso, row.id),
        );
      }
    }
    if (statements.length > 0) await this.db.batch(statements);
    return result;
  }

  async finalizeRunIfComplete(
    runId: number,
    nowIso: string,
  ): Promise<CaptureRunRecord | null> {
    const chainRows = await this.db
      .prepare(
        "SELECT status, COUNT(*) as count FROM capture_run_chains WHERE run_id = ? GROUP BY status",
      )
      .bind(runId)
      .all<{ status: string; count: number }>();
    let pending = 0;
    let running = 0;
    let done = 0;
    let error = 0;
    for (const row of chainRows.results ?? []) {
      const count = Number(row.count ?? 0);
      if (row.status === "pending") pending += count;
      else if (row.status === "running") running += count;
      else if (row.status === "done") done += count;
      else if (row.status === "error") error += count;
    }
    if (pending > 0 || running > 0) return null;
    const current = await this.db
      .prepare(`${RUN_SELECT} WHERE id = ? LIMIT 1`)
      .bind(runId)
      .first<RunRow>();
    if (!current) return null;

    if (Number(current.total_chains ?? 0) === 0 || done === 0) {
      const failure = "nenhuma rede concluiu a captura com sucesso";
      await this.db
        .prepare(
          "UPDATE capture_runs SET status = 'failed', chains_done = 0, chains_error = ?, last_error = COALESCE(last_error, ?), updated_at = ? WHERE id = ? AND status != 'completed'",
        )
        .bind(error, failure, nowIso, runId)
        .run();
      return {
        ...mapRun(current),
        status: current.status === "completed" ? "completed" : "failed",
        chainsDone: current.status === "completed" ? current.chains_done : 0,
        chainsError:
          current.status === "completed" ? current.chains_error : error,
        lastError:
          current.status === "completed"
            ? current.last_error
            : (current.last_error ?? failure),
      };
    }

    if (current.status !== "completed") {
      await this.db
        .prepare(
          "UPDATE capture_runs SET status = 'completed', completed_at = COALESCE(completed_at, ?), published_at = COALESCE(published_at, ?), chains_done = ?, chains_error = ?, updated_at = ? WHERE id = ?",
        )
        .bind(nowIso, nowIso, done, error, nowIso, runId)
        .run();
    }
    return {
      ...mapRun(current),
      status: "completed",
      completedAt: current.completed_at ?? nowIso,
      publishedAt: current.published_at ?? nowIso,
      chainsDone: done,
      chainsError: error,
    };
  }

  async getPendingCount(runId: number): Promise<number> {
    const row = await this.db
      .prepare(
        "SELECT COUNT(*) as count FROM capture_run_chains WHERE run_id = ? AND status IN ('pending', 'running')",
      )
      .bind(runId)
      .first<{ count: number }>();
    return Number(row?.count ?? 0);
  }

  async setRunStatus(
    runId: number,
    status: CaptureRunStatus,
    nowIso: string,
    lastError?: string | null,
  ): Promise<void> {
    await this.db
      .prepare(
        "UPDATE capture_runs SET status = ?, last_error = COALESCE(?, last_error), updated_at = ? WHERE id = ?",
      )
      .bind(status, lastError ?? null, nowIso, runId)
      .run();
  }

  async getLatestPublishedSnapshot(): Promise<PublishedSnapshot | null> {
    const run = await this.db
      .prepare(
        `${RUN_SELECT} WHERE status = 'completed' AND published_at IS NOT NULL ORDER BY COALESCE(completed_at, published_at, started_at) DESC, id DESC LIMIT 1`,
      )
      .first<RunRow>();
    if (!run) return null;
    const rows = await this.db
      .prepare(`${CHAIN_SELECT} WHERE run_id = ? ORDER BY id`)
      .bind(run.id)
      .all<ChainRow>();
    const chains: BasketChainResult[] = [];
    for (const row of rows.results ?? []) {
      const snapshot = parseJson<BasketChainResult | null>(
        row.snapshot_json,
        null,
      );
      if (snapshot) chains.push(snapshot);
    }
    const publishedAt = run.published_at ?? run.completed_at ?? run.started_at;
    return {
      runId: Number(run.id),
      runDate: run.run_date,
      capturedAt: run.completed_at ?? publishedAt,
      publishedAt,
      chains,
    };
  }

  async getSnapshotSearch(
    runId: number,
    termKeyValue: string,
    chainSlugs: string[],
  ): Promise<SnapshotSearchData> {
    const unique = [...new Set(chainSlugs)];
    const placeholders = unique.map(() => "?").join(",");
    const termRows = unique.length
      ? await this.db
          .prepare(
            `SELECT chain_slug, status, error FROM capture_terms WHERE run_id = ? AND term_key = ? AND chain_slug IN (${placeholders})`,
          )
          .bind(runId, termKeyValue, ...unique)
          .all<{ chain_slug: string; status: string; error: string | null }>()
      : await this.db
          .prepare(
            "SELECT chain_slug, status, error FROM capture_terms WHERE run_id = ? AND term_key = ?",
          )
          .bind(runId, termKeyValue)
          .all<{ chain_slug: string; status: string; error: string | null }>();

    const errors: Record<string, string> = {};
    const capturedChains: string[] = [];
    for (const row of termRows.results ?? []) {
      capturedChains.push(row.chain_slug);
      if (row.status === "error" && row.error) {
        errors[row.chain_slug] = row.error;
      }
    }
    const productRows = unique.length
      ? await this.db
          .prepare(
            `SELECT p.id, p.chain_slug, p.chain_name, p.product_key, p.name, p.brand, p.ean, p.price, p.list_price, p.package_size, p.package_unit, p.unit_price, p.url, p.image_url, p.access, p.collected_at, p.first_seen_at, p.last_seen_at, p.updated_at FROM capture_term_products ctp JOIN products p ON p.id = ctp.product_id WHERE ctp.run_id = ? AND ctp.term_key = ? AND ctp.chain_slug IN (${placeholders}) ORDER BY p.chain_slug, p.name`,
          )
          .bind(runId, termKeyValue, ...unique)
          .all<ProductRow>()
      : await this.db
          .prepare(
            "SELECT p.id, p.chain_slug, p.chain_name, p.product_key, p.name, p.brand, p.ean, p.price, p.list_price, p.package_size, p.package_unit, p.unit_price, p.url, p.image_url, p.access, p.collected_at, p.first_seen_at, p.last_seen_at, p.updated_at FROM capture_term_products ctp JOIN products p ON p.id = ctp.product_id WHERE ctp.run_id = ? AND ctp.term_key = ? ORDER BY p.chain_slug, p.name",
          )
          .bind(runId, termKeyValue)
          .all<ProductRow>();
    return {
      captured: capturedChains.length > 0,
      capturedChains,
      products: (productRows.results ?? []).map(mapProductRow),
      errors,
    };
  }

  async getStatus(): Promise<SnapshotStoreStatus> {
    const latestPublished = await this.db
      .prepare(
        `${RUN_SELECT} WHERE status = 'completed' AND published_at IS NOT NULL ORDER BY COALESCE(completed_at, published_at, started_at) DESC, id DESC LIMIT 1`,
      )
      .first<RunRow>();
    const latestRun = await this.db
      .prepare(`${RUN_SELECT} ORDER BY id DESC LIMIT 1`)
      .first<RunRow>();
    const chainRows = latestRun
      ? await this.db
          .prepare(`${CHAIN_SELECT} WHERE run_id = ? ORDER BY id`)
          .bind(latestRun.id)
          .all<ChainRow>()
      : { results: [] as ChainRow[] };
    const publishedAt = latestPublished
      ? (latestPublished.published_at ??
        latestPublished.completed_at ??
        latestPublished.started_at)
      : null;
    return {
      snapshot: {
        available: Boolean(latestPublished),
        runId: latestPublished ? Number(latestPublished.id) : null,
        runDate: latestPublished?.run_date ?? null,
        capturedAt: latestPublished
          ? (latestPublished.completed_at ?? publishedAt)
          : null,
        publishedAt,
      },
      lastRun: latestRun
        ? runSummary(latestRun, chainRows.results ?? [])
        : null,
    };
  }

  async purgeOldData(
    cutoffIso: string,
  ): Promise<{ runs: number; history: number }> {
    const cutoffDate = cutoffIso.slice(0, 10);
    const latest = await this.db
      .prepare(
        "SELECT id FROM capture_runs WHERE status = 'completed' ORDER BY COALESCE(completed_at, published_at, started_at) DESC, id DESC LIMIT 1",
      )
      .first<{ id: number }>();
    const preserveId = latest ? Number(latest.id) : -1;
    const oldRuns = await this.db
      .prepare(
        "SELECT id FROM capture_runs WHERE run_date < ? AND id != ? ORDER BY id LIMIT 100",
      )
      .bind(cutoffDate, preserveId)
      .all<{ id: number }>();
    const ids = (oldRuns.results ?? []).map((row) => Number(row.id));
    if (ids.length > 0) {
      const placeholders = ids.map(() => "?").join(",");
      await this.db.batch([
        this.db
          .prepare(
            `DELETE FROM capture_term_products WHERE run_id IN (${placeholders})`,
          )
          .bind(...ids),
        this.db
          .prepare(
            `DELETE FROM capture_terms WHERE run_id IN (${placeholders})`,
          )
          .bind(...ids),
        this.db
          .prepare(
            `DELETE FROM capture_run_chains WHERE run_id IN (${placeholders})`,
          )
          .bind(...ids),
        this.db
          .prepare(`DELETE FROM capture_runs WHERE id IN (${placeholders})`)
          .bind(...ids),
      ]);
    }
    const historyResult = await this.db
      .prepare("DELETE FROM price_history WHERE recorded_at < ?")
      .bind(cutoffIso)
      .run();
    return {
      runs: ids.length,
      history: Number(historyResult.meta?.changes ?? 0),
    };
  }
}
