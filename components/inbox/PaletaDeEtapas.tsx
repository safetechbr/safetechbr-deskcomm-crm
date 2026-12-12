"use client";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { useAuth } from "@/hooks/auth/AuthProvider";
import { useT } from "@/hooks/i18n/useT";
import { useEscolherEtapa } from "@/hooks/inbox/useEscolherEtapa";
import { useNegocioDaConversa } from "@/hooks/inbox/useNegocioDaConversa";
import { roleAtLeast } from "@/lib/auth/types";
import { filtrarEtapas } from "@/lib/inbox/filtrar-etapas";
import type { MotivoDeNaoMover, NegocioMovivel } from "@/lib/inbox/negocio-da-conversa";
import { cn } from "@/lib/utils";
import { LoseLeadDialog } from "@/components/kanban/LoseLeadDialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Check } from "@/lib/ui/icons";

/** O que a tela diz quando não há UM negócio a mover. Uma frase por motivo. */
const AVISO_POR_MOTIVO: Record<MotivoDeNaoMover, string> = {
  sem_negocio: "Esta conversa não tem um negócio aberto no funil.",
  varios_negocios: "Há mais de um negócio aberto neste contato. Mova pelo funil.",
  sem_etapas: "O funil deste negócio não tem etapas para escolher.",
};

/**
 * A PALETA DE ETAPAS (atalho `m` no Inbox): digitar parte do nome ("neg"), Enter,
 * e o negócio da conversa vai para a etapa. Mesma regra e mesma ação do chip
 * (`useEscolherEtapa`): só com exatamente UM negócio aberto; a etapa de PERDA pede
 * o motivo.
 *
 * Não abre quando não há o que mover — e diz por quê num aviso, em vez de abrir
 * uma janela vazia. A leitura só acontece enquanto a paleta está aberta.
 */
export function PaletaDeEtapas({
  contactId,
  open,
  onOpenChange,
}: {
  contactId: string | null | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const { activeOrg } = useAuth();
  const podeMover = roleAtLeast(activeOrg?.role, "agent");
  const leitura = useNegocioDaConversa(contactId, open && podeMover);
  const dados = leitura.data;

  // Sem o que mover, a paleta se fecha e diz o motivo. Só depois da leitura
  // terminar: enquanto carrega, não se afirma nada.
  const motivoDeNaoAbrir = dados && !dados.ok ? dados.motivo : null;
  useEffect(() => {
    if (!open) return;
    if (!podeMover) {
      onOpenChange(false);
      return;
    }
    if (motivoDeNaoAbrir) {
      toast.info(t(AVISO_POR_MOTIVO[motivoDeNaoAbrir]));
      onOpenChange(false);
    }
  }, [open, podeMover, motivoDeNaoAbrir, onOpenChange, t]);

  if (!open || !podeMover) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm" data-testid="inbox-paleta-de-etapas">
        <DialogHeader>
          <DialogTitle>{t("Mover etapa do funil")}</DialogTitle>
          <DialogDescription>{t("Digite parte do nome e aperte Enter.")}</DialogDescription>
        </DialogHeader>
        {leitura.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {t("Não consegui ler o funil desta conversa. Tente de novo.")}
          </p>
        ) : dados?.ok ? (
          <ListaDeEtapas
            movivel={dados}
            contactId={contactId}
            onFechar={() => onOpenChange(false)}
          />
        ) : (
          <p className="text-sm text-muted-foreground">{t("Carregando…")}</p>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ListaDeEtapas({
  movivel,
  contactId,
  onFechar,
}: {
  movivel: Extract<NegocioMovivel, { ok: true }>;
  contactId: string | null | undefined;
  onFechar: () => void;
}) {
  const t = useT();
  const [busca, setBusca] = useState("");
  const [destaque, setDestaque] = useState(0);
  const { escolher, perdendo, setPerdendo, aoPerder } = useEscolherEtapa(movivel, contactId);
  const { negocio } = movivel;

  const visiveis = useMemo(() => filtrarEtapas(movivel.etapas, busca), [movivel.etapas, busca]);
  // O destaque nunca aponta para fora da lista filtrada.
  const indice = Math.min(destaque, Math.max(visiveis.length - 1, 0));

  async function confirmar(stageId: string) {
    // A etapa de PERDA pede o motivo: a paleta fica aberta (é ela que hospeda o
    // diálogo de motivo) e só se fecha quando o diálogo fecha. Qualquer outra
    // etapa fecha a paleta na hora e move; o resultado chega por toast.
    const ehPerda = movivel.etapas.find((e) => e.id === stageId)?.is_lost ?? false;
    if (!ehPerda) onFechar();
    await escolher(stageId);
  }

  return (
    <div className="space-y-2">
      <Input
        autoFocus
        value={busca}
        onChange={(e) => {
          setBusca(e.target.value);
          setDestaque(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setDestaque((i) => Math.min(i + 1, visiveis.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setDestaque((i) => Math.max(i - 1, 0));
          } else if (e.key === "Enter") {
            e.preventDefault();
            const alvo = visiveis[indice];
            if (alvo) void confirmar(alvo.id);
          }
        }}
        placeholder={t("Buscar etapa…")}
        aria-label={t("Buscar etapa")}
        data-testid="inbox-paleta-busca"
        role="combobox"
        aria-expanded
        aria-controls="inbox-paleta-lista"
        aria-activedescendant={
          visiveis[indice] ? `inbox-paleta-opcao-${visiveis[indice]!.id}` : undefined
        }
      />
      <ul id="inbox-paleta-lista" role="listbox" className="max-h-64 overflow-y-auto">
        {visiveis.length === 0 && (
          <li className="px-2 py-3 text-sm text-muted-foreground">
            {t("Nenhuma etapa encontrada.")}
          </li>
        )}
        {visiveis.map((e, i) => {
          const atual = e.id === negocio.stage_id;
          return (
            <li
              key={e.id}
              role="option"
              aria-selected={i === indice}
              id={`inbox-paleta-opcao-${e.id}`}
            >
              <button
                type="button"
                tabIndex={-1}
                data-testid={`inbox-paleta-opcao-${e.id}`}
                onMouseEnter={() => setDestaque(i)}
                onClick={() => void confirmar(e.id)}
                className={cn(
                  "flex min-h-11 w-full items-center justify-between gap-2 rounded-sm px-2 text-left text-sm lg:min-h-8",
                  i === indice && "bg-muted",
                )}
              >
                <span className="truncate">{e.name}</span>
                {atual && (
                  <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                    <Check size={12} aria-hidden />
                    {t("atual")}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      <LoseLeadDialog
        open={perdendo}
        onOpenChange={(aberto) => {
          setPerdendo(aberto);
          if (!aberto) onFechar();
        }}
        leadId={negocio.id}
        pipelineId={negocio.pipeline_id}
        onPerdido={aoPerder}
        motivos={negocio.motivos_de_perda}
      />
    </div>
  );
}
