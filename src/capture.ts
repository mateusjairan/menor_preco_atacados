/**
 * Pipeline de captura agendada (cron) para o D1.
 *
 * Cada tick:
 * 1. encontra/cria a execução do dia (data local de Fortaleza);
 * 2. enfileira as redes implementadas e disponíveis (sem Tier C/sem chave);
 * 3. reivindica um lote pequeno (CAPTURE_BATCH_SIZE, padrão 1, máximo 2);
 * 4. captura a cesta (12 itens) + termos monitorados com orçamento de fetches
 *    e retries com backoff exponencial + jitter;
 * 5. persiste incrementalmente produtos/histórico e o snapshot da rede;
 * 6. quando não há mais pendências, finaliza/publica a execução e aplica a
 *    retenção configurável.
 */

import { BASKET_ITEMS } from "../shared/basket";
import { BASKET_SEARCH_TERMS, MONITORED_TERMS } from "../shared/terms";
import type { BasketChainResult, Product } from "../shared/types";
import { type Adapter, AdapterError } from "./adapters/base";
import { buildAdapters } from "./aggregator";
import {
  type BasketItemChoice,
  buildBasketChainResultFromChoices,
  selectBasketMatch,
} from "./basket";
import {
  type AppConfig,
  CHAINS_BY_SLUG,
  type ChainConfig,
  createConfig,
  type Env,
  searchableChains,
} from "./config";
import { log } from "./logger";
import {
  getSnapshotStore,
  type SnapshotStore,
  termKey,
} from "./snapshot-store";
import { sleep } from "./utils";

const FORTALEZA_TZ = "America/Fortaleza";
const MONITORED_BY_KEY = new Map(
  MONITORED_TERMS.map((term) => [termKey(term), term] as const),
);
const BASKET_TERM_KEYS = new Set(
  BASKET_SEARCH_TERMS.map((term) => termKey(term)),
);
const EXTRA_MONITORED_TERMS = MONITORED_TERMS.filter(
  (term) => !BASKET_TERM_KEYS.has(termKey(term)),
);

export function fortalezaDate(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: FORTALEZA_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "falha de conexão";
}

export interface CapturedTermResult {
  term: string;
  products: Product[];
  error: string | null;
  elapsedMs: number;
}

export interface ChainCaptureOutcome {
  result: BasketChainResult;
  terms: CapturedTermResult[];
  attempts: number;
  stats: { fetches: number; budget: number };
}

export interface CaptureChainOptions {
  maxAttempts?: number;
  maxFetches?: number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}

interface AttemptState {
  choices: Map<string, BasketItemChoice>;
  terms: Map<string, CapturedTermResult>;
  error: string | null;
  fetches: number;
}

interface CaptureBudget {
  maxFetches: number;
  get remaining(): number;
}

