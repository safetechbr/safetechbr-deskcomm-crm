import { describe, expect, it, vi } from "vitest";

import { applyFilters, type LeadFilters } from "@/lib/kanban/filters";
import type { Lead } from "@/lib/types/leads";

import {
  COLUNAS_ORDENAVEIS,
  SELECT_COM_ETAPA,
  aplicarFiltrosNaConsulta,
  aplicarOrdemNaConsulta,
  consultaDaApi,
  filtrosDaUrl,
  filtrosParaParams,
  lerListaDaUrl,
  quantosFiltros,
  ordemDaUrl,
  predicadoDeEtiquetasDaLista,
  type ConsultaFiltravel,
  type FiltrosDaLista,
} from "./filtros-da-lista";

// ─── Um mini PostgREST, só do subconjunto que o módulo emite ───────────────
//
// O teste de PARIDADE precisa executar o que o módulo gera sem um Postgres. O
// interpretador abaixo lê os mesmos operadores e a mesma gramática do `or=`
// (aspas, escape por barra, `and(...)`), e roda sobre linhas em memória. Se o
// módulo passar a emitir um operador que ele não conhece, o teste QUEBRA em vez
// de aceitar em silêncio.

type Linha = Record<string, unknown>;
type Predicado = (l: Linha) => boolean;

function divideNoTopo(texto: string): string[] {
  const partes: string[] = [];
  let atual = "";
  let profundidade = 0;
  let aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]!;
    if (aspas) {
      atual += c;
      if (c === "\\") atual += texto[++i] ?? "";
      else if (c === '"') aspas = false;
      continue;
    }
    if (c === '"') {
      aspas = true;
      atual += c;
    } else if (c === "(") {
      profundidade++;
      atual += c;
    } else if (c === ")") {
      profundidade--;
      atual += c;
    } else if (c === "," && profundidade === 0) {
      partes.push(atual);
      atual = "";
    } else atual += c;
  }
  if (atual) partes.push(atual);
  return partes;
}

function desescapa(t: string): string {
  return t.replace(/\\(.)/g, "$1");
}

/** `"{\"a\",\"b\"}"` (as duas camadas do módulo) → `["a","b"]`. */
function arrayDoOperando(operando: string): string[] {
  expect(operando.startsWith('"') && operando.endsWith('"')).toBe(true);
  const literal = desescapa(operando.slice(1, -1));
  expect(literal.startsWith("{") && literal.endsWith("}")).toBe(true);
  const itens: string[] = [];
  const corpo = literal.slice(1, -1);
  const re = /"((?:[^"\\]|\\.)*)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(corpo))) itens.push(desescapa(m[1]!));
  return itens;
}

function termo(t: string): Predicado {
  if (t.startsWith("and(") && t.endsWith(")")) {
    const filhos = divideNoTopo(t.slice(4, -1)).map(termo);
    return (l) => filhos.every((p) => p(l));
  }
  const [coluna, operador, ...resto] = [
    t.slice(0, t.indexOf(".")),
    t.slice(t.indexOf(".") + 1, t.indexOf(".", t.indexOf(".") + 1)),
    t.slice(t.indexOf(".", t.indexOf(".") + 1) + 1),
  ] as [string, string, string];
  const valor = resto.join(".");
  switch (operador) {
    case "eq":
      return (l) => l[coluna] === valor;
    case "is":
      expect(valor).toBe("null");
      return (l) => l[coluna] == null;
    case "lt":
      return (l) => l[coluna] != null && String(l[coluna]) < valor;
    case "lte":
      return (l) =>
        l[coluna] != null &&
        (typeof l[coluna] === "number" ? (l[coluna] as number) <= Number(valor) : String(l[coluna]) <= valor);
    case "cs": {
      const quer = arrayDoOperando(valor);
      return (l) => quer.every((x) => ((l[coluna] as string[] | null) ?? []).includes(x));
    }
    case "ov": {
      const quer = arrayDoOperando(valor);
      return (l) => quer.some((x) => ((l[coluna] as string[] | null) ?? []).includes(x));
    }
    case "ilike": {
      const rx = new RegExp(
        "^" +
          valor
            .replace(/\\([%_])/g, "\u0000$1")
            .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
            .replace(/\*/g, ".*")
            .replace(/\u0000([%_])/g, "$1") +
          "$",
        "i",
      );
      return (l) => typeof l[coluna] === "string" && rx.test(l[coluna] as string);
    }
    default:
      throw new Error(`operador não suportado pelo mini PostgREST do teste: ${operador}`);
  }
}

