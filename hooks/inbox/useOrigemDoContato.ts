"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { showApiError } from "@/components/feedback/ApiErrorToast";
import { apiClient } from "@/lib/api/client";

export interface OrigemDoContatoLida {
  origem_id: string | null;
  definida_por: "automatico" | "manual" | null;
  definida_em: string | null;
}

/** A origem de UM contato — o painel da conversa lê daqui e troca por aqui. */
export function useOrigemDoContato(contactId: string | null) {
  return useQuery({
    queryKey: ["contact-origem", contactId],
    enabled: !!contactId,
    queryFn: () =>
      apiClient
        .get<{ data: OrigemDoContatoLida }>(`/api/v1/contacts/${contactId}/origem`)
        .then((r) => r.data),
  });
}

/** Troca (ou tira, com `null`) a origem à mão e refaz a lista e a contagem da Central. */
export function useTrocarOrigemDoContato(contactId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (origemId: string | null) =>
      apiClient.patch(`/api/v1/contacts/${contactId}/origem`, { origem_id: origemId }),
    onError: (err) => showApiError(err),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["contact-origem", contactId] });
      // A lista carrega o `origem_id` de cada contato e o filtro mora no servidor:
      // sem refazer, o selo e o filtro continuariam mostrando a origem antiga.
      void qc.invalidateQueries({ queryKey: ["conversations"] });
      void qc.invalidateQueries({ queryKey: ["conversation-counts"] });
    },
  });
}
