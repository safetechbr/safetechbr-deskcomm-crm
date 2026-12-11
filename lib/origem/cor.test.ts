import { describe, expect, it } from "vitest";

import { corDaOrigem } from "./cor";

describe("corDaOrigem", () => {
  it("usa o #rrggbb da coluna quando existe", () => {
    expect(corDaOrigem({ id: "a", cor: "#12ab34" })).toBe("#12ab34");
  });

  it("sem cor válida, deriva do id — sempre a mesma para a mesma origem", () => {
    const a = corDaOrigem({ id: "origem-a", cor: null });
    expect(a).toMatch(/^hsl\(\d{1,3} 65% 48%\)$/);
    expect(corDaOrigem({ id: "origem-a", cor: "vermelho" })).toBe(a);
    expect(corDaOrigem({ id: "origem-b", cor: null })).not.toBe(a);
  });
});