class Consulta implements ConsultaFiltravel<Consulta> {
  predicados: Predicado[] = [];
  ordens: Array<{ coluna: string; ascending: boolean; nullsFirst?: boolean }> = [];
  chamadas: string[] = [];
  eq(c: string, v: string) {
    this.chamadas.push(`eq ${c} ${v}`);
    this.predicados.push((l) => l[c] === v);
    return this;
  }
  is(c: string, _v: null) {
    this.chamadas.push(`is ${c} null`);
    this.predicados.push((l) => l[c] == null);
    return this;
  }
  in(c: string, vs: readonly string[]) {
    this.chamadas.push(`in ${c} ${vs.join("|")}`);
    this.predicados.push((l) => vs.includes(l[c] as string));
    return this;
  }
  gte(c: string, v: number) {
    this.chamadas.push(`gte ${c} ${v}`);
    this.predicados.push((l) => typeof l[c] === "number" && (l[c] as number) >= v);
    return this;
  }
  lte(c: string, v: number) {
    this.chamadas.push(`lte ${c} ${v}`);
    this.predicados.push((l) => typeof l[c] === "number" && (l[c] as number) <= v);
    return this;
  }
  or(f: string) {
    this.chamadas.push(`or ${f}`);
    const ps = divideNoTopo(f).map(termo);
    this.predicados.push((l) => ps.some((p) => p(l)));
    return this;
  }
  order(coluna: string, o: { ascending: boolean; nullsFirst?: boolean }) {
    this.ordens.push({ coluna, ...o });
    return this;
  }
  executa(linhas: Linha[]): string[] {
    return linhas.filter((l) => this.predicados.every((p) => p(l))).map((l) => l.id as string);
  }
}

// ─── Os negócios de teste ──────────────────────────────────────────────────

const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";
const A1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const HOJE = "2026-12-02";
const AGORA = new Date("2026-12-02T12:00:00.000Z");

interface Semente {
  id: string;
  title: string;
  description?: string | null;
  status?: "open" | "won" | "lost";
  owner_user_id?: string | null;
  owner_agent_id?: string | null;
  source?: string;
  tags?: string[];
  contact_tags?: string[];
  conversation_tags?: string[];
  value_cents?: number | null;
  currency?: string | null;
  expected_close_date?: string | null;
  lost_reason?: string | null;
  stage_changed_at?: string | null;
  created_at?: string;
}

function lead(s: Semente): Lead {
  return {
    description: null,
    status: "open",
    owner_user_id: null,
    owner_agent_id: null,
    source: "manual",
    tags: [],
    value_cents: null,
    currency: null,
    expected_close_date: null,
    lost_reason: null,
    stage_changed_at: "2026-11-30T00:00:00.000Z",
    created_at: "2026-01-01T00:00:00.000Z",
    ...s,
  } as unknown as Lead;
}

/** A linha que o banco enxerga: as colunas, mais os dois campos calculados. */
function linhaDoBanco(l: Lead): Linha {
  return {
    ...(l as unknown as Linha),
    tags_do_contato: l.contact_tags ?? [],
    tags_da_conversa: l.conversation_tags ?? [],
  };
}

