/**
 * O que as rotas de visão salva têm em comum: a forma da resposta (sempre a
 * leitura TOLERANTE da definição, VISOES-07) e o texto dos recusos.
 */
import { lerDefinicao, type DefinicaoDaVisao } from "@/lib/leads/visoes-salvas";

export interface LinhaDaVisao {
  id: string;
  name: string;
  definition: unknown;
  created_at: string;
  updated_at: string;
}

export interface VisaoSalva {
  id: string;
  name: string;
  definition: DefinicaoDaVisao;
  /** Critérios salvos que não puderam ser lidos hoje; a tela os nomeia. */
  descartados: string[];
  created_at: string;
  updated_at: string;
}

/** As colunas que a resposta usa — nenhuma a mais (`organization_id` e dono ficam no banco). */
export const COLUNAS_DA_VISAO = "id, name, definition, created_at, updated_at";

export function visaoDaLinha(l: LinhaDaVisao): VisaoSalva {
  const { definicao, descartados } = lerDefinicao(l.definition);
  return {
    id: l.id,
    name: l.name,
    definition: definicao,
    descartados,
    created_at: l.created_at,
    updated_at: l.updated_at,
  };
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
