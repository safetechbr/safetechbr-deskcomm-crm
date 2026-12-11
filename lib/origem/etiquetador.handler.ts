/**
 * Etiquetador de origem — dá ao contato a ORIGEM de onde ele veio (anúncio,
 * campanha, site ou frase cadastrada pela loja), uma vez só (primeiro toque).
 *
 * Consome `message.received`, que o banco emite no INSERT da mensagem
 * (`fn_emit_message_event`). Não é trigger: a doutrina proíbe trigger com efeito,
 * e este caminho precisa ler o catálogo e decidir — trabalho de worker.
 *
 * Por que funciona na ordem certa: a ingestão grava o anúncio no contato
 * (`estamparAtribuicaoDoContato`) ANTES de inserir a mensagem, então quando este
 * evento é consumido o `source_metadata` já está lá.
 *
 * Escrita só por `fn_origem_automatica` / `fn_definir_origem_do_contato`
 * (`security definer`, organização obrigatória no `where`): contato de outra
 * organização casa zero linhas, e contato que já tem origem não é reescrito.
 *
 * Plano: `docs/plans/etiquetador-origem-anuncio.md`.
 */
import type { EventHandler, EventRow, HandlerResult } from "@/lib/event-log/dispatcher";
import { ehAPrimeiraMensagemDoContato } from "@/lib/leads/origem-do-site";
import { createAdminClient } from "@/lib/supabase/admin";

import { resolverOrigem, type OrigemPorFrase } from "./resolver";

export const CHAVE_DO_ETIQUETADOR = "origem.etiquetador";

const ESPERA_MS = 2 * 60 * 1000;
const uuid = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;

const resultado = (status: HandlerResult["status"], detail: string): HandlerResult => ({
  consumer_key: CHAVE_DO_ETIQUETADOR,
  status,
  detail,
});
const retry = (detail: string): HandlerResult => ({
  ...resultado("retry", detail),
  retry_at: new Date(Date.now() + ESPERA_MS).toISOString(),
});

type Admin = ReturnType<typeof createAdminClient>;

/** Rpc sem depender do tipo gerado (a função nasce na migration 9710). */
async function rpc(
  admin: Admin,
  nome: string,
  args: Record<string, unknown>,
): Promise<{ data: unknown; error: { message: string } | null }> {
  const r = await admin.rpc(nome as never, args as never);
  return { data: r.data as unknown, error: r.error };
}

async function handle(row: EventRow): Promise<HandlerResult> {
  if (row.event_type !== "message.received") return resultado("skipped", "outro_evento");
  const contactId = row.payload.contact_id;
  const messageId = row.payload.message_id;
  if (typeof contactId !== "string" || !uuid.test(contactId))
    return resultado("skipped", "sem_contato");

  const admin = createAdminClient();
  const org = row.organization_id;

  const { data: contato, error: erroContato } = await admin
    .from("contacts")
    .select("id, origem_id, source_metadata")
    .eq("organization_id", org)
    .eq("id", contactId)
    .maybeSingle();
  if (erroContato) return retry("leitura_do_contato");
  if (!contato) return resultado("skipped", "contato_inexistente");
  const c = contato as { origem_id: string | null; source_metadata: unknown };
  if (c.origem_id) return resultado("skipped", "ja_tem_origem");

  // A frase só vale na PRIMEIRA mensagem do contato. A pergunta é feita ao
  // banco, não ao texto que chegou (é a mesma régua do código de site).
  const texto = typeof row.payload.body_preview === "string" ? row.payload.body_preview : null;
  let textoDaPrimeiraMensagem: string | null = null;
  let origensPorFrase: OrigemPorFrase[] = [];
  if (texto) {
    const primeira = await ehAPrimeiraMensagemDoContato(
      admin,
      org,
      contactId,
      typeof messageId === "string" && uuid.test(messageId) ? messageId : null,
    );
    if (primeira) {
      textoDaPrimeiraMensagem = texto;
      const { data: origens, error: erroOrigens } = await admin
        .from("contact_origins" as never)
        .select("id, frases, junta_em")
        .eq("organization_id", org)
        .eq("ativa", true)
        .eq("tipo", "frase")
        .order("created_at", { ascending: true });
      if (erroOrigens) return retry("leitura_das_frases");
      origensPorFrase = ((origens ?? []) as unknown as OrigemPorFrase[]).filter(
        (o) => Array.isArray(o.frases) && o.frases.length > 0,
      );
    }
  }

  const decisao = resolverOrigem({
    sourceMetadata: c.source_metadata,
    textoDaPrimeiraMensagem,
    origensPorFrase,
  });
  if (!decisao) return resultado("skipped", "sem_origem_identificada");

  let origemId: string;
  if (decisao.via === "chave") {
    const { data, error } = await rpc(admin, "fn_origem_automatica", {
      p_org: org,
      p_tipo: decisao.tipo,
      p_chave: decisao.chave,
      p_nome: decisao.nomeSugerido,
    });
    if (error) return retry("criacao_da_origem");
    if (typeof data !== "string") return resultado("error", "origem_automatica_sem_id");
    origemId = data;
  } else {
    origemId = decisao.origemId;
  }

  const { data: gravou, error: erroGravacao } = await rpc(admin, "fn_definir_origem_do_contato", {
    p_org: org,
    p_contact: contactId,
    p_origem: origemId,
  });
  if (erroGravacao) return retry("gravacao_da_origem");
  // `false` = outro evento do mesmo contato gravou primeiro (ou a origem foi
  // desativada no meio): o primeiro toque já está decidido, nada a fazer.
  if (gravou !== true) return resultado("skipped", "primeiro_toque_ja_decidido");
  return resultado("ok", decisao.via === "chave" ? `origem_${decisao.tipo}` : "origem_frase");
}

export const etiquetadorDeOrigemHandler: EventHandler = {
  key: CHAVE_DO_ETIQUETADOR,
  events: ["message.received"],
  // Escrita interna no próprio banco, sem rede nem custo: roda mesmo com a
  // organização parada (mesma régua do aviso de etapa).
  naOrgParada: "roda",
  handle,
};
