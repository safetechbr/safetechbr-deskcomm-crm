/** Acesso server-side à config fiscal da loja, incluindo o token do provedor (cifrado no banco). */
import type { SupabaseClient } from "@supabase/supabase-js";
import { bufToBytea, byteaToBuffer, decryptKey, encryptKey } from "@/lib/crypto/aes_gcm";
import type { Ambiente, ContextoProvider } from "./provider";

/** Colunas que a tela pode ler. Nunca inclui token nem segredo do webhook. */
export const COLUNAS_CONFIG_PUBLICAS =
  "id, organization_id, cnpj, razao_social, nome_fantasia, inscricao_estadual, inscricao_municipal, crt, cnae, " +
  "logradouro, numero, complemento, bairro, municipio, uf, cep, telefone, ambiente, serie_nfe, proximo_numero_nfe, proximo_numero_nfe_homologacao, " +
  "provider, provider_empresa_id, certificado_validade, certificado_enviado_em, email_contador, credenciado_sefaz, " +
  "regras_revisadas_em, nota_teste_ok_em, entrega_automatica, renave_ativo, ativo, created_at, updated_at";

export interface ConfigComContexto {
  config: Record<string, unknown>;
  ctx: ContextoProvider | null;
}

/** Colunas do token cifrado de cada ambiente (9049 = produção; 9061 = homologação). */
const COLUNAS_TOKEN: Record<Ambiente, [string, string, string]> = {
  producao: ["provider_token_cifrado", "provider_token_iv", "provider_token_tag"],
  homologacao: ["provider_token_homolog_cifrado", "provider_token_homolog_iv", "provider_token_homolog_tag"],
};

function tokenDoAmbiente(row: Record<string, unknown>, ambiente: Ambiente): string | null {
  // Loja cadastrada antes da 9061 só tem o token antigo: vale para os dois até reenviar o certificado.
  const cols = [COLUNAS_TOKEN[ambiente], COLUNAS_TOKEN.producao].find((c) => c.every((k) => row[k]));
  if (!cols) return null;
  const [ciphertext, iv, tag] = cols.map((k) => byteaToBuffer(row[k] as string));
  return decryptKey({ ciphertext: ciphertext!, iv: iv!, tag: tag! });
}

/**
 * Só chamar com `orgId` vindo de sessão confiável ou de um registro do banco, nunca do corpo da requisição.
 * `ambiente` omitido = o ambiente atual da loja. Nota já emitida passa o ambiente DELA.
 */
export async function carregarConfigComContexto(
  admin: SupabaseClient, orgId: string, ambiente?: string | null,
): Promise<ConfigComContexto | null> {
  const { data } = await admin.from("config_fiscal_loja").select("*").eq("organization_id", orgId).limit(1).maybeSingle();
  if (!data) return null;
  const row = data as Record<string, unknown>;
  const amb: Ambiente = (ambiente ?? row.ambiente) === "producao" ? "producao" : "homologacao";
  const token = row.cnpj ? tokenDoAmbiente(row, amb) : null;
  return { config: row, ctx: token ? { cnpj: String(row.cnpj), ambiente: amb, token } : null };
}

/** Cifra o token de um ambiente e devolve as colunas prontas para o update. */
export function colunasDoToken(ambiente: Ambiente, token: string): Record<string, string> {
  const enc = encryptKey(token);
  const [c, i, t] = COLUNAS_TOKEN[ambiente];
  return { [c]: bufToBytea(enc.ciphertext), [i]: bufToBytea(enc.iv), [t]: bufToBytea(enc.tag) };
}
