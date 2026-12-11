"use client";
import { useState } from "react";
import { toast } from "sonner";

import { useT } from "@/hooks/i18n/useT";
import { useAuth } from "@/hooks/auth/AuthProvider";
import { useBlocoRecolhivel } from "@/hooks/inbox/useBlocoRecolhivel";
import { useMessageTemplates, type MessageTemplate } from "@/hooks/inbox/useMessageTemplates";
import { useEnviarMensagemPronta } from "@/hooks/inbox/useEnviarMensagemPronta";
import type { ConversationWithContact } from "@/hooks/inbox/useConversationsRealtime";
import { recursosDaBarra } from "@/lib/inbox/recursos";
import { mimeDaMidia } from "@/lib/templates/midias";
import { tipoDoAnexo } from "@/lib/inbox/mensagens-prontas";
import { CaretDown, CaretRight, CircleNotch, Lightning, Microphone } from "@/lib/ui/icons";
import { Button } from "@/components/ui/button";

const CHAVE_RECOLHIDO = "deskcomm:inbox:mensagens-prontas:recolhido";

interface Props {
  conversation: ConversationWithContact;
}

/** "Áudio", "Vídeo", "Foto" ou "Texto" — o que a mensagem pronta manda, em uma palavra. */
function rotuloDoTipo(template: MessageTemplate, t: (s: string) => string): string {
  const tipos = new Set((template.midias ?? []).map((m) => tipoDoAnexo(mimeDaMidia(m.storage_path))));
  if (tipos.has("audio")) return t("Áudio");
  if (tipos.has("video")) return t("Vídeo");
  if (tipos.has("imagem")) return t("Foto");
  return t("Texto");
}

/**
 * MENSAGENS PRONTAS — logo abaixo de "Ações da conversa".
 *
 * Um clique arma a mensagem ("Enviar?"), o segundo clique confirma, e a mensagem sai
 * sozinha, como uma pessoa faria: "digitando…" ou "gravando áudio…" pelo tempo certo
 * e só então a parte chega. As mensagens são as mesmas Respostas rápidas que aparecem
 * na barra do Inbox — cadastro numa tela só, em /app/templates.
 */
export function MensagensProntasDaConversa({ conversation }: Props) {
  const t = useT();
  const { user } = useAuth();
  const { data: templates = [] } = useMessageTemplates();
  const [recolhido, gravarRecolhido] = useBlocoRecolhivel(CHAVE_RECOLHIDO, false);
  const [armada, setArmada] = useState<string | null>(null);
  const { andamento, enviar, cancelar } = useEnviarMensagemPronta(conversation.id);

  if (user.support?.access_mode === "support_readonly") return null;

  const lista = recursosDaBarra(templates) as MessageTemplate[];
  const ocupado = andamento.fase !== "parado";
  const encerrada = conversation.status === "closed";
  const Seta = recolhido ? CaretRight : CaretDown;

  async function confirmar(template: MessageTemplate) {
    setArmada(null);
    const resultado = await enviar(template, {
      name: conversation.contacts?.name ?? null,
      displayName: conversation.contacts?.display_name ?? null,
    });
    if (resultado === "enviada") toast.success(t("Mensagem enviada."));
    else if (resultado === "cancelada") toast(t("Envio cancelado."));
  }

  function textoDoAndamento(): string {
    if (andamento.fase === "esperando") {
      const s = Math.ceil(andamento.restanteMs / 1000);
      return andamento.presenca === "recording"
        ? t("Gravando áudio… {n}s").replace("{n}", String(s))
        : t("Digitando… {n}s").replace("{n}", String(s));
    }
    return t("Enviando…");
  }

  return (
    <section
      className="rounded-lg border border-border bg-surface"
      data-testid="mensagens-prontas"
      aria-label={t("Mensagens prontas")}
    >
      <button
        type="button"
        className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        aria-expanded={!recolhido}
        aria-controls="mensagens-prontas-corpo"
        onClick={() => gravarRecolhido(!recolhido)}
        data-testid="mensagens-prontas-alternar"
      >
        <span className="inline-flex items-center gap-1.5">
          <Lightning size={14} aria-hidden />
          {t("Mensagens prontas")}
        </span>
        <Seta size={14} aria-hidden />
      </button>
      <div id="mensagens-prontas-corpo" hidden={recolhido} className="border-t border-border/60 p-2">
        {lista.length === 0 ? (
          <p className="px-1 py-2 text-xs text-muted-foreground">
            {t("Nenhuma mensagem pronta ainda. Cadastre em Respostas rápidas.")}
          </p>
        ) : (
          <ul className="flex flex-col gap-1">
            {lista.map((template) => {
              const emAndamento = andamento.fase !== "parado" && andamento.templateId === template.id;
              const pronta = armada === template.id;
              return (
                <li
                  key={template.id}
                  className="rounded-md border border-border/60 px-2 py-1.5"
                  data-testid="mensagem-pronta"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium">{template.title}</p>
                      <p className="text-[11px] text-muted-foreground">{rotuloDoTipo(template, t)}</p>
                    </div>
                    {emAndamento ? (
                      <Button type="button" size="sm" variant="outline" className="h-7 rounded-full px-3 text-xs" onClick={cancelar}>
                        {t("Cancelar")}
                      </Button>
                    ) : pronta ? (
                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          type="button"
                          size="sm"
                          className="h-7 rounded-full px-3 text-xs"
                          onClick={() => void confirmar(template)}
                          data-testid="mensagem-pronta-confirmar"
                        >
                          {t("Enviar agora")}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 rounded-full px-2 text-xs"
                          onClick={() => setArmada(null)}
                        >
                          {t("Não")}
                        </Button>
                      </div>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 shrink-0 rounded-full px-3 text-xs"
                        disabled={ocupado || encerrada}
                        onClick={() => setArmada(template.id)}
                        data-testid="mensagem-pronta-enviar"
                      >
                        {t("Enviar")}
                      </Button>
                    )}
                  </div>
                  {emAndamento && (
                    <p
                      className="mt-1 inline-flex items-center gap-1.5 text-[11px] text-muted-foreground"
                      role="status"
                      data-testid="mensagem-pronta-andamento"
                    >
                      {andamento.fase === "esperando" && andamento.presenca === "recording" ? (
                        <Microphone size={12} aria-hidden />
                      ) : (
                        <CircleNotch size={12} className="animate-spin" aria-hidden />
                      )}
                      {textoDoAndamento()}
                      {andamento.partes > 1 && ` (${andamento.parte}/${andamento.partes})`}
                    </p>
                  )}
                  {pronta && (
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {t("Vai sair sozinha, como se fosse digitada ou gravada agora. Enviar?")}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
