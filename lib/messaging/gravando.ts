/**
 * "gravando áudio…" antes de uma resposta pronta de áudio.
 *
 * O operador escolhe um áudio já gravado; para o cliente ele precisa parecer
 * gravado na hora. Antes do envio, o canal mostra a presença `recording` por um
 * tempo igual à duração do áudio — com TETO, porque quem espera é o envio do
 * operador, e um valor absurdo não pode prender a mensagem.
 *
 * A presença é decoração e a mensagem é o produto (mesma regra de
 * `esperarComoHumano`): se o canal recusar a presença, a espera segue e nada
 * lança. Canal que não sabe sinalizar gravação não implementa o método, e aí
 * não há espera nenhuma — esperar sem mostrar nada só atrasaria o cliente.
 *
 * O WhatsApp apaga a presença sozinho depois de alguns segundos; por isso ela é
 * renovada a cada `RENOVACAO_DA_GRAVACAO_MS` enquanto a espera dura.
 */
import type { ChannelAdapter } from "@/lib/channels/types";
import { logger } from "@/lib/logger";

export const TETO_DA_GRAVACAO_MS = 30_000;
export const RENOVACAO_DA_GRAVACAO_MS = 10_000;

const dormirDeVerdade = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export interface SimularGravacaoArgs {
  adapter: Pick<ChannelAdapter, "signalRecording">;
  organizationId: string;
  sessionRef: string;
  recipient: string;
  ms: number;
  /** Injetável para teste. */
  dormir?: (ms: number) => Promise<void>;
}

/** Devolve quantos ms esperou (0 quando não houve o que simular). */
export async function simularGravacao(args: SimularGravacaoArgs): Promise<number> {
  const sinalizar = args.adapter.signalRecording;
  const total = Math.min(TETO_DA_GRAVACAO_MS, Math.max(0, Math.floor(args.ms)));
  if (!sinalizar || total === 0) return 0;
  const dormir = args.dormir ?? dormirDeVerdade;

  for (let feito = 0; feito < total; feito += RENOVACAO_DA_GRAVACAO_MS) {
    try {
      await sinalizar.call(args.adapter, {
        organizationId: args.organizationId,
        sessionRef: args.sessionRef,
        recipient: args.recipient,
      });
    } catch (erro) {
      logger.warn("[gravando] presença recusada pelo canal", {
        organizationId: args.organizationId,
        detalhe: erro instanceof Error ? erro.message : String(erro),
      });
    }
    await dormir(Math.min(RENOVACAO_DA_GRAVACAO_MS, total - feito));
  }
  return total;
}

/** Só áudio pede gravação; o teto é aplicado por `simularGravacao`. */
export function msDeGravacaoParaEnvio(input: { type?: string; simular_gravacao_ms?: number }): number {
  return input.type === "audio" ? (input.simular_gravacao_ms ?? 0) : 0;
}
