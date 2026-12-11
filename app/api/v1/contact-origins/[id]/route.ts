import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";

import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";
import { fraseEmConflito, frasesSchema, mensagemProntaSchema } from "@/lib/origem/frases";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

const corpoSchema = z
  .object({
    nome: z.string().trim().min(1).max(80).optional(),
    cor: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .nullable()
      .optional(),
    ativa: z.boolean().optional(),
    frases: frasesSchema.optional(),
    mensagem_pronta: mensagemProntaSchema.optional(),
  })
  .strict()
  .refine((c) => Object.keys(c).length > 0);

/**
 * Renomear, pintar e ativar/desativar uma origem (migration 9710).
 *
 * Dar nome é o gesto principal: a origem criada sozinha por um anúncio chega como
 * "Anúncio 1203…" e marcada `nova`; ao renomear, o "Novo — dê um nome" some.
 * Desativar não apaga: os clientes continuam apontando para a origem (o histórico
 * não muda) e ela só deixa de ser oferecida para troca manual.
 *
 * `manager` para cima, como as outras configurações da empresa. O admin client
 * bypassa RLS, então o filtro por organização é PROGRAMÁTICO e obrigatório.
 */
export async function PATCH(req: NextRequest, ctx: Context): Promise<Response> {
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
    return fail("validation_failed", t("Dados da origem inválidos."), 422, { requestId });
  }

  const orgId = authz.org.orgId;
  const admin = createAdminClient();
  const valores: Record<string, unknown> = {};
  if (corpo.data.nome !== undefined) {
    valores.nome = corpo.data.nome;
    // Quem deu nome já viu a origem: o selo "Novo" cumpriu o papel.
    valores.nova = false;
  }
  if (corpo.data.cor !== undefined) valores.cor = corpo.data.cor;
  if (corpo.data.ativa !== undefined) valores.ativa = corpo.data.ativa;
  if (corpo.data.mensagem_pronta !== undefined) {
    valores.mensagem_pronta = corpo.data.mensagem_pronta === "" ? null : corpo.data.mensagem_pronta;
  }
  if (corpo.data.frases !== undefined) {
    const { data: outras, error: erroOutras } = await admin
      .from("contact_origins" as never)
      .select("id, frases")
      .eq("organization_id", orgId)
      .neq("id", id);
    if (erroOutras) {
      return fail("internal_error", t("Não foi possível salvar a origem."), 500, { requestId });
    }
    const repetida = fraseEmConflito(
      corpo.data.frases,
      (outras ?? []) as unknown as Array<{ frases: string[] | null }>,
    );
    if (repetida) {
      return fail("validation_failed", t("Essa frase já identifica outra origem."), 422, {
        requestId,
      });
    }
    valores.frases = corpo.data.frases;
  }

  const { data, error } = await admin
    .from("contact_origins" as never)
    .update(valores as never)
    .eq("organization_id", orgId)
    .eq("id", id)
    .select("id, nome, cor, ativa, nova, frases, mensagem_pronta")
    .maybeSingle();
  if (error) {
    return fail("internal_error", t("Não foi possível salvar a origem."), 500, { requestId });
  }
  if (!data) return fail("not_found", t("Origem não encontrada."), 404, { requestId });

  await audit({
    action: "contact_origins.updated",
    actorUserId: authz.user.id,
    actorApiTokenId: null,
    organizationId: orgId,
    resourceType: "contact_origin",
    resourceId: id,
    requestId,
    metadata: { campos: Object.keys(valores).filter((k) => k !== "nova") },
  });

  return ok(data, { requestId });
}
