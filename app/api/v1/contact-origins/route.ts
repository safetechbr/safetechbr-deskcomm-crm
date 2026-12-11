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

import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { logger } from "@/lib/logger";
import type { OrigemDoCatalogo } from "@/lib/origem/catalogo";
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
