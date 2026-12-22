import type { MouseEvent, ReactNode } from "react";

import { ROUTE_PATH, type Route } from "../lib/route";

interface SiteHeaderProps {
  route: Route;
  meta?: ReactNode;
  onNavigate: (route: Route) => void;
}

function handleLink(
  event: MouseEvent<HTMLAnchorElement>,
  target: Route,
  onNavigate: (route: Route) => void,
) {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  ) {
    return;
  }
  event.preventDefault();
  onNavigate(target);
}

function NavLink({
  target,
  label,
  onNavigate,
}: {
  target: Route;
  label: string;
  onNavigate: (route: Route) => void;
}) {
  return (
    <a
      className="masthead__action"
      href={ROUTE_PATH[target]}
      onClick={(event) => handleLink(event, target, onNavigate)}
    >
      {label}
    </a>
  );
}

const LEADS: Record<Route, string | null> = {
  intro: null,
  compare:
    "Compare o preço por litro, quilo ou unidade entre atacados e regionais do Ceará.",
  basket:
    "Veja onde a cesta básica de 12 itens, na quantidade-alvo pelo preço por unidade-base — inclusive com embalagens equivalentes — está mais barata nas redes do Ceará.",
};

export function SiteHeader({ route, meta, onNavigate }: SiteHeaderProps) {
  const brand = (
    <a
      className="masthead__brand"
      href={ROUTE_PATH.intro}
      onClick={(event) => handleLink(event, "intro", onNavigate)}
    >
      Radar de Preço CE
    </a>
  );

  return (
    <header className="masthead">
      <div className="masthead__row">
        {route === "intro" ? (
          brand
        ) : (
          <h1 className="masthead__title">{brand}</h1>
        )}
        <div className="masthead__aside">
          {route === "intro" ? (
            <>
              <NavLink
                target="compare"
                label="Abrir comparador"
                onNavigate={onNavigate}
              />
              <NavLink
                target="basket"
                label="Cesta básica"
                onNavigate={onNavigate}
              />
            </>
          ) : (
            <>
              {meta}
              {route === "compare" ? (
                <NavLink
                  target="basket"
                  label="Cesta básica"
                  onNavigate={onNavigate}
                />
              ) : (
                <NavLink
                  target="compare"
                  label="Comparador"
                  onNavigate={onNavigate}
                />
              )}
              <NavLink
                target="intro"
                label="Sobre o projeto"
                onNavigate={onNavigate}
              />
            </>
          )}
        </div>
      </div>
      {LEADS[route] && <p className="masthead__lead">{LEADS[route]}</p>}
    </header>
  );
}
