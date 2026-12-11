import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";

import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

const corpoSchema = z.object({ destino_id: z.uuid() }).strict();

/**
 * JUNTAR duas origens: "são o mesmo anúncio" (migration 9710).
 *
 * O que acontece, nesta ordem (cada passo é repetível sem estrago, então uma
 * falha no meio se conserta rodando de novo):
 *  1. os clientes da origem juntada passam para a de destino;
 *  2. quem já tinha sido juntado à origem juntada passa a apontar para o destino
 *     (sem corrente de redirecionamentos);
 *  3. a origem juntada fica `junta_em = destino` e inativa — o etiquetador usa
 *     isso para mandar novos clientes do mesmo anúncio direto para o destino.
 *
 * O destino precisa ser desta organização, estar ativo e NÃO ter sido juntado a
 * outra (senão nasceria corrente). Juntar em si mesma é recusado.
 */
export async function POST(req: NextRequest, ctx: Context): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const { id } = await ctx.params;
  const authz = await requireRole("manager", { requestId, resource: "contacts" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);

  if (!z.uuid().safeParse(id).success) {
    return fail("validation_failed", t("Origem inválida."), 422, { requestId });
  }
  const corpo = corpoSchema.safeParse(await req.json().catch(() => null));
  if (!corpo.success) {
    return fail("validation_failed", t("Origem de destino inválida."), 422, { requestId });
  }
  const destinoId = corpo.data.destino_id;
  if (destinoId === id) {
    return fail("validation_failed", t("Escolha outra origem para juntar."), 422, { requestId });
  }

  const orgId = authz.org.orgId;
  const admin = createAdminClient();
  const erroGenerico = () =>
    fail("internal_error", t("Não foi possível juntar as origens."), 500, { requestId });

  const { data: origem, error: e1 } = await admin
    .from("contact_origins" as never)
    .select("id, junta_em")
    .eq("organization_id", orgId)
    .eq("id", id)
    .maybeSingle();
  if (e1) return erroGenerico();
  if (!origem) return fail("not_found", t("Origem não encontrada."), 404, { requestId });

  const { data: destino, error: e2 } = await admin
    .from("contact_origins" as never)
    .select("id, junta_em, ativa")
    .eq("organization_id", orgId)
    .eq("id", destinoId)
    .maybeSingle();
  if (e2) return erroGenerico();
  const d = destino as { junta_em: string | null; ativa: boolean } | null;
  if (!d || d.junta_em !== null || !d.ativa) {
    return fail("validation_failed", t("Origem de destino inválida."), 422, { requestId });
  }

  const { error: e3 } = await admin
    .from("contacts")
    .update({ origem_id: destinoId })
    .eq("organization_id", orgId)
    .eq("origem_id", id);
  if (e3) return erroGenerico();

  const { error: e4 } = await admin
    .from("contact_origins" as never)
    .update({ junta_em: destinoId } as never)
    .eq("organization_id", orgId)
    .eq("junta_em", id);
  if (e4) return erroGenerico();

  const { error: e5 } = await admin
    .from("contact_origins" as never)
    .update({ junta_em: destinoId, ativa: false, nova: false } as never)
    .eq("organization_id", orgId)
    .eq("id", id);
  if (e5) return erroGenerico();

  await audit({
    action: "contact_origins.merged",
    actorUserId: authz.user.id,
    actorApiTokenId: null,
    organizationId: orgId,
    resourceType: "contact_origin",
    resourceId: id,
    requestId,
    metadata: { origem_id: id, destino_id: destinoId },
  });

  return ok({ origem_id: id, destino_id: destinoId }, { requestId });
}
