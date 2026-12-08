import { describe, expect, it } from "vitest";

import { lerDefinicao, limparCriteriosQueSumiram, validarDefinicao } from "./visoes-salvas";

describe("validarDefinicao (gravação, estrita)", () => {
  it("aceita filtros e ordem", () => {
    const r = validarDefinicao({
      filtros: { status: "open", tag: ["vip"], valor_min: 1000 },
      ordem: { coluna: "valor", direcao: "desc" },
    });
    expect(r.ok).toBe(true);
  });

  it("aceita definição vazia (a lista sem filtro)", () => {
    expect(validarDefinicao({ filtros: {}, ordem: null }).ok).toBe(true);
  });

  it("recusa `hoje` e `moeda`: não são escolha da pessoa", () => {
    for (const filtros of [{ hoje: "2026-12-03" }, { moeda: "BRL" }]) {
      const r = validarDefinicao({ filtros, ordem: null });
      expect(r.ok).toBe(false);
    }
  });

  it("recusa chave desconhecida, nomeando-a", () => {
    const r = validarDefinicao({ filtros: { cor: "azul" }, ordem: null });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.parametro).toBe("definition.filtros");
  });

  it("recusa valor inválido, nomeando o campo", () => {
    const r = validarDefinicao({ filtros: { status: "tudo" }, ordem: null });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.parametro).toBe("definition.filtros.status");
  });

  it("recusa ordem por coluna que não existe", () => {
    const r = validarDefinicao({ filtros: {}, ordem: { coluna: "nome", direcao: "asc" } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.parametro).toBe("definition.ordem.coluna");
  });

  it("recusa o que não é objeto", () => {
    expect(validarDefinicao(null).ok).toBe(false);
    expect(validarDefinicao([]).ok).toBe(false);
  });
});

describe("lerDefinicao (leitura, tolerante)", () => {
  it("visão válida volta inteira, sem descartes", () => {
    const entrada = { filtros: { status: "won", q: "ana" }, ordem: { coluna: "valor", direcao: "asc" } };
    const r = lerDefinicao(entrada);
    expect(r.descartados).toEqual([]);
    expect(r.definicao).toEqual(entrada);
  });

  it("critério antigo some e é DITO; o resto abre", () => {
    const r = lerDefinicao({ filtros: { status: "open", cor: "azul", valor_min: -5 }, ordem: null });
    expect(r.definicao.filtros).toEqual({ status: "open" });
    expect(r.descartados.sort()).toEqual(["cor", "valor_min"]);
  });

  it("ordem inválida cai para a ordem padrão e é dita", () => {
    const r = lerDefinicao({ filtros: {}, ordem: { coluna: "x", direcao: "asc" } });
    expect(r.definicao.ordem).toBeNull();
    expect(r.descartados).toEqual(["ordem"]);
  });

  it("lixo vira lista sem filtro, dizendo que descartou tudo", () => {
    for (const lixo of [null, "texto", 7, [], { filtros: "x" }]) {
      const r = lerDefinicao(lixo);
      expect(r.definicao).toEqual({ filtros: {}, ordem: null });
      expect(r.descartados.length).toBeGreaterThan(0);
    }
  });

  it("`hoje` salvo por versão antiga é descartado (não é escolha da pessoa)", () => {
    const r = lerDefinicao({ filtros: { hoje: "2026-01-01", status: "open" }, ordem: null });
    expect(r.definicao.filtros).toEqual({ status: "open" });
    expect(r.descartados).toEqual(["hoje"]);
  });
});

describe("limparCriteriosQueSumiram", () => {
  const com = (owner: string) => ({ filtros: { owner, status: "open" as const }, ordem: null });
  const vivos = { pessoas: new Set(["p1"]), agentes: new Set(["a1"]) };

  it("responsável que ainda existe fica", () => {
    expect(limparCriteriosQueSumiram(com("p1"), vivos).descartados).toEqual([]);
    expect(limparCriteriosQueSumiram(com("agent:a1"), vivos).descartados).toEqual([]);
  });

  it("pessoa que saiu do time é descartada e DITA; o resto da visão fica", () => {
    const r = limparCriteriosQueSumiram(com("p9"), vivos);
    expect(r.descartados).toEqual(["owner"]);
    expect(r.definicao.filtros).toEqual({ status: "open" });
  });

  it("agente que sumiu também", () => {
    expect(limparCriteriosQueSumiram(com("agent:a9"), vivos).descartados).toEqual(["owner"]);
  });

  it("`unassigned` e visão sem responsável nunca são descartados", () => {
    expect(limparCriteriosQueSumiram(com("unassigned"), vivos).descartados).toEqual([]);
    expect(limparCriteriosQueSumiram({ filtros: {}, ordem: null }, vivos).descartados).toEqual([]);
  });

  it("lista ainda não carregada (null) NÃO descarta: não ler não é sumir", () => {
    const r = limparCriteriosQueSumiram(com("p9"), { pessoas: null, agentes: null });
    expect(r.descartados).toEqual([]);
    expect(r.definicao.filtros.owner).toBe("p9");
  });
});