const LEADS: Lead[] = [
  lead({ id: "l01", title: "Pedido Ana", owner_user_id: U1, source: "whatsapp", tags: ["vip"], value_cents: 10_000, currency: "BRL" }),
  lead({ id: "l02", title: "Pedido Bia", owner_user_id: U2, source: "whatsapp_operador", contact_tags: ["vip", "orcamento"], value_cents: 50_000, currency: "BRL" }),
  lead({ id: "l03", title: "Pedido Caio", owner_agent_id: A1, source: "instagram", conversation_tags: ["vip"], value_cents: 90_000, currency: "EUR" }),
  lead({ id: "l04", title: "Sem dono", source: "facebook", tags: ["orcamento"], value_cents: null, currency: null }),
  lead({ id: "l05", title: "Atrasado", owner_user_id: U1, expected_close_date: "2026-11-01", value_cents: 20_000, currency: null }),
  lead({ id: "l06", title: "Fecha hoje", owner_user_id: U1, expected_close_date: HOJE }),
  lead({ id: "l07", title: "Ganho", status: "won", owner_user_id: U1, expected_close_date: "2026-01-01" }),
  lead({ id: "l08", title: "Perdido preço", status: "lost", lost_reason: "Preço alto", owner_user_id: U2 }),
  lead({ id: "l09", title: "Perdido sumiu", status: "lost", lost_reason: "Sumiu", owner_user_id: U2 }),
  lead({ id: "l10", title: "Etiquetas misturadas", tags: ["vip"], contact_tags: ["orcamento"] }),
  lead({ id: "l11", title: "Descrição acha", description: "cliente pediu desconto" }),
  lead({ id: "l12", title: "Vírgula, (parênteses) 100%", tags: ["a,b", 'q"x'] }),
  lead({ id: "l13", title: "Parado antigo", stage_changed_at: "2026-10-01T00:00:00.000Z" }),
  lead({ id: "l14", title: "Parado sem carimbo", stage_changed_at: null, created_at: "2026-09-01T00:00:00.000Z" }),
  lead({ id: "l15", title: "Recente", stage_changed_at: "2026-12-01T00:00:00.000Z" }),
];

const CATEGORIAS: Record<string, string[]> = { preco: ["Preço alto"], contato: ["Sumiu"] };
const contexto = {
  agora: AGORA,
  motivosDaCategoria: (c: string) => CATEGORIAS[c] ?? [],
};

function idsDoBanco(f: FiltrosDaLista): string[] {
  const c = aplicarFiltrosNaConsulta(new Consulta(), f, contexto);
  return c.executa(LEADS.map(linhaDoBanco));
}

function idsDaMemoria(f: LeadFilters): string[] {
  return applyFilters(LEADS, f, {
    categoriaDo: (motivo) => Object.entries(CATEGORIAS).find(([, ms]) => ms.includes(motivo))?.[0],
  }).map((l) => l.id);
}

const ordenados = (xs: string[]) => [...xs].sort();

describe("paridade: a consulta devolve o que applyFilters devolve", () => {
  const casos: Array<{ nome: string; banco: FiltrosDaLista; memoria: LeadFilters }> = [
    { nome: "dono: pessoa", banco: { owner: U1 }, memoria: { owner: U1 } },
    { nome: "dono: agente", banco: { owner: `agent:${A1}` }, memoria: { owner: `agent:${A1}` } },
    { nome: "dono: sem responsável (agente conta como dono)", banco: { owner: "unassigned" }, memoria: { owner: "unassigned" } },
    { nome: "status ganho", banco: { status: "won" }, memoria: { status: "won" } },
    { nome: "canal WA junta whatsapp e whatsapp_operador", banco: { canal: "WA" }, memoria: { channel: "WA" } },
    { nome: "canal IG", banco: { canal: "IG" }, memoria: { channel: "IG" } },
    { nome: "etiqueta única, nas três caixas", banco: { tag: ["vip"] }, memoria: { tag: ["vip"] } },
    { nome: "etiquetas E: na MESMA caixa", banco: { tag: ["vip", "orcamento"], modo: "e" }, memoria: { tag: ["vip", "orcamento"], tagMode: "e" } },
    { nome: "etiquetas OU: em qualquer caixa", banco: { tag: ["vip", "orcamento"], modo: "ou" }, memoria: { tag: ["vip", "orcamento"], tagMode: "ou" } },
    { nome: "etiqueta com vírgula e aspas", banco: { tag: ["a,b"] }, memoria: { tag: ["a,b"] } },
    { nome: "etiqueta com aspas", banco: { tag: ['q"x'] }, memoria: { tag: ['q"x'] } },
    { nome: "busca no título", banco: { q: "ana" }, memoria: { search: "ana" } },
    { nome: "busca na descrição", banco: { q: "desconto" }, memoria: { search: "desconto" } },
    { nome: "busca com % e parênteses não vira curinga nem quebra o or=", banco: { q: "100%" }, memoria: { search: "100%" } },
    { nome: "valor mínimo em BRL (lead sem moeda é BRL)", banco: { valor_min: 15_000, moeda: "BRL" }, memoria: { valueCentsMin: 15_000, valueCurrency: "BRL" } },
    { nome: "valor máximo em BRL", banco: { valor_max: 15_000, moeda: "BRL" }, memoria: { valueCentsMax: 15_000, valueCurrency: "BRL" } },
    { nome: "valor sem moeda não compara nada", banco: { valor_min: 1 }, memoria: { valueCentsMin: 1 } },
    { nome: "atrasado (hoje não é atraso)", banco: { overdue: true, hoje: HOJE }, memoria: { overdueOnly: true } },
    { nome: "motivo exato", banco: { motivo: "Preço alto" }, memoria: { lostReason: "Preço alto" } },
    { nome: "categoria de motivo", banco: { categoria: "preco" }, memoria: { lostCategory: "preco" } },
    { nome: "categoria sem motivo configurado acha nada", banco: { categoria: "inexistente" }, memoria: { lostCategory: "inexistente" } },
    { nome: "combinado: dono + aberto + etiqueta", banco: { owner: U1, status: "open", tag: ["vip"] }, memoria: { owner: U1, status: "open", tag: ["vip"] } },
    { nome: "vazio: sem filtro nenhum", banco: {}, memoria: {} },
  ];

  for (const c of casos) {
    it(c.nome, () => {
      // `hoje` do `applyFilters` vem do relógio local; fixamos o mesmo dia.
      if (c.banco.overdue) {
        // O teste de atraso precisa do MESMO dia dos dois lados.
        vi.useFakeTimers();
        vi.setSystemTime(new Date(`${HOJE}T12:00:00`));
      }
      try {
        expect(ordenados(idsDoBanco(c.banco))).toEqual(ordenados(idsDaMemoria(c.memoria)));
      } finally {
        if (c.banco.overdue) vi.useRealTimers();
      }
    });
  }

  it("as combinações acima não são todas vazias nem todas cheias (o teste distingue)", () => {
    const tamanhos = new Set(
      casos.map((c) => idsDoBanco(c.banco).length),
    );
    expect(tamanhos.size).toBeGreaterThan(3);
  });
});