export async function captureChainSnapshot(
  chain: ChainConfig,
  config: AppConfig,
  adapter: Adapter,
  options: CaptureChainOptions = {},
): Promise<ChainCaptureOutcome> {
  const maxAttempts = Math.max(
    1,
    options.maxAttempts ?? config.captureMaxAttempts,
  );
  const maxFetches = Math.max(
    BASKET_ITEMS.length,
    options.maxFetches ?? config.captureMaxSubrequests,
  );
  const sleepFn = options.sleep ?? sleep;
  const randomFn = options.random ?? Math.random;
  const started = performance.now();
  const state: AttemptState = {
    choices: new Map(),
    terms: new Map(),
    error: null,
    fetches: 0,
  };
  const budget: CaptureBudget = {
    maxFetches,
    get remaining() {
      return maxFetches - state.fetches;
    },
  };

  const recordTerm = (
    term: string,
    products: Product[],
    error: string | null,
    elapsedMs: number,
  ) => {
    const key = termKey(term);
    const canonical = MONITORED_BY_KEY.get(key);
    if (!canonical) return;
    state.terms.set(key, {
      term: canonical,
      products,
      error,
      elapsedMs,
    });
  };

  const fetchProducts = async (term: string): Promise<Product[]> => {
    if (budget.remaining <= 0) {
      throw new AdapterError("orçamento de subrequests da captura esgotado");
    }
    state.fetches += 1;
    const termStarted = performance.now();
    try {
      const products = await adapter.fetch(term, 1);
      recordTerm(term, products, null, performance.now() - termStarted);
      return products;
    } catch (error) {
      const message = errorMessage(error);
      recordTerm(term, [], message, performance.now() - termStarted);
      throw new AdapterError(message);
    }
  };

  let attemptsUsed = 0;
  try {
    while (attemptsUsed < maxAttempts) {
      attemptsUsed += 1;
      const missingItems = BASKET_ITEMS.filter(
        (item) => !state.choices.has(item.id),
      );
      const extraTerms = EXTRA_MONITORED_TERMS.filter(
        (term) => !state.terms.has(termKey(term)),
      );
      if (missingItems.length === 0 && extraTerms.length === 0) break;

      state.error = null;
      try {
        for (const item of missingItems) {
          const fallbackTerms = (item.fallbackTerms ?? [])
            .filter((term) => term !== item.searchTerm)
            .slice(0, 2);
          const terms = [item.searchTerm, ...fallbackTerms];
          let best: BasketItemChoice | null = null;
          for (const term of terms) {
            const products = await fetchProducts(term);
            best = selectBasketMatch(item, products);
            if (best) break;
          }
          if (best) state.choices.set(item.id, best);
        }
        for (const term of extraTerms) {
          await fetchProducts(term);
        }
      } catch (error) {
        state.error = errorMessage(error);
      }

      const stillMissingItems = BASKET_ITEMS.some(
        (item) => !state.choices.has(item.id),
      );
      const stillMissingTerms = EXTRA_MONITORED_TERMS.some(
        (term) => !state.terms.has(termKey(term)),
      );
      if (state.error === null && !stillMissingItems && !stillMissingTerms) {
        break;
      }
      if (attemptsUsed >= maxAttempts || budget.remaining <= 0) break;

      const baseDelay = 500;
      const exponential = baseDelay * 2 ** (attemptsUsed - 1);
      const jitter = 0.5 + randomFn() * 0.5;
      const delayMs = Math.min(4_000, Math.round(exponential * jitter));
      log("warn", "capture_chain_retry", {
        chain: chain.slug,
        attempt: attemptsUsed,
        delayMs,
        error: state.error,
        missingItems: BASKET_ITEMS.filter((item) => !state.choices.has(item.id))
          .length,
        fetches: state.fetches,
      });
      await sleepFn(delayMs);
    }
  } finally {
    try {
      adapter.close();
    } catch {
      // fechamento best effort
    }
  }

  const elapsedMs = Math.round(performance.now() - started);
  const result = buildBasketChainResultFromChoices(
    chain,
    state.choices,
    BASKET_ITEMS,
    state.error,
    elapsedMs,
  );
  return {
    result,
    terms: [...state.terms.values()],
    attempts: attemptsUsed,
    stats: { fetches: state.fetches, budget: maxFetches },
  };
}

export interface CaptureTickOptions {
  now?: Date;
  store?: SnapshotStore;
  adapterFactory?: (chain: ChainConfig, config: AppConfig) => Adapter;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  chains?: ChainConfig[];
  runPurge?: boolean;
}

export interface CaptureTickResult {
  status: "no_store" | "completed" | "running" | "already_completed" | "error";
  runId: number | null;
  runDate: string | null;
  processedChains: Array<{
    chainSlug: string;
    found: number;
    complete: boolean;
    error: string | null;
    attempts: number;
    stats: { fetches: number; budget: number };
  }>;
  pendingAfter: number;
  completedRun: boolean;
  purge?: { runs: number; history: number };
  error?: string;
}

