/**
 * O FILTRO DE ORIGEM DA CENTRAL — uma régua só, para quem LISTA e para quem CONTA.
 *
 * O contato guarda a origem (`contacts.origem_id`, migration 9710) e a conversa a
 * enxerga pelo campo calculado `origem_do_contato` (migration 9711). A lista
 * (`app/api/v1/conversations/_handler.ts`) e o badge das abas
 * (`app/api/v1/conversations/counts/route.ts`) aplicam ESTA função, e nenhuma das
 * duas escreve o predicado por conta própria — pela mesma razão do
 * `marcador-da-conversa.ts`: a segunda régua sempre diverge, e o sintoma é um
 * badge que diz um número enquanto a aba lista outro.
 *
 * Valores aceitos:
 *   - o id (uuid) de uma origem do catálogo;
 *   - `sem_origem`: contatos que nenhuma origem reconheceu (`origem_id is null`).
 *     É calculado, nunca gravado: não existe linha "sem origem" no catálogo.
 */

/** O valor da URL que significa "nenhuma origem identificada". */
export const SEM_ORIGEM = "sem_origem";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** O valor é um filtro de origem que o banco entende? */
export function origemDoFiltroValida(valor: unknown): valor is string {
  return typeof valor === "string" && (valor === SEM_ORIGEM || UUID.test(valor));
}

/** O campo calculado do PostgREST (migration 9711). */
export const CAMPO_DA_ORIGEM = "origem_do_contato";

/**
 * Aplica o filtro de origem a uma consulta de `conversations`.
 *
 * `undefined`/vazio = sem filtro. Quem chama valida antes com `origemDoFiltroValida`
 * (o schema da rota recusa com 422): um valor fora do formato nunca chega ao banco.
 */
export function aplicarOrigem<
  C extends {
    eq: (coluna: string, valor: string) => C;
    is: (coluna: string, valor: null) => C;
  },
>(consulta: C, origem: string | null | undefined): C {
  if (!origem) return consulta;
  if (origem === SEM_ORIGEM) return consulta.is(CAMPO_DA_ORIGEM, null);
  return consulta.eq(CAMPO_DA_ORIGEM, origem);
}
