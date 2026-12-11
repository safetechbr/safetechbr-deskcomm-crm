import { describe, expect, it } from "vitest";

import {
  DIGITANDO_DE_MIDIA_MS,
  DIGITANDO_MAXIMO_MS,
  DIGITANDO_MINIMO_MS,
  GRAVANDO_MINIMO_MS,
  esperaDaParte,
  esperaDeDigitacaoMs,
  esperaDeGravacaoMs,
  estimarDuracaoDoAudioMs,
  montarPartes,
  tipoDoAnexo,
} from "./mensagens-prontas";

describe("espera do 'digitando…'", () => {
  it("texto curto fica no piso", () => {
    expect(esperaDeDigitacaoMs("Oi!")).toBe(DIGITANDO_MINIMO_MS);
  });
  it("cresce com o tamanho e nunca passa de 5s", () => {
    const media = esperaDeDigitacaoMs("a".repeat(60));
    expect(media).toBeGreaterThan(DIGITANDO_MINIMO_MS);
    expect(media).toBeLessThan(DIGITANDO_MAXIMO_MS);
    expect(esperaDeDigitacaoMs("a".repeat(2000))).toBe(DIGITANDO_MAXIMO_MS);
  });
  it("não conta espaço nas pontas", () => {
    expect(esperaDeDigitacaoMs("   Oi!   ")).toBe(esperaDeDigitacaoMs("Oi!"));
  });
});

describe("espera do 'gravando áudio…'", () => {
  it("é a duração inteira do áudio, sem teto", () => {
    expect(esperaDeGravacaoMs(8_000)).toBe(8_000);
    expect(esperaDeGravacaoMs(125_000)).toBe(125_000);
  });
  it("áudio curtinho ou duração desconhecida cai no piso", () => {
    expect(esperaDeGravacaoMs(300)).toBe(GRAVANDO_MINIMO_MS);
    expect(esperaDeGravacaoMs(0)).toBe(GRAVANDO_MINIMO_MS);
    expect(esperaDeGravacaoMs(Number.NaN)).toBe(GRAVANDO_MINIMO_MS);
  });
  it("estima a duração pelo tamanho quando o navegador não lê o arquivo", () => {
    expect(estimarDuracaoDoAudioMs(40_000, "audio/ogg")).toBe(10_000);
    expect(estimarDuracaoDoAudioMs(160_000, "audio/mpeg")).toBe(10_000);
    // Formato desconhecido usa a taxa do MP3 em vez de quebrar.
    expect(estimarDuracaoDoAudioMs(160_000, "audio/x-algo")).toBe(10_000);
    expect(estimarDuracaoDoAudioMs(-5, "audio/ogg")).toBe(0);
  });
});

describe("ordem do envio", () => {
  it("só texto: uma parte de texto", () => {
    expect(montarPartes("Bom dia!", [])).toEqual([{ tipo: "texto", texto: "Bom dia!" }]);
  });
  it("texto vazio não vira parte", () => {
    expect(montarPartes("   ", [])).toEqual([]);
    expect(montarPartes("", [{ mime: "audio/ogg" }])).toEqual([
      { tipo: "audio", indice: 0, legenda: null },
    ]);
  });
  it("a legenda vai com a foto", () => {
    expect(montarPartes("Segue a foto", [{ mime: "image/jpeg" }])).toEqual([
      { tipo: "imagem", indice: 0, legenda: "Segue a foto" },
    ]);
  });
  it("a legenda vai com o vídeo", () => {
    expect(montarPartes("Olha o carro", [{ mime: "video/mp4" }])).toEqual([
      { tipo: "video", indice: 0, legenda: "Olha o carro" },
    ]);
  });
  it("áudio não leva texto: o texto sai ANTES, como mensagem", () => {
    expect(montarPartes("Escuta esse áudio", [{ mime: "audio/ogg" }])).toEqual([
      { tipo: "texto", texto: "Escuta esse áudio" },
      { tipo: "audio", indice: 0, legenda: null },
    ]);
  });
  it("[áudio, foto]: a legenda vai na foto, não no áudio, e a ordem de cadastro é mantida", () => {
    expect(montarPartes("Veja", [{ mime: "audio/ogg" }, { mime: "image/png" }])).toEqual([
      { tipo: "audio", indice: 0, legenda: null },
      { tipo: "imagem", indice: 1, legenda: "Veja" },
    ]);
  });
  it("só a PRIMEIRA mídia que leva legenda a recebe", () => {
    const partes = montarPartes("Oi", [{ mime: "image/png" }, { mime: "video/mp4" }]);
    expect(partes.map((p) => (p.tipo === "texto" ? null : p.legenda))).toEqual(["Oi", null]);
  });
  it("tipoDoAnexo lê o mime", () => {
    expect(tipoDoAnexo("audio/ogg")).toBe("audio");
    expect(tipoDoAnexo("video/mp4")).toBe("video");
    expect(tipoDoAnexo("image/jpeg")).toBe("imagem");
  });
});

describe("o que cada parte acende", () => {
  it("texto: digitando, pelo tamanho do texto", () => {
    expect(esperaDaParte({ tipo: "texto", texto: "Oi!" }, 0)).toEqual({
      presenca: "typing",
      ms: DIGITANDO_MINIMO_MS,
    });
  });
  it("áudio: gravando, pela duração", () => {
    expect(esperaDaParte({ tipo: "audio", indice: 0, legenda: null }, 12_000)).toEqual({
      presenca: "recording",
      ms: 12_000,
    });
  });
  it("foto sem legenda: o piso de mídia; com legenda comprida, o da legenda", () => {
    expect(esperaDaParte({ tipo: "imagem", indice: 0, legenda: null }, 0).ms).toBe(DIGITANDO_DE_MIDIA_MS);
    const comprida = "a".repeat(200);
    expect(esperaDaParte({ tipo: "imagem", indice: 0, legenda: comprida }, 0).ms).toBe(
      esperaDeDigitacaoMs(comprida),
    );
  });
});