function defaultAdapterFactory(chain: ChainConfig, config: AppConfig): Adapter {
  const adapters = buildAdapters(config, [chain.slug], true);
  const adapter = adapters[0];
  if (!adapter) {
    throw new AdapterError("adapter indisponível para a rede");
  }
  return adapter;
}

export async function runCaptureTick(
  env: Record<string, unknown>,
  options: CaptureTickOptions = {},
): Promise<CaptureTickResult> {
  const config = createConfig(env);
  const now = options.now ?? new Date();
  const nowIso = now.toISOString();
  const runDate = fortalezaDate(now);
  const store = options.store ?? getSnapshotStore(env);
  if (!store) {
    log("error", "capture_no_store", { runDate });
    return {
      status: "no_store",
      runId: null,
      runDate,
      processedChains: [],
      pendingAfter: 0,
      completedRun: false,
      error: "binding DB indisponível",
    };
  }

  const chains = options.chains ?? searchableChains(config);
  const seeds = chains.map((chain) => ({
    slug: chain.slug,
    name: chain.name,
    city: chain.city ?? null,
    marketName: chain.marketName ?? null,
  }));
  const run = await store.getOrCreateDailyRun(runDate, nowIso, seeds);
  log("info", "capture_tick_start", {
    runId: run.id,
    runDate,
    status: run.status,
    chains: seeds.length,
    batchSize: config.captureBatchSize,
  });

  if (run.status === "completed") {
    log("info", "capture_tick_already_completed", {
      runId: run.id,
      runDate,
    });
    return {
      status: "already_completed",
      runId: run.id,
      runDate,
      processedChains: [],
      pendingAfter: 0,
      completedRun: true,
    };
  }
  if (run.status === "failed" || run.status === "queued") {
    await store.setRunStatus(run.id, "running", nowIso, null);
  }

  const claimed = await store.claimPendingChains(
    run.id,
    config.captureBatchSize,
    nowIso,
  );
  const processed: CaptureTickResult["processedChains"] = [];
  const sleepFn = options.sleep ?? sleep;
  const randomFn = options.random ?? Math.random;
  const factory = options.adapterFactory ?? defaultAdapterFactory;

  for (const claimedChain of claimed) {
    const chain =
      chains.find((entry) => entry.slug === claimedChain.chainSlug) ??
      CHAINS_BY_SLUG.get(claimedChain.chainSlug);
    if (!chain) {
      const message = `rede ${claimedChain.chainSlug} não configurada`;
      await store.markChainError(
        run.id,
        claimedChain.chainSlug,
        message,
        nowIso,
        0,
        1,
      );
      log("error", "capture_chain_missing_config", {
        runId: run.id,
        chain: claimedChain.chainSlug,
        error: message,
      });
      processed.push({
        chainSlug: claimedChain.chainSlug,
        found: 0,
        complete: false,
        error: message,
        attempts: 1,
        stats: { fetches: 0, budget: 0 },
      });
      continue;
    }

    const started = performance.now();
    try {
      const adapter = factory(chain, config);
      const budgetPerChain = Math.max(
        BASKET_ITEMS.length,
        Math.floor(config.captureMaxSubrequests / Math.max(1, claimed.length)),
      );
      log("info", "capture_chain_start", {
        runId: run.id,
        chain: chain.slug,
        attempt: claimedChain.attempts,
        budget: budgetPerChain,
      });
      const outcome = await captureChainSnapshot(chain, config, adapter, {
        maxAttempts: config.captureMaxAttempts,
        maxFetches: budgetPerChain,
        sleep: sleepFn,
        random: randomFn,
      });
      const stats = await store.saveChainCapture({
        runId: run.id,
        nowIso,
        result: outcome.result,
        terms: outcome.terms,
        attempts: outcome.attempts,
      });
      const elapsedMs = Math.round(performance.now() - started);
      log("info", "capture_chain_done", {
        runId: run.id,
        chain: chain.slug,
        attempts: outcome.attempts,
        found: outcome.result.found,
        complete: outcome.result.complete,
        error: outcome.result.error,
        fetches: outcome.stats.fetches,
        budget: outcome.stats.budget,
        inserted: stats.inserted,
        updated: stats.updated,
        unchanged: stats.unchanged,
        priceChanges: stats.priceChanges,
        elapsedMs,
      });
      processed.push({
        chainSlug: chain.slug,
        found: outcome.result.found,
        complete: outcome.result.complete,
        error: outcome.result.error,
        attempts: outcome.attempts,
        stats: outcome.stats,
      });
    } catch (error) {
      const message = errorMessage(error);
      const elapsedMs = Math.round(performance.now() - started);
      log("error", "capture_chain_failed", {
        runId: run.id,
        chain: chain.slug,
        error: message,
        elapsedMs,
      });
      // Salva um snapshot parcial com erro para a rede aparecer no snapshot
      // publicado como parcial, nunca como total zero.
      try {
        const fallbackResult = buildBasketChainResultFromChoices(
          chain,
          new Map(),
          BASKET_ITEMS,
          message,
          elapsedMs,
        );
        await store.saveChainCapture({
          runId: run.id,
          nowIso,
          result: fallbackResult,
          terms: [],
          attempts: claimedChain.attempts,
        });
      } catch (saveError) {
        log("error", "capture_chain_save_failed", {
          runId: run.id,
          chain: chain.slug,
          error: errorMessage(saveError),
        });
        await store.markChainError(
          run.id,
          chain.slug,
          message,
          nowIso,
          elapsedMs,
          claimedChain.attempts,
        );
      }
      processed.push({
        chainSlug: chain.slug,
        found: 0,
        complete: false,
        error: message,
        attempts: 1,
        stats: { fetches: 0, budget: 0 },
      });
    }
  }

  const finalized = await store.finalizeRunIfComplete(run.id, nowIso);
  let purge: { runs: number; history: number } | undefined;
  if (finalized) {
    if (options.runPurge !== false) {
      const cutoff = new Date(
        now.getTime() - config.captureRetentionDays * 86_400_000,
      ).toISOString();
      try {
        purge = await store.purgeOldData(cutoff);
      } catch (error) {
        log("warn", "capture_purge_failed", {
          runId: run.id,
          error: errorMessage(error),
        });
      }
    }
    log("info", "capture_run_completed", {
      runId: run.id,
      runDate,
      chainsDone: finalized.chainsDone,
      chainsError: finalized.chainsError,
      purgedRuns: purge?.runs ?? 0,
      purgedHistory: purge?.history ?? 0,
    });
  }

  const status = await store.getStatus();
  const pendingAfter =
    (status.lastRun?.chainsPending ?? 0) + (status.lastRun?.chainsRunning ?? 0);
  log("info", "capture_tick_done", {
    runId: run.id,
    runDate,
    processed: processed.length,
    pendingAfter,
    completed: Boolean(finalized),
  });

  return {
    status: finalized
      ? "completed"
      : status.lastRun?.status === "completed"
        ? "already_completed"
        : "running",
    runId: run.id,
    runDate,
    processedChains: processed,
    pendingAfter,
    completedRun: Boolean(finalized),
    ...(purge ? { purge } : {}),
  };
}

export async function runScheduledCapture(
  env: Env,
  options: CaptureTickOptions = {},
): Promise<CaptureTickResult> {
  try {
    const result = await runCaptureTick(
      env as unknown as Record<string, unknown>,
      options,
    );
    log("info", "capture_scheduled_tick", {
      status: result.status,
      runId: result.runId,
      processed: result.processedChains.map((chain) => chain.chainSlug),
      pendingAfter: result.pendingAfter,
    });
    return result;
  } catch (error) {
    const message = errorMessage(error);
    log("error", "capture_scheduled_failed", { error: message });
    return {
      status: "error",
      runId: null,
      runDate: null,
      processedChains: [],
      pendingAfter: 0,
      completedRun: false,
      error: message,
    };
  }
}
