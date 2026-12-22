/**
 * Pipeline de captura agendada (cron) para o D1.
 *
 * Cada tick encontra/cria a execução do dia (data local de Fortaleza),
 * recupera redes `running` stale, reivindica um lote pequeno (padrão 1, máx 2),
 * captura a cesta (12 itens) + termos monitorados com orçamento REAL de
 * subrequests (HTTP + retries/auth + D1), isola erros por termo/rede, persiste
 * incrementalmente e publica o snapshot somente quando há ao menos uma rede
 * `done` e nenhuma pendência.
 */

import { BASKET_ITEMS } from "../shared/basket";
import { MONITORED_TERMS } from "../shared/terms";
import type { BasketChainResult, Product } from "../shared/types";
import { type Adapter, AdapterError } from "./adapters/base";
import { buildAdapters } from "./aggregator";
import {
  type BasketItemChoice,
  buildBasketChainResultFromChoices,
  selectBasketMatch,
} from "./basket";
import {
  createScopedBudget,
  type SubrequestBudget,
  SubrequestCounter,
} from "./budget";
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
/**
 * Reserva do orçamento total para chamadas D1 (execução, lote, gravação,
 * status). O consumo real fica em ~9 no tick; 10 cobre com folga e libera
 * mais HTTP para o Atacadão concluir buscas + retry dentro dos 42.
 */
export const D1_SUBREQUEST_RESERVE = 10;
const MONITORED_BY_KEY = new Map(
  MONITORED_TERMS.map((term) => [termKey(term), term] as const),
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
  maxProductsPerTerm?: number;
  /** Orçamento compartilhado; se ausente, cria um local. */
  budget?: SubrequestBudget;
  /** True quando o adapter usa HttpClient que já contabiliza cada request. */
  meteredByHttp?: boolean;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}

interface AttemptState {
  choices: Map<string, BasketItemChoice>;
  terms: Map<string, CapturedTermResult>;
  errors: Map<string, string>;
  fetches: number;
  budgetExhausted: boolean;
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
  const maxProductsPerTerm = Math.max(
    1,
    options.maxProductsPerTerm ?? config.captureMaxProductsPerTerm,
  );
  const budget =
    options.budget ?? new SubrequestCounter(config.captureMaxSubrequests);
  const meteredByHttp = options.meteredByHttp ?? false;
  const sleepFn = options.sleep ?? sleep;
  const randomFn = options.random ?? Math.random;
  const started = performance.now();
  const state: AttemptState = {
    choices: new Map(),
    terms: new Map(),
    errors: new Map(),
    fetches: 0,
    budgetExhausted: false,
  };

  const recordTerm = (
    term: string,
    products: Product[],
    error: string | null,
    elapsedMs: number,
  ) => {
    const key = termKey(term);
    const canonical = MONITORED_BY_KEY.get(key);
    if (canonical) {
      state.terms.set(key, {
        term: canonical,
        products: error ? [] : products.slice(0, maxProductsPerTerm),
        error,
        elapsedMs,
      });
    }
    if (error) state.errors.set(`term:${key}`, error);
    else state.errors.delete(`term:${key}`);
  };

  const fetchProducts = async (
    term: string,
  ): Promise<{ products: Product[]; error: string | null }> => {
    const budgetError = "orçamento de subrequests esgotado";
    if (budget.remaining <= 0) {
      state.budgetExhausted = true;
      recordTerm(term, [], budgetError, 0);
      return { products: [], error: budgetError };
    }
    if (!meteredByHttp && !budget.consume(1)) {
      state.budgetExhausted = true;
      recordTerm(term, [], budgetError, 0);
      return { products: [], error: budgetError };
    }
    state.fetches += 1;
    const termStarted = performance.now();
    try {
      const products = await adapter.fetch(term, 1);
      recordTerm(term, products, null, performance.now() - termStarted);
      return { products, error: null };
    } catch (error) {
      const message = errorMessage(error);
      if (budget.remaining <= 0) state.budgetExhausted = true;
      recordTerm(term, [], message, performance.now() - termStarted);
      return { products: [], error: message };
    }
  };

  const missingItemsNow = () =>
    BASKET_ITEMS.filter((item) => !state.choices.has(item.id));

  const retryTermsNow = (missingItems: typeof BASKET_ITEMS) => {
    const missingPrimaryKeys = new Set(
      missingItems.map((item) => termKey(item.searchTerm)),
    );
    return MONITORED_TERMS.filter((term) => {
      const key = termKey(term);
      if (missingPrimaryKeys.has(key)) return false;
      const entry = state.terms.get(key);
      return !entry || entry.error !== null;
    });
  };

