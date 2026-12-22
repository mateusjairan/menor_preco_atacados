import { describe, expect, it } from "vitest";

import { BASKET_ITEMS } from "../shared/basket";
import { MONITORED_TERMS } from "../shared/terms";
import type { Product } from "../shared/types";
import { AdapterError, BaseAdapter } from "../src/adapters/base";
import { buildBasketChainResultFromChoices } from "../src/basket";
import {
  captureChainSnapshot,
  D1_SUBREQUEST_RESERVE,
  fortalezaDate,
  runCaptureTick,
  runScheduledCapture,
} from "../src/capture";
import { CHAINS_BY_SLUG, type ChainConfig } from "../src/config";
import { productKey, termKey } from "../src/snapshot-store";
import { makeConfig, makeProduct } from "./helpers";
import { MemorySnapshotStore } from "./memory-store";

const ITEM_CATALOG: Record<
  string,
  {
    name: string;
    packageSize: number;
    packageUnit: "kg" | "l" | "un";
    price: number;
  }
> = {
  arroz: {
    name: "Arroz Tipo 1 5kg",
    packageSize: 5,
    packageUnit: "kg",
    price: 25,
  },
  feijao: {
    name: "Feijão Carioca 1kg",
    packageSize: 1,
    packageUnit: "kg",
    price: 8,
  },
  oleo: {
    name: "Óleo de Soja 900ml",
    packageSize: 0.9,
    packageUnit: "l",
    price: 6,
  },
  acucar: {
    name: "Açúcar Refinado 5kg",
    packageSize: 5,
    packageUnit: "kg",
    price: 18,
  },
  cafe: {
    name: "Café Torrado e Moído 500g",
    packageSize: 0.5,
    packageUnit: "kg",
    price: 16,
  },
  leite: {
    name: "Leite Integral UHT 1L",
    packageSize: 1,
    packageUnit: "l",
    price: 5,
  },
  macarrao: {
    name: "Macarrão Espaguete 500g",
    packageSize: 0.5,
    packageUnit: "kg",
    price: 4,
  },
  farinha: {
    name: "Farinha de Trigo 1kg",
    packageSize: 1,
    packageUnit: "kg",
    price: 5,
  },
  ovos: {
    name: "Ovos Brancos 12 Unidades",
    packageSize: 12,
    packageUnit: "un",
    price: 12,
  },
  pao: {
    name: "Pão Francês 500g",
    packageSize: 0.5,
    packageUnit: "kg",
    price: 7,
  },
  sal: {
    name: "Sal Refinado Iodado 1kg",
    packageSize: 1,
    packageUnit: "kg",
    price: 3,
  },
  manteiga: {
    name: "Manteiga com Sal 200g",
    packageSize: 0.2,
    packageUnit: "kg",
    price: 10,
  },
};

const EXTRA_TERMS: Record<string, { name: string; price: number }> = {
  "leite integral 1l": { name: "Leite Integral 1L", price: 5.5 },
  "arroz 5kg": { name: "Arroz Tipo 1 5kg", price: 26 },
  detergente: { name: "Detergente Neutro 500ml", price: 3.49 },
  "café 500g": { name: "Café Torrado 500g", price: 17 },
  "coca cola 2l": { name: "Coca-Cola 2L", price: 9.99 },
};

function catalogFor(
  chain: ChainConfig,
  priceFactor = 1,
): Record<string, Product[]> {
  const catalog: Record<string, Product[]> = {};
  for (const item of BASKET_ITEMS) {
    const entry = ITEM_CATALOG[item.id]!;
    catalog[item.searchTerm] = [
      makeProduct({
        chain: chain.name,
        chainSlug: chain.slug,
        name: entry.name,
        price: Math.round(entry.price * priceFactor * 100) / 100,
        packageSize: entry.packageSize,
        packageUnit: entry.packageUnit,
        url: `https://example.test/${chain.slug}/${item.id}`,
        access: "reverse",
      }),
    ];
  }
  for (const term of MONITORED_TERMS) {
    const extra = EXTRA_TERMS[term];
    if (!extra || catalog[term]) continue;
    catalog[term] = [
      makeProduct({
        chain: chain.name,
        chainSlug: chain.slug,
        name: extra.name,
        price: Math.round(extra.price * priceFactor * 100) / 100,
        packageSize: 0.5,
        packageUnit: "l",
        url: `https://example.test/${chain.slug}/${termKey(term)}`,
        access: "reverse",
      }),
    ];
  }
  return catalog;
}

