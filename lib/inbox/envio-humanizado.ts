/**
 * ENVIO HUMANIZADO DAS RESPOSTAS RÁPIDAS (painel lateral da conversa).
 *
 * O atendente escolhe uma resposta pronta e confirma; antes de a mensagem sair,
 * o cliente vê "digitando…" (texto) ou "gravando áudio…" (áudio) por um tempo
 * proporcional ao conteúdo, como se uma pessoa estivesse escrevendo/gravando.
 * Foto e vídeo saem na hora. Este módulo é PURO: só decide tipo, plano e tempo.
 * Quem fala com o canal e com o relógio é o componente.
 */
import { interpolateTemplate, type TemplateContact } from "@/lib/inbox/template-vars";
import { mimeDaMidia, type MidiaDeTemplate } from "@/lib/templates/midias";

/** Teto da espera de "digitando…": cliente nenhum espera mais que isto por texto. */
export const TETO_DIGITANDO_MS = 8_000;
/** Teto da espera de "gravando áudio…". */
export const TETO_GRAVANDO_MS = 10_000;

const MINIMO_DIGITANDO_MS = 1_200;
const MINIMO_GRAVANDO_MS = 2_000;
/** ~5,5 palavras por segundo seria robô; uma pessoa no celular fica perto de 3. */
const MS_POR_PALAVRA = 330;

export type TipoDaResposta = "texto" | "audio" | "foto" | "video";

export interface RespostaParaEnvio {
  id: string;
  title: string;
  body: string;
  midias?: readonly MidiaDeTemplate[] | null;
}

/** O tipo que a lista mostra: a mídia manda (lida do CAMINHO); sem mídia é texto. */
export function tipoDaResposta(r: Pick<RespostaParaEnvio, "midias">): TipoDaResposta {
  const midias = r.midias ?? [];
  const mimes = midias.map((m) => mimeDaMidia(m.storage_path));
  if (mimes.some((m) => m.startsWith("audio/"))) return "audio";
  if (mimes.some((m) => m.startsWith("video/"))) return "video";
  if (mimes.length > 0) return "foto";
  return "texto";
}

/** Quanto "digitando…" dura para este texto. */
export function esperaDeDigitacaoMs(texto: string): number {
  const palavras = texto.trim().split(/\s+/).filter(Boolean).length;
  if (palavras === 0) return 0;
  return Math.min(TETO_DIGITANDO_MS, Math.max(MINIMO_DIGITANDO_MS, palavras * MS_POR_PALAVRA));
}

/** Quanto "gravando áudio…" dura para um áudio de `duracaoSegundos`. */
export function esperaDeGravacaoMs(duracaoSegundos: number): number {
  if (!Number.isFinite(duracaoSegundos) || duracaoSegundos <= 0) return MINIMO_GRAVANDO_MS;
  return Math.min(TETO_GRAVANDO_MS, Math.max(MINIMO_GRAVANDO_MS, Math.round(duracaoSegundos * 1000)));
}

export type Passo =
  | { tipo: "texto"; texto: string }
  | { tipo: "audio"; indice: number; midia: MidiaDeTemplate }
  | { tipo: "imagem" | "video"; indice: number; midia: MidiaDeTemplate; legenda?: string };

/**
 * Os passos, na ordem em que saem. Áudio não leva legenda em canal nenhum: o
 * texto de um áudio+texto vai como mensagem própria, ANTES. Com foto/vídeo, o
 * texto vira a legenda da primeira mídia que a aceita.
 */
export function planoDeEnvio(r: RespostaParaEnvio, contato: TemplateContact): Passo[] {
  const texto = interpolateTemplate(r.body, contato).trim();
  const midias = r.midias ?? [];
  const passos: Passo[] = [];
  const temMidiaComLegenda = midias.some((m) => !mimeDaMidia(m.storage_path).startsWith("audio/"));
  if (texto && !temMidiaComLegenda) passos.push({ tipo: "texto", texto });
  let legendaPendente = temMidiaComLegenda ? texto : "";
  midias.forEach((midia, indice) => {
    const mime = mimeDaMidia(midia.storage_path);
    if (mime.startsWith("audio/")) {
      passos.push({ tipo: "audio", indice, midia });
      return;
    }
    const legenda = legendaPendente || undefined;
    legendaPendente = "";
    passos.push({ tipo: mime.startsWith("video/") ? "video" : "imagem", indice, midia, legenda });
  });
  return passos;
}
