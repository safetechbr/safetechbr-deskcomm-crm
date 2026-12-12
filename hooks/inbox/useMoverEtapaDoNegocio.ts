"use client";
import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { useT } from "@/hooks/i18n/useT";
import { useBulkAction } from "@/hooks/kanban/useBulkAction";
import type { NegocioDoResumo } from "@/lib/inbox/negocio-da-conversa";
import { chaveDoResumoDoContato } from "./useNegocioDaConversa";

export type ResultadoDoMover =
  /** Gravou no servidor. */
  | "movido"
  /** A etapa de PERDA pede o motivo: quem chamou abre o `LoseLeadDialog`; nada foi gravado. */
  | "precisa_motivo"
  /** Já estava nessa etapa: nada a fazer. */
  | "igual"
  /** A API recusou ou falhou: o `useBulkAction` já mostrou o erro; nada mudou. */
  | "falhou";

/**
 * A ÚNICA implementação de "mover o negócio da conversa de etapa" no Inbox. O
 * chip do compositor e a paleta do atalho `m` chamam esta.
 *
 * Usa o MESMO caminho do "Mover para…" do quadro (`/api/v1/leads/bulk`, que
 * posiciona o card no banco e emite atividade, evento e auditoria), então a etapa
 * que avisa na Central avisa igual.
 *
 * Nada muda na tela antes do servidor responder: erro não deixa a etapa "nova"
 * aparecendo por otimismo. Depois do sucesso, o resumo do contato é invalidado e
 * a etapa mostrada vem do que o servidor gravou.
 */
export function useMoverEtapaDoNegocio(
  negocio: Pick<NegocioDoResumo, "id" | "pipeline_id" | "stage_id" | "etapas_do_funil">,
  contactId: string | null | undefined,
) {
  const t = useT();
  const qc = useQueryClient();
  const bulk = useBulkAction(negocio.pipeline_id);
  const etapas = negocio.etapas_do_funil;
  const { id: leadId, stage_id: etapaAtualId } = negocio;
  const { mutateAsync } = bulk;

  const mover = useCallback(
    async (stageId: string): Promise<ResultadoDoMover> => {
      if (stageId === etapaAtualId) return "igual";
      // Perda não move direto: ela pede o motivo (o `LoseLeadDialog` do quadro).
      if (etapas?.find((e) => e.id === stageId)?.is_lost) return "precisa_motivo";
      try {
        await mutateAsync({
          action: "move",
          lead_ids: [leadId],
          params: { stage_id: stageId },
        });
      } catch {
        // o hook já mostrou o erro
        return "falhou";
      }
      toast.success(t("Etapa atualizada."));
      if (contactId) {
        void qc.invalidateQueries({ queryKey: chaveDoResumoDoContato(contactId) });
      }
      return "movido";
    },
    [etapaAtualId, etapas, leadId, contactId, mutateAsync, qc, t],
  );

  return { mover, pending: bulk.isPending };
}
