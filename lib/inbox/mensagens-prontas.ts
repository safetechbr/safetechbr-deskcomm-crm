/**
 * MENSAGEM PRONTA — o que o atendente dispara com um clique (e um de confirmação).
 *
 * É uma resposta rápida (`message_templates`) enviada SOZINHA, parte por parte, do
 * jeito que uma pessoa faria: antes de cada parte o cliente vê "digitando…" ou
 * "gravando áudio…" pelo tempo que levaria, e só então a parte chega. Este módulo é
 * puro — decide QUANTO esperar e em QUE ORDEM mandar; quem fala com a rede é o hook
 * `useEnviarMensagemPronta`.
 *
 * ─── Por que existe, se o `/` e a barra já inserem a resposta no compositor ─────────
 *
 * Aquele caminho PREPARA o compositor e o operador envia (#2833). Aqui a decisão é a
 * do operador no CLIQUE DE CONFIRMAÇÃO — a regra "quem manda é sempre um clique
 * humano" continua de pé; o que muda é que, depois dele, o envio é natural e
 * completo, sem edição no meio.
 *
 * ─── Os tempos ──────────────────────────────────────────────────────────────────────
 *
 * - TEXTO: de 1,5s a 5s, proporcional ao tamanho. O teto de 5s é pedido do produto:
 *   acima disso o silêncio deixa de ler como "digitando" e passa a ler como "caiu".
 * - ÁUDIO: a DURAÇÃO INTEIRA do áudio, sem teto (decisão do dono do produto). Um áudio
 *   de 40s mostra "gravando áudio…" por 40s — é o que uma pessoa levaria, e o botão
 *   Cancelar existe justamente porque a espera pode ser longa.
 * - FOTO e VÍDEO: um "digitando…" curto (o tempo de escolher o arquivo e escrever a
 *   legenda); o tamanho do arquivo não muda quanto uma pessoa leva para anexá-lo.
 */

/** Piso e teto do "digitando…" de um texto (ms). */
export const DIGITANDO_MINIMO_MS = 1_500;
export const DIGITANDO_MAXIMO_MS = 5_000;
/** A parcela que não depende do texto (ler a conversa, pegar o aparelho) e o custo por caractere. */
const DIGITANDO_BASE_MS = 1_200;
const DIGITANDO_POR_CARACTERE_MS = 35;

/** O "digitando…" que antecede uma foto ou um vídeo. */
export const DIGITANDO_DE_MIDIA_MS = 1_800;

/** O "gravando áudio…" nunca dura menos que isto, mesmo num áudio curtinho. */
export const GRAVANDO_MINIMO_MS = 1_500;

/** Quanto o "digitando…" de um texto dura: curto para "Oi!", 5s para um parágrafo. */
export function esperaDeDigitacaoMs(texto: string): number {
  const alvo = DIGITANDO_BASE_MS + DIGITANDO_POR_CARACTERE_MS * texto.trim().length;
  return Math.min(DIGITANDO_MAXIMO_MS, Math.max(DIGITANDO_MINIMO_MS, Math.round(alvo)));
}

/** Quanto o "gravando áudio…" dura: a duração do áudio, com um piso. Sem teto. */
export function esperaDeGravacaoMs(duracaoMs: number): number {
  if (!Number.isFinite(duracaoMs) || duracaoMs <= 0) return GRAVANDO_MINIMO_MS;
  return Math.max(GRAVANDO_MINIMO_MS, Math.round(duracaoMs));
}

/**
 * A duração do áudio ESTIMADA pelo tamanho, para quando o navegador não lê os
 * metadados (o AMR, por exemplo, não toca no Chrome). É um chute honesto por formato
 * — taxas típicas de cada codec —, só para a espera não ser zero nem absurda.
 */
const BYTES_POR_SEGUNDO: Record<string, number> = {
  "audio/ogg": 4_000, // opus de nota de voz, ~32 kbps
  "audio/mpeg": 16_000, // mp3 128 kbps
  "audio/aac": 12_000, // aac 96 kbps
  "audio/amr": 1_525, // amr-nb 12,2 kbps
  "audio/wav": 88_200, // pcm 16 bits mono 44,1 kHz
};

export function estimarDuracaoDoAudioMs(bytes: number, mime: string): number {
  const taxa = BYTES_POR_SEGUNDO[mime] ?? BYTES_POR_SEGUNDO["audio/mpeg"]!;
  return Math.round((Math.max(0, bytes) / taxa) * 1000);
}

/** O que cada anexo é para o envio. */
export type TipoDeAnexo = "audio" | "imagem" | "video";

export function tipoDoAnexo(mime: string): TipoDeAnexo {
  if (mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("video/")) return "video";
  return "imagem";
}

/** Uma parte da mensagem pronta, na ordem em que sai. */
export type ParteDaMensagemPronta =
  | { tipo: "texto"; texto: string }
  | { tipo: TipoDeAnexo; indice: number; legenda: string | null };

/**
 * A ORDEM do envio.
 *
 * - O anexo mantém a ordem em que foi cadastrado (`indice` é a posição em `midias`).
 * - A legenda vai com o PRIMEIRO anexo que a leva (foto ou vídeo) — a mesma regra do
 *   compositor (`indiceDaLegenda`): áudio não leva texto em canal nenhum.
 * - Sem anexo que a leve, o texto sai ANTES dos anexos, como uma pessoa faria:
 *   "Oi, tudo bem? Segue o áudio" e depois o áudio. Texto vazio não vira parte.
 */
export function montarPartes(
  texto: string,
  anexos: readonly { mime: string }[],
): ParteDaMensagemPronta[] {
  const corpo = texto.trim();
  const tipos = anexos.map((a) => tipoDoAnexo(a.mime));
  const indiceDaLegenda = tipos.findIndex((tipo) => tipo !== "audio");
  const legendaVaiNoAnexo = corpo !== "" && indiceDaLegenda !== -1;

  const partes: ParteDaMensagemPronta[] = [];
  if (corpo !== "" && !legendaVaiNoAnexo) partes.push({ tipo: "texto", texto: corpo });
  tipos.forEach((tipo, indice) => {
    partes.push({
      tipo,
      indice,
      legenda: legendaVaiNoAnexo && indice === indiceDaLegenda ? corpo : null,
    });
  });
  return partes;
}

/** Quanto tempo de espera a parte pede, e qual presença acender. */
export function esperaDaParte(
  parte: ParteDaMensagemPronta,
  duracaoDoAudioMs: number,
): { presenca: "typing" | "recording"; ms: number } {
  if (parte.tipo === "texto") return { presenca: "typing", ms: esperaDeDigitacaoMs(parte.texto) };
  if (parte.tipo === "audio") return { presenca: "recording", ms: esperaDeGravacaoMs(duracaoDoAudioMs) };
  // Foto/vídeo: legenda comprida pesa um pouco, mas o piso é o de mídia.
  const legenda = parte.legenda ?? "";
  return {
    presenca: "typing",
    ms: Math.max(DIGITANDO_DE_MIDIA_MS, legenda === "" ? 0 : esperaDeDigitacaoMs(legenda)),
  };
}
