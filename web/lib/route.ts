export type Route = "intro" | "compare";

export const ROUTE_PATH: Record<Route, string> = {
  intro: "/",
  compare: "/comparar",
};

export function normalizePath(pathname: string): string {
  return pathname.replace(/\/+$/, "") || "/";
}

export function routeFromPath(pathname: string): Route {
  return normalizePath(pathname) === ROUTE_PATH.compare ? "compare" : "intro";
}

export function isKnownPath(pathname: string): boolean {
  const path = normalizePath(pathname);
  return path === ROUTE_PATH.intro || path === ROUTE_PATH.compare;
}
