import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * POST /api/v1/conversations/[id]/presence — acende "digitando…", "gravando áudio…"
 * ou "parou" no aparelho do cliente.
 *
 * É a metade de CANAL da MENSAGEM PRONTA: o atendente dispara uma resposta salva e a
 * tela, antes de cada parte, mostra ao cliente que alguém está digitando (ou gravando
 * um áudio) pelo tempo que uma pessoa levaria. O ENVIO é outra rota, a de sempre.
 *
 * ─── Falha macia, e é o contrato ────────────────────────────────────────────
 *
 * O indicador é decoração; a mensagem é o produto. Canal que não sabe sinalizar,
 * sessão fora do ar e transporte que recusa devolvem 200 com `sinalizado: false` —
 * a tela segue e envia do mesmo jeito. Só entrada inválida (corpo, papel, conversa
 * de outra organização) vira erro.
 *
 * Não audita: não muda dado do CRM, só acende um sinal que some sozinho. Auditar cada
 * "digitando…" encheria `api_audit_log` de ruído (a lição do `routing-worker`, em
 * CLAUDE.md). O envio que vem depois audita a si mesmo.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";
import { z } from "zod";

import { ok, fail } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { logger } from "@/lib/logger";
import { sinalizarPresenca } from "@/lib/messaging/presenca";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

interface RouteCtx {
  params: Promise<{ id: string }>;
}

const corpoSchema = z.object({
  presence: z.enum(["typing", "recording", "paused"]),
});

export async function POST(req: NextRequest, ctx: RouteCtx): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const { id } = await ctx.params;
  if (!z.string().uuid().safeParse(id).success) {
    return fail("validation_failed", "Conversa inválida.", 422, { requestId });
  }

  const authz = await requireRole("agent", { requestId, resource: "conversations" });
  if (!authz.ok) return authz.response;

  const corpo = corpoSchema.safeParse(await req.json().catch(() => null));
  if (!corpo.success) {
    return fail("validation_failed", "Presença inválida.", 422, { requestId });
  }

  // Cliente com a sessão de quem pede (RLS): conversa que o ator não enxerga não
  // chega a ser consultada, e o filtro de organização do módulo vale por cima.
  const supabase = await createClient();
  try {
    const sinalizado = await sinalizarPresenca(supabase, {
      organizationId: authz.org.orgId,
      conversationId: id,
      presenca: corpo.data.presence,
    });
    return ok({ sinalizado }, { requestId });
  } catch (erro) {
    logger.warn("presença não acendeu (a mensagem segue)", {
      organization_id: authz.org.orgId,
      detail: erro instanceof Error ? erro.message : "erro_desconhecido",
    });
    return ok({ sinalizado: false }, { requestId });
  }
}
