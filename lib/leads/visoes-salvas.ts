/**
 * A DEFINIÇÃO DE UMA VISÃO SALVA DA LISTA DO FUNIL (crm-visoes-salvas, V7).
 *
 * Uma visão guarda os filtros e a ordem de UMA pessoa em UM funil. Quem manda no
 * formato é o schema de `filtros-da-lista.ts` — este arquivo só o reaproveita,
 * para que filtro novo na Lista valha na visão sem segundo cadastro.
 *
 * Fica FORA da definição o que não é escolha da pessoa:
 *   * `hoje`  — o dia de quem olha, mandado a cada abertura (#2935); salvar o de
 *               ontem faria "atrasado" mentir;
 *   * `moeda` — a moeda da organização, que a tela acrescenta a cada chamada.
 *
 * Duas portas, duas regras:
 *   * GRAVAÇÃO é estrita: chave desconhecida ou valor inválido é 422 que nomeia
 *     o que está errado (`validarDefinicao`).
 *   * LEITURA é tolerante (`lerDefinicao`): uma visão antiga, de uma versão que
 *     tinha outro critério, abre sem ele e DIZ o que descartou — nunca quebra a
 *     tela e nunca descarta em silêncio (VISOES-07).
 */
import { z } from "zod";

import { COLUNAS_ORDENAVEIS, FiltrosDaListaSchema } from "@/lib/leads/filtros-da-lista";

/** O limite de visões por pessoa e funil. A rota devolve 409 no 21º registro. */
export const MAXIMO_DE_VISOES_POR_FUNIL = 20;

export const NOME_DA_VISAO_MAX = 80;

const FiltrosSalvaveisSchema = FiltrosDaListaSchema.omit({ hoje: true, moeda: true }).strict();

const OrdemSalvavelSchema = z
  .object({ coluna: z.enum(COLUNAS_ORDENAVEIS), direcao: z.enum(["asc", "desc"]) })
  .strict();

export const DefinicaoDaVisaoSchema = z
  .object({
    filtros: FiltrosSalvaveisSchema,
    ordem: OrdemSalvavelSchema.nullable(),
  })
  .strict();

export type DefinicaoDaVisao = z.infer<typeof DefinicaoDaVisaoSchema>;

/** O nome como a pessoa o vê: sem espaço nas pontas, 1 a 80 caracteres. */
export const NomeDaVisaoSchema = z
  .string()
  .transform((v) => v.trim())
  .pipe(z.string().min(1).max(NOME_DA_VISAO_MAX));

/** GRAVAÇÃO: estrita. `parametro` nomeia o primeiro campo que não serve. */
export function validarDefinicao(
  bruto: unknown,
): { ok: true; valor: DefinicaoDaVisao } | { ok: false; parametro: string; mensagem: string } {
  const r = DefinicaoDaVisaoSchema.safeParse(bruto);
  if (r.success) return { ok: true, valor: r.data };
  const erro = r.error.issues[0];
  const caminho = erro?.path.map(String).join(".") ?? "definition";
  return {
    ok: false,
    parametro: caminho ? `definition.${caminho}` : "definition",
    mensagem: erro?.message ?? "definição inválida",
  };
}

export interface DefinicaoLida {
  definicao: DefinicaoDaVisao;
  /** Os critérios que não puderam ser lidos e ficaram de fora (nomes de campo). */
  descartados: string[];
}

/**
 * LEITURA: tolerante. Cada critério é validado sozinho; o que não passa é
 * descartado e entra em `descartados`, e o resto da visão abre normalmente.
 */
export function lerDefinicao(bruto: unknown): DefinicaoLida {
  const vazia: DefinicaoDaVisao = { filtros: {}, ordem: null };
  if (typeof bruto !== "object" || bruto === null || Array.isArray(bruto)) {
    return { definicao: vazia, descartados: ["definition"] };
  }
  const obj = bruto as Record<string, unknown>;
  const descartados: string[] = [];

  const filtros: Record<string, unknown> = {};
  const brutosFiltros = obj.filtros;
  if (brutosFiltros !== undefined) {
    if (typeof brutosFiltros !== "object" || brutosFiltros === null || Array.isArray(brutosFiltros)) {
      descartados.push("filtros");
    } else {
      const forma = FiltrosSalvaveisSchema.shape as Record<string, z.ZodType>;
      for (const [chave, valor] of Object.entries(brutosFiltros)) {
        const regra = forma[chave];
        const lido = regra?.safeParse(valor);
        if (lido?.success) filtros[chave] = lido.data;
        else descartados.push(chave);
      }
    }
  }

  let ordem: DefinicaoDaVisao["ordem"] = null;
  if (obj.ordem !== undefined && obj.ordem !== null) {
    const lida = OrdemSalvavelSchema.safeParse(obj.ordem);
    if (lida.success) ordem = lida.data;
    else descartados.push("ordem");
  }

  // Valores válidos um a um podem ainda ser inválidos em conjunto (o schema não
  // tem regra cruzada hoje); a checagem final garante o tipo de saída.
  const final = DefinicaoDaVisaoSchema.safeParse({ filtros, ordem });
  return final.success
    ? { definicao: final.data, descartados }
    : { definicao: vazia, descartados: [...descartados, "filtros"] };
}

/**
 * O que a VISÃO guarda por id e pode ter deixado de existir: hoje, o responsável
 * (pessoa que saiu do time, agente arquivado). Etiqueta é texto livre e canal é
 * lista fixa — não "somem". Quem chama passa os ids VIVOS; `null` quer dizer "a
 * lista ainda não chegou" e NÃO descarta nada (descartar por não ter lido seria
 * mentir sobre a visão).
 */
export function limparCriteriosQueSumiram(
  definicao: DefinicaoDaVisao,
  vivos: { pessoas: ReadonlySet<string> | null; agentes: ReadonlySet<string> | null },
): { definicao: DefinicaoDaVisao; descartados: string[] } {
  const owner = definicao.filtros.owner;
  if (!owner || owner === "unassigned") return { definicao, descartados: [] };
  const ehAgente = owner.startsWith("agent:");
  const id = ehAgente ? owner.slice("agent:".length) : owner;
  const conhecidos = ehAgente ? vivos.agentes : vivos.pessoas;
  if (conhecidos === null || conhecidos.has(id)) return { definicao, descartados: [] };
  const { owner: _fora, ...resto } = definicao.filtros;
  return { definicao: { ...definicao, filtros: resto }, descartados: ["owner"] };
}
