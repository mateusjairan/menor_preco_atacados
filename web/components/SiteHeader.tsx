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
        {route === "compare" ? (
          <h1 className="masthead__title">{brand}</h1>
        ) : (
          brand
        )}
        <div className="masthead__aside">
          {route === "intro" ? (
            <a
              className="masthead__action"
              href={ROUTE_PATH.compare}
              onClick={(event) => handleLink(event, "compare", onNavigate)}
            >
              Abrir comparador
            </a>
          ) : (
            <>
              {meta}
              <a
                className="masthead__action"
                href={ROUTE_PATH.intro}
                onClick={(event) => handleLink(event, "intro", onNavigate)}
              >
                Sobre o projeto
              </a>
            </>
          )}
        </div>
      </div>
      {route === "compare" && (
        <p className="masthead__lead">
          Compare o preço por litro, quilo ou unidade entre atacados e regionais
          do Ceará.
        </p>
      )}
    </header>
  );
}
