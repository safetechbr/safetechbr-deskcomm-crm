/**
 * QUAL NEGÓCIO O CHIP DE ETAPA E O ATALHO `m` MOVEM — só se for UM (decisão do
 * dono, 11/12/2026; spec `2026-12-11-inbox-etapa-no-compositor-design.md`).
 *
 * A régua é a mesma que o servidor já usa ao transferir a conversa
 * (`negocio-aberto-do-contato.ts`, régua 2): UM negócio aberto, anda; MAIS DE UM,
 * não mexe em nenhum, porque escolher sozinho entre dois negócios do mesmo
 * contato é adivinhação, e quem decide é a pessoa, pelo painel lateral, onde ela
 * escolhe o negócio ativo. Aqui, o mesmo princípio vale para o clique rápido: um
 * gesto de um toque nunca pode mover o negócio errado.
 *
 * Função PURA, sobre o que a rota `crm-summary` já devolve. Não lê banco, não
 * importa componente.
 *
 * O motivo é um literal fechado porque a tela diz coisas diferentes para cada um:
 * "sem negócio" e "vários negócios" não pedem o mesmo aviso.
 */

/** O mínimo que esta régua lê de cada negócio do resumo do contato. */
export interface NegocioDoResumo {
  id: string;
  /** `open` | `won` | `lost` (STATUS_DO_LEAD no painel). */
  status: string;
  pipeline_id: string;
  stage_id?: string;
  /** As etapas ATIVAS do funil, na ordem do quadro. */
  etapas_do_funil?: EtapaDoFunil[];
  /** Os motivos de perda do funil, para o diálogo da etapa de perda. */
  motivos_de_perda?: string[];
}

export interface EtapaDoFunil {
  id: string;
  name: string;
  is_won: boolean;
  is_lost: boolean;
}

export type MotivoDeNaoMover = "sem_negocio" | "varios_negocios" | "sem_etapas";

export type NegocioMovivel<N extends NegocioDoResumo = NegocioDoResumo> =
  | {
      ok: true;
      negocio: N;
      etapas: EtapaDoFunil[];
      /** `null` quando o `stage_id` aponta para uma etapa que saiu da lista (arquivada). */
      etapaAtual: EtapaDoFunil | null;
    }
  | { ok: false; motivo: MotivoDeNaoMover };

export function negocioMovivel<N extends NegocioDoResumo>(
  leads: readonly N[] | null | undefined,
): NegocioMovivel<N> {
  // Só o negócio ABERTO: ganho e perdido são desfecho, não algo a empurrar de etapa.
  const abertos = (leads ?? []).filter((l) => l.status === "open");

  if (abertos.length === 0) return { ok: false, motivo: "sem_negocio" };
  if (abertos.length > 1) return { ok: false, motivo: "varios_negocios" };

  const negocio = abertos[0];
  // Inalcançável (a contagem acima já garantiu um), mas o índice de array é
  // opcional para o compilador, e a saída é a mesma de "nenhum".
  if (!negocio) return { ok: false, motivo: "sem_negocio" };

  const etapas = negocio.etapas_do_funil ?? [];
  if (!negocio.stage_id || etapas.length === 0) return { ok: false, motivo: "sem_etapas" };

  const etapaAtual = etapas.find((e) => e.id === negocio.stage_id) ?? null;
  return { ok: true, negocio, etapas, etapaAtual };
}
