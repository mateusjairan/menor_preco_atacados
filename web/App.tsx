import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";

import type { ChainInfo, SearchResponse } from "../shared/types";
import { fetchChains, fetchSearch } from "./client";
import { BasketPage } from "./components/BasketPage";
import { ChainPicker } from "./components/ChainPicker";
import { EmptyState } from "./components/EmptyState";
import { IntroPage } from "./components/IntroPage";
import { ResultsDashboard } from "./components/ResultsDashboard";
import { SiteHeader } from "./components/SiteHeader";
import { Spinner } from "./components/Spinner";
import { formatNumber } from "./lib/format";
import {
  isKnownPath,
  normalizePath,
  ROUTE_PATH,
  type Route,
  routeFromPath,
} from "./lib/route";

type LoadState = "loading" | "ready" | "error";

interface AppProps {
  initialRoute?: Route;
}

export function App({ initialRoute }: AppProps = {}) {
  const [route, setRoute] = useState<Route>(() => {
    if (initialRoute) return initialRoute;
    if (typeof window === "undefined") return "intro";
    return routeFromPath(window.location.pathname);
  });
  const [chains, setChains] = useState<ChainInfo[]>([]);
  const [chainsState, setChainsState] = useState<LoadState>("loading");
  const [chainsError, setChainsError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [term, setTerm] = useState("");
  const [data, setData] = useState<SearchResponse | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [reverseEnabled, setReverseEnabled] = useState(true);
  const [vipKeyConfigured, setVipKeyConfigured] = useState(true);
  const [mercappKeyConfigured, setMercappKeyConfigured] = useState(true);
  const [maxPages, setMaxPages] = useState(2);

  const requestRef = useRef<AbortController | null>(null);
  const resultsRef = useRef<HTMLElement | null>(null);
  const scrollPendingRef = useRef(false);
  const routeRef = useRef<Route | null>(null);

  useEffect(() => () => requestRef.current?.abort(), []);

  useEffect(() => {
    const handleLocation = () => {
      const normalized = normalizePath(window.location.pathname);
      if (!isKnownPath(normalized)) {
        window.history.replaceState({}, "", ROUTE_PATH.intro);
      }
      setRoute(routeFromPath(normalized));
    };

    handleLocation();
    window.addEventListener("popstate", handleLocation);
    return () => window.removeEventListener("popstate", handleLocation);
  }, []);

  useEffect(() => {
    if (!("scrollRestoration" in window.history)) return;
    const previous = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    return () => {
      window.history.scrollRestoration = previous;
    };
  }, []);

  useEffect(() => {
    document.title =
      route === "intro"
        ? "Radar de Preço CE — Compare preços por unidade"
        : route === "basket"
          ? "Cesta básica — Radar de Preço CE"
          : "Comparador — Radar de Preço CE";
  }, [route]);

  useEffect(() => {
    const routeChanged = routeRef.current !== route;
    routeRef.current = route;
    if (!routeChanged) return;

    if (route === "intro") {
      window.scrollTo({ top: 0, behavior: "auto" });
      return;
    }

    const node = resultsRef.current;
    if (node && data && !searching) {
      node.focus({ preventScroll: true });
      node.scrollIntoView({ behavior: "auto", block: "start" });
      return;
    }

    window.scrollTo({ top: 0, behavior: "auto" });
  }, [route, data, searching]);

  useEffect(() => {
    if (!data || !scrollPendingRef.current) return;

    const node = resultsRef.current;
    if (!node) {
      scrollPendingRef.current = false;
      return;
    }

    scrollPendingRef.current = false;
    const reduce = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    node.focus({ preventScroll: true });
    node.scrollIntoView({
      behavior: reduce ? "auto" : "smooth",
      block: "start",
    });
  }, [data]);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const response = await fetchChains(controller.signal);
        setChains(response.chains);
        setReverseEnabled(response.reverseEnabled);
        setVipKeyConfigured(response.vipCommerceKeyConfigured);
        setMercappKeyConfigured(
          response.mercappClientIdConfigured ?? response.mercappKeyConfigured,
        );
        setMaxPages(response.defaultMaxPages);
        setSelected(
          new Set(
            response.chains
              .filter((chain) => chain.implemented && chain.available)
              .map((chain) => chain.slug),
          ),
        );
        setChainsState("ready");
      } catch (error) {
        if (controller.signal.aborted) return;
        setChainsState("error");
        setChainsError(
          error instanceof Error
            ? error.message
            : "Não foi possível carregar as redes.",
        );
      }
    };
    void load();
    return () => controller.abort();
  }, []);

  const implemented = useMemo(
    () => chains.filter((chain) => chain.implemented),
    [chains],
  );
  const availableCount = useMemo(
    () => chains.filter((chain) => chain.implemented && chain.available).length,
    [chains],
  );

  const navigate = (next: Route) => {
    if (next === route) return;
    window.history.pushState({}, "", ROUTE_PATH[next]);
    setRoute(next);
  };

  const toggleChain = (slug: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(slug)) next.delete(slug);
      else next.add(slug);
      return next;
    });
  };

  const selectAll = () => {
    setSelected(
      new Set(
        chains
          .filter((chain) => chain.implemented && chain.available)
          .map((chain) => chain.slug),
      ),
    );
  };

  const clearAll = () => setSelected(new Set());

  const runSearch = async (searchTerm: string, chainOverride?: ChainInfo[]) => {
    const query = searchTerm.trim();
    if (!query) {
      setSearchError("Digite um produto para buscar.");
      return;
    }

    const chosen = (
      chainOverride ??
      chains.filter(
        (chain) =>
          selected.has(chain.slug) && chain.implemented && chain.available,
      )
    ).filter((chain) => chain.implemented && chain.available);
    if (chosen.length === 0) {
      setSearchError("Selecione pelo menos uma rede disponível.");
      return;
    }

    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 60_000);

    setSearching(true);
    setSearchError(null);
    setData(null);
    scrollPendingRef.current = true;

    try {
      const response = await fetchSearch(
        {
          term: query,
          chains: chosen.map((chain) => chain.slug),
          reverse: chosen.some((chain) => chain.tier === "B"),
          pages: maxPages,
        },
        controller.signal,
      );
      if (requestRef.current !== controller) return;
      setData(response);
    } catch (error) {
      if (requestRef.current !== controller) return;
      scrollPendingRef.current = false;
      if (controller.signal.aborted) {
        setSearchError(
          "A busca demorou mais que o esperado. Tente novamente ou consulte menos redes.",
        );
      } else {
        setSearchError(
          error instanceof Error ? error.message : "Falha inesperada na busca.",
        );
      }
    } finally {
      window.clearTimeout(timeout);
      if (requestRef.current === controller) setSearching(false);
    }
  };

  const startIntroSearch = (query: string) => {
    const trimmed = query.trim();
    if (!trimmed) {
      setSearchError("Digite um produto para buscar.");
      return;
    }

    const available = chains.filter(
      (chain) => chain.implemented && chain.available,
    );
    if (available.length === 0) {
      setSearchError("Nenhuma rede disponível no momento.");
      return;
    }

    setSearchError(null);
    setSelected(new Set(available.map((chain) => chain.slug)));
    navigate("compare");
    void runSearch(trimmed, available);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void runSearch(term);
  };

  const handleIntroSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    startIntroSearch(term);
  };

  const handlePick = (suggestion: string) => {
    setTerm(suggestion);
    void runSearch(suggestion);
  };

  const handleIntroPick = (suggestion: string) => {
    setTerm(suggestion);
    startIntroSearch(suggestion);
  };

  const headerMeta = (
    <p className="masthead__meta">
      <span>
        <strong>{formatNumber(implemented.length)}</strong> redes
      </span>
      <span>
        <strong>{formatNumber(availableCount)}</strong> disponíveis agora
      </span>
    </p>
  );

  return (
    <div className="page">
      <SiteHeader route={route} meta={headerMeta} onNavigate={navigate} />

      {route === "intro" ? (
        <IntroPage
          term={term}
          onTermChange={setTerm}
          onSubmit={handleIntroSubmit}
          onSuggestion={handleIntroPick}
          chains={chains}
          chainsState={chainsState}
          chainsError={chainsError}
          availableCount={availableCount}
          searching={searching}
          searchError={searchError}
        />
      ) : route === "basket" ? (
        <BasketPage
          chains={chains}
          chainsState={chainsState}
          chainsError={chainsError}
          reverseEnabled={reverseEnabled}
          vipKeyConfigured={vipKeyConfigured}
          mercappKeyConfigured={mercappKeyConfigured}
        />
      ) : (
        <main>
          <section className="card search-card">
            <form onSubmit={handleSubmit}>
              <div className="search-row">
                <label className="search-field">
                  <span className="sr-only">Produto</span>
                  <input
                    type="search"
                    value={term}
                    onChange={(event) => setTerm(event.target.value)}
                    placeholder="Ex.: leite integral 1 L, arroz 5 kg, detergente"
                    autoComplete="off"
                    maxLength={120}
                    enterKeyHint="search"
                  />
                </label>
                <button
                  type="submit"
                  className="btn btn--primary"
                  disabled={searching || chainsState !== "ready"}
                >
                  {searching ? (
                    <>
                      <Spinner /> Buscando
                    </>
                  ) : (
                    "Buscar"
                  )}
                </button>
              </div>

              <div className="search-tools">
                <span className="search-tools__title">Redes consultadas</span>
                <div className="search-tools__actions">
                  <button type="button" className="link" onClick={selectAll}>
                    Todas disponíveis
                  </button>
                  <span aria-hidden="true">·</span>
                  <button type="button" className="link" onClick={clearAll}>
                    Limpar
                  </button>
                </div>
              </div>

              {chainsState === "loading" && (
                <p className="hint">
                  <Spinner /> Carregando redes…
                </p>
              )}

              {chainsState === "error" && (
                <p className="hint hint--error">
                  {chainsError ?? "Não foi possível carregar as redes."}
                </p>
              )}

              {chainsState === "ready" && (
                <>
                  <ChainPicker
                    chains={chains}
                    selected={selected}
                    onToggle={toggleChain}
                  />
                  {!reverseEnabled && (
                    <p className="hint hint--small">
                      As redes regionais estão desativadas neste ambiente.
                    </p>
                  )}
                  {reverseEnabled && !vipKeyConfigured && (
                    <p className="hint hint--small">
                      Pinheiro, Diniz e Villefort estão indisponíveis neste
                      ambiente.
                    </p>
                  )}
                  {reverseEnabled && !mercappKeyConfigured && (
                    <p className="hint hint--small">
                      As redes Mercadapp (São Luiz, Super Lagoa, Carnaúba e
                      outras) estão indisponíveis neste ambiente.
                    </p>
                  )}
                </>
              )}
            </form>
          </section>

          {searchError && (
            <div className="alert" role="alert">
              <strong>Não foi possível concluir a busca.</strong>
              <span>{searchError}</span>
            </div>
          )}

          {searching && (
            <section className="card loading-card" aria-live="polite">
              <Spinner />
              <div>
                <strong>Buscando ofertas nas redes selecionadas…</strong>
                <p className="muted">Isso pode levar alguns segundos.</p>
              </div>
            </section>
          )}

          {!searching && data && (
            <ResultsDashboard data={data} anchorRef={resultsRef} />
          )}

          {!searching && !data && !searchError && chainsState === "ready" && (
            <EmptyState chainCount={implemented.length} onPick={handlePick} />
          )}
        </main>
      )}

      <footer className="page-footer">
        <span>Radar de Preço CE</span>
        <span>
          Preço de catálogo público; pode variar por loja/CEP. Projeto não
          afiliado às redes citadas.
        </span>
      </footer>
    </div>
  );
}
