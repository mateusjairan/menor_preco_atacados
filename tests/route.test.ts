import { describe, expect, it } from "vitest";

import {
  isKnownPath,
  normalizePath,
  ROUTE_PATH,
  routeFromPath,
} from "../web/lib/route";

describe("rotas da SPA", () => {
  it("normaliza barras finais e raiz vazia", () => {
    expect(normalizePath("")).toBe("/");
    expect(normalizePath("/")).toBe("/");
    expect(normalizePath("/comparar/")).toBe("/comparar");
    expect(normalizePath("/comparar///")).toBe("/comparar");
  });

  it("mapeia /comparar para o comparador", () => {
    expect(routeFromPath("/comparar")).toBe("compare");
    expect(routeFromPath("/comparar/")).toBe("compare");
    expect(ROUTE_PATH.compare).toBe("/comparar");
  });

  it("mapeia /cesta para a cesta básica", () => {
    expect(routeFromPath("/cesta")).toBe("basket");
    expect(routeFromPath("/cesta/")).toBe("basket");
    expect(ROUTE_PATH.basket).toBe("/cesta");
    expect(isKnownPath("/cesta")).toBe(true);
  });

  it("mapeia a raiz e caminhos desconhecidos para a introdução", () => {
    expect(routeFromPath("/")).toBe("intro");
    expect(routeFromPath("/desconhecido")).toBe("intro");
    expect(routeFromPath("")).toBe("intro");
    expect(ROUTE_PATH.intro).toBe("/");
  });

  it("reconhece apenas caminhos conhecidos", () => {
    expect(isKnownPath("/")).toBe(true);
    expect(isKnownPath("/comparar/")).toBe(true);
    expect(isKnownPath("/desconhecido")).toBe(false);
  });
});
