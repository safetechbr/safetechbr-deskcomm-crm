"use client";
import { useCallback, useEffect, useRef, useState } from "react";

import { showApiError } from "@/components/feedback/ApiErrorToast";
import { ApiError } from "@/lib/api/types";
import {
  esperaDaParte,
  estimarDuracaoDoAudioMs,
  montarPartes,
  type ParteDaMensagemPronta,
} from "@/lib/inbox/mensagens-prontas";
import { interpolateTemplate, type TemplateContact } from "@/lib/inbox/template-vars";
import { mimeDaMidia, type MidiaDeTemplate } from "@/lib/templates/midias";
import type { MessageTemplate } from "@/hooks/inbox/useMessageTemplates";
import { useSendMessage } from "@/hooks/inbox/useSendMessage";
import { useUploadMedia } from "@/hooks/inbox/useUploadMedia";

/** Em que ponto está o envio — a tela mostra isto e o botão Cancelar. */
export type AndamentoDaMensagemPronta =
  | { fase: "parado" }
  | {
      fase: "esperando";
      templateId: string;
      presenca: "typing" | "recording";
      /** Quanto falta para esta parte sair (ms) e o total dela. */
      restanteMs: number;
      totalMs: number;
      parte: number;
      partes: number;
    }
  | { fase: "enviando"; templateId: string; parte: number; partes: number };

const PARADO: AndamentoDaMensagemPronta = { fase: "parado" };

class Cancelado extends Error {}

/** Espera `ms`, avisando o andamento a cada 250 ms; rejeita se cancelarem. */
function esperar(ms: number, sinal: AbortSignal, aCada: (restante: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const fim = Date.now() + ms;
    if (sinal.aborted) return reject(new Cancelado());
    const id = setInterval(() => {
      const restante = Math.max(0, fim - Date.now());
      aCada(restante);
      if (restante === 0) {
        clearInterval(id);
        sinal.removeEventListener("abort", aoCancelar);
        resolve();
      }
    }, 250);
    function aoCancelar() {
      clearInterval(id);
      reject(new Cancelado());
    }
    sinal.addEventListener("abort", aoCancelar, { once: true });
    aCada(ms);
  });
}

/** A duração real do áudio, lida do arquivo; `null` quando o navegador não lê (AMR). */
function duracaoDoArquivoMs(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    const fim = (valor: number | null) => {
      URL.revokeObjectURL(url);
      resolve(valor);
    };
    const limite = setTimeout(() => fim(null), 4000);
    audio.preload = "metadata";
    audio.onloadedmetadata = () => {
      clearTimeout(limite);
      fim(Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration * 1000 : null);
    };
    audio.onerror = () => {
      clearTimeout(limite);
      fim(null);
    };
    audio.src = url;
  });
}

async function baixarMidia(templateId: string, midia: MidiaDeTemplate, indice: number): Promise<File> {
  const res = await fetch(`/api/v1/message-templates/${templateId}/midias/${indice}`);
  if (!res.ok) throw new ApiError(res.status, "midia_indisponivel", undefined, "", "");
  const blob = await res.blob();
  const nome = midia.storage_path.split("/").pop() ?? `midia-${indice + 1}`;
  return new File([blob], nome, { type: mimeDaMidia(midia.storage_path) });
}

async function sinalizar(conversationId: string, presence: "typing" | "recording" | "paused") {
  // Decoração: se falhar, a mensagem segue. A rota já devolve 200 mesmo sem suporte.
  try {
    await fetch(`/api/v1/conversations/${conversationId}/presence`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ presence }),
    });
  } catch {
    /* sem rede para o indicador não impede o envio */
  }
}

/**
 * Envia uma resposta rápida SOZINHA, parte por parte, como uma pessoa faria:
 * "digitando…"/"gravando áudio…" pelo tempo certo e só então a parte chega.
 * O clique de confirmação é da tela; aqui só roda a sequência e deixa cancelar.
 * Roda no navegador: fechar a aba interrompe o envio (e o "parou" é enviado).
 */
export function useEnviarMensagemPronta(conversationId: string) {
  const send = useSendMessage();
  const upload = useUploadMedia();
  const [andamento, setAndamento] = useState<AndamentoDaMensagemPronta>(PARADO);
  const controle = useRef<AbortController | null>(null);

  const cancelar = useCallback(() => controle.current?.abort(), []);

  // Sair da conversa (ou desmontar) cancela: nada de áudio saindo na conversa errada.
  useEffect(() => () => controle.current?.abort(), [conversationId]);

  const enviar = useCallback(
    async (template: MessageTemplate, contato: TemplateContact): Promise<"enviada" | "cancelada" | "falhou"> => {
      if (controle.current) return "cancelada"; // já tem um em andamento
      const ctl = new AbortController();
      controle.current = ctl;
      const midias = (template.midias ?? []) as MidiaDeTemplate[];
      const texto = interpolateTemplate(template.body, contato);
      const partes: ParteDaMensagemPronta[] = montarPartes(
        texto,
        midias.map((m) => ({ mime: mimeDaMidia(m.storage_path) })),
      );
      let presencaAcesa = false;
      try {
        for (let i = 0; i < partes.length; i++) {
          const parte = partes[i]!;
          // Os bytes primeiro: sem eles não há duração do áudio nem envio.
          const arquivo =
            parte.tipo === "texto" ? null : await baixarMidia(template.id, midias[parte.indice]!, parte.indice);
          const duracao =
            parte.tipo === "audio" && arquivo
              ? ((await duracaoDoArquivoMs(arquivo)) ?? estimarDuracaoDoAudioMs(arquivo.size, arquivo.type))
              : 0;
          const { presenca, ms } = esperaDaParte(parte, duracao);

          void sinalizar(conversationId, presenca);
          presencaAcesa = true;
          await esperar(ms, ctl.signal, (restanteMs) =>
            setAndamento({
              fase: "esperando",
              templateId: template.id,
              presenca,
              restanteMs,
              totalMs: ms,
              parte: i + 1,
              partes: partes.length,
            }),
          );

          setAndamento({ fase: "enviando", templateId: template.id, parte: i + 1, partes: partes.length });
          if (parte.tipo === "texto") {
            await send.mutateAsync({ conversation_id: conversationId, type: "text", body: parte.texto });
          } else {
            const subido = await upload.mutateAsync({
              conversationId,
              file: arquivo!,
              // Áudio vai como nota de voz: o servidor converte para opus e o cliente
              // vê o balão de "gravado na hora".
              notaDeVoz: parte.tipo === "audio",
            });
            await send.mutateAsync({
              conversation_id: conversationId,
              type: subido.kind,
              ...(parte.legenda ? { body: parte.legenda } : {}),
              media_storage_path: subido.storage_path,
              media_mime: subido.media_mime,
              media_size_bytes: subido.media_size_bytes,
            });
          }
          if (ctl.signal.aborted) throw new Cancelado();
        }
        return "enviada";
      } catch (erro) {
        if (erro instanceof Cancelado) return "cancelada";
        showApiError(erro);
        return "falhou";
      } finally {
        if (presencaAcesa) void sinalizar(conversationId, "paused");
        controle.current = null;
        setAndamento(PARADO);
      }
    },
    [conversationId, send, upload],
  );

  return { andamento, enviar, cancelar };
}
