import { describe, expect, it } from "vitest";

import { normalizarTexto, resolverOrigem, type OrigemPorFrase } from "./resolver";

const FRASES: OrigemPorFrase[] = [
  { id: "o-corolla", frases: ["Corolla"], junta_em: null },
  { id: "o-corolla-2020", frases: ["corolla 2020", "#C20"], junta_em: null },
  { id: "o-hilux-velha", frases: ["hilux"], junta_em: "o-hilux" },
  { id: "o-curta", frases: ["oi"], junta_em: null },
];

const semNada = { sourceMetadata: {}, textoDaPrimeiraMensagem: null, origensPorFrase: FRASES };

describe("resolverOrigem — prioridade", () => {
  it("anúncio com id vence a frase", () => {
    expect(
      resolverOrigem({
        sourceMetadata: { ad_platform: "meta_ads", ad_id: "1202", ad_title: "Feirão" },
        textoDaPrimeiraMensagem: "Vi o Corolla 2020",
        origensPorFrase: FRASES,
      }),
    ).toEqual({ via: "chave", tipo: "anuncio_meta", chave: "1202", nomeSugerido: "Feirão" });
  });

  it("anúncio sem título ganha nome provisório pelo fim do id", () => {
    expect(
      resolverOrigem({
        ...semNada,
        sourceMetadata: { ad_platform: "meta_ads", ad_id: "120210000000123456" },
      }),
    ).toMatchObject({ chave: "120210000000123456", nomeSugerido: "Anúncio 123456" });
  });

  it("anúncio pago sem id cai na origem genérica", () => {
    expect(resolverOrigem({ ...semNada, sourceMetadata: { ad_platform: "meta_ads" } })).toEqual({
      via: "chave",
      tipo: "anuncio_meta",
      chave: "meta_ads",
      nomeSugerido: "Anúncio Facebook/Instagram",
    });
  });

  it("Google e site", () => {
    expect(
      resolverOrigem({ ...semNada, sourceMetadata: { ad_platform: "google_ads" } }),
    ).toMatchObject({
      tipo: "anuncio_google",
      chave: "google_ads",
    });
    expect(
      resolverOrigem({
        ...semNada,
        sourceMetadata: { ad_platform: "site", utm_campaign: "black-friday" },
      }),
    ).toMatchObject({ tipo: "site", chave: "black-friday", nomeSugerido: "black-friday" });
    expect(resolverOrigem({ ...semNada, sourceMetadata: { ad_platform: "site" } })).toMatchObject({
      tipo: "site",
      chave: "site",
      nomeSugerido: "Site",
    });
  });

  it("plataforma desconhecida não inventa origem", () => {
    expect(resolverOrigem({ ...semNada, sourceMetadata: { ad_platform: "tiktok" } })).toBeNull();
  });

  it("nada reconhecido → null (Sem origem identificada)", () => {
    expect(resolverOrigem(semNada)).toBeNull();
    expect(resolverOrigem({ ...semNada, sourceMetadata: "lixo" })).toBeNull();
    expect(resolverOrigem({ ...semNada, sourceMetadata: null })).toBeNull();
  });
});

describe("resolverOrigem — frase", () => {
  const porFrase = (texto: string | null) =>
    resolverOrigem({ sourceMetadata: {}, textoDaPrimeiraMensagem: texto, origensPorFrase: FRASES });

  it("sem acento, sem maiúscula, espaços colapsados", () => {
    expect(normalizarTexto("  Olá,   CORÓLLA ")).toBe("ola, corolla");
    expect(porFrase("quero saber do CORÓLLA   2020")).toMatchObject({ origemId: "o-corolla-2020" });
  });

  it("a frase mais longa (mais específica) vence", () => {
    expect(porFrase("vi o corolla 2020 no anúncio")).toMatchObject({ origemId: "o-corolla-2020" });
    expect(porFrase("vi o corolla")).toMatchObject({ origemId: "o-corolla" });
  });

  it("código curto da mensagem pronta", () => {
    expect(porFrase("Olá! Vi o anúncio #c20")).toMatchObject({ origemId: "o-corolla-2020" });
  });

  it("origem juntada devolve o destino", () => {
    expect(porFrase("tem hilux?")).toMatchObject({ origemId: "o-hilux" });
  });

  it("frase curta demais é ignorada", () => {
    expect(porFrase("oi tudo bem")).toBeNull();
  });

  it("fora da primeira mensagem (texto null) não casa", () => {
    expect(porFrase(null)).toBeNull();
  });
});