describe("dias parado na etapa", () => {
  it("usa stage_changed_at e, sem carimbo, o created_at", () => {
    // Corte de 30 dias antes de 2026-12-02: 2026-11-02.
    expect(ordenados(idsDoBanco({ dias_na_etapa_min: 30 }))).toEqual(["l13", "l14"]);
  });

  it("zero dias é todo mundo com alguma data", () => {
    expect(idsDoBanco({ dias_na_etapa_min: 0 }).length).toBe(LEADS.length);
  });
});

describe("a leitura da URL nunca ignora em silêncio", () => {
  const sp = (s: string) => {
    const u = new URLSearchParams(s);
    return { get: (k: string) => u.get(k), getAll: (k: string) => u.getAll(k) };
  };

  it("lê os parâmetros do quadro com os mesmos nomes", () => {
    const r = filtrosDaUrl(sp(`owner=${U1}&status=open&tag=vip&tag=orcamento&modo=ou&q=ana&canal=WA`));
    expect(r).toEqual({
      ok: true,
      valor: { owner: U1, status: "open", tag: ["vip", "orcamento"], modo: "ou", q: "ana", canal: "WA" },
    });
  });

  it("status=all é o mesmo que ausente", () => {
    expect(filtrosDaUrl(sp("status=all"))).toEqual({ ok: true, valor: {} });
  });

  const recusas: Array<[string, string, string]> = [
    ["status=xxx", "status", "status inválido"],
    ["modo=xou", "modo", "modo fora de e/ou"],
    ["owner=joao", "owner", "dono que não é uuid nem unassigned"],
    ["owner=agent:nao-uuid", "owner", "agente sem uuid"],
    ["canal=ZZ", "canal", "canal que não existe"],
    ["valor_min=abc", "valor_min", "valor não numérico"],
    ["valor_min=-5", "valor_min", "valor negativo"],
    ["valor_max=1.5", "valor_max", "valor fracionado"],
    ["dias_na_etapa_min=x", "dias_na_etapa_min", "dias inválido"],
    ["moeda=brl", "moeda", "moeda em minúsculas"],
    ["overdue=sim", "overdue", "overdue fora de 1"],
    ["overdue=1", "hoje", "atrasado sem o dia de quem olha"],
    ["overdue=1&hoje=02/12/2026", "hoje", "hoje fora de AAAA-MM-DD"],
    ["valor_min=10&valor_max=5&moeda=BRL", "valor_min", "mínimo maior que máximo"],
  ];
  for (const [url, parametro, nome] of recusas) {
    it(`recusa nomeando o parâmetro: ${nome}`, () => {
      const r = filtrosDaUrl(sp(url));
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.parametro).toBe(parametro);
    });
  }

  it("recusa mais etiquetas que o teto", () => {
    const muitas = Array.from({ length: 21 }, (_, i) => `tag=t${i}`).join("&");
    const r = filtrosDaUrl(sp(muitas));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.parametro).toBe("tag");
  });

  it("recusa busca acima do teto", () => {
    const r = filtrosDaUrl(sp(`q=${"a".repeat(201)}`));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.parametro).toBe("q");
  });
});

