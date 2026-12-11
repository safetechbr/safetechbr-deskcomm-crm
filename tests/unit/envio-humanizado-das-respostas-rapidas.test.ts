import { describe, expect, it } from "vitest";

import {
  TETO_DIGITANDO_MS,
  TETO_GRAVANDO_MS,
  esperaDeDigitacaoMs,
  esperaDeGravacaoMs,
  planoDeEnvio,
  tipoDaResposta,
} from "@/lib/inbox/envio-humanizado";
import {
  extensaoDaMidia,
  farejarTipoDeMidia,
  mimeDaMidia,
  tetoDaMidia,
  TAMANHO_MAXIMO_DO_VIDEO,
} from "@/lib/templates/midias";

const ORG = "11111111-1111-4111-8111-111111111111";
const caminho = (ext: string) =>
  `${ORG}/templates/t1/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.${ext}`;
const midia = (ext: string) => ({ storage_path: caminho(ext), media_mime: "x", media_size_bytes: 1 });
const contato = { name: "Maria Souza", displayName: null };

describe("tipoDaResposta", () => {
  it("lê o tipo do caminho da mídia; sem mídia é texto", () => {
    expect(tipoDaResposta({ midias: null })).toBe("texto");
    expect(tipoDaResposta({ midias: [midia("jpg")] })).toBe("foto");
    expect(tipoDaResposta({ midias: [midia("ogg")] })).toBe("audio");
    expect(tipoDaResposta({ midias: [midia("mp4")] })).toBe("video");
  });
});

describe("espera humanizada", () => {
  it("texto: proporcional, com piso e teto", () => {
    expect(esperaDeDigitacaoMs("")).toBe(0);
    expect(esperaDeDigitacaoMs("oi")).toBe(1_200);
    expect(esperaDeDigitacaoMs("um dois tres quatro cinco seis seven oito nove dez")).toBeGreaterThan(1_200);
    expect(esperaDeDigitacaoMs("palavra ".repeat(500))).toBe(TETO_DIGITANDO_MS);
  });
  it("áudio: a duração real, com piso e teto", () => {
    expect(esperaDeGravacaoMs(0)).toBe(2_000);
    expect(esperaDeGravacaoMs(NaN)).toBe(2_000);
    expect(esperaDeGravacaoMs(6)).toBe(6_000);
    expect(esperaDeGravacaoMs(120)).toBe(TETO_GRAVANDO_MS);
  });
});

describe("planoDeEnvio", () => {
  it("só texto: um passo, com o nome interpolado", () => {
    const p = planoDeEnvio({ id: "1", title: "t", body: "Oi {{primeiro_nome}}!" }, contato);
    expect(p).toEqual([{ tipo: "texto", texto: "Oi Maria!" }]);
  });
  it("foto com texto: o texto vira legenda da primeira mídia", () => {
    const p = planoDeEnvio({ id: "1", title: "t", body: "Veja", midias: [midia("jpg"), midia("png")] }, contato);
    expect(p).toHaveLength(2);
    expect(p[0]).toMatchObject({ tipo: "imagem", indice: 0, legenda: "Veja" });
    expect(p[1]).toMatchObject({ tipo: "imagem", indice: 1, legenda: undefined });
  });
  it("áudio nunca leva legenda: o texto sai antes, como mensagem própria", () => {
    const p = planoDeEnvio({ id: "1", title: "t", body: "Escute", midias: [midia("ogg")] }, contato);
    expect(p.map((x) => x.tipo)).toEqual(["texto", "audio"]);
  });
  it("vídeo leva legenda", () => {
    const p = planoDeEnvio({ id: "1", title: "t", body: "Olha", midias: [midia("mp4")] }, contato);
    expect(p).toEqual([expect.objectContaining({ tipo: "video", legenda: "Olha" })]);
  });
});

describe("vídeo MP4 nas mídias", () => {
  const mp4 = (marca: string) =>
    new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, ...[...marca].map((c) => c.charCodeAt(0)), 0, 0, 0, 0]);
  it("reconhece MP4 de vídeo e separa o M4A (áudio)", () => {
    expect(farejarTipoDeMidia(mp4("isom"))).toBe("video/mp4");
    expect(farejarTipoDeMidia(mp4("mp42"))).toBe("video/mp4");
    expect(farejarTipoDeMidia(mp4("M4A "))).toBeNull();
  });
  it("reconhece o MOV do iPhone (qt) e o 3GP", () => {
    expect(farejarTipoDeMidia(mp4("qt  "))).toBe("video/quicktime");
    expect(farejarTipoDeMidia(mp4("3gp4"))).toBe("video/3gpp");
    expect(farejarTipoDeMidia(mp4("3g2a"))).toBe("video/3gpp");
  });
  it("grava com a extensão do tipo e o mime volta pela extensão", () => {
    expect(extensaoDaMidia("video/quicktime")).toBe("mov");
    expect(extensaoDaMidia("video/3gpp")).toBe("3gp");
    expect(mimeDaMidia("a/b/c.mov")).toBe("video/quicktime");
    expect(mimeDaMidia("a/b/c.3gp")).toBe("video/3gpp");
    expect(tetoDaMidia("video/quicktime")).toBe(TAMANHO_MAXIMO_DO_VIDEO);
  });
  it("teto de 16 MB", () => {
    expect(tetoDaMidia("video/mp4")).toBe(TAMANHO_MAXIMO_DO_VIDEO);
  });
});
