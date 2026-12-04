import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * GET/POST /api/v1/pipelines/[id]/saved-views — as visões salvas DA PESSOA que
 * chama, neste funil (crm-visoes-salvas, V7).
 *
 * ─── Pessoal, e quem garante é o banco ──────────────────────────────────────
 *
 * A RLS de `crm_saved_views` (migration 9705) só devolve linha cujo dono é quem
 * chama. Aqui o `owner_user_id` sai da sessão (`requireRole`), NUNCA do corpo, e
 * toda consulta ainda filtra dono e organização explicitamente: é a segunda
 * trava, não a única. Salvar visão nunca amplia o que alguém vê — a visão guarda
 * só o critério, e a lista passa pela RLS de `crm_leads` a cada abertura.
 *
 * ─── Gravação estrita, leitura tolerante ────────────────────────────────────
 *
 * O POST valida `definition` por `DefinicaoDaVisaoSchema` (422 que nomeia o
 * campo). O GET devolve `definition` já lida de forma tolerante, com
 * `descartados` dizendo o que não pôde ser lido — uma visão antiga abre, nunca
 * quebra a tela (VISOES-07).
 *
 * ─── Limites, em linguagem de operação ──────────────────────────────────────
 *
 * 20 visões por pessoa e funil (409 `saved_view_limit`) e nome único sem
 * diferenciar maiúscula (409 `saved_view_name_taken`, vindo do índice único).
 * `Idempotency-Key` opcional no POST: o mesmo pedido repetido devolve a mesma
 * visão em vez de criar outra.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";
import { z } from "zod";

import { chaveDaRequisicao, comIdempotencia } from "@/lib/api/idempotency";
import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";
import {
  MAXIMO_DE_VISOES_POR_FUNIL,
  NomeDaVisaoSchema,
  validarDefinicao,
} from "@/lib/leads/visoes-salvas";
import { createClient } from "@/lib/supabase/server";

import { COLUNAS_DA_VISAO, UUID, visaoDaLinha, type LinhaDaVisao, type VisaoSalva } from "./_visao";

export const dynamic = "force-dynamic";

interface Ctx {
  params: Promise<{ id: string }>;
}

const ENDPOINT = "POST /api/v1/pipelines/:id/saved-views";

/** A recusa do efeito: lançada para a idempotência NÃO gravar recibo de algo que não aconteceu. */
class Recusa extends Error {
  constructor(readonly resposta: Response) {
    super("recusa");
  }
}