describe("ordem", () => {
  it("ausente é a ordem do quadro, com desempate por id", () => {
    const c = aplicarOrdemNaConsulta(new Consulta(), null);
    expect(c.ordens).toEqual([
      { coluna: "position_in_stage", ascending: true },
      { coluna: "id", ascending: true },
    ]);
  });

  it("toda coluna aceita termina no desempate por id", () => {
    for (const coluna of COLUNAS_ORDENAVEIS) {
      const c = aplicarOrdemNaConsulta(new Consulta(), { coluna, direcao: "desc" });
      expect(c.ordens.at(-1)).toEqual({ coluna: "id", ascending: true });
      expect(c.ordens).toHaveLength(2);
    }
  });

  it("etapa ordena pela posição da etapa embutida", () => {
    const c = aplicarOrdemNaConsulta(new Consulta(), { coluna: "etapa", direcao: "asc" });
    expect(c.ordens[0]).toEqual({ coluna: "etapa(position)", ascending: true, nullsFirst: false });
    expect(SELECT_COM_ETAPA).toContain("crm_stages!crm_leads_stage_id_fkey(position)");
  });

  it("valor desc é decrescente; nulo vai para o fim", () => {
    const c = aplicarOrdemNaConsulta(new Consulta(), { coluna: "valor", direcao: "desc" });
    expect(c.ordens[0]).toEqual({ coluna: "value_cents", ascending: false, nullsFirst: false });
  });

  it("dias na etapa: mais dias primeiro é stage_changed_at CRESCENTE", () => {
    const maisDias = aplicarOrdemNaConsulta(new Consulta(), { coluna: "dias_na_etapa", direcao: "desc" });
    expect(maisDias.ordens[0]).toEqual({ coluna: "stage_changed_at", ascending: true, nullsFirst: false });
    const menosDias = aplicarOrdemNaConsulta(new Consulta(), { coluna: "dias_na_etapa", direcao: "asc" });
    expect(menosDias.ordens[0]).toEqual({ coluna: "stage_changed_at", ascending: false, nullsFirst: false });
  });

  it("lê a ordem da URL e recusa o que está fora da lista fechada", () => {
    expect(ordemDaUrl(null)).toEqual({ ok: true, valor: null });
    expect(ordemDaUrl("valor:desc")).toEqual({ ok: true, valor: { coluna: "valor", direcao: "desc" } });
    expect(ordemDaUrl("valor")).toEqual({ ok: true, valor: { coluna: "valor", direcao: "asc" } });
    for (const ruim of ["stage_id:asc", "id:asc", "valor:cima", "valor:asc:x", "title"]) {
      const r = ordemDaUrl(ruim);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.parametro).toBe("ordem");
    }
  });
});

describe("predicado de etiquetas", () => {
  it("uma etiqueta: as três caixas com cs, na forma singular", () => {
    expect(predicadoDeEtiquetasDaLista(["vip"])).toBe(
      'tags.cs."{\\"vip\\"}",tags_do_contato.cs."{\\"vip\\"}",tags_da_conversa.cs."{\\"vip\\"}"',
    );
  });

  it("várias: E é cs e OU é ov, e a lista é um literal só", () => {
    expect(predicadoDeEtiquetasDaLista(["a", "b"], "e")).toContain("tags.cs.");
    expect(predicadoDeEtiquetasDaLista(["a", "b"], "ou")).toContain("tags_da_conversa.ov.");
    expect(predicadoDeEtiquetasDaLista(["a", "b"], "ou").split("ov.").length).toBe(4);
  });

  it("lista vazia não gera predicado", () => {
    expect(predicadoDeEtiquetasDaLista([])).toBe("");
  });
});

