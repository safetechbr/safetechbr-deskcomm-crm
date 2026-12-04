/**
 * OS FILTROS E A ORDEM DA LISTA DO FUNIL, NA CONSULTA (#3172, fatia 2).
 *
 * Este módulo é a ÚNICA régua do que a Lista filtra: a rota valida a URL por
 * ele, a tabela de visões salvas valida o `definition` por ele (fatia 3) e a
 * tela lê o mesmo vocabulário. Repetir a regra de um lado faz os outros
 * divergirem no primeiro ajuste.
 *
 * ─── O significado de cada filtro vem do quadro ────────────────────────────
 *
 * `applyFilters` (`lib/kanban/filters.ts`) filtra em memória o funil que o
 * quadro leu, e é a ESPECIFICAÇÃO. Aqui cada filtro vira predicado do banco com
 * o mesmo resultado. Onde o banco não consegue o mesmo, está escrito (ver
 * "Limites conhecidos").
 *
 * ─── Por que o servidor, e não a memória da página ─────────────────────────
 *
 * Filtrar uma página em memória faria a lista mentir com convicção ("nenhum
 * negócio com esta etiqueta" quando existe na página 7). Por isso o filtro entra
 * ANTES do `range` da rota.
 *
 * ─── Nada é ignorado em silêncio ───────────────────────────────────────────
 *
 * Parâmetro inválido devolve erro que NOMEIA o parâmetro (a rota responde 422).
 * Ignorar faria a resposta mentir sobre a pergunta — o mesmo princípio de
 * `paginaPedida` na rota.
 *
 * ─── Limites conhecidos (a tela precisa dizer, não esconder) ───────────────
 *
 * - `etapa` ordena pela posição da etapa, que está em `crm_stages`: exige o embed
 *   `SELECT_COM_ETAPA` no `select` (quem chama troca o select quando a ordem é
 *   por etapa). Ordenar por `stage_id` seria ordem de uuid, sem sentido.
 * - `dias_na_etapa` ordena por `stage_changed_at`. O `created_at` de reserva
 *   (lead sem carimbo) só vale no FILTRO, onde o PostgREST aceita o `or`; no
 *   `order` ele não aceita `coalesce`. O backfill da migration 0071 preencheu
 *   todos os leads antigos, então nulo é exceção.
 * - Etiqueta nas três caixas (negócio, contato, conversa) depende das funções
 *   `tags_do_contato(crm_leads)` e `tags_da_conversa(crm_leads)`, que ainda não
 *   existem no banco (migration da tarefa V4). Até lá o predicado gerado aqui
 *   falharia no banco; por isso a rota só liga o filtro de etiqueta depois da
 *   migration.
 * - Custo: a RLS por linha custava ~3 s em 3.901 negócios (V2 e DV5 de
 *   `crm-visoes-salvas`). A migration 9702 (spec `crm-rls-leads-custo`) resolve a
 *   visibilidade uma vez por consulta: medido 2 a 5 ms no mesmo funil.
 */
import { z } from "zod";

import { origensDoCanal, siglasDeCanal } from "@/lib/channels/selo-do-canal";
import { AGENT_OWNER_PREFIX } from "@/lib/kanban/filters";
import {
  MAXIMO_DE_ETIQUETAS_NO_FILTRO,
  type ModoDeEtiqueta,
  arrayDeUmValorParaOr,
  listaDeValoresParaOr,
  marcadoresEscolhidos,
  modoDeEtiqueta,
} from "@/lib/inbox/marcador-da-conversa";

/** As colunas que a Lista aceita ordenar. Lista FECHADA: o resto é 422. */
export const COLUNAS_ORDENAVEIS = [
  "etapa",
  "valor",
  "ultima_atividade",
  "dias_na_etapa",
  "criado_em",
] as const;
export type ColunaOrdenavel = (typeof COLUNAS_ORDENAVEIS)[number];

export type DirecaoDaOrdem = "asc" | "desc";

