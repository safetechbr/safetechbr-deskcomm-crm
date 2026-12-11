// @vitest-environment node
/**
 * O VÍDEO DA MENSAGEM PRONTA ENTRA POR `midias` — o farejador pela MARCA do MP4
 * (não pelo nome nem pelo `file.type`), o teto de 16 MB e a volta mime↔extensão.
 */
import { describe, expect, it } from "vitest";

import {
  TAMANHO_MAXIMO_DO_VIDEO,
  extensaoDaMidia,
  farejarTipoDeMidia,
  mimeDaMidia,
  tetoDaMidia,
} from "@/lib/templates/midias";

/** 4 bytes de tamanho + "ftyp" + a marca + preenchimento. */
function mp4(marca: string): Uint8Array {
  const b = new Uint8Array(32);
  b.set([0, 0, 0, 0x18], 0);
  b.set([0x66, 0x74, 0x79, 0x70], 4);
  b.set(Array.from(marca).map((c) => c.charCodeAt(0)), 8);
  return b;
}

describe("vídeo MP4 como mídia de resposta rápida", () => {
  it("reconhece MP4 pelas marcas de vídeo", () => {
    for (const marca of ["isom", "mp42", "avc1"]) {
      expect(farejarTipoDeMidia(mp4(marca))).toBe("video/mp4");
    }
  });
  it("NÃO aceita M4A (áudio) nem MOV do iPhone como vídeo", () => {
    expect(farejarTipoDeMidia(mp4("M4A "))).not.toBe("video/mp4");
    expect(farejarTipoDeMidia(mp4("qt  "))).not.toBe("video/mp4");
  });
  it("bytes quaisquer não viram vídeo", () => {
    expect(farejarTipoDeMidia(new Uint8Array(32))).toBeNull();
  });
  it("o teto é de 16 MB e a extensão volta ao mesmo mime", () => {
    expect(tetoDaMidia("video/mp4")).toBe(TAMANHO_MAXIMO_DO_VIDEO);
    expect(TAMANHO_MAXIMO_DO_VIDEO).toBe(16 * 1024 * 1024);
    expect(extensaoDaMidia("video/mp4")).toBe("mp4");
    expect(mimeDaMidia("org/templates/t/abc.mp4")).toBe("video/mp4");
  });
});