describe("sem filtro nenhum a consulta não ganha predicado", () => {
  it("nenhuma chamada", () => {
    const c = aplicarFiltrosNaConsulta(new Consulta(), {}, contexto);
    expect(c.chamadas).toEqual([]);
  });
});

describe("a URL da tela e a consulta da API", () => {
  const sp = (s: string) => {
    const u = new URLSearchParams(s);
    return { get: (k: string) => u.get(k), getAll: (k: string) => u.getAll(k) };
  };

  it("estado → URL → estado devolve o mesmo estado", () => {
    const f: FiltrosDaLista = {
      owner: U1,
      status: "open",
      tag: ["vip", "a,b"],
      modo: "ou",
      q: "ana maria",
      canal: "WA",
      valor_min: 100,
      valor_max: 9000,
      overdue: true,
      dias_na_etapa_min: 30,
    };
    const ordem = { coluna: "valor", direcao: "desc" } as const;
    const lido = lerListaDaUrl(sp(filtrosParaParams(f, ordem).toString()));
    expect(lido.recusa).toBeNull();
    expect(lido.filtros).toEqual(f);
    expect(lido.ordem).toEqual(ordem);
  });

  it("estado vazio é URL vazia (o link antigo não muda de significado)", () => {
    expect(filtrosParaParams({}, null).toString()).toBe("");
  });

  it("`modo` só vai para a URL com duas etiquetas", () => {
    expect(filtrosParaParams({ tag: ["a"], modo: "ou" }, null).toString()).toBe("tag=a");
    expect(filtrosParaParams({ tag: ["a", "b"], modo: "ou" }, null).get("modo")).toBe("ou");
  });

  it("owner=any (o Todos do quadro) é não filtrar", () => {
    expect(lerListaDaUrl(sp("owner=any&status=all"))).toEqual({ filtros: {}, ordem: null, recusa: null });
  });

  it("`hoje` e `moeda` que vierem na URL da tela são ignorados: quem pede à rota os põe", () => {
    const lido = lerListaDaUrl(sp("overdue=1&hoje=2020-01-01&moeda=USD"));
    expect(lido.recusa).toBeNull();
    expect(lido.filtros).toEqual({ overdue: true });
  });

  it("URL inválida cai no estado vazio E entrega a recusa para ser mostrada", () => {
    const lido = lerListaDaUrl(sp("status=open&canal=ZZ"));
    expect(lido.filtros).toEqual({});
    expect(lido.recusa?.parametro).toBe("canal");
    const ordem = lerListaDaUrl(sp("ordem=titulo:asc"));
    expect(ordem.recusa?.parametro).toBe("ordem");
  });

  it("a consulta da API acrescenta hoje (atrasado) e moeda (valor), e só então", () => {
    const tela = { hoje: "2026-12-02", moeda: "BRL" };
    expect(consultaDaApi({ status: "open" }, null, tela)).toBe("status=open");
    expect(consultaDaApi({ overdue: true }, null, tela)).toBe("overdue=1&hoje=2026-12-02");
    expect(consultaDaApi({ valor_max: 100 }, null, tela)).toBe("valor_max=100&moeda=BRL");
    expect(consultaDaApi({ valor_max: 100 }, null, { hoje: "2026-12-02", moeda: null })).toBe("valor_max=100");
  });

  it("a consulta da API é aceita pela própria rota (ida e volta)", () => {
    const q = consultaDaApi(
      { overdue: true, valor_min: 5, moeda: undefined, tag: ["vip"] },
      { coluna: "criado_em", direcao: "asc" },
      { hoje: "2026-12-02", moeda: "BRL" },
    );
    const r = filtrosDaUrl(sp(q));
    expect(r.ok).toBe(true);
  });

  it("conta os filtros ativos, e a ordem não conta", () => {
    expect(quantosFiltros({})).toBe(0);
    expect(quantosFiltros({ status: "open", tag: ["a", "b"], overdue: true })).toBe(3);
    expect(quantosFiltros({ tag: [] })).toBe(0);
  });
});
