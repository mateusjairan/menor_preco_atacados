import type {
  BasketChainResult,
  CaptureRunStatus,
  Product,
  SnapshotRunSummary,
} from "../shared/types";
import {
  type CaptureRunChainRecord,
  type CaptureRunRecord,
  type ChainCaptureInput,
  type ChainSeed,
  type ProductUpsertStats,
  type PublishedSnapshot,
  productKey,
  type SnapshotSearchData,
  type SnapshotStore,
  type SnapshotStoreStatus,
  termKey,
} from "../src/snapshot-store";

interface StoredRun extends CaptureRunRecord {
  created_at: string;
  updated_at: string;
}

interface StoredChain extends CaptureRunChainRecord {
  snapshot: BasketChainResult | null;
  updatedAt?: string;
}

interface StoredProduct {
  id: number;
  chainSlug: string;
  chainName: string;
  productKey: string;
  product: Product;
}

interface StoredHistory {
  runId: number | null;
  productId: number;
  chainSlug: string;
  productKey: string;
  price: number;
  listPrice: number | null;
  unitPrice: number | null;
  recordedAt: string;
}

interface StoredTerm {
  runId: number;
  chainSlug: string;
  termKey: string;
  term: string;
  status: "done" | "error";
  error: string | null;
  elapsedMs: number;
  products: Product[];
}

export class MemorySnapshotStore implements SnapshotStore {
  runs: StoredRun[] = [];
  chains: StoredChain[] = [];
  products: StoredProduct[] = [];
  history: StoredHistory[] = [];
  terms: Map<string, StoredTerm> = new Map();
  purgeCalls: string[] = [];
  private nextRunId = 1;
  private nextChainId = 1;
  private nextProductId = 1;

  private findRun(runId: number): StoredRun {
    const run = this.runs.find((entry) => entry.id === runId);
    if (!run) throw new Error(`run ${runId} não encontrado`);
    return run;
  }

  private termMapKey(runId: number, chainSlug: string, key: string): string {
    return `${runId}|${chainSlug}|${key}`;
  }

  async getOrCreateDailyRun(
    runDate: string,
    nowIso: string,
    chains: ChainSeed[],
  ): Promise<CaptureRunRecord> {
    const existing = this.runs.find((run) => run.runDate === runDate);
    if (existing) {
      const hasChains = this.chains.some(
        (chain) => chain.runId === existing.id,
      );
      if (!hasChains && chains.length > 0) {
        for (const chain of chains) {
          this.chains.push({
            id: this.nextChainId++,
            runId: existing.id,
            chainSlug: chain.slug,
            chainName: chain.name,
            city: chain.city,
            marketName: chain.marketName,
            status: "pending",
            attempts: 0,
            error: null,
            elapsedMs: 0,
            snapshot: null,
          });
        }
        existing.totalChains = chains.length;
        existing.updated_at = nowIso;
      }
      return { ...existing };
    }
    const run: StoredRun = {
      id: this.nextRunId++,
      runDate,
      status: "running",
      startedAt: nowIso,
      completedAt: null,
      publishedAt: null,
      totalChains: chains.length,
      chainsDone: 0,
      chainsError: 0,
      lastError: null,
      created_at: nowIso,
      updated_at: nowIso,
    };
    this.runs.push(run);
    for (const chain of chains) {
      this.chains.push({
        id: this.nextChainId++,
        runId: run.id,
        chainSlug: chain.slug,
        chainName: chain.name,
        city: chain.city,
        marketName: chain.marketName,
        status: "pending",
        attempts: 0,
        error: null,
        elapsedMs: 0,
        snapshot: null,
      });
    }
    return { ...run };
  }