  let attemptsUsed = 0;
  try {
    while (attemptsUsed < maxAttempts && !state.budgetExhausted) {
      attemptsUsed += 1;
      const missingItems = missingItemsNow();
      const termsToRetry = retryTermsNow(missingItems);
      if (missingItems.length === 0 && termsToRetry.length === 0) break;

      // 1) Itens da cesta: erro em um termo é isolado; tenta o próximo
      // fallback e continua os demais itens.
      for (const item of missingItems) {
        if (state.budgetExhausted) break;
        const fallbackTerms = (item.fallbackTerms ?? [])
          .filter((term) => term !== item.searchTerm)
          .slice(0, 2);
        const terms = [item.searchTerm, ...fallbackTerms];
        let best: BasketItemChoice | null = null;
        for (const term of terms) {
          if (state.budgetExhausted) break;
          const result = await fetchProducts(term);
          if (result.error) {
            if (state.budgetExhausted) break;
            continue;
          }
          best = selectBasketMatch(item, result.products);
          if (best) break;
        }
        if (best) state.choices.set(item.id, best);
      }

      // 2) Termos monitorados extras e termos de cesta que falharam (inclusive
      // quando o item foi achado via fallback): erro em um não aborta os outros.
      for (const term of termsToRetry) {
        if (state.budgetExhausted) break;
        const key = termKey(term);
        const entry = state.terms.get(key);
        if (entry && entry.error === null) continue;
        await fetchProducts(term);
      }

      const stillMissingItems = missingItemsNow();
      const stillTermsToRetry = retryTermsNow(stillMissingItems);
      if (stillMissingItems.length === 0 && stillTermsToRetry.length === 0) {
        break;
      }
      if (attemptsUsed >= maxAttempts || state.budgetExhausted) break;

      const baseDelay = 500;
      const exponential = baseDelay * 2 ** (attemptsUsed - 1);
      const jitter = 0.5 + randomFn() * 0.5;
      const delayMs = Math.min(4_000, Math.round(exponential * jitter));
      log("warn", "capture_chain_retry", {
        chain: chain.slug,
        attempt: attemptsUsed,
        delayMs,
        missingItems: stillMissingItems.length,
        missingTerms: stillTermsToRetry.length,
        fetches: state.fetches,
        budgetUsed: budget.used,
        budgetLimit: budget.limit,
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
  // Erro em termo extra não invalida a cesta completa: o erro fica registrado
  // em capture_terms e a rede continua `done` para publicar o snapshot. Se
  // faltou item da cesta, o erro da rede reflete a causa (orçamento ou fonte).
  const missingAtEnd = missingItemsNow();
  const resultError =
    missingAtEnd.length === 0
      ? null
      : state.budgetExhausted
        ? "orçamento de subrequests esgotado"
        : (state.errors.values().next().value ?? "captura parcial");
  const result = buildBasketChainResultFromChoices(
    chain,
    state.choices,
    BASKET_ITEMS,
    resultError,
    elapsedMs,
  );
  return {
    result,
    terms: [...state.terms.values()],
    attempts: attemptsUsed,
    stats: { fetches: state.fetches, budget: budget.limit },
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
  status:
    | "no_store"
    | "completed"
    | "running"
    | "already_completed"
    | "failed"
    | "error";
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
  recovered?: { requeued: number; failed: number };
  subrequestsUsed?: number;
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
  const tickBudget = new SubrequestCounter(config.captureMaxSubrequests);
  const httpBudget = createScopedBudget(tickBudget, D1_SUBREQUEST_RESERVE);
  const store = options.store ?? getSnapshotStore(env, tickBudget);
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
    subrequestBudget: config.captureMaxSubrequests,
    d1Reserve: D1_SUBREQUEST_RESERVE,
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
      subrequestsUsed: tickBudget.used,
    };
  }
  if (run.status === "failed" || run.status === "queued") {
    await store.setRunStatus(run.id, "running", nowIso, null);
  }

  const staleBefore = new Date(
    now.getTime() - config.captureStaleMinutes * 60_000,
  ).toISOString();
  const recovered = await store.recoverStaleChains(
    run.id,
    staleBefore,
    nowIso,
    config.captureMaxAttempts,
  );
  if (recovered.requeued > 0 || recovered.failed > 0) {
    log("warn", "capture_stale_recovered", {
      runId: run.id,
      staleBefore,
      requeued: recovered.requeued,
      failed: recovered.failed,
    });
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
      const fallbackResult = buildBasketChainResultFromChoices(
        {
          name: claimedChain.chainName,
          slug: claimedChain.chainSlug,
          baseUrl: null,
          access: "reverse",
          region: "CE",
          city: claimedChain.city ?? undefined,
          marketName: claimedChain.marketName ?? undefined,
          platform: "assai",
          implemented: true,
          tier: "B",
        },
        new Map(),
        BASKET_ITEMS,
        message,
        0,
      );
      await store.markChainError(
        run.id,
        claimedChain.chainSlug,
        message,
        nowIso,
        0,
        1,
        fallbackResult,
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
        stats: { fetches: 0, budget: httpBudget.limit },
      });
      continue;
    }

    const started = performance.now();
    let outcome: ChainCaptureOutcome | null = null;
    try {
      const chainConfig: AppConfig = {
        ...config,
        subrequestBudget: httpBudget,
      };
      const adapter = factory(chain, chainConfig);
      log("info", "capture_chain_start", {
        runId: run.id,
        chain: chain.slug,
        attempt: claimedChain.attempts,
        httpBudgetRemaining: httpBudget.remaining,
      });
      outcome = await captureChainSnapshot(chain, chainConfig, adapter, {
        maxAttempts: config.captureMaxAttempts,
        maxProductsPerTerm: config.captureMaxProductsPerTerm,
        budget: httpBudget,
        meteredByHttp: options.adapterFactory === undefined,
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
        inserted: stats.inserted,
        updated: stats.updated,
        unchanged: stats.unchanged,
        priceChanges: stats.priceChanges,
        elapsedMs,
        subrequestsUsed: tickBudget.used,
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
      const fallbackResult = buildBasketChainResultFromChoices(
        chain,
        new Map(),
        BASKET_ITEMS,
        message,
        elapsedMs,
      );
      // Se a captura já tinha um resultado parcial (ex.: falha no batch de
      // gravação), preserva o snapshot parcial/erro via markChainError.
      const partialResult = outcome
        ? { ...outcome.result, error: outcome.result.error ?? message }
        : fallbackResult;
      const chainError = outcome?.result.error ?? message;
      const attempts = outcome?.attempts ?? claimedChain.attempts;
      try {
        await store.markChainError(
          run.id,
          chain.slug,
          chainError,
          nowIso,
          elapsedMs,
          attempts,
          partialResult,
        );
      } catch (markError) {
        log("error", "capture_chain_mark_error_failed", {
          runId: run.id,
          chain: chain.slug,
          error: errorMessage(markError),
        });
      }
      processed.push({
        chainSlug: chain.slug,
        found: partialResult.found,
        complete: partialResult.complete,
        error: chainError,
        attempts,
        stats: outcome?.stats ?? {
          fetches: 0,
          budget: httpBudget.limit,
        },
      });
    }
  }

  const finalized = await store.finalizeRunIfComplete(run.id, nowIso);
  let purge: { runs: number; history: number } | undefined;
  let pendingAfter = 0;
  if (finalized?.status === "completed") {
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
      subrequestsUsed: tickBudget.used,
    });
  } else if (finalized?.status === "failed") {
    log("error", "capture_run_failed", {
      runId: run.id,
      runDate,
      chainsError: finalized.chainsError,
      error: finalized.lastError,
      subrequestsUsed: tickBudget.used,
    });
  } else {
    pendingAfter = await store.getPendingCount(run.id);
  }

  log("info", "capture_tick_done", {
    runId: run.id,
    runDate,
    processed: processed.length,
    pendingAfter,
    status: finalized?.status ?? "running",
    subrequestsUsed: tickBudget.used,
    subrequestBudget: tickBudget.limit,
  });

  return {
    status:
      finalized?.status === "completed"
        ? "completed"
        : finalized?.status === "failed"
          ? "failed"
          : "running",
    runId: run.id,
    runDate,
    processedChains: processed,
    pendingAfter,
    completedRun: finalized?.status === "completed",
    ...(purge ? { purge } : {}),
    ...(recovered.requeued > 0 || recovered.failed > 0 ? { recovered } : {}),
    subrequestsUsed: tickBudget.used,
    ...(finalized?.status === "failed"
      ? { error: finalized.lastError ?? "execução falhou" }
      : {}),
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
      subrequestsUsed: result.subrequestsUsed,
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
