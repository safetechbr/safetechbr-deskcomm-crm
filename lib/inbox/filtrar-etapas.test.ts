import { describe, it, expect } from "vitest";

import { filtrarEtapas } from "./filtrar-etapas";

const ETAPAS = [
  { id: "1", name: "Novo", is_won: false, is_lost: false },
  { id: "2", name: "Negociação", is_won: false, is_lost: false },
  { id: "3", name: "Pedido confirmado", is_won: true, is_lost: false },
  { id: "4", name: "Perdido", is_won: false, is_lost: true },
];

describe("filtrarEtapas — busca da paleta de etapas", () => {
  it("busca vazia devolve todas, na ordem do funil", () => {
    expect(filtrarEtapas(ETAPAS, "").map((e) => e.id)).toEqual(["1", "2", "3", "4"]);
    expect(filtrarEtapas(ETAPAS, "   ").map((e) => e.id)).toEqual(["1", "2", "3", "4"]);
  });

  it('"neg" acha "Negociação"', () => {
    expect(filtrarEtapas(ETAPAS, "neg").map((e) => e.name)).toEqual(["Negociação"]);
  });

  it("ignora acento e caixa nos dois lados", () => {
    expect(filtrarEtapas(ETAPAS, "NEGOCIACAO").map((e) => e.id)).toEqual(["2"]);
    expect(filtrarEtapas(ETAPAS, "negociação").map((e) => e.id)).toEqual(["2"]);
  });

  it("acha no meio do nome, não só no começo", () => {
    expect(filtrarEtapas(ETAPAS, "confirm").map((e) => e.id)).toEqual(["3"]);
  });

  it("sem resultado devolve lista vazia", () => {
    expect(filtrarEtapas(ETAPAS, "xyz")).toEqual([]);
  });

  it("não reordena nem muta a lista de entrada", () => {
    const copia = [...ETAPAS];
    filtrarEtapas(ETAPAS, "o");
    expect(ETAPAS).toEqual(copia);
  });
});
