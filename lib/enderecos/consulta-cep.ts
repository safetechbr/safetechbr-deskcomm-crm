/**
 * CONSULTA DE CEP — transforma 8 dígitos em rua, bairro, cidade e UF.
 *
 * Roda SÓ no servidor: o browser não fala com o provedor (CSP, e o CEP digitado
 * não precisa vazar para terceiros a partir da máquina do vendedor).
 *
 * ─── Por que não há SSRF aqui ────────────────────────────────────────────────
 * O único valor que entra na URL é o CEP, e ele só chega depois de
 * `normalizarCep` reduzi-lo a exatamente 8 dígitos. Host e caminho são fixos.
 *
 * ─── O que esta função garante ───────────────────────────────────────────────
 * Nunca lança. Devolve `{ status: "achado" | "nao_encontrado" | "indisponivel" }`:
 * quem chama decide a mensagem, e o formulário segue funcionando à mão em
 * qualquer um dos três — um provedor fora do ar não pode travar o cadastro.
 */
export interface EnderecoDoCep {
  cep: string;
  endereco: string;
  bairro: string;
  cidade: string;
  uf: string;
}

export type ResultadoDoCep =
  | { status: "achado"; endereco: EnderecoDoCep }
  | { status: "nao_encontrado" }
  | { status: "indisponivel" };

/** Só os dígitos; devolve `null` se não forem exatamente 8. */
export function normalizarCep(bruto: string): string | null {
  const digitos = bruto.replace(/\D/g, "");
  return digitos.length === 8 ? digitos : null;
}

const PRAZO_MS = 4000;

type Leitura = { tipo: "ok"; endereco: EnderecoDoCep } | { tipo: "nao_existe" } | { tipo: "falhou" };

const texto = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

function montar(cep: string, dados: Record<string, unknown>): EnderecoDoCep {
  return {
    cep,
    endereco: texto(dados.logradouro ?? dados.street, 200),
    bairro: texto(dados.bairro ?? dados.neighborhood, 100),
    cidade: texto(dados.localidade ?? dados.city, 100),
    uf: texto(dados.uf ?? dados.state, 2).toUpperCase(),
  };
}

async function buscar(url: string, prazoMs: number): Promise<Response | null> {
  try {
    return await fetch(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(prazoMs),
      cache: "no-store",
    });
  } catch {
    return null;
  }
}

async function viaCep(cep: string, prazoMs: number): Promise<Leitura> {
  const res = await buscar(`https://viacep.com.br/ws/${cep}/json/`, prazoMs);
  if (!res || !res.ok) return { tipo: "falhou" };
  try {
    const dados = (await res.json()) as Record<string, unknown>;
    // O ViaCEP responde 200 com `{ "erro": true }` para CEP que não existe.
    if (dados.erro) return { tipo: "nao_existe" };
    return { tipo: "ok", endereco: montar(cep, dados) };
  } catch {
    return { tipo: "falhou" };
  }
}

async function brasilApi(cep: string, prazoMs: number): Promise<Leitura> {
  const res = await buscar(`https://brasilapi.com.br/api/cep/v1/${cep}`, prazoMs);
  if (!res) return { tipo: "falhou" };
  if (res.status === 404) return { tipo: "nao_existe" };
  if (!res.ok) return { tipo: "falhou" };
  try {
    return { tipo: "ok", endereco: montar(cep, (await res.json()) as Record<string, unknown>) };
  } catch {
    return { tipo: "falhou" };
  }
}

export async function consultarCep(bruto: string, prazoMs = PRAZO_MS): Promise<ResultadoDoCep> {
  const cep = normalizarCep(bruto);
  if (!cep) return { status: "nao_encontrado" };

  const primeira = await viaCep(cep, prazoMs);
  if (primeira.tipo === "ok") return { status: "achado", endereco: primeira.endereco };
  // "Não existe" no ViaCEP é uma resposta, não uma falha: perguntar de novo a
  // outro provedor só dobraria a latência para o mesmo CEP inexistente.
  if (primeira.tipo === "nao_existe") return { status: "nao_encontrado" };

  const segunda = await brasilApi(cep, prazoMs);
  if (segunda.tipo === "ok") return { status: "achado", endereco: segunda.endereco };
  if (segunda.tipo === "nao_existe") return { status: "nao_encontrado" };
  return { status: "indisponivel" };
}
