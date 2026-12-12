"use client";
import { useQuery } from "@tanstack/react-query";

import { apiClient } from "@/lib/api/client";
import { negocioMovivel, type NegocioDoResumo } from "@/lib/inbox/negocio-da-conversa";

/** Chave do resumo do contato no cache. Quem move a etapa invalida esta chave. */
export const chaveDoResumoDoContato = (contactId: string) => ["crm-summary", contactId] as const;

/**
 * O negócio que o chip de etapa e o atalho `m` podem mover, e as etapas do funil.
 *
 * Lê a MESMA rota do painel lateral (`/api/v1/contacts/:id/crm-summary`) e pelo
 * mesmo motivo que ele: pela ROTA, não pelo cliente de navegador, porque o cookie
 * de sessão é httpOnly e o supabase-js do browser consultaria como `anon`.
 *
 * O painel não usa react-query (busca num `useEffect`); este hook existe para o
 * compositor e o atalho terem de onde ler sem depender do estado interno dele. A
 * concordância entre os dois vem do evento `inbox:negocio-movido`
 * (`useMoverEtapaDoNegocio`), que recarrega o painel quando o chip move.
 *
 * `data` é o resultado de `negocioMovivel`: `ok: false` com o MOTIVO quando não
 * há um negócio único e movível. Erro de leitura NÃO vira "sem negócio": fica em
 * `isError`, para a tela não afirmar que não há o que ela não conseguiu ler.
 */
export function useNegocioDaConversa(
  contactId: string | null | undefined,
  /** `false` adia a leitura (a paleta só consulta quando abre). */
  ativo = true,
) {
  return useQuery({
    queryKey: chaveDoResumoDoContato(contactId ?? ""),
    enabled: Boolean(contactId) && ativo,
    staleTime: 15_000,
    queryFn: async () => {
      const r = await apiClient.get<{ data: { leads?: NegocioDoResumo[] } }>(
        `/api/v1/contacts/${contactId}/crm-summary`,
      );
      return r.data.leads ?? [];
    },
    select: (leads) => negocioMovivel(leads),
  });
}
