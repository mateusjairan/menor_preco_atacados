export type Route = "intro" | "compare" | "basket";

export const ROUTE_PATH: Record<Route, string> = {
  intro: "/",
  compare: "/comparar",
  basket: "/cesta",
};

export function normalizePath(pathname: string): string {
  return pathname.replace(/\/+$/, "") || "/";
}

export function routeFromPath(pathname: string): Route {
  const path = normalizePath(pathname);
  if (path === ROUTE_PATH.compare) return "compare";
  if (path === ROUTE_PATH.basket) return "basket";
  return "intro";
}

export function isKnownPath(pathname: string): boolean {
  const path = normalizePath(pathname);
  return (
    path === ROUTE_PATH.intro ||
    path === ROUTE_PATH.compare ||
    path === ROUTE_PATH.basket
  );
}
