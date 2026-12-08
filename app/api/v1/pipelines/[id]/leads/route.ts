/**
 * GET /api/v1/pipelines/[id]/leads?page=&per_page=
 *
 * A página da LISTA do funil (#3172, fatia 1): uma fatia dos negócios do funil,
 * lida do banco com `range`, mais o `meta` que diz qual página é e se há
 * próxima (`page`, `per_page`, `has_more` — sem total).
 *
 * ─── Por que uma rota nova, e não a do quadro ───────────────────────────────
 *
 * `GET /api/v1/pipelines/[id]/board` lê o funil INTEIRO de propósito: o quadro
 * precisa de todas as colunas montadas de uma vez, e é ele que alimenta o pulso
 * de realtime e o filtro em memória da barra. Enfiar paginação lá dentro
 * mudaria o contrato de quem já depende dele (o Kanban, o diálogo de negócio
 * duplicado, o seletor de motivos de perda) sem que nenhum desses precisasse
 * disso. Esta rota nasce AO LADO, com o custo da página em vez do funil.
 *
 * ⚠️ O `range` corta o que VOLTA, não o que o banco AVALIA: sem índice na ordem
 * pedida o Postgres ainda passa a regra de visibilidade em todas as linhas do
 * funil antes de ordenar (medido pelo mantenedor: 3.901 chamadas de
 * `fn_can_view_lead` e ~3,8 s na página 1 de um funil com 3.901 negócios). Quem
 * faz o corte ser de verdade é o índice `idx_crm_leads_org_pipeline_position_id`
 * (migration 0739), sobre as MESMAS colunas que o `select` filtra e ordena.
 *
 * ─── Filtros e ordem (fatia 2) ──────────────────────────────────────────────
 *
 * Filtros e ordem entram NA CONSULTA, antes do `range` (`lib/leads/filtros-da-lista.ts`
 * é a régua): filtrar a página em memória faria a lista mentir ("nenhum negócio
 * com esta etiqueta" quando existe na página 7). Sem nenhum parâmetro novo a
 * resposta é a de sempre, e a ordem continua a do quadro (`position_in_stage`).
 * Parâmetro inválido é 422 que NOMEIA o parâmetro, nunca ignorado em silêncio.
 *
 * ⚠️ CUSTO: filtro ou ordem fora da ordem do quadro lê o funil inteiro pela RLS
 * (`fn_can_view_lead` por linha). Medido em 2026-12-02, 3.901 negócios: ~3 s.
 * Ver `.specs/features/crm-visoes-salvas/design.md` (V2, DV5).
 *
 * ─── O que esta fatia NÃO faz ──────────────────────────────────────────────
 *
 * Escolha de colunas, seleção em lote e visões salvas (fatia 3).
 *
 * ─── Isolamento ────────────────────────────────────────────────────────────
 *
 * `organization_id` sai do cookie de sessão validado (`requireRole`), nunca do
 * corpo nem da URL, e é filtrado explicitamente além da RLS. O funil é
 * conferido antes: id de outro tenant devolve 404, não uma lista vazia — "não
 * existe" e "não tem negócio" são respostas diferentes, e a segunda mente.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";
import {
  aplicarFiltrosNaConsulta,
  aplicarOrdemNaConsulta,
  filtrosDaUrl,
  ordemDaUrl,
  SELECT_COM_ETAPA,
  type ConsultaFiltravel,
} from "@/lib/leads/filtros-da-lista";
import { motivosDaCategoria } from "@/lib/leads/motivos-de-perda-do-funil";
import { createClient } from "@/lib/supabase/server";
import type { Lead } from "@/lib/types/leads";

export const dynamic = "force-dynamic";

/** O tamanho de página que a tela pede por padrão (issue #3172: 50/100/200). */
export const LEADS_POR_PAGINA = 50;

/** O teto do que a URL pode pedir. Acima disso a página é honesta, não gigante. */
export const LEADS_POR_PAGINA_MAX = 200;

/** O query builder do PostgREST, pela superfície que os filtros da Lista usam. */
type ConsultaDaLista = ConsultaFiltravel<ConsultaDaLista>;

interface RouteCtx {
  params: Promise<{ id: string }>;
}

/**
 * A página pedida, inteiro ≥ 1 escrito só com dígitos. Ausente ou inválida
 * (`0`, `-3`, `abc`, `2x`) vale 1: responder `meta.page: 3` para uma URL que
 * pediu outra coisa seria a resposta mentir sobre a pergunta.
 */
function paginaPedida(bruto: string | null): number {
  if (bruto === null || !/^\d+$/.test(bruto.trim())) return 1;
  const n = Number(bruto.trim());
  return Number.isSafeInteger(n) && n >= 1 ? n : 1;
}

/**
 * O tamanho da página, entre 1 e `LEADS_POR_PAGINA_MAX`. Inválido ou ausente cai
 * no padrão; acima do teto é o teto, e não um 422 — a tela que pediu 500 quer
 * "o máximo que der", e recusar a lista inteira por causa disso é pior.
 */
function porPaginaPedido(bruto: string | null): number {
  if (bruto === null || !/^\d+$/.test(bruto.trim())) return LEADS_POR_PAGINA;
  const n = Number(bruto.trim());
  if (!Number.isSafeInteger(n) || n < 1) return LEADS_POR_PAGINA;
  return Math.min(n, LEADS_POR_PAGINA_MAX);
}

