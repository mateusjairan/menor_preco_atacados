/** API Hono + fallback para a SPA servida pelo binding de assets. */

import { type Context, Hono } from "hono";

import { MONITORED_TERMS } from "../shared/terms";
import type {
  ApiError,
  BasketResponse,
  ChainsResponse,
  SearchResponse,
  SnapshotStatusResponse,
} from "../shared/types";
import {
  BASKET_CITY_MAX_LENGTH,
  knownBasketCities,
  normalizeBasketCity,
} from "./basket";
import { cacheGet, cachePut } from "./cache";
import {
  CHAINS_BY_SLUG,
  createConfig,
  type Env,
  getChainInfos,
  searchableChains,
} from "./config";
import { log } from "./logger";
import { normalizeName } from "./matching";
import {
  BASKET_RATE_LIMIT_COST,
  clientKey,
  createRateLimiter,
  RATE_LIMIT_PERIOD_SECONDS,
  SEARCH_RATE_LIMIT_COST,
} from "./rate-limit";
import { buildSearchResponse } from "./service";
import { runSingleFlight } from "./single-flight";
import {
  buildBasketResponseFromSnapshot,
  buildSearchResponseFromSnapshot,
  filterSnapshotChains,
} from "./snapshot-service";
import { getSnapshotStore, type PublishedSnapshot } from "./snapshot-store";
import { clampInt } from "./utils";

export const app = new Hono<{ Bindings: Env }>();

// Espelho dos headers de assets em web/public/_headers. Mantenha os dois em
// sincronia: com run_worker_first seletivo, HTML/CSS/JS não passam por aqui.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "base-uri 'none'",
  "connect-src 'self'",
  "font-src 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "img-src 'self' data: https:",
  "object-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "worker-src 'none'",
].join("; ");

const SECURITY_HEADERS: Record<string, string> = {
  "Content-Security-Policy": CONTENT_SECURITY_POLICY,
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Permissions-Policy":
    "geolocation=(), microphone=(), camera=(), payment=(), usb=()",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "X-Permitted-Cross-Domain-Policies": "none",
  "X-XSS-Protection": "0",
};

function withSecurityHeaders(response: Response, requestId: string): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    headers.set(name, value);
  }
  headers.set("X-Request-Id", requestId);
  const nullBody =
    response.status === 101 ||
    response.status === 204 ||
    response.status === 205 ||
    response.status === 304;
  return new Response(nullBody ? null : response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

app.use("*", async (c, next) => {
  const requestId = c.req.header("cf-ray") ?? crypto.randomUUID();
  await next();
  // Os headers de respostas do binding ASSETS são imutáveis; clone a resposta.
  c.res = withSecurityHeaders(c.res, requestId);
});

/**
 * Protege a API antes de qualquer chamada aos catálogos. O health check fica
 * fora para não derrubar monitoramento; as demais rotas de API consomem a
 * mesma cota do cliente, e a busca pesa mais por disparar requests externos.
 */
app.use("/api/*", async (c, next) => {
  if (c.req.path === "/api/health") {
    await next();
    return;
  }

  const config = createConfig(c.env as Record<string, unknown>);
  if (!config.rateLimitEnabled) {
    await next();
    return;
  }

  const limiter = createRateLimiter(c.env.RATE_LIMITER);
  const delta =
    c.req.path === "/api/search"
      ? SEARCH_RATE_LIMIT_COST
      : c.req.path === "/api/basket"
        ? BASKET_RATE_LIMIT_COST
        : 1;

  try {
    const outcome = await limiter.limit({
      key: clientKey(c.req.raw.headers),
      delta,
    });
    if (!outcome.success) {
      c.header("Retry-After", String(RATE_LIMIT_PERIOD_SECONDS));
      c.header("Cache-Control", "no-store");
      return c.json(
        errorResponse(
          "rate_limited",
          "Muitas consultas em pouco tempo. Tente novamente em instantes.",
        ),
        429,
      );
    }
  } catch (error) {
    // Indisponibilidade do binding não deve derrubar a API pública; registra
    // para observabilidade e segue sem o limite neste request.
    log("error", "rate_limiter_failure", {
      requestId: c.req.header("cf-ray") ?? null,
      error: error instanceof Error ? error.message : String(error),
    });
  }

  await next();
});

function errorResponse(error: string, message: string): ApiError {
  return { error, message };
}

async function etagForBody(body: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(body),
  );
  const bytes = new Uint8Array(digest);
  let hex = "";
  for (const byte of bytes) hex += byte.toString(16).padStart(2, "0");
  return `W/"${hex.slice(0, 32)}"`;
}