class CatalogAdapter extends BaseAdapter {
  calls: string[] = [];
  closed = false;

  constructor(
    chain: ChainConfig,
    private readonly options: {
      catalog?: Record<string, Product[]>;
      failOnce?: Set<string>;
      missingOnce?: Set<string>;
      alwaysError?: string;
      alwaysErrorTerms?: Set<string>;
    } = {},
  ) {
    super(chain);
  }

  async fetch(term: string): Promise<Product[]> {
    this.calls.push(term);
    if (this.options.alwaysError) {
      throw new AdapterError(this.options.alwaysError);
    }
    if (this.options.alwaysErrorTerms?.has(term)) {
      throw new AdapterError("bloqueio temporário");
    }
    if (this.options.failOnce?.has(term)) {
      this.options.failOnce.delete(term);
      throw new AdapterError("bloqueio temporário");
    }
    if (this.options.missingOnce?.has(term)) {
      this.options.missingOnce.delete(term);
      return [];
    }
    return this.options.catalog?.[term] ?? [];
  }

  close(): void {
    this.closed = true;
  }
}

function chainConfig(slug: string): ChainConfig {
  const chain = CHAINS_BY_SLUG.get(slug);
  if (!chain) throw new Error(`rede ausente: ${slug}`);
  return chain;
}

