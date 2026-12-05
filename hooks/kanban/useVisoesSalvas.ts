"use client";
/**
 * AS VISÕES SALVAS DA LISTA DO FUNIL (crm-visoes-salvas, V8).
 *
 * Um cliente das rotas `…/pipelines/[id]/saved-views`. A chave de cache leva o
 * FUNIL: trocar de funil troca de lista, e a visão de um funil nunca aparece no
 * outro (a rota também só devolve as do funil pedido).
 *
 * As três escritas invalidam a lista em vez de espelhá-la: a tela mostra o que o
 * servidor tem (nome já normalizado, `descartados` recalculado). Erro vai para o
 * toast padrão, que traz a mensagem em linguagem de operação da rota (limite de
 * 20, nome repetido).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { showApiError } from "@/components/feedback/ApiErrorToast";
import { apiClient } from "@/lib/api/client";
import type { DefinicaoDaVisao } from "@/lib/leads/visoes-salvas";
import { randomId } from "@/lib/random-id";

export interface VisaoSalva {
  id: string;
  name: string;
  definition: DefinicaoDaVisao;
  /** Critérios salvos que a rota não conseguiu ler hoje (ficaram de fora). */
  descartados: string[];
  created_at: string;
  updated_at: string;
}

export const chaveDasVisoes = (pipelineId: string | null) => ["visoes-salvas", pipelineId] as const;

const base = (pipelineId: string) => `/api/v1/pipelines/${pipelineId}/saved-views`;

export function useVisoesSalvas(pipelineId: string | null) {
  return useQuery({
    queryKey: chaveDasVisoes(pipelineId),
    enabled: !!pipelineId,
    queryFn: async (): Promise<VisaoSalva[]> => {
      const res = await apiClient.get<{ data?: VisaoSalva[] }>(base(pipelineId as string));
      return res?.data ?? [];
    },
  });
}

export function useSalvarVisao(pipelineId: string) {
  const qc = useQueryClient();
  return useMutation({
    // A chave é gerada POR CLIQUE: um duplo clique no mesmo gesto não cria duas.
    mutationFn: async (args: { name: string; definition: DefinicaoDaVisao }) => {
      const res = await apiClient.post<{ data: VisaoSalva }>(base(pipelineId), args, {
        idempotencyKey: randomId(),
      });
      return res.data;
    },
    onError: showApiError,
    onSettled: () => qc.invalidateQueries({ queryKey: chaveDasVisoes(pipelineId) }),
  });
}

export function useRenomearVisao(pipelineId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: { id: string; name: string }) =>
      apiClient.patch(`${base(pipelineId)}/${args.id}`, { name: args.name }),
    onError: showApiError,
    onSettled: () => qc.invalidateQueries({ queryKey: chaveDasVisoes(pipelineId) }),
  });
}

export function useApagarVisao(pipelineId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiClient.delete(`${base(pipelineId)}/${id}`),
    onError: showApiError,
    onSettled: () => qc.invalidateQueries({ queryKey: chaveDasVisoes(pipelineId) }),
  });
}