function matchesEtag(header: string | undefined, etag: string): boolean {
  if (!header) return false;
  return header
    .split(",")
    .map((value) => value.trim())
    .some((value) => value === "*" || value === etag);
}

async function searchJson(
  c: Context<{ Bindings: Env }>,
  payload: SearchResponse | BasketResponse,
  ttl: number,
  cacheStatus: "HIT" | "MISS",
): Promise<Response> {
  const body = JSON.stringify(payload);
  // O flag `cached` não faz parte da identidade do recurso: sem isso, o
  // primeiro HIT nunca conseguiria revalidar com o ETag do MISS.
  const etag = await etagForBody(
    JSON.stringify({ ...payload, cached: undefined }),
  );
  const headers: Record<string, string> = {
    "Cache-Control": `public, max-age=${ttl}`,
    "Content-Type": "application/json; charset=UTF-8",
    ETag: etag,
    "X-Radar-Cache": cacheStatus,
  };

  if (matchesEtag(c.req.header("if-none-match"), etag)) {
    return c.body(null, 304, headers);
  }

  return c.body(body, 200, headers);
}

app.get("/api/health", (c) =>
  c.json(
    {
      ok: true,
      service: "radar-preco-ce",
      runtime: "cloudflare-workers",
      now: new Date().toISOString(),
    },
    200,
    { "Cache-Control": "no-store" },
  ),
);

app.get("/api/chains", (c) => {
  const config = createConfig(c.env as Record<string, unknown>);
  const payload: ChainsResponse = {
    chains: getChainInfos(config),
    reverseEnabled: config.enableReverseApi,
    vipCommerceKeyConfigured: Boolean(config.vipCommerceLojaKey),
    mercappClientIdConfigured: Boolean(config.mercadappClientId),
    mercappKeyConfigured: Boolean(config.mercadappClientId),
    defaultMaxPages: config.maxPages,
    generatedAt: new Date().toISOString(),
  };
  return c.json(payload, 200, { "Cache-Control": "public, max-age=60" });
});

