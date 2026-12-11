/**
 * A origem como a tela a vê: o que `GET /api/v1/contact-origins` devolve.
 * Sem frases nem mensagem pronta — isso é da tela de configuração.
 */
import type { TipoDeOrigem } from "./tipos";

export interface OrigemDoCatalogo {
  id: string;
  nome: string;
  cor: string | null;
  tipo: TipoDeOrigem;
  /** Criada sozinha pelo etiquetador e ainda não renomeada pela loja. */
  nova: boolean;
  ativa: boolean;
}

/** `id → origem`, para o chip da lista trocar o id pelo nome sem varrer a lista. */
export function origensPorId(origens: readonly OrigemDoCatalogo[]): Map<string, OrigemDoCatalogo> {
  return new Map(origens.map((o) => [o.id, o]));
}