export async function GET(_req: NextRequest, ctx: Ctx): Promise<Response> {
  const requestId = randomUUID();
  const { id: pipelineId } = await ctx.params;
  const authz = await requireRole("viewer", { requestId, resource: "crm_saved_views" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  if (!UUID.test(pipelineId)) return fail("not_found", t("Funil não encontrado."), 404, { requestId });

  const supabase = await createClient();
  const { data: funil } = await supabase
    .from("crm_pipelines")
    .select("id")
    .eq("id", pipelineId)
    .eq("organization_id", authz.org.orgId)
    .maybeSingle();
  if (!funil) return fail("not_found", t("Funil não encontrado."), 404, { requestId });

  const { data, error } = await supabase
    .from("crm_saved_views")
    .select(COLUNAS_DA_VISAO)
    .eq("organization_id", authz.org.orgId)
    .eq("pipeline_id", pipelineId)
    .eq("owner_user_id", authz.user.id)
    .order("name", { ascending: true })
    .order("id", { ascending: true });
  if (error) return fail("internal_error", t("Falha ao listar as visões."), 500, { requestId });

  return ok(((data ?? []) as LinhaDaVisao[]).map(visaoDaLinha), { requestId });
}

const corpoSchema = z.object({ name: z.unknown(), definition: z.unknown() }).strict();

export async function POST(req: NextRequest, ctx: Ctx): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const { id: pipelineId } = await ctx.params;
  const authz = await requireRole("viewer", { requestId, resource: "crm_saved_views" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const orgId = authz.org.orgId;
  const userId = authz.user.id;
  if (!UUID.test(pipelineId)) return fail("not_found", t("Funil não encontrado."), 404, { requestId });

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return fail("invalid_request", t("Corpo não é JSON válido."), 400, { requestId });
  }
  const forma = corpoSchema.safeParse(json);
  if (!forma.success) {
    return fail("validation_failed", t("Mande só `name` e `definition`."), 422, {
      requestId,
      details: { parametro: "body" },
    });
  }
  const nome = NomeDaVisaoSchema.safeParse(forma.data.name);
  if (!nome.success) {
    return fail("validation_failed", t("Dê um nome à visão, de 1 a 80 letras."), 422, {
      requestId,
      details: { parametro: "name" },
    });
  }
  const definicao = validarDefinicao(forma.data.definition);
  if (!definicao.ok) {
    return fail("validation_failed", definicao.mensagem, 422, {
      requestId,
      details: { parametro: definicao.parametro },
    });
  }

  // Estreitado aqui: dentro de `criar()` o TypeScript não carrega o `if` de cima.
  const definicaoValida = definicao.valor;
  const nomeValido = nome.data;

  const chave = chaveDaRequisicao(req);
  if (chave !== null && !z.string().uuid().safeParse(chave).success) {
    return fail("validation_error", "Idempotency-Key deve ser UUID", 400, { requestId });
  }

  const supabase = await createClient();
  const { data: funil } = await supabase
    .from("crm_pipelines")
    .select("id")
    .eq("id", pipelineId)
    .eq("organization_id", orgId)
    .maybeSingle();
  if (!funil) return fail("not_found", t("Funil não encontrado."), 404, { requestId });

  async function criar(): Promise<VisaoSalva> {
    const { count, error: erroDaContagem } = await supabase
      .from("crm_saved_views")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", orgId)
      .eq("pipeline_id", pipelineId)
      .eq("owner_user_id", userId);
    if (erroDaContagem) {
      throw new Recusa(fail("internal_error", t("Falha ao salvar a visão."), 500, { requestId }));
    }
    if ((count ?? 0) >= MAXIMO_DE_VISOES_POR_FUNIL) {
      throw new Recusa(
        fail(
          "saved_view_limit",
          t("Você já tem 20 visões neste funil. Apague uma para salvar outra."),
          409,
          { requestId },
        ),
      );
    }

    const { data, error } = await supabase
      .from("crm_saved_views")
      .insert({
        organization_id: orgId,
        pipeline_id: pipelineId,
        owner_user_id: userId,
        name: nomeValido,
        definition: definicaoValida,
      })
      .select(COLUNAS_DA_VISAO)
      .single();
    if (error) {
      if ((error as { code?: string }).code === "23505") {
        throw new Recusa(
          fail("saved_view_name_taken", t("Você já tem uma visão com esse nome neste funil."), 409, { requestId }),
        );
      }
      throw new Recusa(fail("internal_error", t("Falha ao salvar a visão."), 500, { requestId }));
    }
    const criada = visaoDaLinha(data as LinhaDaVisao);
    void audit({
      action: "saved_view.created",
      actorUserId: userId,
      organizationId: orgId,
      resourceType: "crm_saved_view",
      resourceId: criada.id,
      requestId,
      metadata: { pipeline_id: pipelineId, name: criada.name },
    });
    return criada;
  }

  try {
    if (chave === null) return ok(await criar(), { status: 201, requestId });

    const desfecho = await comIdempotencia({
      db: supabase,
      organizationId: orgId,
      endpoint: ENDPOINT,
      chave,
      // O funil e a pessoa entram na identidade: a mesma chave em outro funil é conflito, não replay.
      corpo: { pipeline_id: pipelineId, owner: userId, name: nomeValido, definition: definicaoValida },
      executar: async () => ({ resposta: await criar(), status: 201 }),
    });
    if (desfecho.tipo === "conflito") {
      return fail(
        "idempotency_conflict",
        t("Esta chave de idempotência já foi usada com outro conteúdo."),
        409,
        { requestId },
      );
    }
    if (desfecho.tipo === "em_curso") {
      return fail(
        "idempotency_in_progress",
        t("A mesma visão ainda está sendo salva. Tente de novo em instantes."),
        409,
        { requestId },
      );
    }
    // O replay devolve a mesma criação que o primeiro pedido devolveu: 201.
    return ok(desfecho.resposta, { status: 201, requestId });
  } catch (erro) {
    if (erro instanceof Recusa) return erro.resposta;
    return fail("internal_error", t("Falha ao salvar a visão."), 500, { requestId });
  }
}