app.get("/api/search", async (c) => {
  const term = (c.req.query("q") ?? "").trim();
  if (!term) {
    return c.json(
      errorResponse("invalid_query", "Informe um produto para buscar."),
      400,
    );
  }
  if (term.length > 120) {
    return c.json(
      errorResponse(
        "invalid_query",
        "O termo deve ter no máximo 120 caracteres.",
      ),
      400,
    );
  }

  const config = createConfig(c.env as Record<string, unknown>);
  const requested = (c.req.query("chains") ?? "")
    .split(",")
    .map((slug) => slug.trim())
    .filter(Boolean);

  const selected = requested.filter((slug) => CHAINS_BY_SLUG.has(slug));
  if (selected.length === 0) {
    return c.json(
      errorResponse("no_chains", "Selecione pelo menos uma rede para buscar."),
      400,
    );
  }

  const availableSlugs = new Set(
    searchableChains(config).map((chain) => chain.slug),
  );
  const included = selected.filter((slug) => {
    const chain = CHAINS_BY_SLUG.get(slug);
    if (!chain?.implemented) return false;
    if (chain.tier === "B") {
      // VipCommerce sem chave continua no pool para exibir o erro por fonte,
      // mas Tier B desligado por flag não entra na busca.
      return config.enableReverseApi;
    }
    return availableSlugs.has(slug);
  });

  if (included.length === 0) {
    return c.json(
      errorResponse(
        "no_chains",
        "As redes selecionadas estão desabilitadas por configuração.",
      ),
      400,
    );
  }

  const includeReverse =
    (c.req.query("reverse") === "1" ||
      included.some((slug) => CHAINS_BY_SLUG.get(slug)?.tier === "B")) &&
    config.enableReverseApi;
  const maxPages = clampInt(c.req.query("pages"), config.maxPages, 1, 5);

  const termKeyValue = normalizeName(term);
  const store = getSnapshotStore(c.env);
  if (store) {
    try {
      const snapshot = await store.getLatestPublishedSnapshot();
      if (snapshot) {
        const lookup = await store.getSnapshotSearch(
          snapshot.runId,
          termKeyValue,
          included,
        );
        if (lookup.captured) {
          const snapshotCacheKey = JSON.stringify({
            v: 6,
            kind: "search-snapshot",
            run: snapshot.runId,
            q: termKeyValue,
            chains: [...included].sort(),
            reverse: includeReverse,
          });
          const cachedSnapshot = (await cacheGet(
            snapshotCacheKey,
          )) as SearchResponse | null;
          if (cachedSnapshot !== null) {
            const ttl =
              cachedSnapshot.summary.errors > 0
                ? Math.min(60, config.cacheTtl)
                : config.cacheTtl;
            return searchJson(
              c,
              {
                ...cachedSnapshot,
                term,
                chains: included,
                includeReverse,
                cached: true,
              },
              ttl,
              "HIT",
            );
          }
          const payload = buildSearchResponseFromSnapshot({
            snapshot,
            term,
            chains: included,
            includeReverse,
            products: lookup.products,
            errors: lookup.errors,
            capturedChains: lookup.capturedChains,
          });
          const ttl =
            payload.summary.errors > 0
              ? Math.min(60, config.cacheTtl)
              : config.cacheTtl;
          await cachePut(snapshotCacheKey, payload, ttl);
          return searchJson(c, { ...payload, cached: false }, ttl, "MISS");
        }
      }
    } catch (error) {
      log("warn", "snapshot_search_read_failed", {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  if (!config.searchLiveFallback) {
    return c.json(
      errorResponse(
        "snapshot_unavailable",
        `Termo não está na captura diária. Termos monitorados: ${MONITORED_TERMS.join(", ")}.`,
      ),
      503,
      { "Cache-Control": "no-store" },
    );
  }

  const cacheKey = JSON.stringify({
    v: 6,
    kind: "search-live",
    q: termKeyValue,
    chains: [...included].sort(),
    reverse: includeReverse,
    pages: maxPages,
  });

  const cached = (await cacheGet(cacheKey)) as SearchResponse | null;
  if (cached !== null) {
    const ttl =
      cached.summary.errors > 0
        ? Math.min(60, config.cacheTtl)
        : config.cacheTtl;
    return searchJson(
      c,
      {
        ...cached,
        term,
        chains: included,
        includeReverse,
        source: "live",
        capturedAt: null,
        snapshotRunId: null,
        cached: true,
      },
      ttl,
      "HIT",
    );
  }

  const livePayload = await runSingleFlight(cacheKey, () =>
    buildSearchResponse({
      term,
      chains: included,
      includeReverse,
      config,
      maxPages,
    }),
  );
  const payload: SearchResponse = {
    ...livePayload,
    term,
    chains: included,
    includeReverse,
    source: "live",
    capturedAt: null,
    snapshotRunId: null,
  };

  // Erros de fonte são cacheados por no máximo 1 minuto para não segurar
  // um 422/429 antigo por todo o TTL de 5 minutos.
  const ttl =
    payload.summary.errors > 0
      ? Math.min(60, config.cacheTtl)
      : config.cacheTtl;
  await cachePut(cacheKey, payload, ttl);

  return searchJson(c, { ...payload, cached: false }, ttl, "MISS");
});

app.get("/api/basket", async (c) => {
  const config = createConfig(c.env as Record<string, unknown>);
  const requested = (c.req.query("chains") ?? "")
    .split(",")
    .map((slug) => slug.trim())
    .filter(Boolean);

  if (requested.length > 0) {
    const unknown = requested.filter((slug) => {
      const chain = CHAINS_BY_SLUG.get(slug);
      return !chain?.implemented || chain.access === "unsupported";
    });
    if (unknown.length > 0) {
      return c.json(
        errorResponse(
          "no_chains",
          `Redes desconhecidas ou fora do escopo: ${unknown.join(", ")}.`,
        ),
        400,
      );
    }
  }

  const rawCity = (c.req.query("city") ?? "").trim();
  const cityValidation = normalizeBasketCity(rawCity);
  if (!cityValidation.valid) {
    const message =
      rawCity.length > BASKET_CITY_MAX_LENGTH
        ? `A cidade deve ter no máximo ${BASKET_CITY_MAX_LENGTH} caracteres.`
        : `Cidade não atendida. Opções: ${knownBasketCities().join(", ")}.`;
    return c.json(errorResponse("invalid_city", message), 400);
  }
  const city = cityValidation.city;
  const chainSlugs = requested.length > 0 ? requested : null;
  const cacheKey = JSON.stringify({
    v: 1,
    kind: "basket-snapshot",
    chains: chainSlugs ? [...new Set(chainSlugs)].sort() : null,
    city: city ? normalizeName(city) : null,
  });
  const ttl = Math.min(30, config.cacheTtl);
  const cachedBasket = (await cacheGet(cacheKey)) as BasketResponse | null;
  if (cachedBasket !== null) {
    return searchJson(c, { ...cachedBasket, cached: true }, ttl, "HIT");
  }

  const store = getSnapshotStore(c.env);
  if (!store) {
    return c.json(
      errorResponse(
        "snapshot_unavailable",
        "Banco de snapshot indisponível. Aguarde a captura agendada ou configure o binding D1 DB.",
      ),
      503,
      { "Cache-Control": "no-store" },
    );
  }

  let snapshot: PublishedSnapshot | null;
  try {
    snapshot = await store.getLatestPublishedSnapshot();
  } catch (error) {
    log("error", "snapshot_read_failed", {
      error: error instanceof Error ? error.message : String(error),
    });
    return c.json(
      errorResponse(
        "snapshot_unavailable",
        "Não foi possível ler o snapshot no momento. Tente novamente em instantes.",
      ),
      503,
      { "Cache-Control": "no-store" },
    );
  }
  if (!snapshot) {
    return c.json(
      errorResponse(
        "snapshot_unavailable",
        "Nenhum snapshot publicado ainda. Os preços são capturados de madrugada; tente novamente depois da captura.",
      ),
      503,
      { "Cache-Control": "no-store" },
    );
  }

  const selected = filterSnapshotChains(snapshot, {
    chainSlugs,
    city,
  });
  if (selected.length === 0) {
    return c.json(
      errorResponse(
        "no_chains",
        "Nenhuma rede disponível no snapshot para os filtros informados.",
      ),
      400,
    );
  }

  const payload: BasketResponse = buildBasketResponseFromSnapshot(snapshot, {
    chainSlugs,
    city,
  });
  await cachePut(cacheKey, payload, ttl);
  return searchJson(c, { ...payload, cached: false }, ttl, "MISS");
});

app.get("/api/snapshot", async (c) => {
  const store = getSnapshotStore(c.env);
  const generatedAt = new Date().toISOString();
  if (!store) {
    const payload: SnapshotStatusResponse = {
      databaseAvailable: false,
      available: false,
      snapshotRunId: null,
      runDate: null,
      capturedAt: null,
      publishedAt: null,
      lastRun: null,
      generatedAt,
    };
    return c.json(payload, 200, { "Cache-Control": "no-store" });
  }
  try {
    const status = await store.getStatus();
    const payload: SnapshotStatusResponse = {
      databaseAvailable: true,
      available: status.snapshot.available,
      snapshotRunId: status.snapshot.runId,
      runDate: status.snapshot.runDate,
      capturedAt: status.snapshot.capturedAt,
      publishedAt: status.snapshot.publishedAt,
      lastRun: status.lastRun,
      generatedAt,
    };
    return c.json(payload, 200, { "Cache-Control": "no-store" });
  } catch (error) {
    log("error", "snapshot_status_failed", {
      error: error instanceof Error ? error.message : String(error),
    });
    return c.json(
      errorResponse(
        "snapshot_unavailable",
        "Não foi possível consultar o estado do snapshot.",
      ),
      503,
      { "Cache-Control": "no-store" },
    );
  }
});

// Fallback: assets estáticos (via binding) e entrada da SPA.
app.get("*", async (c) => {
  if (c.req.path === "/api" || c.req.path.startsWith("/api/")) {
    return c.json(
      errorResponse("not_found", "Rota de API não encontrada."),
      404,
    );
  }

  const hasExtension = /\.[a-z0-9]+$/i.test(c.req.path);
  const asset = await c.env.ASSETS.fetch(c.req.raw);

  // Com `not_found_handling: single-page-application`, o binding devolve o
  // index.html (200) até para assets inexistentes. Detecta isso pelo MIME.
  if (hasExtension) {
    const extension = c.req.path.split(".").pop()?.toLowerCase() ?? "";
    const contentType = asset.headers.get("Content-Type") ?? "";
    if (
      asset.status !== 404 &&
      extension !== "html" &&
      contentType.includes("text/html")
    ) {
      return c.json(errorResponse("not_found", "Arquivo não encontrado."), 404);
    }
    return asset;
  }

  if (asset.status !== 404) return asset;

  const index = await c.env.ASSETS.fetch(
    new URL("/index.html", c.req.url).toString(),
  );
  if (index.status === 404) {
    return c.text("Not found", 404);
  }
  return index;
});

app.onError((error, c) => {
  log("error", "unhandled_api_error", {
    requestId: c.req.header("cf-ray") ?? null,
    method: c.req.method,
    path: c.req.path,
    error: error instanceof Error ? error.message : String(error),
  });
  return c.json(
    errorResponse(
      "internal_error",
      "Falha inesperada ao consultar as redes. Tente novamente.",
    ),
    500,
    { "Cache-Control": "no-store" },
  );
});

app.notFound((c) =>
  c.json(errorResponse("not_found", "Rota não encontrada."), 404),
);
