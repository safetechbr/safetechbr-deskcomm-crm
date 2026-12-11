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

const corpoSchema = z.object({ origem_id: z.uuid().nullable() }).strict();

/**
 * A ORIGEM DO CONTATO — ler e trocar à mão (migration 9710).
 *
 * O etiquetador grava a origem sozinho, uma vez (primeiro toque). Esta rota é o
 * gesto humano por cima dele: quem atende corrige uma origem errada ou marca a de
 * um cliente que nenhuma regra reconheceu. Trocar à mão registra
 * `origem_definida_por = 'manual'` — a tela distingue "automático" de "escolhido
 * por alguém" — e `origem_id: null` tira a origem (volta a "Sem origem
 * identificada"). O etiquetador NÃO sobrescreve depois: ele só grava quando
 * `origem_id is null`, e tirar à mão e deixar o próximo evento regravar é o
 * comportamento esperado de "recalcular".
 *
 * Papel: `agent` troca (é correção de atendimento, como etiquetar); qualquer
 * papel lê. A origem escolhida tem de ser DESTA organização — a chave estrangeira
 * composta do banco recusa a de outra, e a checagem aqui devolve 422 com
 * mensagem em vez de um 500.
 */
export async function GET(_req: NextRequest, ctx: Context): Promise<Response> {
  const requestId = randomUUID();
  const { id } = await ctx.params;
  const authz = await requireRole("viewer", { requestId, resource: "contacts" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  if (!z.uuid().safeParse(id).success) {
    return fail("validation_failed", t("Contato inválido."), 422, { requestId });
  }

  const admin = createAdminClient();
  // Admin client bypassa RLS: o filtro por organização é PROGRAMÁTICO e obrigatório.
  const { data, error } = await admin
    .from("contacts")
    .select("id, origem_id, origem_definida_por, origem_definida_em")
    .eq("organization_id", authz.org.orgId)
    .eq("id", id)
    .maybeSingle();
  if (error) {
    return fail("internal_error", t("Não foi possível carregar a origem."), 500, { requestId });
  }
  if (!data) return fail("not_found", t("Contato não encontrado."), 404, { requestId });
  return ok(
    {
      origem_id: data.origem_id ?? null,
      definida_por: data.origem_definida_por ?? null,
      definida_em: data.origem_definida_em ?? null,
    },
    { requestId },
  );
}

export async function PATCH(req: NextRequest, ctx: Context): Promise<Response> {
  // A guarda de efeito fica DENTRO do handler de propósito: o gate
  // `suporte-cobertura-de-efeitos` lê o corpo do handler e não enxerga através de
  // uma função compartilhada.
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const { id } = await ctx.params;
  const authz = await requireRole("agent", { requestId, resource: "contacts" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);

  if (!z.uuid().safeParse(id).success) {
    return fail("validation_failed", t("Contato inválido."), 422, { requestId });
  }
  const corpo = corpoSchema.safeParse(await req.json().catch(() => null));
  if (!corpo.success) {
    return fail("validation_failed", t("Origem inválida."), 422, { requestId });
  }
  const novaOrigem = corpo.data.origem_id;

  const orgId = authz.org.orgId;
  const admin = createAdminClient();

  const { data: contato, error: leituraErro } = await admin
    .from("contacts")
    .select("id, origem_id")
    .eq("organization_id", orgId)
    .eq("id", id)
    .maybeSingle();
  if (leituraErro) {
    return fail("internal_error", t("Não foi possível trocar a origem."), 500, { requestId });
  }
  if (!contato) return fail("not_found", t("Contato não encontrado."), 404, { requestId });

  if (novaOrigem) {
    const { data: origem, error: origemErro } = await admin
      .from("contact_origins" as never)
      .select("id")
      .eq("organization_id", orgId)
      .eq("id", novaOrigem)
      .eq("ativa", true)
      .maybeSingle();
    if (origemErro) {
      return fail("internal_error", t("Não foi possível trocar a origem."), 500, { requestId });
    }
    if (!origem) return fail("validation_failed", t("Origem inválida."), 422, { requestId });
  }

  const anterior = (contato as { origem_id: string | null }).origem_id ?? null;
  if (anterior === novaOrigem) {
    return ok({ origem_id: novaOrigem, alterado: false }, { requestId });
  }

  const { data: alterado, error: updateErro } = await admin
    .from("contacts")
    .update({
      origem_id: novaOrigem,
      origem_definida_por: novaOrigem ? "manual" : null,
      origem_definida_em: novaOrigem ? new Date().toISOString() : null,
    })
    .eq("organization_id", orgId)
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (updateErro || !alterado) {
    return fail("internal_error", t("Não foi possível trocar a origem."), 500, { requestId });
  }

  await audit({
    action: "contacts.origem_changed",
    actorUserId: authz.user.id,
    actorApiTokenId: null,
    organizationId: orgId,
    resourceType: "contact",
    resourceId: id,
    requestId,
    // Sem nome do contato: auditoria é append-only e a anonimização (LGPD) não a
    // alcança — o `contact_id` já identifica.
    metadata: { contact_id: id, de: anterior, para: novaOrigem, origem: "tela_do_contato" },
  });

  return ok({ origem_id: novaOrigem, alterado: true }, { requestId });
}
