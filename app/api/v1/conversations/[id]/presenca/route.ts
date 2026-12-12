import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * POST /api/v1/conversations/:id/presenca — o atendente acende "digitando…" ou
 * "gravando áudio…" no aparelho do cliente enquanto uma resposta rápida espera
 * para sair. Corpo: `{ "modo": "typing" | "recording" }`.
 *
 * É decoração: qualquer falha do canal vira 204 em silêncio, para nunca
 * atrapalhar o envio, que é o produto. A organização vem do login, nunca do
 * corpo, e a conversa é conferida contra ela dentro de `sinalizarDigitando`.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { fail } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { logger } from "@/lib/logger";
import { sinalizarDigitando } from "@/lib/messaging/presenca";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

interface RouteCtx {
  params: Promise<{ id: string }>;
}

export async function POST(req: NextRequest, ctx: RouteCtx): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "conversations" });
  if (!authz.ok) return authz.response;

  const corpo = (await req.json().catch(() => null)) as { modo?: unknown } | null;
  const modo = corpo?.modo;
  if (modo !== "typing" && modo !== "recording") {
    return fail("validation_error", "modo deve ser typing ou recording.", 422, { requestId });
  }

  const { id } = await ctx.params;
  // A conversa só é tocada se o atendente a enxerga (RLS do client de sessão).
  const supabase = await createClient();
  const { data: visivel } = await supabase
    .from("conversations")
    .select("id")
    .eq("id", id)
    .eq("organization_id", authz.org.orgId)
    .maybeSingle();
  if (!visivel) return new Response(null, { status: 204 });

  let desfecho = "erro_do_canal";
  try {
    desfecho = await sinalizarDigitando(createAdminClient(), {
      organizationId: authz.org.orgId,
      conversationId: id,
      modo,
    });
  } catch (err) {
    logger.warn("[conversations/presenca] canal recusou o indicador", {
      detalhe: err instanceof Error ? err.message : String(err),
      requestId,
    });
  }
  // O desfecho vai num cabeçalho: diagnóstico de "por que o digitando não acendeu".
  return new Response(null, { status: 204, headers: { "X-Presenca": desfecho } });
}
