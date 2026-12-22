import type { FormEvent } from "react";

import type { ChainInfo } from "../../shared/types";
import { formatNumber } from "../lib/format";
import { SUGGESTIONS } from "../lib/suggestions";
import { Spinner } from "./Spinner";

type LoadState = "loading" | "ready" | "error";

interface IntroPageProps {
  term: string;
  onTermChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onSuggestion: (value: string) => void;
  chains: ChainInfo[];
  chainsState: LoadState;
  chainsError: string | null;
  availableCount: number;
  searching: boolean;
  searchError: string | null;
}

const VALUE_ITEMS = [
  {
    title: "Preço por unidade",
    body: "R$ por litro, quilo ou unidade, não apenas o valor da etiqueta.",
  },
  {
    title: "Redes do Ceará",
    body: "Atacados e regionais em um só lugar, com o mesmo critério de comparação.",
  },
  {
    title: "Comparação justa",
    body: "Multipacks e embalagens diferentes entram no mesmo cálculo.",
  },
];

const STEPS = [
  {
    title: "Digite o produto",
    body: "Use o nome, a marca ou o tamanho da embalagem.",
  },
  {
    title: "Confira as redes",
    body: "A busca inicial consulta todas as redes disponíveis.",
  },
  {
    title: "Compare o menor preço",
    body: "O ranking é por litro, quilo ou unidade, não pelo valor da etiqueta.",
  },
];

export function IntroPage({
  term,
  onTermChange,
  onSubmit,
  onSuggestion,
  chains,
  chainsState,
  chainsError,
  availableCount,
  searching,
  searchError,
}: IntroPageProps) {
  const implementedChains = chains.filter((chain) => chain.implemented);
  const searchDisabled =
    searching || chainsState !== "ready" || availableCount === 0;

  const hint = searching
    ? "Buscando ofertas. Isso pode levar alguns segundos."
    : chainsState === "loading"
      ? "Carregando redes…"
      : chainsState === "error"
        ? (chainsError ?? "Não foi possível carregar as redes.")
        : availableCount === 0
          ? "Nenhuma rede disponível no momento."
          : `Grátis, sem cadastro. A busca inicial consulta todas as ${formatNumber(
              availableCount,
            )} redes disponíveis.`;

  const hintIsError =
    chainsState === "error" ||
    (chainsState === "ready" && availableCount === 0);

  return (
    <main className="intro">
      <section className="intro__hero">
        <h1 className="intro__title">Compare o preço que realmente importa.</h1>
        <p className="intro__lead">
          O Radar de Preço CE reúne ofertas de atacados e regionais do Ceará e
          calcula o preço por litro, quilo ou unidade — inclusive multipacks —
          para você comparar embalagens diferentes de forma justa.
        </p>

        <form className="intro__search" onSubmit={onSubmit}>
          <div className="search-row">
            <label className="search-field">
              <span className="sr-only">Produto</span>
              <input
                type="search"
                value={term}
                onChange={(event) => onTermChange(event.target.value)}
                placeholder="O que você precisa comprar?"
                autoComplete="off"
                maxLength={120}
                enterKeyHint="search"
                aria-describedby="intro-search-hint"
              />
            </label>
            <button
              type="submit"
              className="btn btn--primary"
              disabled={searchDisabled}
            >
              {searching ? (
                <>
                  <Spinner /> Buscando
                </>
              ) : (
                "Comparar preços"
              )}
            </button>
          </div>

          <p
            id="intro-search-hint"
            className={`intro__hint ${hintIsError ? "intro__hint--error" : ""}`}
          >
            {hint}
          </p>

          {searchError && (
            <div className="alert" role="alert">
              <strong>Não foi possível concluir a busca.</strong>
              <span>{searchError}</span>
            </div>
          )}
        </form>

        <fieldset className="suggestions intro__suggestions">
          <legend className="sr-only">
            Sugestões de busca (termos monitorados)
          </legend>
          {SUGGESTIONS.map((suggestion) => (
            <button
              type="button"
              className="suggestion"
              key={suggestion}
              onClick={() => onSuggestion(suggestion)}
              disabled={searchDisabled}
            >
              {suggestion}
            </button>
          ))}
        </fieldset>
        <p className="hint hint--small">
          Esses termos fazem parte da captura diária no snapshot. Outros termos
          podem não estar disponíveis quando a busca ao vivo está desativada.
        </p>

        {chainsState === "ready" && implementedChains.length > 0 && (
          <div className="intro__chains">
            <span className="intro__chains-label">Redes acompanhadas</span>
            <p>{implementedChains.map((chain) => chain.name).join(" · ")}</p>
          </div>
        )}
      </section>

      <section className="intro__section" aria-labelledby="intro-value">
        <h2 id="intro-value">O que você encontra</h2>
        <div className="intro__columns">
          {VALUE_ITEMS.map((item) => (
            <article className="intro__column" key={item.title}>
              <h3>{item.title}</h3>
              <p>{item.body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="intro__section" aria-labelledby="intro-steps">
        <h2 id="intro-steps">Como funciona</h2>
        <ol className="intro__steps">
          {STEPS.map((step, index) => (
            <li className="intro__step" key={step.title}>
              <span className="intro__step-index">
                {String(index + 1).padStart(2, "0")}
              </span>
              <div>
                <h3>{step.title}</h3>
                <p>{step.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="intro__section" aria-labelledby="intro-transparency">
        <h2 id="intro-transparency">Transparência</h2>
        <p className="intro__note">
          Preços de catálogo público no momento da consulta. Podem variar por
          loja/CEP e não incluem preço de clube ou fidelidade. O projeto não é
          afiliado às redes citadas.
        </p>
      </section>
    </main>
  );
}