export async function GET(req: NextRequest, ctx: RouteCtx): Promise<Response> {
  const requestId = randomUUID();
  const { id: pipelineId } = await ctx.params;

  // `viewer` é o piso: ler a lista do funil é a mesma permissão de abrir o
  // quadro. A ESCRITA continua onde sempre esteve, nas rotas de lead.
  const authz = await requireRole("viewer", { requestId, resource: "crm_leads" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const orgId = authz.org.orgId;

  const params = req.nextUrl.searchParams;
  const pagina = paginaPedida(params.get("page"));
  const porPagina = porPaginaPedido(params.get("per_page"));
  const de = (pagina - 1) * porPagina;

  // Filtros e ordem lidos ANTES de ir ao banco: pedido inválido não custa uma
  // consulta, e a recusa nomeia o parâmetro.
  const filtros = filtrosDaUrl(params);
  if (!filtros.ok) {
    return fail("validation_failed", t(filtros.mensagem), 422, {
      requestId,
      details: { parametro: filtros.parametro },
    });
  }
  const ordem = ordemDaUrl(params.get("ordem"));
  if (!ordem.ok) {
    return fail("validation_failed", t(ordem.mensagem), 422, {
      requestId,
      details: { parametro: ordem.parametro },
    });
  }

  const supabase = await createClient();

  const { data: funil, error: funilErr } = await supabase
    .from("crm_pipelines")
    .select("id, settings")
    .eq("id", pipelineId)
    .eq("organization_id", orgId)
    .maybeSingle();
  if (funilErr) {
    return fail("internal_error", funilErr.message, 500, { requestId });
  }
  if (!funil) {
    return fail("resource_not_found", t("Funil não encontrado."), 404, { requestId });
  }

  // ─── A contagem exata saiu; o `has_more` vem de UMA linha a mais ──────────
  //
  // O `count: "exact"` custava uma SEGUNDA consulta que avaliava o funil
  // inteiro (as mesmas 3.901 chamadas de `fn_can_view_lead` da página — medido
  // pelo mantenedor), e servia só para o `has_more` e para o "página X de Y" da
  // tela. A linha `per_page + 1` responde a MESMA pergunta (`há próxima página?`)
  // com o custo de uma linha, e sem prometer um total que ninguém pediu. O que
  // a tela perde é o "de Y": ela passa a dizer "página X" — um número que ela
  // SABE — em vez de um total que exigia varrer o funil.
  //
  // ⚠️ O `range` É O CONSERTO, e o índice é o que o torna barato. Sem ele esta
  // consulta lê o funil inteiro (o corte de 1.000 linhas do PostgREST vem
  // DEPOIS de o banco filtrar e ordenar tudo, e cada linha passa por
  // `fn_can_view_lead`), que é exatamente o problema que a issue mede — 19 s num
  // funil migrado, até estourar o `statement_timeout` do papel `authenticated`.
  // Os filtros e a ordem entram ANTES do `range`, que corta o que VOLTA. O
  // desempate por `id` vem de `aplicarOrdemNaConsulta` (sem ele, dois negócios
  // com a MESMA `position_in_stage` saem na ordem que o plano escolher, e a
  // página 2 pode repetir um item da 1: com o desempate, a mesma URL devolve
  // sempre as mesmas linhas).
  // Ordem por etapa precisa do embed da posição (a coluna mora em `crm_stages`);
  // ele é tirado da linha antes de responder, e o payload segue o de sempre.
  const porEtapa = ordem.valor?.coluna === "etapa";
  const base = supabase
    .from("crm_leads")
    .select(porEtapa ? SELECT_COM_ETAPA : "*")
    .eq("pipeline_id", pipelineId)
    .eq("organization_id", orgId)
    .neq("status", "archived");
  const filtrada = aplicarFiltrosNaConsulta(
    base as unknown as ConsultaDaLista,
    filtros.valor,
    {
      agora: new Date(),
      motivosDaCategoria: (categoria) => motivosDaCategoria([{ settings: funil.settings }], categoria),
    },
  );
  const { data, error } = await (
    aplicarOrdemNaConsulta(filtrada, ordem.valor) as unknown as typeof base
  ).range(de, de + porPagina);
  if (error) {
    return fail("internal_error", error.message, 500, { requestId });
  }

  const linhas = (data ?? []).map((linha) => {
    if (!porEtapa) return linha;
    const { etapa: _etapa, ...resto } = linha as unknown as Record<string, unknown>;
    return resto;
  }) as unknown as Lead[];
  // A linha extra não vai para a tela: ela existe só para dizer se há próxima.
  const hasMore = linhas.length > porPagina;

  return ok(hasMore ? linhas.slice(0, porPagina) : linhas, {
    requestId,
    meta: {
      page: pagina,
      per_page: porPagina,
      // Pelo que VOLTOU, não por uma contagem: `per_page + 1` linhas provam que
      // existe pelo menos mais uma. É a verdade que a tela usa para habilitar o
      // `Próxima`; um total exato custaria a varredura do funil inteiro.
      has_more: hasMore,
    },
  });
}
