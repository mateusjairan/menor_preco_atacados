import { useEffect, useMemo, useState } from "react";

import { BASKET_ITEMS } from "../../shared/basket";
import type {
  BasketChainResult,
  BasketResponse,
  ChainInfo,
} from "../../shared/types";
import { BASKET_BATCH_SIZE, fetchBasket, fetchBasketBatched } from "../client";
import {
  formatBRL,
  formatPct,
  formatSize,
  formatUnitPrice,
} from "../lib/format";
import { Spinner } from "./Spinner";

const DEFAULT_CITIES = ["Fortaleza", "Caucaia", "Horizonte", "Aracati"];

const STATIC_COMPOSITION = BASKET_ITEMS.map((item) => ({
  id: item.id,
  label: item.label,
  sizeLabel: formatSize(item.targetSize, item.targetUnit),
}));

const EMPTY_BASKET_RULE =
  "Cada item representa a quantidade-alvo pelo preço por unidade-base (kg, L ou un). Quando não há a embalagem exata, a cesta aceita a embalagem equivalente proporcional e informa a quantidade/embalagem escolhida em cada item.";

function normalizeCity(value: string): string {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

function emptyBasketResponse(city: string): BasketResponse {
  return {
    generatedAt: new Date().toISOString(),
    quantityRule: EMPTY_BASKET_RULE,
    city: city || null,
    chains: [],
    composition: BASKET_ITEMS.map((item) => ({
      id: item.id,
      label: item.label,
      sizeLabel: formatSize(item.targetSize, item.targetUnit),
      targetSize: item.targetSize,
      targetUnit: item.targetUnit,
    })),
    ranking: [],
    partial: [],
    best: null,
    savingsVsNext: null,
    savingsVsWorst: null,
    partialOnly: false,
    message: null,
  };
}

interface BasketCompositionProps {
  composition: Array<{ id: string; label: string; sizeLabel: string }>;
}

export function BasketComposition({ composition }: BasketCompositionProps) {
  return (
    <div className="basket-composition">
      <span className="intro__chains-label">Composição da cesta</span>
      <ul className="basket-composition__list">
        {composition.map((item) => (
          <li key={item.id}>
            <span>{item.label}</span>
            <strong>{item.sizeLabel}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

function BasketItemsTable({ result }: { result: BasketChainResult }) {
  if (result.items.length === 0) return null;
  return (
    <div className="table-wrap basket-table">
      <table>
        <caption className="sr-only">
          Itens da cesta encontrados em {result.chain}.
        </caption>
        <thead>
          <tr>
            <th scope="col">Item</th>
            <th scope="col">Produto</th>
            <th scope="col" className="num">
              Preço
            </th>
            <th scope="col">Link</th>
          </tr>
        </thead>
        <tbody>
          {result.items.map((match) => (
            <tr key={match.itemId}>
              <td>
                {match.label}
                <span className="basket-item-size"> {match.sizeLabel}</span>
                {match.equivalent && (
                  <span className="tag basket-item-equiv">equivalente</span>
                )}
              </td>
              <td className="product-cell">
                {match.product.name}
                <span className="basket-item-size basket-item-package">
                  {match.equivalent ? "equivale a " : ""}
                  {match.packagesLabel} ·{" "}
                  {formatUnitPrice(match.unitPrice, match.packageUnit)}
                </span>
              </td>
              <td className="num price-cell">{formatBRL(match.price)}</td>
              <td>
                {match.url ? (
                  <a
                    href={match.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="table-link"
                  >
                    Abrir
                  </a>
                ) : (
                  <span className="muted">—</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function chainLocation(location: {
  city: string | null;
  marketName: string | null;
}): string {
  return [location.city, location.marketName].filter(Boolean).join(" · ");
}

export function BasketDashboard({ data }: { data: BasketResponse }) {
  const { best, ranking, partial, savingsVsNext, savingsVsWorst } = data;
  const showWorst =
    savingsVsWorst !== null &&
    (savingsVsNext === null ||
      savingsVsWorst.chainSlug !== savingsVsNext.chainSlug);

  return (
    <div className="basket-dashboard" id="resultado-cesta">
      {best && (
        <section className="card basket-best" aria-labelledby="basket-best">
          <div className="section-head">
            <div>
              <h2 id="basket-best">Menor cesta completa</h2>
              <p className="muted">
                Soma dos 12 itens na quantidade-alvo, com embalagens
                equivalentes calculadas pelo preço por unidade-base.
              </p>
            </div>
            <span className="tag">Cesta 100%</span>
          </div>
          <div className="reference basket-best__row">
            <div className="reference__info">
              <h3>{best.chain}</h3>
              <p className="muted">{chainLocation(best) || "Ceará"}</p>
              {savingsVsNext && (
                <p className="reference__unit">
                  Economia de {formatBRL(savingsVsNext.brl)} (
                  {formatPct(savingsVsNext.pct)}) vs. {savingsVsNext.chain} (2º
                  lugar)
                </p>
              )}
              {showWorst && savingsVsWorst && (
                <p className="reference__unit">
                  Economia de {formatBRL(savingsVsWorst.brl)} (
                  {formatPct(savingsVsWorst.pct)}) vs. {savingsVsWorst.chain}, a
                  mais cara completa
                </p>
              )}
              {!savingsVsNext && (
                <p className="reference__unit">
                  Única rede com os 12 itens nesta consulta.
                </p>
              )}
            </div>
            <div className="reference__price">
              <span>Total da cesta</span>
              <strong>{formatBRL(best.total)}</strong>
            </div>
          </div>
        </section>
      )}

      {data.partialOnly && (
        <div className="alert alert--warning" role="status">
          <strong>Nenhuma rede completou a cesta.</strong>
          <span>{data.message}</span>
        </div>
      )}

      <p className="cache-note">{data.quantityRule}</p>

      {!data.partialOnly && partial.length > 0 && (
        <p className="cache-note">{data.message}</p>
      )}

      {ranking.length > 0 && (
        <section className="card basket-ranking" aria-labelledby="basket-rank">
          <div className="section-head">
            <div>
              <h2 id="basket-rank">Ranking das cestas completas</h2>
              <p className="muted">
                Do menor para o maior total. Redes com itens faltando ficam fora
                do ranking.
              </p>
            </div>
            <span className="table-counter">{ranking.length} redes</span>
          </div>
          <ol className="basket-rank">
            {ranking.map((result, index) => (
              <li
                key={result.chainSlug}
                className={`basket-chain ${
                  index === 0 ? "basket-chain--best" : ""
                }`}
              >
                <div className="basket-chain__head">
                  <span className="basket-rank__pos">{index + 1}º</span>
                  <div className="basket-chain__info">
                    <strong>{result.chain}</strong>
                    <p className="muted">
                      {[
                        chainLocation(result),
                        `${result.found}/${result.totalItems} itens`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  <strong className="basket-chain__total">
                    {formatBRL(result.total)}
                  </strong>
                </div>
                <details open={index === 0}>
                  <summary>
                    Ver itens e links ({result.found}/{result.totalItems})
                  </summary>
                  <BasketItemsTable result={result} />
                </details>
              </li>
            ))}
          </ol>
        </section>
      )}

      {partial.length > 0 && (
        <section
          className="card basket-partial"
          aria-labelledby="basket-partial"
        >
          <div className="section-head">
            <div>
              <h2 id="basket-partial">Fora do ranking — cobertura parcial</h2>
              <p className="muted">
                Itens ausentes não são somados como zero; por isso essas redes
                não recebem total fechado.
              </p>
            </div>
            <span className="table-counter">{partial.length} redes</span>
          </div>
          <div className="basket-partial__list">
            {partial.map((result) => (
              <article className="basket-chain" key={result.chainSlug}>
                <div className="basket-chain__head">
                  <div className="basket-chain__info">
                    <strong>{result.chain}</strong>
                    <p className="muted">
                      {[
                        chainLocation(result),
                        `${result.found}/${result.totalItems} itens`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  <span className="tag">
                    {Math.round(result.coverage * 100)}%
                  </span>
                </div>
                {result.error && (
                  <p className="hint hint--error">Erro: {result.error}</p>
                )}
                {result.missing.length > 0 && (
                  <p className="hint hint--small">
                    Faltam:{" "}
                    {result.missing
                      .map((item) => `${item.label} (${item.sizeLabel})`)
                      .join(", ")}
                    .
                  </p>
                )}
                {result.items.length > 0 && (
                  <details>
                    <summary>
                      Ver itens encontrados ({result.found}/{result.totalItems})
                    </summary>
                    <BasketItemsTable result={result} />
                  </details>
                )}
              </article>
            ))}
          </div>
        </section>
      )}

      {ranking.length === 0 && partial.length === 0 && (
        <section className="card empty">
          <h2>Nenhuma rede consultada</h2>
          <p className="muted">
            Não há redes disponíveis para os filtros selecionados.
          </p>
        </section>
      )}
    </div>
  );
}

type LoadState = "loading" | "ready" | "error";

interface BasketPageProps {
  chains?: ChainInfo[];
  chainsState?: LoadState;
  chainsError?: string | null;
  reverseEnabled?: boolean;
  vipKeyConfigured?: boolean;
  mercappKeyConfigured?: boolean;
}

export function BasketPage({
  chains,
  chainsState = "ready",
  chainsError = null,
  reverseEnabled = true,
  vipKeyConfigured = true,
  mercappKeyConfigured = true,
}: BasketPageProps) {
  const [city, setCity] = useState("");
  const [state, setState] = useState<LoadState>("loading");
  const [data, setData] = useState<BasketResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const chainList = useMemo(() => chains ?? [], [chains]);

  const cities = useMemo(() => {
    const seen = new Set(DEFAULT_CITIES);
    for (const chain of chainList) {
      if (chain.city) seen.add(chain.city);
    }
    return [...seen];
  }, [chainList]);

  const availableChains = useMemo(
    () => chainList.filter((chain) => chain.implemented && chain.available),
    [chainList],
  );

  const selectedChains = useMemo(() => {
    if (!city) return availableChains;
    const target = normalizeCity(city);
    return availableChains.filter(
      (chain) => !chain.city || normalizeCity(chain.city) === target,
    );
  }, [availableChains, city]);

  const selectedChainSlugs = useMemo(
    () => selectedChains.map((chain) => chain.slug),
    [selectedChains],
  );
  const batchCount = Math.ceil(selectedChainSlugs.length / BASKET_BATCH_SIZE);

  useEffect(() => {
    if (chainsState === "loading") {
      setState("loading");
      setData(null);
      setError(null);
      return;
    }
    if (chainsState === "error") {
      setState("error");
      setData(null);
      setError(chainsError ?? "Não foi possível carregar as redes.");
      return;
    }
    if (selectedChainSlugs.length === 0 && chains !== undefined) {
      setState("ready");
      setError(null);
      setData(emptyBasketResponse(city));
      return;
    }

    const controller = new AbortController();
    let timedOut = false;
    const timeout = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 90_000);

    setState("loading");
    setData(null);
    setError(null);

    const request =
      chains === undefined
        ? fetchBasket(city ? { city } : {}, controller.signal)
        : fetchBasketBatched(
            {
              chains: selectedChainSlugs,
              ...(city ? { city } : {}),
            },
            controller.signal,
          );

    request
      .then((response) => {
        if (controller.signal.aborted) return;
        setData(response);
        setState("ready");
      })
      .catch((caught) => {
        if (controller.signal.aborted && !timedOut) return;
        setState("error");
        setError(
          timedOut
            ? "A cesta demorou mais que o esperado. Tente novamente."
            : caught instanceof Error
              ? caught.message
              : "Falha inesperada ao montar a cesta.",
        );
      })
      .finally(() => window.clearTimeout(timeout));

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [chains, chainsState, chainsError, city, selectedChainSlugs]);

  return (
    <main className="basket">
      <section className="card basket-intro">
        <div className="section-head">
          <div>
            <h2>Cesta básica</h2>
            <p className="muted">
              Os 12 itens essenciais em quantidades-alvo padrão. Em cada rede,
              escolhemos o menor custo para a quantidade-alvo pelo preço por
              unidade-base (kg, L ou un), aceitando embalagens equivalentes como
              5 × 1 kg para arroz 5 kg; a embalagem escolhida fica visível em
              cada item. Só ranqueamos cestas com todos os itens.
            </p>
            <p className="hint hint--small">
              A consulta é dividida em lotes de até {BASKET_BATCH_SIZE} redes
              por vez para caber no limite de subrequests do Worker Free;
              chamadas diretas com mais redes exigem Workers Paid.
            </p>
          </div>
        </div>

        <div className="basket-filter">
          <label className="basket-filter__field">
            <span>Cidade</span>
            <select
              value={city}
              onChange={(event) => setCity(event.target.value)}
            >
              <option value="">Todas as cidades</option>
              {cities.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
          {state === "loading" && (
            <p className="hint">
              <Spinner /> Montando a cesta nas redes selecionadas…
            </p>
          )}
        </div>

        {(!reverseEnabled || !vipKeyConfigured || !mercappKeyConfigured) && (
          <div className="basket-hints">
            {!reverseEnabled && (
              <p className="hint hint--small">
                As redes regionais estão desativadas neste ambiente.
              </p>
            )}
            {reverseEnabled && !vipKeyConfigured && (
              <p className="hint hint--small">
                Pinheiro, Diniz e Villefort estão indisponíveis neste ambiente.
              </p>
            )}
            {reverseEnabled && !mercappKeyConfigured && (
              <p className="hint hint--small">
                As redes Mercadapp (São Luiz, Super Lagoa, Carnaúba e outras)
                estão indisponíveis neste ambiente.
              </p>
            )}
          </div>
        )}

        <BasketComposition composition={STATIC_COMPOSITION} />
      </section>

      {state === "loading" && (
        <section className="card loading-card" aria-live="polite">
          <Spinner />
          <div>
            <strong>Buscando os 12 itens em cada rede…</strong>
            <p className="muted">
              {batchCount > 0
                ? `Consulta em ${batchCount} ${
                    batchCount === 1 ? "lote" : "lotes"
                  } de até ${BASKET_BATCH_SIZE} redes para caber no limite do Worker Free; a primeira consulta pode levar alguns segundos.`
                : "São 12 buscas por rede; a primeira consulta pode levar alguns segundos."}
            </p>
          </div>
        </section>
      )}

      {state === "error" && (
        <div className="alert" role="alert">
          <strong>Não foi possível montar a cesta.</strong>
          <span>{error ?? "Falha inesperada."}</span>
          <span className="hint hint--small">
            A página consulta em lotes de até {BASKET_BATCH_SIZE} redes; se o
            limite de requisições for atingido, aguarde um minuto e tente
            novamente.
          </span>
        </div>
      )}

      {state === "ready" && data && <BasketDashboard data={data} />}

      <footer className="footer">
        <p>
          Preço de catálogo público no momento da consulta; pode variar por
          loja/CEP e não inclui preço de clube ou fidelidade. Projeto não
          afiliado às redes citadas.
        </p>
      </footer>
    </main>
  );
}
