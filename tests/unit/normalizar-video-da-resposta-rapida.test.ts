import { writeFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

import { normalizarVideoParaMp4 } from "@/lib/templates/normalizar-video";

describe("normalizarVideoParaMp4", () => {
  it("copia só a 1ª faixa de vídeo e a 1ª de áudio (sem os metadados do iPhone) para MP4", async () => {
    let args: string[] = [];
    const run = async (a: string[]) => {
      args = a;
      await writeFile(a[a.length - 1]!, new Uint8Array([1, 2, 3, 4]));
    };
    const r = await normalizarVideoParaMp4(new Uint8Array([9, 9]), { run });
    expect(r.normalizado).toBe(true);
    expect([...r.bytes]).toEqual([1, 2, 3, 4]);
    const i = args.indexOf("-map");
    expect(args.slice(i, i + 4)).toEqual(["-map", "0:v:0", "-map", "0:a:0?"]);
    expect(args).toContain("copy");
    expect(args).not.toContain("0"); // nunca `-map 0`, que leva as faixas `mebx`
  });

  it("se o ffmpeg falha (ou não existe), devolve o original intacto", async () => {
    const original = new Uint8Array([7, 7, 7]);
    const r = await normalizarVideoParaMp4(original, {
      run: async () => {
        throw new Error("ffmpeg_spawn_failed");
      },
    });
    expect(r.normalizado).toBe(false);
    expect(r.bytes).toBe(original);
  });
});