export interface OrdemDaLista {
  coluna: ColunaOrdenavel;
  direcao: DirecaoDaOrdem;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DIA = /^\d{4}-\d{2}-\d{2}$/;

/** O texto de busca tem teto: ele viaja na URL e no `or=` do PostgREST. */
export const MAXIMO_DA_BUSCA = 200;

export const FiltrosDaListaSchema = z.object({
  /** `unassigned` | uuid de pessoa | `agent:<uuid>` de agente. */
  owner: z
    .string()
    .refine(
      (v) =>
        v === "unassigned" ||
        UUID.test(v) ||
        (v.startsWith(AGENT_OWNER_PREFIX) && UUID.test(v.slice(AGENT_OWNER_PREFIX.length))),
      { message: "owner deve ser `unassigned`, um id de pessoa ou `agent:<id>`" },
    )
    .optional(),
  status: z.enum(["open", "won", "lost"]).optional(),
  tag: z.array(z.string().min(1)).max(MAXIMO_DE_ETIQUETAS_NO_FILTRO).optional(),
  modo: z.enum(["e", "ou"]).optional(),
  q: z.string().max(MAXIMO_DA_BUSCA).optional(),
  canal: z
    .string()
    .refine((v) => siglasDeCanal().includes(v), {
      message: `canal deve ser um de: ${siglasDeCanal().join(", ")}`,
    })
    .optional(),
  valor_min: z.number().int().nonnegative().optional(),
  valor_max: z.number().int().nonnegative().optional(),
  moeda: z
    .string()
    .regex(/^[A-Z]{3}$/, { message: "moeda deve ser um código ISO de 3 letras maiúsculas" })
    .optional(),
  overdue: z.literal(true).optional(),
  /** O dia de HOJE de quem olha (`AAAA-MM-DD`), para "atrasado". Nunca o do banco (#2935). */
  hoje: z.string().regex(DIA, { message: "hoje deve ser AAAA-MM-DD" }).optional(),
  motivo: z.string().min(1).optional(),
  categoria: z.string().min(1).optional(),
  dias_na_etapa_min: z.number().int().nonnegative().optional(),
});

export type FiltrosDaLista = z.infer<typeof FiltrosDaListaSchema>;

export type ResultadoDaLeitura<T> =
  | { ok: true; valor: T }
  | { ok: false; parametro: string; mensagem: string };

const recusa = (parametro: string, mensagem: string): { ok: false; parametro: string; mensagem: string } => ({
  ok: false,
  parametro,
  mensagem,
});

/** Inteiro escrito só com dígitos; qualquer outra coisa é inválida (não vira 0). */
function inteiroDaUrl(bruto: string): number | null {
  if (!/^\d+$/.test(bruto.trim())) return null;
  const n = Number(bruto.trim());
  return Number.isSafeInteger(n) ? n : null;
}

/**
 * Lê a ORDEM da URL (`ordem=valor:desc`). Ausente é "a ordem do quadro" e vira
 * `null`. Coluna fora da lista ou direção fora de asc/desc é recusa nomeada.
 */
export function ordemDaUrl(bruto: string | null): ResultadoDaLeitura<OrdemDaLista | null> {
  if (bruto === null || bruto === "") return { ok: true, valor: null };
  const [coluna, direcao = "asc", resto] = bruto.split(":");
  if (resto !== undefined) return recusa("ordem", "ordem deve ter o formato coluna:asc ou coluna:desc");
  if (!(COLUNAS_ORDENAVEIS as readonly string[]).includes(coluna ?? "")) {
    return recusa("ordem", `coluna de ordem inválida; use uma de: ${COLUNAS_ORDENAVEIS.join(", ")}`);
  }
  if (direcao !== "asc" && direcao !== "desc") {
    return recusa("ordem", "a direção da ordem deve ser asc ou desc");
  }
  return { ok: true, valor: { coluna: coluna as ColunaOrdenavel, direcao } };
}

/**
 * Lê os filtros da URL. Cada parâmetro tem nome estável (o mesmo de
 * `filtersFromParams` onde já existia) e devolve a PRIMEIRA recusa, nomeando o
 * parâmetro. `status=all` e ausente são a mesma coisa (sem filtro).
 */
export function filtrosDaUrl(sp: {
  get(chave: string): string | null;
  getAll(chave: string): string[];
}): ResultadoDaLeitura<FiltrosDaLista> {
  const cru: Record<string, unknown> = {};

  const owner = sp.get("owner");
  if (owner) cru.owner = owner;

  const status = sp.get("status");
  if (status && status !== "all") cru.status = status;

  const tags = marcadoresEscolhidos(sp.getAll("tag"));
  if (tags.length > 0) cru.tag = tags;

  const modoCru = sp.get("modo");
  if (modoCru !== null) {
    if (!modoDeEtiqueta(modoCru)) return recusa("modo", "modo deve ser e ou ou");
    cru.modo = modoCru;
  }

  const q = sp.get("q")?.trim();
  if (q) cru.q = q;

  const canal = sp.get("canal");
  if (canal) cru.canal = canal;

  for (const [param, destino] of [
    ["valor_min", "valor_min"],
    ["valor_max", "valor_max"],
    ["dias_na_etapa_min", "dias_na_etapa_min"],
  ] as const) {
    const bruto = sp.get(param);
    if (bruto === null || bruto === "") continue;
    const n = inteiroDaUrl(bruto);
    if (n === null) return recusa(param, `${param} deve ser um número inteiro maior ou igual a zero`);
    cru[destino] = n;
  }

  const moeda = sp.get("moeda");
  if (moeda) cru.moeda = moeda;

  const overdue = sp.get("overdue");
  if (overdue !== null && overdue !== "") {
    if (overdue !== "1") return recusa("overdue", "overdue deve ser 1");
    cru.overdue = true;
  }

  const hoje = sp.get("hoje");
  if (hoje) cru.hoje = hoje;

  const motivo = sp.get("motivo");
  if (motivo) cru.motivo = motivo;
  const categoria = sp.get("categoria");
  if (categoria) cru.categoria = categoria;

  const lido = FiltrosDaListaSchema.safeParse(cru);
  if (!lido.success) {
    const problema = lido.error.issues[0]!;
    return recusa(String(problema.path[0] ?? "filtros"), problema.message);
  }
  const f = lido.data;

  // Combinações que o schema sozinho não enxerga.
  if (f.overdue && !f.hoje) {
    return recusa("hoje", "hoje (AAAA-MM-DD) é obrigatório quando overdue=1: o dia é o de quem olha");
  }
  if (
    f.valor_min !== undefined &&
    f.valor_max !== undefined &&
    f.valor_min > f.valor_max
  ) {
    return recusa("valor_min", "valor_min não pode ser maior que valor_max");
  }
  return { ok: true, valor: f };
}

/** A superfície mínima do query builder do PostgREST que este módulo usa. */
export interface ConsultaFiltravel<C> {
  eq(coluna: string, valor: string): C;
  is(coluna: string, valor: null): C;
  in(coluna: string, valores: readonly string[]): C;
  gte(coluna: string, valor: number): C;
  lte(coluna: string, valor: number): C;
  or(filtro: string): C;
  order(coluna: string, opcoes: { ascending: boolean; nullsFirst?: boolean }): C;
}

/** O que só a tela e o funil sabem. */
export interface ContextoDaConsulta {
  /** "Agora", injetado para o teste ser determinístico. */
  agora: Date;
  /** Os motivos de perda de uma categoria, de `settings.lost_reasons` do funil. */
  motivosDaCategoria?: (categoria: string) => readonly string[];
}

/**
 * O predicado de etiqueta nas TRÊS caixas, no texto do `or=`.
 *
 * Mesmas duas regras do Inbox (`predicadoDeVariasEtiquetas`): `cs` (contém todas,
 * na MESMA caixa) no modo E, `ov` (qualquer uma) no modo OU, e uma etiqueta só
 * sai pela forma singular. Aqui com a terceira caixa, a da conversa. Misturar
 * caixas no E continua decisão de produto pendente (#1274).
 */
export function predicadoDeEtiquetasDaLista(
  etiquetas: readonly string[],
  modo: ModoDeEtiqueta = "e",
): string {
  if (etiquetas.length === 0) return "";
  const caixas = ["tags", "tags_do_contato", "tags_da_conversa"] as const;
  if (etiquetas.length === 1) {
    const valor = arrayDeUmValorParaOr(etiquetas[0]!);
    return caixas.map((c) => `${c}.cs.${valor}`).join(",");
  }
  const operador = modo === "ou" ? "ov" : "cs";
  const valor = listaDeValoresParaOr(etiquetas);
  return caixas.map((c) => `${c}.${operador}.${valor}`).join(",");
}

/**
 * O termo na gramática do `or=`: os curingas do `ilike` escapados, e vírgula e
 * parênteses (a gramática do PostgREST) viram curinga. É a mesma regra do Inbox
 * (`termoSeguroParaOr`), que mora num arquivo de rota e por isso não se importa
 * daqui.
 */
function termoSeguroParaOr(bruto: string): string {
  return bruto
    .trim()
    .replace(/[%_]/g, (m) => `\\${m}`)
    .replace(/[,()]/g, "*");
}

/** Corte de "dias na etapa": o instante `N` dias antes de `agora`, em ISO UTC. */
function corteDeDias(agora: Date, dias: number): string {
  return new Date(agora.getTime() - dias * 86_400_000).toISOString();
}

/**
 * Aplica os filtros na consulta, na ordem em que cada um é barato de ler. O
 * resultado é a MESMA consulta com mais predicados: `organization_id` e funil
 * continuam sendo postos por quem chama, nunca daqui.
 */
export function aplicarFiltrosNaConsulta<C extends ConsultaFiltravel<C>>(
  consulta: C,
  f: FiltrosDaLista,
  contexto: ContextoDaConsulta,
): C {
  let q = consulta;

  if (f.owner === "unassigned") {
    // Sem responsável é sem dono NENHUM: lead de dono agente tem dono.
    q = q.is("owner_user_id", null).is("owner_agent_id", null);
  } else if (f.owner) {
    q = f.owner.startsWith(AGENT_OWNER_PREFIX)
      ? q.eq("owner_agent_id", f.owner.slice(AGENT_OWNER_PREFIX.length))
      : q.eq("owner_user_id", f.owner);
  }

  if (f.status) q = q.eq("status", f.status);

  if (f.canal) {
    q = q.in("source", origensDoCanal(f.canal));
  }

  // Motivo e categoria só existem em negócio PERDIDO (#1537): escolher um deles
  // é pedir perdas.
  if (f.motivo || f.categoria) q = q.eq("status", "lost");
  if (f.motivo) q = q.eq("lost_reason", f.motivo);
  if (f.categoria) {
    const motivos = contexto.motivosDaCategoria?.(f.categoria) ?? [];
    // Categoria sem motivo configurado não acha nada, que é a resposta honesta
    // (a mesma de `applyFilters` sem contexto).
    q = motivos.length > 0 ? q.in("lost_reason", motivos) : q.is("id", null);
  }

  if (f.tag && f.tag.length > 0) {
    q = q.or(predicadoDeEtiquetasDaLista(f.tag, f.modo));
  }

  if (f.q) {
    const termo = termoSeguroParaOr(f.q);
    if (termo) q = q.or(`title.ilike.*${termo}*,description.ilike.*${termo}*`);
  }

  // O LIMITE DE VALOR SÓ SE COMPARA COM A MOEDA EM QUE FOI ESCRITO (#1531). Sem
  // `moeda`, nenhum lead é comparável: a pergunta não existe, e o resultado é
  // vazio. Lead sem moeda declarada é da moeda do limite.
  if (f.valor_min !== undefined || f.valor_max !== undefined) {
    if (!f.moeda) {
      q = q.is("id", null);
    } else {
      q = q.or(`currency.eq.${f.moeda},currency.is.null`);
      // Valor vazio conta como ZERO, como em `applyFilters` (`value_cents ?? 0`):
      // negócio sem valor passa de qualquer máximo e só passa de um mínimo de 0.
      // O `gte` e o `lte` puros do SQL excluem o nulo, e a Lista divergiria do
      // quadro sem nenhum erro — foi o teste de paridade que achou isto.
      if (f.valor_min !== undefined && f.valor_min > 0) q = q.gte("value_cents", f.valor_min);
      if (f.valor_max !== undefined) {
        q = q.or(`value_cents.lte.${f.valor_max},value_cents.is.null`);
      }
    }
  }

  if (f.overdue && f.hoje) {
    q = q.eq("status", "open").or(`expected_close_date.lt.${f.hoje}`);
  }

  if (f.dias_na_etapa_min !== undefined) {
    const corte = corteDeDias(contexto.agora, f.dias_na_etapa_min);
    q = q.or(`stage_changed_at.lte.${corte},and(stage_changed_at.is.null,created_at.lte.${corte})`);
  }

  return q;
}

/**
 * A posição da etapa mora em `crm_stages`, então a ordem por etapa exige o EMBED
 * `etapa:crm_stages!crm_leads_stage_id_fkey(position)` no `select` (`SELECT_COM_ETAPA`).
 * Provado contra o PostgREST real (V4): o FK precisa de dica porque `crm_leads`
 * tem dois caminhos para `crm_stages` (`stage_id` e `lost_from_stage_id`), e o
 * alias `etapa` é o que o `order` aceita.
 */
export const SELECT_COM_ETAPA = "*, etapa:crm_stages!crm_leads_stage_id_fkey(position)";

const COLUNA_DO_BANCO: Record<ColunaOrdenavel, string> = {
  etapa: "etapa(position)",
  valor: "value_cents",
  ultima_atividade: "last_activity_at",
  dias_na_etapa: "stage_changed_at",
  criado_em: "created_at",
};

/**
 * Aplica a ORDEM, sempre com o desempate por `id`: sem ele, duas linhas iguais
 * saem na ordem que o plano escolher e a página 2 pode repetir um item da 1.
 *
 * `dias_na_etapa:desc` ("há mais tempo parado primeiro") é `stage_changed_at`
 * CRESCENTE: quanto mais antiga a entrada na etapa, mais dias. Nulo vai sempre
 * para o fim, nas duas direções, porque "sem data" não é nem o mais velho nem o
 * mais novo.
 */
export function aplicarOrdemNaConsulta<C extends ConsultaFiltravel<C>>(
  consulta: C,
  ordem: OrdemDaLista | null,
): C {
  if (!ordem) {
    return consulta.order("position_in_stage", { ascending: true }).order("id", { ascending: true });
  }
  const inverte = ordem.coluna === "dias_na_etapa";
  const crescente = ordem.direcao === "asc" ? !inverte : inverte;
  return consulta
    .order(COLUNA_DO_BANCO[ordem.coluna], { ascending: crescente, nullsFirst: false })
    .order("id", { ascending: true });
}

// ─── A URL da TELA e a consulta da API ─────────────────────────────────────
//
// A tela guarda o estado da Lista na URL da página (`?visao=lista&status=open…`),
// com os MESMOS nomes de parâmetro da rota. Os dois lados são diferentes em dois
// pontos de propósito:
//
// - `hoje` e `moeda` NÃO moram na URL da tela: `hoje` é o dia de quem olha NA
//   HORA da consulta (um link guardado ontem com `hoje=` de ontem marcaria o
//   atraso errado), e `moeda` é a da organização. A tela os acrescenta ao pedir.
// - `owner=any` é o "Todos" do filtro do quadro, que divide estes parâmetros com
//   a Lista (`filtersToParams`). Na Lista, "todos" é não filtrar.

/** Os parâmetros da URL que a Lista possui. Trocar de filtro reescreve só estes. */
export const CHAVES_DA_LISTA_NA_URL = [
  "owner",
  "status",
  "tag",
  "modo",
  "q",
  "canal",
  "valor_min",
  "valor_max",
  "moeda",
  "overdue",
  "hoje",
  "motivo",
  "categoria",
  "dias_na_etapa_min",
  "ordem",
] as const;

/** Estado da Lista → parâmetros da URL da tela. Vazio não vira parâmetro. */
export function filtrosParaParams(f: FiltrosDaLista, ordem: OrdemDaLista | null): URLSearchParams {
  const p = new URLSearchParams();
  if (f.owner) p.set("owner", f.owner);
  if (f.status) p.set("status", f.status);
  for (const tag of f.tag ?? []) p.append("tag", tag);
  // O modo só significa algo com DUAS etiquetas (a mesma regra do quadro).
  if (f.modo === "ou" && (f.tag?.length ?? 0) > 1) p.set("modo", "ou");
  if (f.q) p.set("q", f.q);
  if (f.canal) p.set("canal", f.canal);
  if (f.valor_min !== undefined) p.set("valor_min", String(f.valor_min));
  if (f.valor_max !== undefined) p.set("valor_max", String(f.valor_max));
  if (f.overdue) p.set("overdue", "1");
  if (f.motivo) p.set("motivo", f.motivo);
  if (f.categoria) p.set("categoria", f.categoria);
  if (f.dias_na_etapa_min !== undefined) p.set("dias_na_etapa_min", String(f.dias_na_etapa_min));
  if (ordem) p.set("ordem", `${ordem.coluna}:${ordem.direcao}`);
  return p;
}

/** O que a tela entende da URL: o estado, ou a recusa que o explica. */
export interface LeituraDaTela {
  filtros: FiltrosDaLista;
  ordem: OrdemDaLista | null;
  /** Preenchida quando a URL pede algo inválido; nesse caso o estado é o vazio. */
  recusa: { parametro: string; mensagem: string } | null;
}

/**
 * Lê a URL da página para a TELA. Diferente da rota (que responde 422), a tela
 * não pode quebrar por um link colado à mão: ela cai no estado SEM filtro e
 * entrega a recusa para ser MOSTRADA — nunca descartada em silêncio.
 */
export function lerListaDaUrl(sp: {
  get(chave: string): string | null;
  getAll(chave: string): string[];
}): LeituraDaTela {
  const semTodos = {
    get: (k: string) => (k === "owner" && sp.get("owner") === "any" ? null : sp.get(k)),
    getAll: (k: string) => sp.getAll(k),
  };
  const f = filtrosDaUrl({
    // `hoje` e `moeda` da URL são ignorados de propósito (ver acima): quem pede à
    // rota os põe na hora. A leitura estrita exige `hoje` com `overdue=1`, então
    // o shim entrega um dia qualquer VÁLIDO só para ela passar, e o campo é
    // tirado do resultado logo abaixo.
    get: (k) =>
      k === "moeda"
        ? null
        : k === "hoje"
          ? sp.get("overdue") === "1"
            ? "1970-01-01"
            : null
          : semTodos.get(k),
    getAll: semTodos.getAll,
  });
  if (!f.ok) {
    return { filtros: {}, ordem: null, recusa: { parametro: f.parametro, mensagem: f.mensagem } };
  }
  const o = ordemDaUrl(sp.get("ordem"));
  if (!o.ok) {
    return { filtros: {}, ordem: null, recusa: { parametro: o.parametro, mensagem: o.mensagem } };
  }
  const { hoje: _hoje, ...filtros } = f.valor;
  return { filtros, ordem: o.valor, recusa: null };
}

/**
 * Estado da tela → a querystring que a ROTA recebe (sem `page`/`per_page`, que
 * são da paginação). Acrescenta o que a URL da tela não guarda: `hoje` (o dia de
 * quem olha) quando há "atrasado", e a `moeda` da organização quando há limite de
 * valor. Sem moeda conhecida, o limite de valor não compara nada (#1531), e a
 * tela deve avisar em vez de mostrar lista vazia.
 */
export function consultaDaApi(
  f: FiltrosDaLista,
  ordem: OrdemDaLista | null,
  tela: { hoje: string; moeda: string | null },
): string {
  const p = filtrosParaParams(f, ordem);
  if (f.overdue) p.set("hoje", tela.hoje);
  const temValor = f.valor_min !== undefined || f.valor_max !== undefined;
  if (temValor && tela.moeda) p.set("moeda", tela.moeda);
  return p.toString();
}

/** Quantos filtros estão ativos (a ordem não conta): para o aviso e o "limpar". */
export function quantosFiltros(f: FiltrosDaLista): number {
  return [
    f.owner,
    f.status,
    f.tag?.length ? f.tag : undefined,
    f.q,
    f.canal,
    f.valor_min,
    f.valor_max,
    f.overdue,
    f.motivo,
    f.categoria,
    f.dias_na_etapa_min,
  ].filter((v) => v !== undefined).length;
}
