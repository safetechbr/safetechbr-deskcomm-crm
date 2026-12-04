import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Apaga de verdade o histórico de atendimento de UM canal: os negócios (cards)
 * que nasceram das conversas dele, em qualquer funil, e depois mensagens,
 * chamadas de voz e conversas. É a saída opt-in do operador ao remover o canal —
 * quando ele responde "sim" à pergunta "também excluir as conversas?". Sem esse
 * "sim", o canal é só arquivado e o histórico fica (comportamento de sempre).
 *
 * Qual negócio é "do canal": o que tem a atividade `lead_created` gravada pelo
 * nascimento automático (`lib/leads/nascimento-do-lead.ts`, `source_module`
 * `canal.ingest`; linhas antigas `waha.ingest`) com `source_id` = uma conversa
 * deste canal — mais as retomadas (`retomado_de_lead_id`) e as cópias por troca
 * de funil (`source_metadata.clonado_de`) desses negócios.
 * Negócio criado à mão, por formulário ou por outro canal NÃO entra, mesmo que
 * seja do mesmo contato. Os ids são lidos ANTES de apagar as conversas; as
 * filhas de `crm_leads` são CASCADE (atividades, links, scores...) ou SET NULL
 * (propostas, retomada).
 *
 * Contatos NÃO são tocados: um contato pode ter venda registrada no PDV.
 *
 * shortcut: sem transação (PostgREST não tem); a ordem é negócios → mensagens →
 * chamadas → conversas, então falha no meio deixa as conversas de pé e repetir
 * termina o serviço. Virar RPC transacional se precisar de atomicidade real.
 *
 * Roda com o cliente admin, então o filtro de `organization_id` é nosso e vem
 * SEMPRE da sessão. A ordem respeita as FKs RESTRICT para `channel_sessions`
 * (messages, voice_calls, conversations); as demais tabelas penduradas em
 * conversations/messages são CASCADE ou SET NULL (conferido no catálogo).
 */
export interface HistoricoApagado {
  negocios: number;
  mensagens: number;
  chamadas_de_voz: number;
  conversas: number;
}

const PAGINA = 1000;
const LOTE = 200; // ids por `.in()`, para a URL do PostgREST não estourar

function emLotes<T>(itens: T[]): T[][] {
  const lotes: T[][] = [];
  for (let i = 0; i < itens.length; i += LOTE) lotes.push(itens.slice(i, i + LOTE));
  return lotes;
}

async function idsDasConversas(admin: SupabaseClient, orgId: string, channelSessionId: string) {
  const ids: string[] = [];
  for (let de = 0; ; de += PAGINA) {
    const { data, error } = await admin
      .from("conversations")
      .select("id")
      .eq("organization_id", orgId)
      .eq("channel_session_id", channelSessionId)
      .order("id")
      .range(de, de + PAGINA - 1);
    if (error) throw new Error(`Não foi possível ler conversations: ${error.message}`);
    ids.push(...(data ?? []).map((r: { id: string }) => r.id));
    if ((data?.length ?? 0) < PAGINA) return ids;
  }
}

async function idsDosNegociosDoCanal(admin: SupabaseClient, orgId: string, conversas: string[]) {
  const negocios = new Set<string>();
  for (const lote of emLotes(conversas)) {
    const { data, error } = await admin
      .from("crm_lead_activities")
      .select("lead_id")
      .eq("organization_id", orgId)
      .eq("type", "lead_created")
      .in("source_module", ["canal.ingest", "waha.ingest"])
      .in("source_id", lote);
    if (error) throw new Error(`Não foi possível ler crm_lead_activities: ${error.message}`);
    for (const r of (data ?? []) as { lead_id: string }[]) negocios.add(r.lead_id);
  }
  return comDescendentes(admin, orgId, negocios);
}

/**
 * Descendentes também contam: a retomada de um perdido (`retomado_de_lead_id`)
 * e a cópia de quando o card trocou de funil ainda aberto, que só guarda a
 * origem em `source_metadata.clonado_de` (`lib/leads/clonar-para-funil.ts`).
 */
async function comDescendentes(admin: SupabaseClient, orgId: string, negocios: Set<string>) {
  const ligacoes = ["retomado_de_lead_id", "source_metadata->clonado_de->>lead_id"];
  let fronteira = [...negocios];
  while (fronteira.length) {
    const novos: string[] = [];
    for (const lote of emLotes(fronteira))
      for (const coluna of ligacoes) {
        const { data, error } = await admin
          .from("crm_leads")
          .select("id")
          .eq("organization_id", orgId)
          .in(coluna, lote);
        if (error) throw new Error(`Não foi possível ler crm_leads: ${error.message}`);
        for (const r of (data ?? []) as { id: string }[])
          if (!negocios.has(r.id)) {
            negocios.add(r.id);
            novos.push(r.id);
          }
      }
    fronteira = novos;
  }
  return [...negocios];
}

/**
 * Cards que nasceram de conversa de canal e ficaram SEM conversa nenhuma: a de
 * origem não existe mais e o contato do card não tem outra. É a sobra de canal
 * excluído antes de a exclusão levar os cards junto (ou com só "Excluir
 * conversas" marcado). A segunda condição protege a conversa MESCLADA na
 * deduplicação: a de origem some, mas o contato continua com a sobrevivente.
 */
