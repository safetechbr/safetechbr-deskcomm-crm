import { describe, expect, it } from "vitest";

import { codificarWav } from "@/lib/templates/gravacao-wav";
import { farejarTipoDeMidia } from "@/lib/templates/midias";

describe("codificarWav", () => {
  it("gera cabeçalho RIFF/WAVE PCM 16 bits mono de 16 kHz e a rota o reconhece como áudio", () => {
    const amostras = new Float32Array([0, 0.5, -0.5, 1, -1]);
    const wav = codificarWav(amostras, 16_000);
    const v = new DataView(wav);
    const txt = (o: number) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
    expect(txt(0)).toBe("RIFF");
    expect(txt(8)).toBe("WAVE");
    expect(v.getUint16(22, true)).toBe(1); // mono
    expect(v.getUint32(24, true)).toBe(16_000);
    expect(v.getUint16(34, true)).toBe(16);
    expect(v.getUint32(40, true)).toBe(amostras.length * 2);
    expect(wav.byteLength).toBe(44 + amostras.length * 2);
    expect(v.getInt16(44 + 6, true)).toBe(0x7fff); // 1.0 satura no máximo
    expect(v.getInt16(44 + 8, true)).toBe(-0x8000);
    expect(farejarTipoDeMidia(new Uint8Array(wav))).toBe("audio/wav");
  });

  it("limita amostras fora de [-1, 1] em vez de estourar", () => {
    const v = new DataView(codificarWav(new Float32Array([3, -3])));
    expect(v.getInt16(44, true)).toBe(0x7fff);
    expect(v.getInt16(46, true)).toBe(-0x8000);
  });
});