describe("captura agendada", () => {
  it("reserva 10 chamadas D1 no orçamento total de 42", () => {
    expect(D1_SUBREQUEST_RESERVE).toBe(10);
  });

  it("calcula a data local de Fortaleza (UTC-3)", () => {
    expect(fortalezaDate(new Date("2026-12-22T02:00:00.000Z"))).toBe(
      "2026-12-21",
    );
    expect(fortalezaDate(new Date("2026-12-22T06:00:00.000Z"))).toBe(
      "2026-12-22",
    );
  });

  it("captura 12 itens + termos monitorados e persiste o snapshot", async () => {
    const chain = chainConfig("saoluiz");
    const adapter = new CatalogAdapter(chain, { catalog: catalogFor(chain) });
    const outcome = await captureChainSnapshot(chain, makeConfig(), adapter, {
      sleep: async () => undefined,
      random: () => 0,
    });

    expect(outcome.result.complete).toBe(true);
    expect(outcome.result.found).toBe(12);
    expect(outcome.result.total).toBe(119);
    expect(outcome.result.error).toBeNull();
    expect(outcome.attempts).toBe(1);
    expect(outcome.stats.fetches).toBe(MONITORED_TERMS.length);
    expect(outcome.terms).toHaveLength(MONITORED_TERMS.length);
    expect(outcome.terms.map((term) => term.term)).toContain("detergente");
    expect(adapter.calls).toHaveLength(17);
    expect(adapter.closed).toBe(true);
  });

  it("faz retry com backoff exponencial e jitter em falha transitória", async () => {
    const chain = chainConfig("atacadao");
    const sleeps: number[] = [];
    const adapter = new CatalogAdapter(chain, {
      catalog: catalogFor(chain),
      failOnce: new Set(["arroz"]),
    });
    const outcome = await captureChainSnapshot(chain, makeConfig(), adapter, {
      maxAttempts: 2,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      random: () => 0.5,
    });

    expect(outcome.result.complete).toBe(true);
    expect(outcome.attempts).toBe(2);
    expect(sleeps).toEqual([375]);
    expect(adapter.calls.filter((term) => term === "arroz")).toHaveLength(2);
  });

  it("repete apenas o item que faltou na primeira tentativa", async () => {
    const chain = chainConfig("atacadao");
    const sleeps: number[] = [];
    const adapter = new CatalogAdapter(chain, {
      catalog: catalogFor(chain),
      missingOnce: new Set(["acucar"]),
    });
    const outcome = await captureChainSnapshot(chain, makeConfig(), adapter, {
      maxAttempts: 2,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      random: () => 0,
    });

    expect(outcome.result.complete).toBe(true);
    expect(outcome.attempts).toBe(2);
    expect(adapter.calls.filter((term) => term === "acucar")).toHaveLength(2);
    expect(sleeps).toHaveLength(1);
  });

  it("erro definitivo de uma rede não derruba as outras e gera parcial", async () => {
    const store = new MemorySnapshotStore();
    const goodChain = chainConfig("atacadao");
    const badChain = chainConfig("saoluiz");
    const goodAdapter = new CatalogAdapter(goodChain, {
      catalog: catalogFor(goodChain),
    });
    const badAdapter = new CatalogAdapter(badChain, {
      alwaysError: "bloqueio temporário",
    });
    const env = {
      SNAPSHOT_STORE: store,
      CAPTURE_BATCH_SIZE: "2",
      CAPTURE_MAX_ATTEMPTS: "1",
      CAPTURE_MAX_SUBREQUESTS: "80",
    };
    const tick = await runCaptureTick(env, {
      chains: [goodChain, badChain],
      now: new Date("2026-12-22T06:00:00.000Z"),
      adapterFactory: (chain) =>
        chain.slug === "saoluiz" ? badAdapter : goodAdapter,
      sleep: async () => undefined,
      random: () => 0,
    });

    expect(tick.status).toBe("completed");
    expect(tick.completedRun).toBe(true);
    expect(tick.processedChains).toHaveLength(2);
    expect(tick.processedChains[0]?.complete).toBe(true);
    expect(tick.processedChains[1]?.error).toBe("bloqueio temporário");
    expect(tick.processedChains[1]?.found).toBe(0);

    const snapshot = await store.getLatestPublishedSnapshot();
    expect(snapshot?.chains).toHaveLength(2);
    const good = snapshot?.chains.find(
      (chain) => chain.chainSlug === "atacadao",
    );
    const bad = snapshot?.chains.find((chain) => chain.chainSlug === "saoluiz");
    expect(good?.complete).toBe(true);
    expect(bad?.complete).toBe(false);
    expect(bad?.total).toBeNull();
    expect(bad?.error).toBe("bloqueio temporário");
  });

  it("isola erro de termo extra, tenta só o termo com falha e publica a cesta", async () => {
    const chain = chainConfig("atacadao");
    const adapter = new CatalogAdapter(chain, {
      catalog: catalogFor(chain),
      alwaysErrorTerms: new Set(["detergente"]),
    });
    const outcome = await captureChainSnapshot(chain, makeConfig(), adapter, {
      maxAttempts: 2,
      sleep: async () => undefined,
      random: () => 0,
    });

    expect(outcome.result.complete).toBe(true);
    expect(outcome.result.found).toBe(12);
    expect(outcome.result.error).toBeNull();
    expect(outcome.attempts).toBe(2);
    expect(adapter.calls.filter((term) => term === "detergente")).toHaveLength(
      2,
    );
    expect(adapter.calls.filter((term) => term === "arroz")).toHaveLength(1);
    const detergent = outcome.terms.find((term) => term.term === "detergente");
    expect(detergent?.error).toBe("bloqueio temporário");
    expect(detergent?.products).toEqual([]);

    const store = new MemorySnapshotStore();
    const tick = await runCaptureTick(
      { SNAPSHOT_STORE: store, CAPTURE_MAX_ATTEMPTS: "2" },
      {
        chains: [chain],
        now: new Date("2026-12-22T06:00:00.000Z"),
        adapterFactory: () => adapter,
        sleep: async () => undefined,
        random: () => 0,
      },
    );
    expect(tick.status).toBe("completed");
    expect(tick.processedChains[0]).toMatchObject({
      chainSlug: "atacadao",
      complete: true,
      error: null,
    });
    const snapshot = await store.getLatestPublishedSnapshot();
    expect(snapshot?.chains[0]?.complete).toBe(true);
    const term = [...store.terms.values()].find(
      (entry) =>
        entry.chainSlug === chain.slug && entry.termKey === "detergente",
    );
    expect(term).toMatchObject({
      status: "error",
      error: "bloqueio temporário",
    });
  });

  it("limita a quantidade de produtos salvos por termo", async () => {
    const chain = chainConfig("atacadao");
    const catalog = catalogFor(chain);
    catalog.detergente = Array.from({ length: 10 }, (_, index) =>
      makeProduct({
        chain: chain.name,
        chainSlug: chain.slug,
        name: `Detergente Neutro ${index + 1} 500ml`,
        ean: `det-${index}`,
        price: 3 + index * 0.1,
        packageSize: 500,
        packageUnit: "ml",
        url: `https://example.test/detergente/${index}`,
        access: "reverse",
      }),
    );
    const adapter = new CatalogAdapter(chain, { catalog });
    const outcome = await captureChainSnapshot(chain, makeConfig(), adapter, {
      maxProductsPerTerm: 6,
      sleep: async () => undefined,
    });
    const detergent = outcome.terms.find((term) => term.term === "detergente");
    expect(detergent?.products).toHaveLength(6);
  });

  it("recupera rede running stale no início do tick e volta a capturar", async () => {
    const store = new MemorySnapshotStore();
    const chain = chainConfig("atacadao");
    const now = new Date("2026-12-22T06:00:00.000Z");
    const run = await store.getOrCreateDailyRun(
      "2026-12-22",
      now.toISOString(),
      [{ slug: chain.slug, name: chain.name, city: null, marketName: null }],
    );
    await store.claimPendingChains(run.id, 1, now.toISOString());
    expect(store.chains[0]?.status).toBe("running");

    const tick = await runCaptureTick(
      {
        SNAPSHOT_STORE: store,
        CAPTURE_STALE_MINUTES: "30",
        CAPTURE_MAX_ATTEMPTS: "2",
      },
      {
        chains: [chain],
        now: new Date("2026-12-22T06:31:00.000Z"),
        adapterFactory: () =>
          new CatalogAdapter(chain, { catalog: catalogFor(chain) }),
        sleep: async () => undefined,
        random: () => 0,
      },
    );

    expect(tick.recovered).toEqual({ requeued: 1, failed: 0 });
    expect(tick.status).toBe("completed");
    expect(tick.processedChains.map((entry) => entry.chainSlug)).toEqual([
      "atacadao",
    ]);
    expect(store.chains[0]?.attempts).toBe(2);
  });

  it("marca execução toda em erro como failed e preserva o snapshot anterior", async () => {
    const store = new MemorySnapshotStore();
    const chain = chainConfig("atacadao");
    const previousNow = "2026-12-21T06:00:00.000Z";
    const previousRun = await store.getOrCreateDailyRun(
      "2026-12-21",
      previousNow,
      [{ slug: chain.slug, name: chain.name, city: null, marketName: null }],
    );
    await store.claimPendingChains(previousRun.id, 1, previousNow);
    const goodAdapter = new CatalogAdapter(chain, {
      catalog: catalogFor(chain),
    });
    const previousOutcome = await captureChainSnapshot(
      chain,
      makeConfig(),
      goodAdapter,
      { sleep: async () => undefined },
    );
    await store.saveChainCapture({
      runId: previousRun.id,
      nowIso: previousNow,
      result: previousOutcome.result,
      terms: previousOutcome.terms,
      attempts: 1,
    });
    await store.finalizeRunIfComplete(previousRun.id, previousNow);
    const previousSnapshot = await store.getLatestPublishedSnapshot();
    expect(previousSnapshot?.runId).toBe(previousRun.id);

    const tick = await runCaptureTick(
      {
        SNAPSHOT_STORE: store,
        CAPTURE_MAX_ATTEMPTS: "1",
        CAPTURE_MAX_SUBREQUESTS: "80",
      },
      {
        chains: [chain],
        now: new Date("2026-12-22T06:00:00.000Z"),
        adapterFactory: () =>
          new CatalogAdapter(chain, { alwaysError: "bloqueio temporário" }),
        sleep: async () => undefined,
        random: () => 0,
      },
    );

    expect(tick.status).toBe("failed");
    expect(tick.completedRun).toBe(false);
    expect(tick.error).toContain("nenhuma rede");
    expect(store.runs[1]?.status).toBe("failed");
    const published = await store.getLatestPublishedSnapshot();
    expect(published?.runId).toBe(previousRun.id);
    expect(published?.capturedAt).toBe(previousSnapshot?.capturedAt);
  });

  it("processa um lote por tick, finaliza e publica só ao completar", async () => {
    const store = new MemorySnapshotStore();
    const now = new Date("2026-12-22T06:00:00.000Z");
    const chains = [
      chainConfig("atacadao"),
      chainConfig("saoluiz"),
      chainConfig("mateus"),
    ];
    const env = {
      SNAPSHOT_STORE: store,
      CAPTURE_BATCH_SIZE: "1",
      CAPTURE_RETENTION_DAYS: "45",
      CAPTURE_MAX_ATTEMPTS: "1",
    };
    const runTick = () =>
      runCaptureTick(env, {
        chains,
        now,
        adapterFactory: (chain) =>
          new CatalogAdapter(chain, { catalog: catalogFor(chain) }),
        sleep: async () => undefined,
        random: () => 0,
      });

    const first = await runTick();
    expect(first.status).toBe("running");
    expect(first.processedChains.map((chain) => chain.chainSlug)).toEqual([
      "atacadao",
    ]);
    expect(first.pendingAfter).toBe(2);
    expect(await store.getLatestPublishedSnapshot()).toBeNull();

    const second = await runTick();
    expect(second.status).toBe("running");
    expect(second.processedChains.map((chain) => chain.chainSlug)).toEqual([
      "saoluiz",
    ]);
    expect(second.completedRun).toBe(false);
    expect(await store.getLatestPublishedSnapshot()).toBeNull();

    const third = await runTick();
    expect(third.status).toBe("completed");
    expect(third.processedChains.map((chain) => chain.chainSlug)).toEqual([
      "mateus",
    ]);
    expect(third.pendingAfter).toBe(0);
    expect(third.completedRun).toBe(true);
    expect(third.purge).toBeDefined();

    const snapshot = await store.getLatestPublishedSnapshot();
    expect(snapshot?.chains.map((chain) => chain.chainSlug)).toEqual([
      "atacadao",
      "saoluiz",
      "mateus",
    ]);
    expect(snapshot?.capturedAt).toBeTruthy();
    expect(store.runs[0]?.status).toBe("completed");
    expect(store.chains.every((chain) => chain.status === "done")).toBe(true);

    const fourth = await runTick();
    expect(fourth.status).toBe("already_completed");
    expect(fourth.processedChains).toEqual([]);
  });

  it("é idempotente ao reprocessar a mesma rede e registra histórico só na mudança", async () => {
    const store = new MemorySnapshotStore();
    const chain = chainConfig("atacadao");
    const now = "2026-12-22T06:00:00.000Z";
    const run1 = await store.getOrCreateDailyRun("2026-12-22", now, [
      { slug: chain.slug, name: chain.name, city: null, marketName: null },
    ]);
    await store.claimPendingChains(run1.id, 1, now);

    const adapter1 = new CatalogAdapter(chain, { catalog: catalogFor(chain) });
    const outcome1 = await captureChainSnapshot(chain, makeConfig(), adapter1, {
      sleep: async () => undefined,
    });
    const stats1 = await store.saveChainCapture({
      runId: run1.id,
      nowIso: now,
      result: outcome1.result,
      terms: outcome1.terms,
      attempts: 1,
    });
    expect(stats1.inserted).toBeGreaterThan(0);
    expect(stats1.historyWrites).toBe(stats1.inserted);
    const historyAfterFirst = store.history.length;
    const productsAfterFirst = store.products.length;

    // Reprocessar a mesma rede/execução com os mesmos preços não reescreve nem
    // duplica histórico.
    const statsRepeat = await store.saveChainCapture({
      runId: run1.id,
      nowIso: now,
      result: outcome1.result,
      terms: outcome1.terms,
      attempts: 1,
    });
    expect(statsRepeat.inserted).toBe(0);
    expect(statsRepeat.updated).toBe(0);
    expect(statsRepeat.unchanged).toBe(productsAfterFirst);
    expect(statsRepeat.historyWrites).toBe(0);
    expect(store.history).toHaveLength(historyAfterFirst);

    // Próximo dia com preço maior registra atualização + histórico.
    const nextDayNow = "2026-12-23T06:00:00.000Z";
    const run2 = await store.getOrCreateDailyRun("2026-12-23", nextDayNow, [
      { slug: chain.slug, name: chain.name, city: null, marketName: null },
    ]);
    await store.claimPendingChains(run2.id, 1, nextDayNow);
    const adapter2 = new CatalogAdapter(chain, {
      catalog: catalogFor(chain, 1.1),
    });
    const outcome2 = await captureChainSnapshot(chain, makeConfig(), adapter2, {
      sleep: async () => undefined,
    });
    const stats2 = await store.saveChainCapture({
      runId: run2.id,
      nowIso: nextDayNow,
      result: outcome2.result,
      terms: outcome2.terms,
      attempts: 1,
    });
    expect(stats2.inserted).toBe(0);
    expect(stats2.updated).toBeGreaterThan(0);
    expect(stats2.priceChanges).toBeGreaterThan(0);
    expect(stats2.historyWrites).toBe(stats2.priceChanges);
    expect(store.history.length).toBeGreaterThan(historyAfterFirst);
    expect(store.products).toHaveLength(productsAfterFirst);

    // Finaliza execuções e aplica retenção preservando o snapshot mais recente.
    await store.finalizeRunIfComplete(run1.id, now);
    await store.finalizeRunIfComplete(run2.id, nextDayNow);
    const purge = await store.purgeOldData("2026-12-23T00:00:00.000Z");
    expect(purge.runs).toBe(1);
    expect(store.runs.map((run) => run.id)).toEqual([run2.id]);
    expect(
      store.history.every(
        (entry) => entry.recordedAt >= "2026-12-23T00:00:00.000Z",
      ),
    ).toBe(true);
  });

  it("preserva snapshot parcial via markChainError quando a gravação falha", async () => {
    const store = new MemorySnapshotStore();
    const chain = chainConfig("atacadao");
    store.saveChainCapture = async () => {
      throw new Error("batch falhou");
    };
    const tick = await runCaptureTick(
      { SNAPSHOT_STORE: store },
      {
        chains: [chain],
        now: new Date("2026-12-22T06:00:00.000Z"),
        adapterFactory: () =>
          new CatalogAdapter(chain, { catalog: catalogFor(chain) }),
        sleep: async () => undefined,
        random: () => 0,
      },
    );

    expect(tick.status).toBe("failed");
    expect(tick.processedChains[0]).toMatchObject({
      error: "batch falhou",
      complete: true,
      found: 12,
    });
    expect(store.chains[0]?.status).toBe("error");
    expect(store.chains[0]?.snapshot).toMatchObject({
      complete: true,
      found: 12,
      error: "batch falhou",
    });
  });

  it("retorna erro amigável sem DB e o scheduled nunca lança", async () => {
    const noStore = await runCaptureTick(
      {},
      {
        now: new Date("2026-12-22T06:00:00.000Z"),
      },
    );
    expect(noStore.status).toBe("no_store");
    expect(noStore.error).toContain("DB");

    const env = {
      SNAPSHOT_STORE: {
        getOrCreateDailyRun: async () => {
          throw new Error("d1 fora do ar");
        },
      },
    } as never;
    const scheduled = await runScheduledCapture(env, {
      now: new Date("2026-12-22T06:00:00.000Z"),
    });
    expect(scheduled.status).toBe("error");
    expect(scheduled.error).toContain("d1 fora do ar");
  });

  it("buildBasketChainResultFromChoices nunca soma item ausente como zero", () => {
    const chain = chainConfig("atacadao");
    const result = buildBasketChainResultFromChoices(
      chain,
      new Map(),
      BASKET_ITEMS,
      "tempo esgotado",
      10,
    );
    expect(result.complete).toBe(false);
    expect(result.total).toBeNull();
    expect(result.found).toBe(0);
    expect(result.missing).toHaveLength(12);
    expect(result.error).toBe("tempo esgotado");
  });

  it("chave de produto prioriza EAN e depois URL", () => {
    const withEan = makeProduct({ ean: "123", url: "https://a.test/1" });
    const withUrl = makeProduct({ ean: null, url: "https://a.test/1" });
    expect(productKey(withEan)).toBe("ean:123");
    expect(productKey(withUrl)).toBe("url:https://a.test/1");
  });
});