export async function idsDeCardsSemConversa(admin: SupabaseClient, orgId: string) {
  const nascimentos: { lead_id: string; source_id: string }[] = [];
  for (let de = 0; ; de += PAGINA) {
    const { data, error } = await admin
      .from("crm_lead_activities")
      .select("lead_id, source_id")
      .eq("organization_id", orgId)
      .eq("type", "lead_created")
      .in("source_module", ["canal.ingest", "waha.ingest"])
      .order("id")
      .range(de, de + PAGINA - 1);
    if (error) throw new Error(`Não foi possível ler crm_lead_activities: ${error.message}`);
    nascimentos.push(...((data ?? []) as { lead_id: string; source_id: string }[]));
    if ((data?.length ?? 0) < PAGINA) break;
  }

  const vivas = new Set<string>();
  for (const lote of emLotes([...new Set(nascimentos.map((n) => n.source_id))])) {
    const { data, error } = await admin
      .from("conversations")
      .select("id")
      .eq("organization_id", orgId)
      .in("id", lote);
    if (error) throw new Error(`Não foi possível ler conversations: ${error.message}`);
    for (const r of (data ?? []) as { id: string }[]) vivas.add(r.id);
  }
  const candidatos = [...new Set(nascimentos.filter((n) => !vivas.has(n.source_id)).map((n) => n.lead_id))];

  const orfaos = new Set<string>();
  for (const lote of emLotes(candidatos)) {
    const { data: leads, error } = await admin
      .from("crm_leads")
      .select("id, contact_id")
      .eq("organization_id", orgId)
      .in("id", lote);
    if (error) throw new Error(`Não foi possível ler crm_leads: ${error.message}`);
    const linhas = (leads ?? []) as { id: string; contact_id: string | null }[];
    const contatos = [...new Set(linhas.map((l) => l.contact_id).filter((c): c is string => !!c))];
    const comConversa = new Set<string>();
    if (contatos.length) {
      const { data, error: e } = await admin
        .from("conversations")
        .select("contact_id")
        .eq("organization_id", orgId)
        .in("contact_id", contatos);
      if (e) throw new Error(`Não foi possível ler conversations: ${e.message}`);
      for (const r of (data ?? []) as { contact_id: string }[]) comConversa.add(r.contact_id);
    }
    for (const l of linhas) if (!l.contact_id || !comConversa.has(l.contact_id)) orfaos.add(l.id);
  }
  return comDescendentes(admin, orgId, orfaos);
}

/** Apaga cards por id, sempre filtrando a organização. */
export async function apagarCards(admin: SupabaseClient, orgId: string, ids: string[]) {
  let total = 0;
  for (const lote of emLotes(ids)) {
    const { count, error } = await admin
      .from("crm_leads")
      .delete({ count: "exact" })
      .eq("organization_id", orgId)
      .in("id", lote);
    if (error) throw new Error(`Não foi possível apagar crm_leads: ${error.message}`);
    total += count ?? 0;
  }
  return total;
}

/**
 * Quantos cards/itens de funil (em TODOS os funis) nasceram das conversas do
 * canal — a contagem do diálogo de exclusão e o que `opcoes.funil` apaga.
 */
export async function contarNegociosDoCanal(
  admin: SupabaseClient,
  orgId: string,
  channelSessionId: string,
): Promise<number> {
  const conversas = await idsDasConversas(admin, orgId, channelSessionId);
  return (await idsDosNegociosDoCanal(admin, orgId, conversas)).length;
}

/**
 * `funil` e `conversas` são independentes. `funil` tira os cards de todos os
 * funis e deixa as conversas; `conversas` apaga mensagens/chamadas/conversas e
 * deixa os cards (a ligação card→conversa é só a atividade `lead_created`, sem
 * FK, então apagar a conversa não derruba o card). Os ids dos cards são lidos
 * ANTES de apagar as conversas. Sem `opcoes` (rota social), apaga tudo.
 */
export async function apagarHistoricoDoCanal(
  admin: SupabaseClient,
  orgId: string,
  channelSessionId: string,
  opcoes: { conversas: boolean; funil: boolean } = { conversas: true, funil: true },
): Promise<HistoricoApagado> {
  const conversasDoCanal = await idsDasConversas(admin, orgId, channelSessionId);
  const idsDosNegocios = opcoes.funil
    ? await idsDosNegociosDoCanal(admin, orgId, conversasDoCanal)
    : [];

  const negocios = await apagarCards(admin, orgId, idsDosNegocios);

  const apagar = async (tabela: "messages" | "voice_calls" | "conversations") => {
    const { count, error } = await admin
      .from(tabela)
      .delete({ count: "exact" })
      .eq("organization_id", orgId)
      .eq("channel_session_id", channelSessionId);
    if (error) throw new Error(`Não foi possível apagar ${tabela}: ${error.message}`);
    return count ?? 0;
  };
  if (!opcoes.conversas) return { negocios, mensagens: 0, chamadas_de_voz: 0, conversas: 0 };
  const mensagens = await apagar("messages");
  const chamadas_de_voz = await apagar("voice_calls");
  const conversas = await apagar("conversations");
  return { negocios, mensagens, chamadas_de_voz, conversas };
}
