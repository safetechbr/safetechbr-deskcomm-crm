// @vitest-environment node
/**
 * Vídeo MP4 como tipo aceito em `midias` da resposta rápida — mesmo caminho da
 * imagem e do áudio: o tipo sai dos bytes, o teto é o do tipo farejado.
 */
import { describe, expect, it } from "vitest";

import {
  ehMidiaDeAudio,
  farejarTipoDeMidia,
  midiaPertenceAoTemplate,
  mimeDaMidia,
  tetoDaMidia,
} from "./midias";

const ORG = "11111111-1111-4111-8111-111111111111";
const TPL = "22222222-2222-4222-8222-222222222222";
const ARQ = "33333333-3333-4333-8333-333333333333";

// `....ftypisom` — o cabeçalho de todo MP4 (ISO base media).
const MP4 = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);

describe("vídeo MP4 em midias", () => {
  it("fareja ftyp como video/mp4", () => {
    expect(farejarTipoDeMidia(MP4)).toBe("video/mp4");
  });

  it("teto de vídeo é 16 MB", () => {
    expect(tetoDaMidia("video/mp4")).toBe(16 * 1024 * 1024);
  });

  it("caminho .mp4 é vídeo, pertence ao template e não é áudio", () => {
    const caminho = `${ORG}/templates/${TPL}/${ARQ}.mp4`;
    expect(mimeDaMidia(caminho)).toBe("video/mp4");
    expect(midiaPertenceAoTemplate(caminho, ORG, TPL)).toBe(true);
    expect(ehMidiaDeAudio({ storage_path: caminho })).toBe(false);
  });

  it("bytes curtos demais não viram vídeo", () => {
    expect(farejarTipoDeMidia(MP4.subarray(0, 6))).toBeNull();
  });
});
