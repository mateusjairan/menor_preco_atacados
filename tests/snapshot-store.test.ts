import { describe, expect, it } from "vitest";

import type { BasketChainResult, Product } from "../shared/types";
import { SubrequestCounter } from "../src/budget";
import {
  D1SnapshotStore,
  getSnapshotStore,
  productKey,
  withD1SubrequestBudget,
} from "../src/snapshot-store";
import { makeProduct } from "./helpers";
import { MemorySnapshotStore } from "./memory-store";

interface FakeStatement {
  sql: string;
  params: unknown[];
}

class FakeD1 {
  calls: Array<{ sql: string; params: unknown[]; kind: string }> = [];
  batchCalls: FakeStatement[][] = [];

  constructor(
    private readonly handler: (
      sql: string,
      params: unknown[],
      kind: "first" | "all" | "run",
    ) => unknown = (_sql, _params, kind) => {
      if (kind === "all") return { results: [] };
      if (kind === "first") return null;
      return { success: true, meta: { changes: 1, last_row_id: 1 } };
    },
  ) {}

  prepare(sql: string) {
    const db = this;
    const statement = {
      sql,
      params: [] as unknown[],
      bind(...params: unknown[]) {
        statement.params = params;
        return statement;
      },
      async first() {
        db.calls.push({ sql, params: statement.params, kind: "first" });
        return db.handler(sql, statement.params, "first");
      },
      async all() {
        db.calls.push({ sql, params: statement.params, kind: "all" });
        return db.handler(sql, statement.params, "all");
      },
      async run() {
        db.calls.push({ sql, params: statement.params, kind: "run" });
        return db.handler(sql, statement.params, "run");
      },
    };
    return statement;
  }

  async batch(
    statements: Array<FakeStatement & { run: () => Promise<unknown> }>,
  ) {
    this.batchCalls.push(
      statements.map((statement) => ({
        sql: statement.sql,
        params: statement.params,
      })),
    );
    const results = [];
    for (const statement of statements) results.push(await statement.run());
    return results;
  }
}

const runRow = {
  id: 1,
  run_date: "2026-12-22",
  status: "running",
  started_at: "2026-12-22T06:00:00.000Z",
  completed_at: null,
  published_at: null,
  total_chains: 2,
  chains_done: 0,
  chains_error: 0,
  last_error: null,
};

const chainRow = {
  id: 10,
  run_id: 1,
  chain_slug: "saoluiz",
  chain_name: "São Luiz",
  city: "Fortaleza",
  market_name: "Miguel Dias",
  status: "pending",
  attempts: 0,
  total: null,
  found: 0,
  total_items: 12,
  coverage: 0,
  complete: 0,
  missing_json: "[]",
  snapshot_json: null,
  error: null,
  started_at: null,
  finished_at: null,
  elapsed_ms: 0,
};

const productRow = {
  id: 5,
  chain_slug: "saoluiz",
  chain_name: "São Luiz",
  product_key: "ean:789",
  name: "Arroz Tipo 1 5kg",
  brand: "Camil",
  ean: "789",
  price: 25.9,
  list_price: 29.9,
  package_size: 5,
  package_unit: "kg",
  unit_price: 5.18,
  url: "https://example.test/arroz",
  image_url: null,
  access: "reverse",
  collected_at: "2026-12-22T06:00:00.000Z",
  first_seen_at: "2026-12-22T06:00:00.000Z",
  last_seen_at: "2026-12-22T06:00:00.000Z",
  updated_at: "2026-12-22T06:00:00.000Z",
};

function chainResult(
  overrides: Partial<BasketChainResult> = {},
): BasketChainResult {
  return {
    chain: "São Luiz",
    chainSlug: "saoluiz",
    city: "Fortaleza",
    marketName: "Miguel Dias",
    total: 119,
    found: 12,
    totalItems: 12,
    coverage: 1,
    complete: true,
    items: [],
    missing: [],
    error: null,
    elapsedMs: 10,
    ...overrides,
  };
}

