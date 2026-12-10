/**
 * GET /api/v1/cep/{cep} — rua, bairro, cidade e UF de um CEP (agent+).
 *
 * Leitura pura: não grava nada, então não audita nem pede `requireSupportWrite`.
 * Quem consulta é um operador logado; o servidor fala com o provedor e o
 * browser nunca vê o terceiro. Limite por organização para um laço no front não
 * virar quota gasta do provedor.
 *
 *   200 { data: { cep, endereco, bairro, cidade, uf } }
 *   404 cep_not_found      — o CEP não existe
 *   422 validation_failed  — não são 8 dígitos
 *   429 rate_limited
 *   503 cep_unavailable    — provedores fora do ar; preencher à mão
 */
import { randomUUID } from "node:crypto";

import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { checkRateLimit } from "@/lib/ai/dispatcher/rate-limit";
import { consultarCep, normalizarCep } from "@/lib/enderecos/consulta-cep";

export const dynamic = "force-dynamic";

const LIMITE_POR_MINUTO = 60;

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ cep: string }> },
): Promise<Response> {
  const requestId = randomUUID();
  const auth = await requireRole("agent", { requestId, resource: "cep" });
  if (!auth.ok) return auth.response;

  const { cep: bruto } = await ctx.params;
  // `decodeURIComponent` LANÇA com `%` malformado (ex.: `%E0%A4%A`): sem o
  // try/catch o pedido inválido virava 500 em vez do 422 documentado acima.
  let texto: string;
  try {
    texto = decodeURIComponent(bruto);
  } catch {
    return fail("validation_failed", "O CEP precisa ter 8 dígitos.", 422, { requestId });
  }
  const cep = normalizarCep(texto);
  if (!cep) return fail("validation_failed", "O CEP precisa ter 8 dígitos.", 422, { requestId });

  const limite = await checkRateLimit(`cep:${auth.org.orgId}`, LIMITE_POR_MINUTO, 60);
  if (!limite.allowed) {
    return fail("rate_limited", "Muitas consultas de CEP. Tente em instantes.", 429, { requestId });
  }

  const r = await consultarCep(cep);
  if (r.status === "achado") return ok(r.endereco, { requestId });
  if (r.status === "nao_encontrado") {
    return fail("cep_not_found", "CEP não encontrado.", 404, { requestId });
  }
  return fail("cep_unavailable", "Não foi possível consultar o CEP agora.", 503, { requestId });
}
