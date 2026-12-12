"use client";
import { useCallback, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import type { NegocioMovivel } from "@/lib/inbox/negocio-da-conversa";
import { chaveDoResumoDoContato } from "./useNegocioDaConversa";
import { useMoverEtapaDoNegocio, type ResultadoDoMover } from "./useMoverEtapaDoNegocio";

/**
 * O gesto de "escolher uma etapa", igual no chip e na paleta: move; e, se a etapa
 * é a de PERDA, não move e acende o diálogo de motivo (`LoseLeadDialog`) em vez
 * disso. Quem usa renderiza o diálogo com `perdendo` / `setPerdendo` / `aoPerder`.
 *
 * Fica num hook para a regra existir uma vez só: chip e paleta nunca podem
 * discordar sobre o que acontece ao escolher a etapa de perda.
 */
export function useEscolherEtapa(
  movivel: Extract<NegocioMovivel, { ok: true }>,
  contactId: string | null | undefined,
) {
  const qc = useQueryClient();
  const { mover, pending } = useMoverEtapaDoNegocio(movivel.negocio, contactId);
  const [perdendo, setPerdendo] = useState(false);

  const escolher = useCallback(
    async (stageId: string): Promise<ResultadoDoMover> => {
      const r = await mover(stageId);
      if (r === "precisa_motivo") setPerdendo(true);
      return r;
    },
    [mover],
  );

  /** O negócio perdido deixa de ser movível: relê o resumo e o chip some. */
  const aoPerder = useCallback(() => {
    if (contactId) void qc.invalidateQueries({ queryKey: chaveDoResumoDoContato(contactId) });
  }, [qc, contactId]);

  return { escolher, pending, perdendo, setPerdendo, aoPerder };
}
