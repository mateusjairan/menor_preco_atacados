import { describe, expect, it } from "vitest";

import {
  computeUnitPrice,
  formatBRL,
  formatPct,
  formatSize,
  formatUnitPrice,
  parsePackage,
  stripSize,
} from "../src/units";

describe("parsePackage — tamanhos simples", () => {
  it.each([
    ["Leite Integral 1l", [1, "l"]],
    ["Arroz 5kg", [5, "kg"]],
    ["Pacote 500g", [0.5, "kg"]],
    ["900ml", [0.9, "l"]],
    ["30un", [30, "un"]],
    ["1,5l", [1.5, "l"]],
    ["1.5 L", [1.5, "l"]],
    ["500 mg", [0.0005, "kg"]],
    ["Leite 1 litro", [1, "l"]],
    ["Leite 1l caixa 12un", [12, "l"]],
    ["Detergente 500ml", [0.5, "l"]],
    ["Produto sem tamanho", [null, null]],
    ["", [null, null]],
    ["Ovos Dúzia", [12, "un"]],
    ["Ovos DZ", [12, "un"]],
    ["Meia dúzia de ovos", [6, "un"]],
    ["Ovos 2 Dúzias", [24, "un"]],
    ["Ovos 3 dz", [36, "un"]],
    ["Ovos 1,5 dúzia", [18, "un"]],
    ["Ovos 12", [12, "un"]],
    ["Ovos 12 Unidades", [12, "un"]],
    ["Ovos 12 graos", [null, null]],
    ["Pão Francês KG", [1, "kg"]],
    ["PAO COCO SL KG", [1, "kg"]],
  ])("%s", (text, expected) => {
    expect(parsePackage(text)).toEqual(expected);
  });
});

describe("parsePackage — multipacks, kits e ofertas", () => {
  it.each([
    ["Refrigerante Coca-Cola Lata 350ml com 6 Unidades", [2.1, "l"]],
    ["Refrigerante Coca-Cola Lata Pack c/ 6 Unid de 350ml Cada", [2.1, "l"]],
    ["Refrigerante Coca Cola Pack C6 350ml", [2.1, "l"]],
    ["Coca-Cola 6 x 350ml", [2.1, "l"]],
    ["Coca-Cola 6x350ml", [2.1, "l"]],
    ["Coca-Cola 2x2L", [4, "l"]],
    ["Coca-Cola 12 x 1 L", [12, "l"]],
    ["Coca-Cola 350ml Leve 6 Pague 5", [2.1, "l"]],
    ["Coca-Cola 6 latas 350ml", [2.1, "l"]],
    ["Coca-Cola 350ml 6un", [2.1, "l"]],
    ["Coca-Cola 2L Pack 6", [12, "l"]],
    ["Coca-Cola Pack 2L", [null, null]],
    ["Kit Coca-Cola 2l + Fanta 2 Litros", [4, "l"]],
    ["Coca-Cola 2l e Fanta 2l", [4, "l"]],
    ["Coca-Cola 2l + 6 unidades de 350ml", [4.1, "l"]],
    ["Coca-Cola 2,5 Litros", [2.5, "l"]],
    ["Copos descartáveis 30un", [30, "un"]],
    ["Coca-Cola 6 unidades", [6, "un"]],
    ["Refrigerante 2 litros", [2, "l"]],
    ["Refrigerante 500 mililitros", [0.5, "l"]],
    ["Refrigerante 2 lt", [2, "l"]],
    ["Arroz 1 quilograma", [1, "kg"]],
    ["Queijo 500 gramas", [0.5, "kg"]],
    ["Papel Higiênico 30m com 12 rolos", [12, "un"]],
    ["Papel Higiênico 30m Leve 16 Pague 15 Unid", [16, "un"]],
    ["Detergente Pato 40g Cada Leve 3 Pague 2 Unid", [0.12, "kg"]],
    ["Detergente Pato 40g Cada Leve3Pague 2 Unid", [0.12, "kg"]],
    ["Papel Higiênico 30m Leve 24 Pague 22", [24, "un"]],
    ["Papel Higiênico 30m Leve 12 Pague 11 Unidades", [12, "un"]],
    ["Papel Higiênico Neve 20m Leve 16 Pague 1596g", [16, "un"]],
    ["Papel Higiênico 30m com 12 rolos", [12, "un"]],
    ["Papel Higiênico 12 Rolos 96g", [12, "un"]],
    ["Papel Toalha 2 rolos 100g", [2, "un"]],
    ["Papel Higiênico 30m Leve 12 Rolos Pague 11 Rolos", [12, "un"]],
    ["Água Sanitária Leve 1l Pague 900ml", [1, "l"]],
    ["Água Sanitária Leve 5l Pague 4,5 Litros", [5, "l"]],
    ["Enxaguante Bucal Leve 500ml Pague 300ml", [0.5, "l"]],
    ["Enxaguante Bucal Leve 500 Pague 350ml", [0.5, "l"]],
    ["Enxaguante Bucal Leve 500 Pague 300ml", [0.5, "l"]],
    ["Enxaguante Bucal Leve 1l Pague 900ml", [1, "l"]],
    ["Pack de 6 350ml", [2.1, "l"]],
    ["Cerveja Fardo com 12 Latas 350ml", [4.2, "l"]],
    ["Cerveja Multipack 15x269ml", [4.035, "l"]],
    ["Pack 500ml", [null, null]],
    ["Pack Refrigerante Coca Cola Fanta Laranja 2L", [null, null]],
    ["Cerveja Budweiser Multipack LT 350ml", [null, null]],
    ["Alfajor Multipack Chocolate 50g", [null, null]],
    ["Fardo Cerveja 350ml", [null, null]],
    ["Café Santa Clara Premium Stand Pack 250g", [0.25, "kg"]],
    ["Picolé Bacio di Latte Chocolate Belga70g", [0.07, "kg"]],
    ["Óleo Gallo Limão Siciliano Vidro250ml", [0.25, "l"]],
    ["Condicionador Johnsons Frasco200ml", [0.2, "l"]],
    ["Inseticida Baygon 360mlEmbalagem Econômica", [0.36, "l"]],
    ["Iogurte Batavo 1 ,15KgEmbalagem Econômica", [1.15, "kg"]],
    ["Detergente Pato Refil 38gOferta Especial", [0.038, "kg"]],
    ["Óleo Liza Algodão 900mll", [0.9, "l"]],
    ["Papel Higiênico Dama 30m LV 24 PG 22 rolos", [24, "un"]],
    ["Papel Higiênico Neve 30m LV 32 PG 28 rolos", [32, "un"]],
    ["Enxaguante Listerine Zero L500P350ml", [0.5, "l"]],
    ["Cerveja 6-pack 350ml", [2.1, "l"]],
    ["Cerveja 12 pack 269ml", [3.228, "l"]],
  ])("%s", (text, expected) => {
    expect(parsePackage(text)).toEqual(expected);
  });
});

