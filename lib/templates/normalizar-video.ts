/**
 * Vídeo da resposta rápida → MP4 só com a imagem e o som.
 *
 * ─── O defeito, medido ────────────────────────────────────────────────────
 *
 * O WAHA converte todo vídeo com `ffmpeg ... -map 0 ...` (`convert: true`), isto
 * é, leva TODAS as faixas do arquivo para o MP4 de saída. O .MOV do iPhone traz
 * quatro faixas de metadados (`mebx`), e o MP4 não tem como guardá-las:
 *
 *   Could not find tag for codec none in stream #2, codec not currently
 *   supported in container
 *
 * O WAHA responde 500 e a mensagem sai como "falhou". Um .MOV de teste, sem
 * essas faixas, passa — foi o que escondeu o problema.
 *
 * ─── O conserto ───────────────────────────────────────────────────────────
 *
 * Ao GUARDAR, copia só a primeira faixa de vídeo e a primeira de áudio para um
 * MP4 (`-c copy`: sem reencodar, sem perda, rápido). Convertendo uma vez aqui,
 * todo envio recebe um arquivo que o WAHA aceita, e o canal oficial recebe MP4.
 *
 * Falha devolve o original INTACTO (sem ffmpeg na máquina, arquivo estranho):
 * um vídeo que talvez não saia é melhor que um upload que morre.
 */
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ENTRADA_ACEITA, runFfmpeg } from "@/lib/messaging/media/voice-transcode";

export interface VideoNormalizado {
  bytes: Uint8Array<ArrayBuffer>;
  /** `false` = devolvido intacto, porque não deu para converter. */
  normalizado: boolean;
}

export async function normalizarVideoParaMp4(
  bytes: Uint8Array<ArrayBuffer>,
  deps: { run?: typeof runFfmpeg } = {},
): Promise<VideoNormalizado> {
  const executar = deps.run ?? runFfmpeg;
  const dir = await mkdtemp(join(tmpdir(), "video-"));
  try {
    const entrada = join(dir, "in.video");
    const saida = join(dir, "out.mp4");
    await writeFile(entrada, bytes);
    await executar(
      [
        ...ENTRADA_ACEITA,
        "-i", entrada,
        "-map", "0:v:0",
        "-map", "0:a:0?",
        "-c", "copy",
        "-movflags", "+faststart",
        "-f", "mp4",
        saida,
      ],
      dir,
    );
    const convertido = await readFile(saida);
    if (convertido.length === 0) return { bytes, normalizado: false };
    return { bytes: new Uint8Array(convertido), normalizado: true };
  } catch {
    return { bytes, normalizado: false };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
