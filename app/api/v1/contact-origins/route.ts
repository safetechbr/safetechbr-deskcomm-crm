/**
 * GET /api/v1/contact-origins — o catálogo de origens da organização ativa
 * (migration 9710): o que o seletor "Origem" da Central e o chip da lista usam
 * para trocar um id pelo nome e pela cor.
 *
 * Só leitura, para qualquer papel da organização. Quem configura origens (criar,
 * renomear, juntar) é de gerente para cima e chega na tela de configuração; a
 * RLS de `contact_origins` já separa as duas coisas, e o client aqui é o da
 * SESSÃO — pedir a organização de outra devolve zero linhas.
 *
 * Origem JUNTADA a outra (`junta_em`) não aparece: o contato já aponta para o
 * destino, e listar as duas faria o filtro oferecer duas opções para a mesma
 * campanha.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";

import { z } from "zod";

import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { logger } from "@/lib/logger";
import { fraseEmConflito, frasesSchema, mensagemProntaSchema } from "@/lib/origem/frases";
import type { OrigemDoCatalogo } from "@/lib/origem/catalogo";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/** Teto defensivo: uma loja não tem milhares de campanhas. */
const LIMITE = 500;

export async function GET(_req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("viewer", { requestId, resource: "conversations" });
  if (!authz.ok) return authz.response;
  const { org } = authz;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("contact_origins" as never)
    .select("id, nome, cor, tipo, nova, ativa")
    .eq("organization_id", org.orgId)
    .is("junta_em", null)
    .order("nome", { ascending: true })
    .limit(LIMITE);

  if (error) {
    logger.error("[contact-origins] falha ao listar", { detail: error.message.slice(0, 200) });
    return fail("internal_error", "Não foi possível carregar as origens.", 500, { requestId });
  }
  return ok((data ?? []) as unknown as OrigemDoCatalogo[], { requestId });
}

const criarSchema = z
  .object({
    nome: z.string().trim().min(1).max(80),
    cor: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .nullable()
      .optional(),
    frases: frasesSchema,
    mensagem_pronta: mensagemProntaSchema.optional(),
  })
  .strict();

/**
 * POST /api/v1/contact-origins — cria uma origem POR FRASE (Etapa 4): a loja dá o
 * nome ("Corolla 2020"), escreve a mensagem pronta do link e as frases que a
 * reconhecem na primeira conversa. As origens de anúncio nascem sozinhas (o
 * etiquetador), então aqui só se cria `tipo = 'frase'`.
 *
 * `manager` para cima, `requireSupportWrite` antes do efeito, frase única na
 * empresa, auditoria. Sem frase nenhuma a origem não reconheceria ninguém — 422.
 */
export async function POST(req: NextRequest): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "contacts" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);

  const corpo = criarSchema.safeParse(await req.json().catch(() => null));
  if (!corpo.success || corpo.data.frases.length === 0) {
    return fail(
      "validation_failed",
      t("Dê um nome e ao menos uma frase para reconhecer a origem."),
      422,
      {
        requestId,
      },
    );
  }
  const orgId = authz.org.orgId;
  const admin = createAdminClient();

  const { data: outras, error: erroOutras } = await admin
    .from("contact_origins" as never)
    .select("id, frases")
    .eq("organization_id", orgId);
  if (erroOutras) {
    return fail("internal_error", t("Não foi possível criar a origem."), 500, { requestId });
  }
  if (
    fraseEmConflito(
      corpo.data.frases,
      (outras ?? []) as unknown as Array<{ frases: string[] | null }>,
    )
  ) {
    return fail("validation_failed", t("Essa frase já identifica outra origem."), 422, {
      requestId,
    });
  }

  const { data, error } = await admin
    .from("contact_origins" as never)
    .insert({
      organization_id: orgId,
      nome: corpo.data.nome,
      cor: corpo.data.cor ?? null,
      tipo: "frase",
      frases: corpo.data.frases,
      mensagem_pronta: corpo.data.mensagem_pronta || null,
      nova: false,
    } as never)
    .select("id, nome, cor, tipo, nova, ativa, frases, mensagem_pronta")
    .maybeSingle();
  if (error || !data) {
    return fail("internal_error", t("Não foi possível criar a origem."), 500, { requestId });
  }

  await audit({
    action: "contact_origins.created",
    actorUserId: authz.user.id,
    actorApiTokenId: null,
    organizationId: orgId,
    resourceType: "contact_origin",
    resourceId: (data as unknown as { id: string }).id,
    requestId,
    metadata: { tipo: "frase", frases: corpo.data.frases.length },
  });

  return ok(data, { requestId, status: 201 });
}
