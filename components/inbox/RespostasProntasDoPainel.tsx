"use client";

import Link from "next/link";
import { useState } from "react";

import { Input } from "@/components/ui/input";
import { useT } from "@/hooks/i18n/useT";
import { useBlocoRecolhivel } from "@/hooks/inbox/useBlocoRecolhivel";
import { useMessageTemplates, type MessageTemplate } from "@/hooks/inbox/useMessageTemplates";
import { aplicarRespostaNoComposer } from "@/lib/inbox/aplicar-resposta";
import { mimeDaMidia } from "@/lib/templates/midias";
import { CaretDown, CaretRight, ChatCircle, ImageIcon, Microphone, VideoCamera } from "@/lib/ui/icons";

const CHAVE_RECOLHIDO = "deskcomm:inbox:respostas-prontas:recolhido";
/** Acima disto a lista ganha busca por título. */
const LIMITE_SEM_BUSCA = 8;

type Tipo = "texto" | "foto" | "video" | "audio";

const ROTULO: Record<Tipo, string> = { texto: "Texto", foto: "Foto", video: "Vídeo", audio: "Áudio" };
const ICONE = { texto: ChatCircle, foto: ImageIcon, video: VideoCamera, audio: Microphone } as const;

/** O tipo sai das mídias (pelo CAMINHO, como no resto): áudio vence, depois vídeo. */
function tipoDa(resposta: MessageTemplate): Tipo {
  const mimes = (resposta.midias ?? []).map((m) => mimeDaMidia(m.storage_path));
  if (mimes.some((m) => m.startsWith("audio/"))) return "audio";
  if (mimes.some((m) => m.startsWith("video/"))) return "video";
  if (mimes.length > 0) return "foto";
  return "texto";
}

/**
 * "Respostas prontas" no painel lateral da conversa: as mesmas Respostas
 * rápidas da barra e do `/`, com o tipo à vista. O clique só PREPARA o Composer
 * (texto no campo, mídia na fila de anexos) — quem envia é o operador (#2833).
 */
export function RespostasProntasDoPainel() {
  const t = useT();
  const [recolhido, definirRecolhido] = useBlocoRecolhivel(CHAVE_RECOLHIDO, false);
  const Seta = recolhido ? CaretRight : CaretDown;
  return (
    <section
      className="rounded-lg border border-border bg-surface"
      data-testid="respostas-prontas-do-painel"
      aria-label={t("Respostas prontas")}
    >
      <button
        type="button"
        className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        aria-expanded={!recolhido}
        aria-controls="respostas-prontas-corpo"
        onClick={() => definirRecolhido(!recolhido)}
      >
        <span>{t("Respostas prontas")}</span>
        <Seta size={14} aria-hidden />
      </button>
      <div id="respostas-prontas-corpo" hidden={recolhido} className="border-t border-border/60 p-3">
        {recolhido ? null : <CorpoDasRespostas />}
      </div>
    </section>
  );
}

function CorpoDasRespostas() {
  const t = useT();
  const { data, isLoading } = useMessageTemplates();
  const [busca, setBusca] = useState("");
  const todas = data ?? [];
  const termo = busca.trim().toLowerCase();
  const visiveis = termo ? todas.filter((r) => r.title.toLowerCase().includes(termo)) : todas;

  return (
    <div className="space-y-2">
      {todas.length > LIMITE_SEM_BUSCA && (
        <Input
          type="search"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder={t("Buscar resposta…")}
          aria-label={t("Buscar resposta")}
          className="h-8 text-sm"
        />
      )}
      {isLoading ? (
        <p className="text-xs text-muted-foreground">{t("Carregando…")}</p>
      ) : visiveis.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          {todas.length === 0 ? t("Nenhuma resposta pronta ainda.") : t("Nenhuma resposta encontrada.")}
        </p>
      ) : (
        <ul aria-label={t("Respostas prontas")} className="max-h-64 space-y-1 overflow-y-auto">
          {visiveis.map((resposta) => {
            const tipo = tipoDa(resposta);
            const Icone = ICONE[tipo];
            return (
              <li key={resposta.id}>
                <button
                  type="button"
                  aria-label={`${t(ROTULO[tipo])}: ${resposta.title}`}
                  title={t("Colocar na caixa de mensagem")}
                  onClick={() => aplicarRespostaNoComposer(resposta)}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <Icone size={16} aria-hidden className="shrink-0 text-muted-foreground" />
                  <span className="truncate">{resposta.title}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <Link
        href="/app/templates"
        className="inline-block text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
      >
        {t("Gerenciar")}
      </Link>
    </div>
  );
}