  async claimPendingChains(
    runId: number,
    limit: number,
    nowIso: string,
  ): Promise<CaptureRunChainRecord[]> {
    const claimed: CaptureRunChainRecord[] = [];
    const pending = this.chains.filter(
      (chain) => chain.runId === runId && chain.status === "pending",
    );
    for (const chain of pending.slice(0, Math.max(1, limit))) {
      chain.status = "running";
      chain.attempts += 1;
      chain.elapsedMs = 0;
      chain.updatedAt = nowIso;
      claimed.push({ ...chain });
    }
    if (claimed.length > 0) {
      const run = this.findRun(runId);
      run.updated_at = nowIso;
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

    const upsert = (product: Product): StoredProduct => {
      const key = productKey(product);
      const existing = this.products.find(
        (entry) =>
          entry.chainSlug === result.chainSlug && entry.productKey === key,
      );
      if (!existing) {
        const stored: StoredProduct = {
          id: this.nextProductId++,
          chainSlug: result.chainSlug,
          chainName: result.chain,
          productKey: key,
          product: { ...product },
        };
        this.products.push(stored);
        stats.inserted += 1;
        stats.historyWrites += 1;
        this.history.push({
          runId,
          productId: stored.id,
          chainSlug: result.chainSlug,
          productKey: key,
          price: product.price,
          listPrice: product.listPrice,
          unitPrice: product.unitPrice,
          recordedAt: nowIso,
        });
        return stored;
      }
      const previous = existing.product;
      const priceChanged =
        previous.price !== product.price ||
        previous.listPrice !== product.listPrice ||
        previous.unitPrice !== product.unitPrice;
      const changed =
        priceChanged ||
        previous.name !== product.name ||
        previous.brand !== product.brand ||
        previous.ean !== product.ean ||
        previous.packageSize !== product.packageSize ||
        previous.packageUnit !== product.packageUnit ||
        previous.url !== product.url ||
        previous.imageUrl !== product.imageUrl ||
        previous.access !== product.access;
      if (!changed) {
        stats.unchanged += 1;
        existing.product = {
          ...existing.product,
          collectedAt: product.collectedAt,
        };
        return existing;
      }
      stats.updated += 1;
      existing.product = { ...product };
      existing.chainName = result.chain;
      if (priceChanged) {
        stats.priceChanges += 1;
        const duplicate = this.history.some(
          (entry) => entry.runId === runId && entry.productId === existing.id,
        );
        if (!duplicate) {
          stats.historyWrites += 1;
          this.history.push({
            runId,
            productId: existing.id,
            chainSlug: result.chainSlug,
            productKey: key,
            price: product.price,
            listPrice: product.listPrice,
            unitPrice: product.unitPrice,
            recordedAt: nowIso,
          });
        }
      }
      return existing;
    };

    const productsByKey = new Map<string, Product>();
    for (const term of terms) {
      for (const product of term.products) {
        const key = productKey(product);
        if (!productsByKey.has(key)) productsByKey.set(key, product);
      }
    }
    for (const product of productsByKey.values()) upsert(product);

    for (const term of terms) {
      const key = termKey(term.term);
      const mapKey = this.termMapKey(runId, result.chainSlug, key);
      this.terms.set(mapKey, {
        runId,
        chainSlug: result.chainSlug,
        termKey: key,
        term: term.term,
        status: term.error ? "error" : "done",
        error: term.error,
        elapsedMs: term.elapsedMs,
        products: term.products.map((product) => ({ ...product })),
      });
    }

    const chain = this.chains.find(
      (entry) => entry.runId === runId && entry.chainSlug === result.chainSlug,
    );
    if (chain) {
      chain.status = result.error ? "error" : "done";
      chain.attempts = Math.max(chain.attempts, attempts);
      chain.error = result.error;
      chain.elapsedMs = Math.round(result.elapsedMs);
      chain.snapshot = { ...result };
      chain.updatedAt = nowIso;
    }
    const run = this.findRun(runId);
    run.updated_at = nowIso;
    return stats;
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
    const chain = this.chains.find(
      (entry) => entry.runId === runId && entry.chainSlug === chainSlug,
    );
    if (!chain) return;
    chain.status = "error";
    chain.attempts = Math.max(chain.attempts, attempts);
    chain.error = error;
    chain.elapsedMs = Math.round(elapsedMs);
    chain.updatedAt = nowIso;
    if (snapshot) chain.snapshot = { ...snapshot };
    this.findRun(runId).updated_at = nowIso;
  }

  async recoverStaleChains(
    runId: number,
    staleBeforeIso: string,
    nowIso: string,
    maxAttempts: number,
  ): Promise<{ requeued: number; failed: number }> {
    const result = { requeued: 0, failed: 0 };
    for (const chain of this.chains) {
      if (chain.runId !== runId || chain.status !== "running") continue;
      if ((chain.updatedAt ?? nowIso) > staleBeforeIso) continue;
      if (chain.attempts >= maxAttempts) {
        chain.status = "error";
        chain.error = chain.error ?? "captura interrompida (running stale)";
        result.failed += 1;
      } else {
        chain.status = "pending";
        chain.error = null;
        result.requeued += 1;
      }
      chain.updatedAt = nowIso;
    }
    if (result.requeued + result.failed > 0) {
      this.findRun(runId).updated_at = nowIso;
    }
    return result;
  }

  async finalizeRunIfComplete(
    runId: number,
    nowIso: string,
  ): Promise<CaptureRunRecord | null> {
    const run = this.findRun(runId);
    const chains = this.chains.filter((entry) => entry.runId === runId);
    if (
      chains.length === 0 ||
      chains.some(
        (entry) => entry.status === "pending" || entry.status === "running",
      )
    ) {
      return null;
    }
    const done = chains.filter((entry) => entry.status === "done").length;
    const error = chains.filter((entry) => entry.status === "error").length;
    run.chainsDone = done;
    run.chainsError = error;
    run.updated_at = nowIso;
    if (done === 0) {
      if (run.status !== "completed") {
        run.status = "failed";
        run.lastError =
          run.lastError ?? "nenhuma rede concluiu a captura com sucesso";
      }
      return { ...run };
    }
    run.status = "completed";
    run.completedAt = run.completedAt ?? nowIso;
    run.publishedAt = run.publishedAt ?? nowIso;
    return { ...run };
  }

  async getPendingCount(runId: number): Promise<number> {
    return this.chains.filter(
      (entry) =>
        entry.runId === runId &&
        (entry.status === "pending" || entry.status === "running"),
    ).length;
  }

  async setRunStatus(
    runId: number,
    status: CaptureRunStatus,
    nowIso: string,
    lastError?: string | null,
  ): Promise<void> {
    const run = this.findRun(runId);
    run.status = status;
    if (lastError !== undefined) run.lastError = lastError;
    run.updated_at = nowIso;
  }

  async getLatestPublishedSnapshot(): Promise<PublishedSnapshot | null> {
    const published = this.runs
      .filter((run) => run.status === "completed" && run.publishedAt)
      .sort((left, right) => {
        const leftAt = left.completedAt ?? left.publishedAt ?? left.startedAt;
        const rightAt =
          right.completedAt ?? right.publishedAt ?? right.startedAt;
        return rightAt.localeCompare(leftAt) || right.id - left.id;
      })[0];
    if (!published) return null;
    const chains = this.chains
      .filter((entry) => entry.runId === published.id && entry.snapshot)
      .map((entry) => entry.snapshot as BasketChainResult);
    const publishedAt =
      published.publishedAt ?? published.completedAt ?? published.startedAt;
    return {
      runId: published.id,
      runDate: published.runDate,
      capturedAt: published.completedAt ?? publishedAt,
      publishedAt,
      chains,
    };
  }

  async getSnapshotSearch(
    runId: number,
    termKeyValue: string,
    chainSlugs: string[],
  ): Promise<SnapshotSearchData> {
    const unique = new Set(chainSlugs);
    const terms = [...this.terms.values()].filter(
      (entry) =>
        entry.runId === runId &&
        entry.termKey === termKeyValue &&
        (unique.size === 0 || unique.has(entry.chainSlug)),
    );
    const errors: Record<string, string> = {};
    const products: Product[] = [];
    for (const term of terms) {
      if (term.status === "error" && term.error) {
        errors[term.chainSlug] = term.error;
      }
      for (const product of term.products) products.push({ ...product });
    }
    return {
      captured: terms.length > 0,
      capturedChains: [...new Set(terms.map((term) => term.chainSlug))],
      products,
      errors,
    };
  }

  async getStatus(): Promise<SnapshotStoreStatus> {
    const latestRun = [...this.runs].sort((a, b) => b.id - a.id)[0] ?? null;
    const published = await this.getLatestPublishedSnapshot();
    let summary: SnapshotRunSummary | null = null;
    if (latestRun) {
      const chains = this.chains.filter(
        (entry) => entry.runId === latestRun.id,
      );
      summary = {
        id: latestRun.id,
        runDate: latestRun.runDate,
        status: latestRun.status,
        startedAt: latestRun.startedAt,
        completedAt: latestRun.completedAt,
        publishedAt: latestRun.publishedAt,
        totalChains: latestRun.totalChains,
        chainsDone: chains.filter((entry) => entry.status === "done").length,
        chainsError: chains.filter((entry) => entry.status === "error").length,
        chainsPending: chains.filter((entry) => entry.status === "pending")
          .length,
        chainsRunning: chains.filter((entry) => entry.status === "running")
          .length,
        lastError: latestRun.lastError,
      };
    }
    return {
      snapshot: {
        available: Boolean(published),
        runId: published?.runId ?? null,
        runDate: published?.runDate ?? null,
        capturedAt: published?.capturedAt ?? null,
        publishedAt: published?.publishedAt ?? null,
      },
      lastRun: summary,
    };
  }

  async purgeOldData(
    cutoffIso: string,
  ): Promise<{ runs: number; history: number }> {
    this.purgeCalls.push(cutoffIso);
    const cutoffDate = cutoffIso.slice(0, 10);
    const latestCompleted = this.runs
      .filter((run) => run.status === "completed")
      .sort((a, b) => {
        const leftAt = a.completedAt ?? a.publishedAt ?? "";
        const rightAt = b.completedAt ?? b.publishedAt ?? "";
        return rightAt.localeCompare(leftAt) || b.id - a.id;
      })[0];
    const oldRuns = this.runs.filter(
      (run) => run.runDate < cutoffDate && run.id !== latestCompleted?.id,
    );
    const oldIds = new Set(oldRuns.map((run) => run.id));
    this.runs = this.runs.filter((run) => !oldIds.has(run.id));
    this.chains = this.chains.filter((chain) => !oldIds.has(chain.runId));
    for (const [key, entry] of this.terms) {
      if (oldIds.has(entry.runId)) this.terms.delete(key);
    }
    const before = this.history.length;
    this.history = this.history.filter(
      (entry) => entry.recordedAt >= cutoffIso,
    );
    return {
      runs: oldRuns.length,
      history: before - this.history.length,
    };
  }
}
