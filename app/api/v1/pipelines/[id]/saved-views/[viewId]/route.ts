import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * PATCH/DELETE /api/v1/pipelines/[id]/saved-views/[viewId] — renomear, trocar a
 * definição ou apagar a PRÓPRIA visão (crm-visoes-salvas, V7).
 *
 * Visão de outra pessoa (ou de outro funil, ou de outra organização) é 404, não
 * 403: para quem chama, ela não existe — e a RLS (dono = quem chama) diz o mesmo
 * no banco. O filtro por dono, funil e organização aqui é a segunda trava.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";
import { NomeDaVisaoSchema, validarDefinicao } from "@/lib/leads/visoes-salvas";
import { createClient } from "@/lib/supabase/server";

import { COLUNAS_DA_VISAO, UUID, visaoDaLinha, type LinhaDaVisao } from "../_visao";

export const dynamic = "force-dynamic";

interface Ctx {
  params: Promise<{ id: string; viewId: string }>;
}

const corpoSchema = z.object({ name: z.unknown().optional(), definition: z.unknown().optional() }).strict();

export async function PATCH(req: NextRequest, ctx: Ctx): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const { id: pipelineId, viewId } = await ctx.params;
  const authz = await requireRole("viewer", { requestId, resource: "crm_saved_views" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const naoAchou = () => fail("not_found", t("Visão não encontrada."), 404, { requestId });
  if (!UUID.test(pipelineId) || !UUID.test(viewId)) return naoAchou();

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return fail("invalid_request", t("Corpo não é JSON válido."), 400, { requestId });
  }
  const forma = corpoSchema.safeParse(json);
  if (!forma.success || (forma.data.name === undefined && forma.data.definition === undefined)) {
    return fail("validation_failed", t("Mande `name`, `definition` ou os dois."), 422, {
      requestId,
      details: { parametro: "body" },
    });
  }

  const mudanca: { name?: string; definition?: unknown } = {};
  if (forma.data.name !== undefined) {
    const nome = NomeDaVisaoSchema.safeParse(forma.data.name);
    if (!nome.success) {
      return fail("validation_failed", t("Dê um nome à visão, de 1 a 80 letras."), 422, {
        requestId,
        details: { parametro: "name" },
      });
    }
    mudanca.name = nome.data;
  }
  if (forma.data.definition !== undefined) {
    const definicao = validarDefinicao(forma.data.definition);
    if (!definicao.ok) {
      return fail("validation_failed", definicao.mensagem, 422, {
        requestId,
        details: { parametro: definicao.parametro },
      });
    }
    mudanca.definition = definicao.valor;
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("crm_saved_views")
    .update(mudanca)
    .eq("id", viewId)
    .eq("organization_id", authz.org.orgId)
    .eq("pipeline_id", pipelineId)
    .eq("owner_user_id", authz.user.id)
    .select(COLUNAS_DA_VISAO)
    .maybeSingle();
  if (error) {
    if ((error as { code?: string }).code === "23505") {
      return fail("saved_view_name_taken", t("Você já tem uma visão com esse nome neste funil."), 409, {
        requestId,
      });
    }
    return fail("internal_error", t("Falha ao salvar a visão."), 500, { requestId });
  }
  if (!data) return naoAchou();

  const visao = visaoDaLinha(data as LinhaDaVisao);
  void audit({
    action: "saved_view.updated",
    actorUserId: authz.user.id,
    organizationId: authz.org.orgId,
    resourceType: "crm_saved_view",
    resourceId: visao.id,
    requestId,
    metadata: {
      pipeline_id: pipelineId,
      name: visao.name,
      campos: Object.keys(mudanca),
    },
  });
  return ok(visao, { requestId });
}

export async function DELETE(_req: NextRequest, ctx: Ctx): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const { id: pipelineId, viewId } = await ctx.params;
  const authz = await requireRole("viewer", { requestId, resource: "crm_saved_views" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const naoAchou = () => fail("not_found", t("Visão não encontrada."), 404, { requestId });
  if (!UUID.test(pipelineId) || !UUID.test(viewId)) return naoAchou();

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("crm_saved_views")
    .delete()
    .eq("id", viewId)
    .eq("organization_id", authz.org.orgId)
    .eq("pipeline_id", pipelineId)
    .eq("owner_user_id", authz.user.id)
    .select("id, name")
    .maybeSingle();
  if (error) return fail("internal_error", t("Falha ao apagar a visão."), 500, { requestId });
  if (!data) return naoAchou();

  const apagada = data as { id: string; name: string };
  void audit({
    action: "saved_view.deleted",
    actorUserId: authz.user.id,
    organizationId: authz.org.orgId,
    resourceType: "crm_saved_view",
    resourceId: apagada.id,
    requestId,
    metadata: { pipeline_id: pipelineId, name: apagada.name },
  });
  return ok({ id: apagada.id }, { requestId });
}
