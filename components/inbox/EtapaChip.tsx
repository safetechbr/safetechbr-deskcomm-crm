"use client";
import { useState } from "react";
import { Check, Funnel } from "@/lib/ui/icons";

import { useAuth } from "@/hooks/auth/AuthProvider";
import { useT } from "@/hooks/i18n/useT";
import { useEscolherEtapa } from "@/hooks/inbox/useEscolherEtapa";
import { useNegocioDaConversa } from "@/hooks/inbox/useNegocioDaConversa";
import { roleAtLeast } from "@/lib/auth/types";
import type { NegocioMovivel } from "@/lib/inbox/negocio-da-conversa";
import { cn } from "@/lib/utils";
import { LoseLeadDialog } from "@/components/kanban/LoseLeadDialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

/**
 * A ETAPA DO NEGÓCIO NA CAIXA DE RESPOSTA — mover o lead sem sair da conversa.
 *
 * Só existe com exatamente UM negócio aberto no contato (`negocioMovivel`): com
 * dois, escolher por um clique rápido seria adivinhar, e nada é renderizado.
 * Quem não pode mover (papel abaixo de `agent`, o mesmo piso da rota) também não
 * vê o chip. Em qualquer dúvida de leitura, não mostra nada: um chip que mente a
 * etapa é pior que a ausência dele.
 *
 * Escolher uma etapa MOVE na hora — não depende de enviar a mensagem, então o
 * atendente pode mover antes, durante ou depois da resposta. A etapa de PERDA
 * pede o motivo, pelo mesmo diálogo do quadro.
 */
export function EtapaChip({ contactId }: { contactId: string | null | undefined }) {
  const { activeOrg } = useAuth();
  const podeMover = roleAtLeast(activeOrg?.role, "agent");
  const leitura = useNegocioDaConversa(contactId, podeMover);
  const movivel = leitura.data;
  if (!podeMover || !movivel?.ok) return null;
  return <ChipDoNegocio movivel={movivel} contactId={contactId} />;
}

function ChipDoNegocio({
  movivel,
  contactId,
}: {
  movivel: Extract<NegocioMovivel, { ok: true }>;
  contactId: string | null | undefined;
}) {
  const t = useT();
  const [aberto, setAberto] = useState(false);
  const { escolher, pending, perdendo, setPerdendo, aoPerder } = useEscolherEtapa(
    movivel,
    contactId,
  );
  const { negocio, etapas, etapaAtual } = movivel;

  return (
    <div className="flex min-w-0" data-testid="inbox-etapa-chip-linha">
      <Popover open={aberto} onOpenChange={setAberto}>
        <PopoverTrigger asChild>
          <button
            type="button"
            data-testid="inbox-etapa-chip"
            disabled={pending}
            aria-label={t("Etapa do funil")}
            title={t("Mover a etapa do funil (atalho: m)")}
            className={cn(
              "inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full border border-border/80 bg-background px-3 text-xs text-foreground lg:min-h-7",
              "hover:bg-muted focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-hidden disabled:opacity-60",
            )}
          >
            <Funnel size={14} aria-hidden className="shrink-0 text-muted-foreground" />
            <span className="truncate">{etapaAtual?.name ?? t("Sem etapa")}</span>
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-64 p-1" data-testid="inbox-etapa-lista">
          <ul role="listbox" aria-label={t("Etapas do funil")} className="max-h-72 overflow-y-auto">
            {etapas.map((e) => {
              const atual = e.id === negocio.stage_id;
              return (
                <li key={e.id} role="option" aria-selected={atual}>
                  <button
                    type="button"
                    data-testid={`inbox-etapa-opcao-${e.id}`}
                    onClick={() => {
                      setAberto(false);
                      void escolher(e.id);
                    }}
                    className="flex min-h-11 w-full items-center justify-between gap-2 rounded-sm px-2 text-left text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-hidden lg:min-h-8"
                  >
                    <span className="truncate">{e.name}</span>
                    {atual && <Check size={14} aria-hidden className="shrink-0 text-accent" />}
                  </button>
                </li>
              );
            })}
          </ul>
        </PopoverContent>
      </Popover>
      <LoseLeadDialog
        open={perdendo}
        onOpenChange={setPerdendo}
        leadId={negocio.id}
        pipelineId={negocio.pipeline_id}
        onPerdido={aoPerder}
        motivos={negocio.motivos_de_perda}
      />
    </div>
  );
}