describe("preço unitário", () => {
  it("6 latas de 350 ml por R$ 22,49 = R$ 10,71/L", () => {
    const [size] = parsePackage("Coca-Cola Lata 350ml com 6 Unidades");
    expect(size).toBe(2.1);
    expect(computeUnitPrice(22.49, size)).toBeCloseTo(10.7095, 3);
  });

  it("garrafa única não é multiplicada", () => {
    const parsed = parsePackage("Coca-Cola Pet 2L");
    expect(parsed).toEqual([2, "l"]);
    expect(computeUnitPrice(10, 2)).toBe(5);
  });

  it("compara 1kg e 500g pelo conteúdo", () => {
    expect(computeUnitPrice(10, 1)).toBe(10);
    expect(computeUnitPrice(4, 0.5)).toBe(8);
  });

  it("sem tamanho não há preço unitário", () => {
    expect(computeUnitPrice(5, null)).toBeNull();
    expect(computeUnitPrice(null, 1)).toBeNull();
  });
});

describe("formatação", () => {
  it("remove o tamanho do nome", () => {
    expect(stripSize("Leite Integral 1l").trim().split(/\s+/)).toEqual([
      "Leite",
      "Integral",
    ]);
    expect(stripSize("Leite 1l")).not.toContain("1l");
  });

  it("formata tamanhos", () => {
    expect(formatSize(1, "l")).toBe("1 L");
    expect(formatSize(1.5, "l")).toBe("1,5 L");
    expect(formatSize(0.5, "kg")).toBe("500 g");
    expect(formatSize(0.045, "kg")).toBe("45 g");
    expect(formatSize(0.0005, "kg")).toBe("500 mg");
    expect(formatSize(0.9, "l")).toBe("900 ml");
    expect(formatSize(null, null)).toBe("—");
  });

  it("formata preços", () => {
    expect(formatUnitPrice(9.98, "l")).toBe("R$ 9,98/L");
    expect(formatUnitPrice(null, "l")).toBe("—");
    expect(formatBRL(1234.5)).toBe("R$ 1.234,50");
    expect(formatBRL(null)).toBe("—");
    expect(formatPct(0.53)).toBe("53%");
    expect(formatPct(null)).toBe("—");
  });
});
