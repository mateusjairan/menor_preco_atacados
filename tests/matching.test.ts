import { describe, expect, it } from "vitest";

import type { PackageUnit, Product } from "../shared/types";
import {
  bestInGroup,
  GROUP_THRESHOLD,
  groupProducts,
  matchScore,
  nameWithoutSize,
  SIMILAR_THRESHOLD,
  similarGroupCount,
} from "../src/matching";
import { computeUnitPrice } from "../src/units";

function makeProduct(overrides: Partial<Product> = {}): Product {
  const price = overrides.price ?? 5;
  const packageSize =
    overrides.packageSize === undefined ? 1 : overrides.packageSize;
  const packageUnit: PackageUnit | null =
    overrides.packageUnit === undefined ? "l" : overrides.packageUnit;

  return {
    chain: "GBarbosa",
    chainSlug: "gbarbosa",
    name: "Leite Integral 1l",
    brand: "Marca",
    ean: null,
    price,
    listPrice: null,
    packageSize,
    packageUnit,
    unitPrice: overrides.unitPrice ?? computeUnitPrice(price, packageSize),
    url: "https://example.test/produto",
    imageUrl: null,
    collectedAt: "2026-01-01T00:00:00.000Z",
    access: "public",
    ...overrides,
  };
}

describe("matching cross-chain", () => {
  it("agrupa EAN igual entre redes", () => {
    const left = makeProduct({
      chain: "GBarbosa",
      chainSlug: "gbarbosa",
      ean: "7891000",
    });
    const right = makeProduct({
      chain: "Atacadão",
      chainSlug: "atacadao",
      name: "Leite Integral Outra Marca 1l",
      ean: "7891000",
    });

    const groups = groupProducts([left, right]);
    expect(groups).toHaveLength(1);
    expect(matchScore(left, right)).toBe(100);
    expect(groups[0]?.products).toHaveLength(2);
  });

  it("EAN diferente não agrupa", () => {
    const left = makeProduct({ ean: "111" });
    const right = makeProduct({ ean: "222", chainSlug: "atacadao" });
    expect(groupProducts([left, right])).toHaveLength(2);
  });

  it("fuzzy >= 85 agrupa sem aviso", () => {
    const left = makeProduct({ name: "Leite Integral Marca A 1l" });
    const right = makeProduct({
      name: "Leite Integral Marca B 1l",
      chainSlug: "atacadao",
    });
    const groups = groupProducts([left, right]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.similar).toBe(false);
  });

  it("fuzzy entre 60 e 84 agrupa com aviso", () => {
    const left = makeProduct({ name: "Leite Integral Marca A 1l" });
    const right = makeProduct({
      name: "Leite Desnatado Marca A 1l",
      chainSlug: "atacadao",
    });
    const groups = groupProducts([left, right]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.similar).toBe(true);
    expect(similarGroupCount(groups)).toBe(1);
  });

  it("fuzzy < 60 não agrupa", () => {
    const left = makeProduct({ name: "Leite Integral Marca A 1l" });
    const right = makeProduct({
      name: "Sabao em Po 1l",
      chainSlug: "atacadao",
    });
    expect(groupProducts([left, right])).toHaveLength(2);
  });

  it("tamanhos diferentes nunca agrupam", () => {
    const left = makeProduct({
      name: "Arroz Tipo 1 1kg",
      packageSize: 1,
      packageUnit: "kg",
    });
    const right = makeProduct({
      name: "Arroz Tipo 1 500g",
      packageSize: 0.5,
      packageUnit: "kg",
      chainSlug: "atacadao",
    });
    expect(matchScore(left, right)).toBe(0);
    expect(groupProducts([left, right])).toHaveLength(2);
  });

  it("tamanho ausente não agrupa com tamanho conhecido", () => {
    const left = makeProduct({
      name: "Detergente Neutro",
      packageSize: null,
      packageUnit: null,
    });
    const right = makeProduct({
      name: "Detergente Neutro 500ml",
      packageSize: 0.5,
      packageUnit: "l",
      chainSlug: "atacadao",
    });
    expect(groupProducts([left, right])).toHaveLength(2);
  });

  it("melhor do grupo usa preço unitário", () => {
    const expensive = makeProduct({
      name: "Arroz Tipo 1 1kg",
      price: 10,
      packageSize: 1,
      packageUnit: "kg",
    });
    const cheap = makeProduct({
      name: "Arroz Tipo 1 1kg",
      price: 8,
      packageSize: 1,
      packageUnit: "kg",
      chainSlug: "atacadao",
    });
    const groups = groupProducts([expensive, cheap]);
    expect(groups).toHaveLength(1);
    expect(bestInGroup(groups[0]!)).toBe(cheap);
  });

  it("normaliza acentos e tamanho", () => {
    expect(nameWithoutSize("Leite  Integral 1L")).toBe("leite integral");
    expect(nameWithoutSize("AÇÃO 1kg")).toBe("acao");
    expect(SIMILAR_THRESHOLD).toBeLessThan(GROUP_THRESHOLD);
  });
});