describe("D1SnapshotStore", () => {
  it("getSnapshotStore resolve injeção, DB e ausência", () => {
    expect(getSnapshotStore(null)).toBeNull();
    expect(getSnapshotStore({})).toBeNull();
    const memory = new MemorySnapshotStore();
    expect(getSnapshotStore({ SNAPSHOT_STORE: memory })).toBe(memory);
    const store = getSnapshotStore({ DB: new FakeD1() });
    expect(store).toBeInstanceOf(D1SnapshotStore);
  });

  it("cria a execução diária e enfileira as redes", async () => {
    let selects = 0;
    const db = new FakeD1((sql, _params, kind) => {
      if (kind === "first" && sql.includes("WHERE run_date = ?")) {
        selects += 1;
        return selects === 1 ? null : { ...runRow, total_chains: 2 };
      }
      return kind === "all"
        ? { results: [] }
        : kind === "first"
          ? null
          : { success: true, meta: { changes: 1, last_row_id: 1 } };
    });
    const store = new D1SnapshotStore(db as unknown as D1Database);
    const run = await store.getOrCreateDailyRun(
      "2026-12-22",
      "2026-12-22T06:00:00.000Z",
      [
        {
          slug: "saoluiz",
          name: "São Luiz",
          city: "Fortaleza",
          marketName: null,
        },
        { slug: "mateus", name: "Grupo Mateus", city: null, marketName: null },
      ],
    );
    expect(run).toMatchObject({ id: 1, runDate: "2026-12-22", totalChains: 2 });
    expect(db.batchCalls).toHaveLength(1);
    expect(db.batchCalls[0]).toHaveLength(2);

    const existing = await store.getOrCreateDailyRun(
      "2026-12-22",
      "2026-12-22T07:00:00.000Z",
      [],
    );
    expect(existing.id).toBe(1);
    expect(selects).toBe(3);
  });

  it("reivindica lote pendente com atualização condicional", async () => {
    const db = new FakeD1((sql, _params, kind) => {
      if (kind === "all")
        return {
          results: [chainRow, { ...chainRow, id: 11, chain_slug: "mateus" }],
        };
      if (kind === "run")
        return {
          success: true,
          meta: {
            changes: sql.includes("id = ?") && _params[2] === 11 ? 0 : 1,
          },
        };
      return null;
    });
    const store = new D1SnapshotStore(db as unknown as D1Database);
    const claimed = await store.claimPendingChains(
      1,
      2,
      "2026-12-22T06:05:00.000Z",
    );
    expect(claimed).toHaveLength(1);
    expect(claimed[0]).toMatchObject({
      chainSlug: "saoluiz",
      status: "running",
      attempts: 1,
    });
  });

  it("salva captura incremental com upsert, histórico e termos", async () => {
    const unchanged: Product = makeProduct({
      ean: "111",
      name: "Arroz 5kg",
      price: 25,
      listPrice: 29,
      packageSize: 5,
      packageUnit: "kg",
      url: "https://example.test/unchanged",
      access: "reverse",
    });
    const changed: Product = makeProduct({
      ean: "222",
      name: "Feijão 1kg",
      price: 9,
      listPrice: null,
      packageSize: 1,
      packageUnit: "kg",
      url: "https://example.test/changed",
      access: "reverse",
    });
    const created: Product = makeProduct({
      ean: "333",
      name: "Café 500g",
      price: 16,
      listPrice: null,
      packageSize: 0.5,
      packageUnit: "kg",
      url: "https://example.test/new",
      access: "reverse",
    });

    const existingRows = [
      {
        ...productRow,
        id: 1,
        product_key: productKey(unchanged),
        name: unchanged.name,
        brand: unchanged.brand,
        ean: unchanged.ean,
        price: 25,
        list_price: 29,
        package_size: 5,
        package_unit: "kg",
        unit_price: 5,
        url: unchanged.url,
        image_url: null,
        access: "reverse",
      },
      {
        ...productRow,
        id: 2,
        product_key: productKey(changed),
        name: changed.name,
        ean: changed.ean,
        price: 8,
        list_price: null,
        package_size: 1,
        package_unit: "kg",
        unit_price: 8,
        url: changed.url,
        image_url: null,
        access: "reverse",
      },
    ];
    const db = new FakeD1((sql, _params, kind) => {
      if (
        kind === "all" &&
        sql.includes("FROM products WHERE chain_slug = ?")
      ) {
        return { results: existingRows };
      }
      if (kind === "all") return { results: [] };
      if (kind === "first") return null;
      return { success: true, meta: { changes: 1, last_row_id: 50 } };
    });
    const store = new D1SnapshotStore(db as unknown as D1Database);
    const stats = await store.saveChainCapture({
      runId: 1,
      nowIso: "2026-12-22T06:10:00.000Z",
      result: chainResult(),
      attempts: 2,
      terms: [
        {
          term: "arroz",
          products: [unchanged, changed, created],
          error: null,
          elapsedMs: 12.5,
        },
        {
          term: "erro",
          products: [],
          error: "tempo esgotado",
          elapsedMs: 5000,
        },
      ],
    });

    expect(stats).toEqual({
      inserted: 1,
      updated: 1,
      unchanged: 1,
      priceChanges: 1,
      historyWrites: 2,
    });
    const allSql = db.batchCalls.flat().map((entry) => entry.sql);
    expect(allSql.some((sql) => sql.includes("INSERT INTO products"))).toBe(
      true,
    );
    expect(allSql.some((sql) => sql.includes("UPDATE products SET"))).toBe(
      true,
    );
    expect(
      allSql.some((sql) => sql.includes("INSERT OR IGNORE INTO price_history")),
    ).toBe(true);
    expect(
      allSql.some((sql) => sql.includes("INSERT INTO capture_terms")),
    ).toBe(true);
    expect(
      allSql.some((sql) =>
        sql.includes("INSERT OR IGNORE INTO capture_term_products"),
      ),
    ).toBe(true);
    expect(
      allSql.some((sql) => sql.includes("UPDATE capture_run_chains SET")),
    ).toBe(true);
  });

  it("marca erro de rede e altera status da execução", async () => {
    const db = new FakeD1();
    const store = new D1SnapshotStore(db as unknown as D1Database);
    await store.markChainError(
      1,
      "saoluiz",
      "tempo esgotado",
      "2026-12-22T06:10:00.000Z",
      1200,
      2,
    );
    await store.setRunStatus(1, "failed", "2026-12-22T06:10:00.000Z", "boom");
    expect(db.calls.filter((call) => call.kind === "run")).toHaveLength(2);
    expect(db.calls[1]?.params).toContain("failed");
  });

  it("finaliza somente quando todas as redes terminaram", async () => {
    let phase = 0;
    const db = new FakeD1((sql, _params, kind) => {
      if (kind === "all" && sql.includes("GROUP BY status")) {
        return {
          results:
            phase === 0
              ? [{ status: "running", count: 1 }]
              : [
                  { status: "done", count: 2 },
                  { status: "error", count: 1 },
                ],
        };
      }
      if (kind === "first" && sql.includes("WHERE id = ?")) {
        return phase === 0
          ? runRow
          : {
              ...runRow,
              status: "completed",
              completed_at: "2026-12-22T06:20:00.000Z",
              published_at: "2026-12-22T06:20:00.000Z",
              chains_done: 2,
              chains_error: 1,
            };
      }
      return { success: true, meta: { changes: 1, last_row_id: 1 } };
    });
    const store = new D1SnapshotStore(db as unknown as D1Database);
    expect(
      await store.finalizeRunIfComplete(1, "2026-12-22T06:20:00.000Z"),
    ).toBeNull();
    phase = 1;
    const finalized = await store.finalizeRunIfComplete(
      1,
      "2026-12-22T06:20:00.000Z",
    );
    expect(finalized).toMatchObject({
      status: "completed",
      chainsDone: 2,
      chainsError: 1,
    });

    const emptyDb = new FakeD1((_sql, _params, kind) => {
      if (kind === "all") return { results: [] };
      if (kind === "first") return { ...runRow, total_chains: 0 };
      return { success: true, meta: { changes: 1, last_row_id: 1 } };
    });
    const failed = await new D1SnapshotStore(
      emptyDb as unknown as D1Database,
    ).finalizeRunIfComplete(1, "2026-12-22T06:20:00.000Z");
    expect(failed).toMatchObject({
      status: "failed",
      chainsDone: 0,
      lastError: "nenhuma rede concluiu a captura com sucesso",
    });

    const allErrorDb = new FakeD1((sql, _params, kind) => {
      if (kind === "all" && sql.includes("GROUP BY status")) {
        return { results: [{ status: "error", count: 2 }] };
      }
      if (kind === "first" && sql.includes("WHERE id = ?")) return runRow;
      return { success: true, meta: { changes: 1, last_row_id: 1 } };
    });
    const allError = await new D1SnapshotStore(
      allErrorDb as unknown as D1Database,
    ).finalizeRunIfComplete(1, "2026-12-22T06:20:00.000Z");
    expect(allError).toMatchObject({ status: "failed", chainsDone: 0 });
    expect(
      allErrorDb.calls.some(
        (call) =>
          call.kind === "run" && call.sql.includes("SET status = 'failed'"),
      ),
    ).toBe(true);
  });

  it("lê o snapshot publicado mais recente", async () => {
    const db = new FakeD1((_sql, _params, kind) => {
      if (kind === "first") {
        return {
          ...runRow,
          status: "completed",
          completed_at: "2026-12-22T06:20:00.000Z",
          published_at: "2026-12-22T06:20:00.000Z",
        };
      }
      if (kind === "all") {
        return {
          results: [
            {
              ...chainRow,
              status: "done",
              snapshot_json: JSON.stringify(chainResult()),
            },
            {
              ...chainRow,
              id: 12,
              chain_slug: "mateus",
              snapshot_json: "not-json",
            },
            { ...chainRow, id: 13, chain_slug: "vazio", snapshot_json: null },
          ],
        };
      }
      return { success: true, meta: { changes: 1, last_row_id: 1 } };
    });
    const store = new D1SnapshotStore(db as unknown as D1Database);
    const snapshot = await store.getLatestPublishedSnapshot();
    expect(snapshot).toMatchObject({
      runId: 1,
      runDate: "2026-12-22",
      capturedAt: "2026-12-22T06:20:00.000Z",
    });
    expect(snapshot?.chains).toHaveLength(1);
    // Leitura barata: 1 consulta para a execução publicada + 1 para as redes.
    expect(db.calls).toHaveLength(2);

    const none = new D1SnapshotStore(
      new FakeD1((_sql, _params, kind) =>
        kind === "first" ? null : { results: [] },
      ) as unknown as D1Database,
    );
    expect(await none.getLatestPublishedSnapshot()).toBeNull();
  });

  it("consulta termos e produtos do snapshot com e sem filtro de redes", async () => {
    const db = new FakeD1((sql, params, kind) => {
      if (params[0] === 999) return kind === "all" ? { results: [] } : null;
      if (kind === "all" && sql.includes("FROM capture_terms")) {
        return {
          results: [
            { chain_slug: "saoluiz", status: "error", error: "tempo esgotado" },
            { chain_slug: "mateus", status: "done", error: null },
          ],
        };
      }
      if (kind === "all" && sql.includes("FROM capture_term_products")) {
        return { results: [productRow] };
      }
      return kind === "all" ? { results: [] } : null;
    });
    const store = new D1SnapshotStore(db as unknown as D1Database);
    const data = await store.getSnapshotSearch(1, "arroz", ["saoluiz"]);
    expect(data.captured).toBe(true);
    expect(data.errors).toEqual({ saoluiz: "tempo esgotado" });
    expect(data.products).toHaveLength(1);
    expect(data.products[0]?.chainSlug).toBe("saoluiz");
    expect(data.products[0]?.packageUnit).toBe("kg");

    expect(data.capturedChains).toEqual(["saoluiz", "mateus"]);

    const missing = await store.getSnapshotSearch(999, "arroz", []);
    expect(missing).toEqual({
      captured: false,
      capturedChains: [],
      products: [],
      errors: {},
    });
  });

  it("preserva snapshot parcial/erro em markChainError", async () => {
    const db = new FakeD1();
    const store = new D1SnapshotStore(db as unknown as D1Database);
    const snapshot = chainResult({
      complete: false,
      total: null,
      found: 7,
      coverage: 7 / 12,
      error: "tempo esgotado",
      missing: [
        {
          itemId: "arroz",
          label: "Arroz",
          targetSize: 5,
          targetUnit: "kg",
          sizeLabel: "5 kg",
        },
      ],
    });
    await store.markChainError(
      1,
      "saoluiz",
      "tempo esgotado",
      "2026-12-22T06:10:00.000Z",
      1200,
      2,
      snapshot,
    );
    const call = db.calls.find((entry) => entry.kind === "run");
    expect(call?.sql).toContain("snapshot_json = CASE WHEN ?");
    expect(call?.sql).toContain("missing_json = CASE WHEN ?");
    expect(call?.params).toContain(JSON.stringify(snapshot));
    expect(call?.params).toContain(JSON.stringify(snapshot.missing));
    expect(call?.params).toContain(7);
  });

  it("recupera redes running stale: reenfileira ou marca erro após maxAttempts", async () => {
    const db = new FakeD1((sql, _params, kind) => {
      if (kind === "all" && sql.includes("status = 'running'")) {
        return {
          results: [
            { id: 10, attempts: 1 },
            { id: 11, attempts: 2 },
          ],
        };
      }
      return kind === "all"
        ? { results: [] }
        : kind === "first"
          ? null
          : { success: true, meta: { changes: 1, last_row_id: 1 } };
    });
    const store = new D1SnapshotStore(db as unknown as D1Database);
    const result = await store.recoverStaleChains(
      1,
      "2026-12-22T05:30:00.000Z",
      "2026-12-22T06:00:00.000Z",
      2,
    );
    expect(result).toEqual({ requeued: 1, failed: 1 });
    expect(db.batchCalls).toHaveLength(1);
    expect(
      db.batchCalls[0]?.some((s) => s.sql.includes("status = 'pending'")),
    ).toBe(true);
    expect(
      db.batchCalls[0]?.some((s) => s.sql.includes("status = 'error'")),
    ).toBe(true);
  });

  it("salva toda a captura em um único batch e mantém produto inalterado sem histórico", async () => {
    const unchanged = makeProduct({
      ean: "111",
      name: "Arroz 5kg",
      price: 25,
      packageSize: 5,
      packageUnit: "kg",
      url: "https://example.test/unchanged",
      collectedAt: "2026-12-23T06:00:00.000Z",
    });
    const existingRows = [
      {
        ...productRow,
        product_key: productKey(unchanged),
        name: unchanged.name,
        brand: unchanged.brand,
        ean: unchanged.ean,
        price: unchanged.price,
        list_price: unchanged.listPrice,
        package_size: unchanged.packageSize,
        package_unit: unchanged.packageUnit,
        unit_price: unchanged.unitPrice,
        url: unchanged.url,
        image_url: unchanged.imageUrl,
        access: unchanged.access,
        collected_at: "2026-12-22T06:00:00.000Z",
      },
    ];
    const db = new FakeD1((sql, _params, kind) => {
      if (
        kind === "all" &&
        sql.includes("FROM products WHERE chain_slug = ?")
      ) {
        return { results: existingRows };
      }
      if (kind === "all") return { results: [] };
      if (kind === "first") return null;
      return { success: true, meta: { changes: 1, last_row_id: 50 } };
    });
    const store = new D1SnapshotStore(db as unknown as D1Database);
    const stats = await store.saveChainCapture({
      runId: 1,
      nowIso: "2026-12-23T06:10:00.000Z",
      result: chainResult(),
      attempts: 1,
      terms: [
        {
          term: "arroz",
          products: [unchanged],
          error: null,
          elapsedMs: 1,
        },
      ],
    });
    expect(stats).toMatchObject({
      inserted: 0,
      updated: 0,
      unchanged: 1,
      historyWrites: 0,
    });
    expect(db.batchCalls).toHaveLength(1);
    const batchSql = db.batchCalls[0]?.map((entry) => entry.sql) ?? [];
    expect(
      batchSql.some((sql) => sql.includes("UPDATE products SET collected_at")),
    ).toBe(true);
    expect(batchSql.some((sql) => sql.includes("price_history"))).toBe(false);
  });

  it("re-semeia redes quando a execução diária existente está sem linhas", async () => {
    let countPhase = 0;
    const db = new FakeD1((sql, _params, kind) => {
      if (kind === "first" && sql.includes("WHERE run_date = ?")) {
        return { ...runRow, total_chains: 0 };
      }
      if (kind === "first" && sql.includes("COUNT(*) as count")) {
        countPhase += 1;
        return { count: 0 };
      }
      if (kind === "all") return { results: [] };
      return { success: true, meta: { changes: 1, last_row_id: 1 } };
    });
    const store = new D1SnapshotStore(db as unknown as D1Database);
    const run = await store.getOrCreateDailyRun(
      "2026-12-22",
      "2026-12-22T06:00:00.000Z",
      [
        {
          slug: "saoluiz",
          name: "São Luiz",
          city: "Fortaleza",
          marketName: null,
        },
        { slug: "mateus", name: "Grupo Mateus", city: null, marketName: null },
      ],
    );
    expect(countPhase).toBe(1);
    expect(run.totalChains).toBe(2);
    expect(db.batchCalls).toHaveLength(1);
    expect(db.batchCalls[0]).toHaveLength(3);
  });

  it("conta chamadas D1 individuais e batch único no orçamento", async () => {
    const db = new FakeD1((_sql, _params, kind) =>
      kind === "all" ? { results: [] } : null,
    );
    const budget = new SubrequestCounter(10);
    const wrapped = withD1SubrequestBudget(db as unknown as D1Database, budget);
    const stmt = wrapped.prepare("SELECT 1");
    await stmt.all();
    await wrapped.prepare("UPDATE x SET y = ?").bind(1).run();
    await wrapped.batch([
      wrapped.prepare("INSERT 1"),
      wrapped.prepare("INSERT 2"),
    ]);
    expect(budget.used).toBe(1 + 1 + 1);
    // O batch não conta as statements internas separadamente.
    expect(db.calls).toHaveLength(4);
  });

  it("retorna status da última execução e snapshot publicado", async () => {
    const published = {
      ...runRow,
      status: "completed",
      completed_at: "2026-12-22T06:20:00.000Z",
      published_at: "2026-12-22T06:20:00.000Z",
      chains_done: 1,
    };
    const db = new FakeD1((_sql, _params, kind) => {
      if (kind === "first") return published;
      if (kind === "all") {
        return {
          results: [
            { ...chainRow, status: "done" },
            { ...chainRow, id: 11, status: "error" },
            { ...chainRow, id: 12, status: "pending" },
            { ...chainRow, id: 13, status: "running" },
          ],
        };
      }
      return { success: true, meta: { changes: 1, last_row_id: 1 } };
    });
    const store = new D1SnapshotStore(db as unknown as D1Database);
    const status = await store.getStatus();
    expect(status.snapshot).toEqual({
      available: true,
      runId: 1,
      runDate: "2026-12-22",
      capturedAt: "2026-12-22T06:20:00.000Z",
      publishedAt: "2026-12-22T06:20:00.000Z",
    });
    expect(status.lastRun).toMatchObject({
      chainsDone: 1,
      chainsError: 1,
      chainsPending: 1,
      chainsRunning: 1,
    });

    const empty = new D1SnapshotStore(
      new FakeD1((_sql, _params, kind) =>
        kind === "first" ? null : { results: [] },
      ) as unknown as D1Database,
    );
    expect(await empty.getStatus()).toEqual({
      snapshot: {
        available: false,
        runId: null,
        runDate: null,
        capturedAt: null,
        publishedAt: null,
      },
      lastRun: null,
    });
  });

  it("aplica retenção removendo execuções antigas e histórico vencido", async () => {
    const db = new FakeD1((sql, _params, kind) => {
      if (kind === "first") return { id: 2 };
      if (kind === "all") return { results: [{ id: 1 }] };
      if (kind === "run" && sql.includes("DELETE FROM price_history")) {
        return { success: true, meta: { changes: 3, last_row_id: 1 } };
      }
      return { success: true, meta: { changes: 1, last_row_id: 1 } };
    });
    const store = new D1SnapshotStore(db as unknown as D1Database);
    const result = await store.purgeOldData("2026-11-01T00:00:00.000Z");
    expect(result).toEqual({ runs: 1, history: 3 });
    expect(db.batchCalls).toHaveLength(1);
    expect(db.batchCalls[0]).toHaveLength(4);
  });
});
