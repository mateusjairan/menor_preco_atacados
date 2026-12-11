import { describe, expect, it } from "vitest";

import { clampInt, safeHttpUrl } from "../src/utils";

describe("safeHttpUrl", () => {
  it("aceita URLs HTTP(S)", () => {
    expect(safeHttpUrl("https://example.test/produto")).toBe(
      "https://example.test/produto",
    );
    expect(safeHttpUrl(" http://example.test/ ")).toBe("http://example.test/");
  });

  it("resolve caminhos relativos contra uma base confiável", () => {
    expect(safeHttpUrl("/produto/1", "https://example.test")).toBe(
      "https://example.test/produto/1",
    );
  });

  it("rejeita esquemas perigosos e valores inválidos", () => {
    expect(safeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(safeHttpUrl("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(safeHttpUrl("file:///etc/passwd")).toBeNull();
    expect(safeHttpUrl("")).toBeNull();
    expect(safeHttpUrl(null)).toBeNull();
    expect(safeHttpUrl(123)).toBeNull();
  });
});

describe("clampInt", () => {
  it("aplica mínimo e máximo", () => {
    expect(clampInt("0", 2, 1, 5)).toBe(1);
    expect(clampInt("9", 2, 1, 5)).toBe(5);
    expect(clampInt("3", 2, 1, 5)).toBe(3);
    expect(clampInt("abc", 2, 1, 5)).toBe(2);
  });
});
