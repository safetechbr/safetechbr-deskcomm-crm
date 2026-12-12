"use client";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useT } from "@/hooks/i18n/useT";
import { useMessageTemplates } from "@/hooks/inbox/useMessageTemplates";
import { useSendMessage } from "@/hooks/inbox/useSendMessage";
import { useUploadMedia } from "@/hooks/inbox/useUploadMedia";
import { CaretDown, CaretRight } from "@/lib/ui/icons";
import { mimeDaMidia } from "@/lib/templates/midias";
import {
  esperaDeDigitacaoMs,
  esperaDeGravacaoMs,
  planoDeEnvio,
  tipoDaResposta,
  type Passo,
  type RespostaParaEnvio,
  type TipoDaResposta,
} from "@/lib/inbox/envio-humanizado";
import type { ConversationWithContact } from "@/hooks/inbox/useConversationsRealtime";

type Filtro = "todas" | TipoDaResposta;
type Fase = { tipo: "parado" } | { tipo: "digitando" | "gravando" | "enviando" };

const ROTULO_DO_TIPO: Record<TipoDaResposta, string> = {
  texto: "Texto",
  audio: "Áudio",
  foto: "Foto",
  video: "Vídeo",
};

/** Espera cancelável: resolve `false` se o atendente cancelou no meio. */
function esperar(ms: number, cancelado: () => boolean): Promise<boolean> {
  return new Promise((resolve) => {
    const fim = Date.now() + ms;
    const passo = () => {
      if (cancelado()) return resolve(false);
      if (Date.now() >= fim) return resolve(true);
      setTimeout(passo, 100);
    };
    passo();
  });
}

/**
 * Espera mostrando presença: o WhatsApp apaga o "digitando…"/"gravando…" depois
 * de poucos segundos, então o sinal é REPETIDO a cada 4 s até o fim da espera.
 */
async function esperarComPresenca(
  conversationId: string,
  modo: "typing" | "recording",
  ms: number,
  cancelado: () => boolean,
): Promise<boolean> {
  const fim = Date.now() + ms;
  void avisarPresenca(conversationId, modo);
  while (Date.now() < fim) {
    const fatia = Math.min(4_000, fim - Date.now());
    if (!(await esperar(fatia, cancelado))) return false;
    if (Date.now() < fim) void avisarPresenca(conversationId, modo);
  }
  return true;
}

/** Duração do áudio em segundos; 0 se o navegador não conseguir ler a tempo. */
function duracaoDoAudio(arquivo: File): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(arquivo);
    const el = new Audio();
    const fechar = (d: number) => {
      URL.revokeObjectURL(url);
      resolve(d);
    };
    const limite = setTimeout(() => fechar(0), 3_000);
    el.preload = "metadata";
    el.onloadedmetadata = () => {
      clearTimeout(limite);
      fechar(Number.isFinite(el.duration) ? el.duration : 0);
    };
    el.onerror = () => {
      clearTimeout(limite);
      fechar(0);
    };
    el.src = url;
  });
}

async function avisarPresenca(conversationId: string, modo: "typing" | "recording") {
  // Decoração: a rota já engole falha do canal; aqui engole também a de rede.
  try {
    await fetch(`/api/v1/conversations/${conversationId}/presenca`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ modo }),
    });
  } catch {
    /* sem indicador, a mensagem sai do mesmo jeito */
  }
}

/**
 * "Respostas rápidas" no painel lateral: o arsenal de respostas prontas (texto,
 * áudio, foto, vídeo) em DOIS cliques — um escolhe, o outro confirma. Texto sai
 * com "digitando…" e áudio com "gravando áudio…" pelo tempo proporcional ao
 * conteúdo (com teto); foto e vídeo saem na hora. Cancelável até o instante do
 * envio. Mesma lista e mesmo caminho de envio do `/` do compositor — nenhum
 * caminho de envio novo: canal, janela de 24 h e opt-out valem como sempre.
 */
