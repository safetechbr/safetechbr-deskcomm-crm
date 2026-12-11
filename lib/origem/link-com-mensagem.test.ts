import { describe, expect, it } from "vitest";

import {
  fraseEhGenerica,
  montarLinkComMensagem,
  normalizarNumeroDoLink,
  sugerirCodigoCurto,
} from "./link-com-mensagem";
import { resolverOrigem } from "./resolver";

describe("normalizarNumeroDoLink", () => {
  it("põe o 55 quando vem sem país e tira a pontuação", () => {
    expect(normalizarNumeroDoLink("(11) 99999-9999")).toBe("5511999999999");
    expect(normalizarNumeroDoLink("+55 11 99999-9999")).toBe("5511999999999");
  });
  it("recusa o que não parece telefone", () => {
    for (const ruim of ["", "123", "abc", "1".repeat(16)])
      expect(normalizarNumeroDoLink(ruim)).toBeNull();
  });
});

describe("montarLinkComMensagem", () => {
  it("codifica acento, espaço, # e emoji no ?text=", () => {
    const link = montarLinkComMensagem("11999999999", "Olá! Vi o Corolla 2020 #C20");
    expect(link).toBe(
      "https://wa.me/5511999999999?text=Ol%C3%A1!%20Vi%20o%20Corolla%202020%20%23C20",
    );
    expect(decodeURIComponent(link!.split("text=")[1]!)).toBe("Olá! Vi o Corolla 2020 #C20");
  });
  it("recusa mensagem vazia, longa demais ou número ruim", () => {
    expect(montarLinkComMensagem("11999999999", "  ")).toBeNull();
    expect(montarLinkComMensagem("11999999999", "a".repeat(301))).toBeNull();
    expect(montarLinkComMensagem("12", "oi tudo bem")).toBeNull();
  });
  it("a mensagem do link é reconhecida pela frase da origem (ponta a ponta)", () => {
    const frase = sugerirCodigoCurto("Corolla 2020");
    const mensagem = `Olá! Vi o anúncio ${frase}`;
    const d = resolverOrigem({
      sourceMetadata: null,
      textoDaPrimeiraMensagem: mensagem,
      origensPorFrase: [{ id: "o1", frases: [frase], junta_em: null }],
    } as never);
    expect(d).toMatchObject({ via: "frase", origemId: "o1" });
  });
});

describe("sugerirCodigoCurto / fraseEhGenerica", () => {
  it("monta o código do nome", () => {
    expect(sugerirCodigoCurto("Corolla 2020")).toBe("#C20");
    expect(sugerirCodigoCurto("Feirão de Dezembro")).toBe("#FDD");
    expect(sugerirCodigoCurto("!")).toBe("");
  });
  it("avisa de frase curta ou comum, não do código", () => {
    for (const g of ["Olá", "oi!", "Bom dia", "tenho interesse"])
      expect(fraseEhGenerica(g)).toBe(true);
    expect(fraseEhGenerica("#C20x")).toBe(false);
    expect(fraseEhGenerica("anuncio do corolla 2020")).toBe(false);
  });
});