export function RespostasRapidasDaConversa({
  conversation,
}: {
  conversation: ConversationWithContact;
}) {
  const t = useT();
  const [recolhido, setRecolhido] = useState(true);
  const Seta = recolhido ? CaretRight : CaretDown;
  const conversationId = conversation.id;

  return (
    <section
      className="rounded-lg border border-border bg-surface"
      data-testid="respostas-rapidas-da-conversa"
      aria-label={t("Respostas rápidas")}
    >
      <button
        type="button"
        className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        aria-expanded={!recolhido}
        aria-controls="respostas-rapidas-corpo"
        onClick={() => setRecolhido(!recolhido)}
        data-testid="respostas-rapidas-alternar"
      >
        <span>{t("Respostas rápidas")}</span>
        <Seta size={14} aria-hidden />
      </button>
      <div id="respostas-rapidas-corpo" hidden={recolhido} className="border-t border-border/60 p-3">
        {recolhido ? null : <Corpo key={conversationId} conversation={conversation} />}
      </div>
    </section>
  );
}

function Corpo({ conversation }: { conversation: ConversationWithContact }) {
  const t = useT();
  const conversationId = conversation.id;
  const lista = useMessageTemplates();
  const upload = useUploadMedia();
  const enviar = useSendMessage();
  const [filtro, setFiltro] = useState<Filtro>("todas");
  const [busca, setBusca] = useState("");
  const [escolhida, setEscolhida] = useState<RespostaParaEnvio | null>(null);
  const [fase, setFase] = useState<Fase>({ tipo: "parado" });
  const cancelou = useRef(false);

  const c = conversation.contacts;
  const contato = {
    name: c ? c.name : null,
    displayName: c ? c.display_name : null,
  };

  const respostas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return (lista.data ?? [])
      .filter((r) => (filtro === "todas" ? true : tipoDaResposta(r) === filtro))
      .filter((r) => !q || r.title.toLowerCase().includes(q) || r.body.toLowerCase().includes(q));
  }, [lista.data, filtro, busca]);

  const ocupado = fase.tipo !== "parado";

  async function baixar(resposta: RespostaParaEnvio, passo: Extract<Passo, { midia: unknown }>) {
    const res = await fetch(`/api/v1/message-templates/${resposta.id}/midias/${passo.indice}`);
    if (!res.ok) throw new Error("midia_indisponivel");
    const blob = await res.blob();
    const nome = passo.midia.storage_path.split("/").pop() ?? "midia";
    return new File([blob], nome, { type: mimeDaMidia(passo.midia.storage_path) });
  }

  async function confirmar() {
    if (!escolhida || ocupado) return;
    const resposta = escolhida;
    cancelou.current = false;
    const cancelado = () => cancelou.current;
    try {
      for (const passo of planoDeEnvio(resposta, contato)) {
        if (cancelado()) return;
        if (passo.tipo === "texto") {
          const espera = esperaDeDigitacaoMs(passo.texto);
          setFase({ tipo: "digitando" });
          if (!(await esperarComPresenca(conversationId, "typing", espera, cancelado))) return;
          setFase({ tipo: "enviando" });
          await enviar.mutateAsync({ conversation_id: conversationId, type: "text", body: passo.texto });
          continue;
        }
        // Os bytes sobem ANTES da espera: o "gravando…" só aparece para um áudio
        // que realmente vai sair, e a duração real vem do próprio arquivo.
        setFase({ tipo: "enviando" });
        const arquivo = await baixar(resposta, passo);
        if (passo.tipo === "audio") {
          const espera = esperaDeGravacaoMs(await duracaoDoAudio(arquivo));
          setFase({ tipo: "gravando" });
          if (!(await esperarComPresenca(conversationId, "recording", espera, cancelado))) return;
          setFase({ tipo: "enviando" });
        }
        const enviado = await upload.mutateAsync({ conversationId, file: arquivo });
        await enviar.mutateAsync({
          conversation_id: conversationId,
          type: enviado.kind,
          body: "legenda" in passo ? passo.legenda : undefined,
          media_storage_path: enviado.storage_path,
          media_mime: enviado.media_mime,
          media_size_bytes: enviado.media_size_bytes,
        });
      }
      toast.success(t("Resposta enviada."));
      setEscolhida(null);
    } catch {
      // O toast do envio/upload já avisou; aqui só volta ao estado de escolha.
    } finally {
      setFase({ tipo: "parado" });
    }
  }

  function cancelar() {
    cancelou.current = true;
    setFase({ tipo: "parado" });
    toast.info(t("Envio cancelado."));
  }

  const filtros: Filtro[] = ["todas", "texto", "audio", "foto", "video"];
  const rotuloFase =
    fase.tipo === "digitando"
      ? t("Digitando…")
      : fase.tipo === "gravando"
        ? t("Gravando áudio…")
        : fase.tipo === "enviando"
          ? t("Enviando…")
          : null;

  return (
    <div className="flex flex-col gap-2" data-testid="respostas-rapidas-corpo">
      <input
        type="search"
        value={busca}
        onChange={(e) => setBusca(e.target.value)}
        placeholder={t("Buscar resposta")}
        aria-label={t("Buscar resposta")}
        disabled={ocupado}
        className="h-8 rounded-md border border-border bg-background px-2 text-xs"
      />
      <div className="flex flex-wrap gap-1" role="tablist" aria-label={t("Tipo de resposta")}>
        {filtros.map((f) => (
          <button
            key={f}
            type="button"
            role="tab"
            aria-selected={filtro === f}
            disabled={ocupado}
            onClick={() => setFiltro(f)}
            className={`rounded-full border px-2 py-0.5 text-[11px] ${
              filtro === f ? "border-foreground bg-foreground text-background" : "border-border text-muted-foreground"
            }`}
          >
            {f === "todas" ? t("Todas") : t(ROTULO_DO_TIPO[f])}
          </button>
        ))}
      </div>

      {escolhida && (
        <div className="rounded-md border border-border bg-muted/40 p-2" data-testid="respostas-rapidas-previa">
          <div className="text-xs font-semibold">{escolhida.title}</div>
          {escolhida.body && (
            <p className="mt-1 line-clamp-4 whitespace-pre-wrap wrap-anywhere text-xs text-muted-foreground">
              {escolhida.body}
            </p>
          )}
          <div className="mt-1 text-[11px] text-muted-foreground">
            {t(ROTULO_DO_TIPO[tipoDaResposta(escolhida)])}
          </div>
          {rotuloFase && (
            <div className="mt-1 text-xs font-medium" role="status" data-testid="respostas-rapidas-fase">
              {rotuloFase}
            </div>
          )}
          <div className="mt-2 flex gap-2">
            {ocupado ? (
              <button
                type="button"
                onClick={cancelar}
                className="h-7 rounded-md border border-border px-3 text-xs"
                data-testid="respostas-rapidas-cancelar"
              >
                {t("Cancelar")}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => void confirmar()}
                  className="h-7 rounded-md bg-foreground px-3 text-xs font-semibold text-background"
                  data-testid="respostas-rapidas-confirmar"
                >
                  {t("Enviar")}
                </button>
                <button
                  type="button"
                  onClick={() => setEscolhida(null)}
                  className="h-7 rounded-md border border-border px-3 text-xs"
                >
                  {t("Voltar")}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {!escolhida && (
        <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto" data-testid="respostas-rapidas-lista">
          {lista.isLoading ? (
            <li className="text-xs text-muted-foreground">{t("Carregando…")}</li>
          ) : respostas.length === 0 ? (
            <li className="text-xs text-muted-foreground">
              {t("Nenhuma resposta rápida. Crie em Templates.")}
            </li>
          ) : (
            respostas.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => setEscolhida(r)}
                  className="flex w-full flex-col items-start gap-0.5 rounded-md px-2 py-1.5 text-left hover:bg-muted"
                  data-testid="respostas-rapidas-item"
                >
                  <span className="flex w-full items-center justify-between gap-2 text-xs font-medium">
                    <span className="truncate">{r.title}</span>
                    <span className="shrink-0 text-[10px] text-muted-foreground">
                      {t(ROTULO_DO_TIPO[tipoDaResposta(r)])}
                    </span>
                  </span>
                  {r.body && <span className="line-clamp-1 text-[11px] text-muted-foreground">{r.body}</span>}
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
