import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

import { audit } from "@/lib/audit";
import { fail } from "@/lib/api/wrappers";
import { loadAuthUser } from "@/lib/auth/server";
import { requireRole } from "@/lib/auth/require-role";
import { createAdminClient } from "@/lib/supabase/admin";

import { PATCH } from "./route";
import { POST as CRIAR } from "../route";
import { POST as JUNTAR } from "./juntar/route";

vi.mock("@/lib/auth/server", () => ({ loadAuthUser: vi.fn() }));
vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));

const ORG = "11111111-1111-4111-8111-111111111111";
const OUTRA = "99999999-9999-4999-8999-999999999999";
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const ALHEIA = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const CONTATO = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

/**
 * ─── SABOTAGEM ───────────────────────────────────────────────────────────
 * - Tirar `.eq("organization_id", orgId)` do update/leitura: "origem de outra org"
 *   passa a devolver 200 / juntar com destino alheio.
 * - Tirar `requireSupportWrite`: o caso de suporte readonly acusa.
 * - Trocar "manager" por "agent": o caso do papel acusa.
 * - Não apontar `junta_em = id` das já juntadas: o caso "sem corrente" acusa.
 */
type Linha = Record<string, unknown>;
let origens: Linha[];
let contatos: Linha[];

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const req = (corpo: unknown, method = "PATCH") =>
  new NextRequest("http://localhost/api/v1/contact-origins/x", {
    method,
    body: JSON.stringify(corpo),
  });

function fake(tabela: string) {
  let alteracao: Linha | null = null;
  const filtros: Record<string, unknown> = {};
  const excluidos: Array<[string, unknown]> = [];
  let novo: Linha | null = null;
  const tudo = () => (tabela === "contacts" ? contatos : origens);
  const casa = (l: Linha) => Object.entries(filtros).every(([k, v]) => l[k] === v);
  const q = {
    select: () => q,
    update: (p: Linha) => {
      alteracao = p;
      return q;
    },
    eq: (k: string, v: unknown) => {
      filtros[k] = v;
      return q;
    },
    maybeSingle: async () => {
      const l = novo ?? tudo().find(casa);
      if (alteracao && l) Object.assign(l, alteracao);
      return { data: l ? { ...l } : null, error: null };
    },
    // update sem maybeSingle: aplica em todas as linhas que casam
    neq: (k: string, v: unknown) => {
      excluidos.push([k, v]);
      return q;
    },
    // update/select sem maybeSingle: aplica / devolve as linhas que casam
    then: (resolve: (v: { data: Linha[] | null; error: null }) => void) => {
      const lista = tudo().filter((l) => casa(l) && excluidos.every(([k, v]) => l[k] !== v));
      if (alteracao) lista.forEach((l) => Object.assign(l, alteracao));
      resolve({ data: alteracao ? null : lista.map((l) => ({ ...l })), error: null });
    },
    insert: (p: Linha) => {
      novo = { id: "ffffffff-ffff-4fff-8fff-ffffffffffff", ativa: true, ...p };
      tudo().push(novo);
      return q;
    },
  };
  return q;
}

beforeEach(() => {
  vi.clearAllMocks();
  origens = [
    {
      id: A,
      organization_id: ORG,
      nome: "Anúncio 1",
      cor: null,
      ativa: true,
      nova: true,
      junta_em: null,
    },
    {
      id: B,
      organization_id: ORG,
      nome: "Corolla",
      cor: null,
      ativa: true,
      nova: false,
      junta_em: null,
    },
    {
      id: C,
      organization_id: ORG,
      nome: "Antiga",
      cor: null,
      ativa: false,
      nova: false,
      junta_em: A,
    },
    {
      id: ALHEIA,
      organization_id: OUTRA,
      nome: "Alheia",
      cor: null,
      ativa: true,
      nova: false,
      junta_em: null,
    },
  ];
  contatos = [{ id: CONTATO, organization_id: ORG, origem_id: A }];
  vi.mocked(loadAuthUser).mockResolvedValue(null);
  vi.mocked(requireRole).mockResolvedValue({
    ok: true,
    user: { id: ORG, idioma: "pt-BR" },
    org: { orgId: ORG, role: "manager" },
  } as Awaited<ReturnType<typeof requireRole>>);
  vi.mocked(createAdminClient).mockReturnValue({
    from: (t: string) => fake(t),
  } as unknown as ReturnType<typeof createAdminClient>);
  vi.mocked(audit).mockResolvedValue(undefined);
});

describe("PATCH /contact-origins/:id", () => {
  it("renomear grava o nome, tira o selo 'nova' e audita", async () => {
    const r = await PATCH(req({ nome: "  Feirão  ", cor: "#aa3300" }), ctx(A));
    expect(r.status).toBe(200);
    expect(origens[0]).toMatchObject({ nome: "Feirão", cor: "#aa3300", nova: false });
    expect(vi.mocked(audit).mock.calls[0]![0]).toMatchObject({ action: "contact_origins.updated" });
  });

  it("desativar não mexe no nome nem no selo", async () => {
    await PATCH(req({ ativa: false }), ctx(A));
    expect(origens[0]).toMatchObject({ ativa: false, nome: "Anúncio 1", nova: true });
  });

  it("origem de outra organização → 404, nada alterado", async () => {
    const r = await PATCH(req({ nome: "x" }), ctx(ALHEIA));
    expect(r.status).toBe(404);
    expect(origens[3]!.nome).toBe("Alheia");
    expect(audit).not.toHaveBeenCalled();
  });

  it("corpo inválido → 422 (cor feia, nome vazio, campo estranho, corpo vazio)", async () => {
    for (const corpo of [{ cor: "vermelho" }, { nome: "  " }, { x: 1 }, {}]) {
      expect((await PATCH(req(corpo), ctx(A))).status).toBe(422);
    }
  });

  it("atendente leva 403 sem tocar o banco", async () => {
    vi.mocked(requireRole).mockResolvedValue({ ok: false, response: fail("forbidden", "x", 403) });
    expect((await PATCH(req({ nome: "x" }), ctx(A))).status).toBe(403);
    expect(requireRole).toHaveBeenCalledWith("manager", expect.anything());
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it("suporte readonly nega antes do service role", async () => {
    vi.mocked(loadAuthUser).mockResolvedValue({
      id: ORG,
      is_platform_admin: true,
      support: { organization_id: ORG, status: "active", access_mode: "support_readonly" },
    } as Awaited<ReturnType<typeof loadAuthUser>>);
    expect((await PATCH(req({ nome: "x" }), ctx(A))).status).toBe(403);
    expect(createAdminClient).not.toHaveBeenCalled();
  });
});

describe("POST /contact-origins/:id/juntar", () => {
  it("move os clientes, redireciona as já juntadas e inativa a origem", async () => {
    const r = await JUNTAR(req({ destino_id: B }, "POST"), ctx(A));
    expect(r.status).toBe(200);
    expect(contatos[0]!.origem_id).toBe(B);
    expect(origens[0]).toMatchObject({ junta_em: B, ativa: false });
    expect(origens[2]!.junta_em).toBe(B);
    expect(vi.mocked(audit).mock.calls[0]![0]).toMatchObject({ action: "contact_origins.merged" });
  });

  it("recusa juntar em si mesma, em destino de outra org, juntado ou inativo", async () => {
    for (const destino_id of [A, ALHEIA, C]) {
      expect((await JUNTAR(req({ destino_id }, "POST"), ctx(A))).status).toBe(422);
    }
    expect(contatos[0]!.origem_id).toBe(A);
    expect(audit).not.toHaveBeenCalled();
  });

  it("origem juntada de outra organização → 404", async () => {
    expect((await JUNTAR(req({ destino_id: B }, "POST"), ctx(ALHEIA))).status).toBe(404);
    expect(contatos[0]!.origem_id).toBe(A);
  });
});

describe("frases e criação por frase", () => {
  it("PATCH grava as frases (sem repetir) e a mensagem pronta", async () => {
    const r = await PATCH(
      req({ frases: ["#C20", "#c20", "corolla 2020"], mensagem_pronta: "Oi #C20" }),
      ctx(B),
    );
    expect(r.status).toBe(200);
    expect(origens[1]).toMatchObject({
      frases: ["#C20", "corolla 2020"],
      mensagem_pronta: "Oi #C20",
    });
  });

  it("frase que já identifica outra origem → 422, nada gravado", async () => {
    origens[0]!.frases = ["#C20"];
    const r = await PATCH(req({ frases: ["#c20"] }), ctx(B));
    expect(r.status).toBe(422);
    expect(origens[1]!.frases).toBeUndefined();
  });

  it("frase curta demais → 422", async () => {
    expect((await PATCH(req({ frases: ["oi"] }), ctx(B))).status).toBe(422);
  });

  it("POST cria origem tipo frase na organização do usuário e audita", async () => {
    const r = await CRIAR(
      req({ nome: "Corolla 2020", frases: ["#C20"], mensagem_pronta: "Oi #C20" }, "POST"),
    );
    expect(r.status).toBe(201);
    const criada = origens.at(-1)!;
    expect(criada).toMatchObject({
      organization_id: ORG,
      tipo: "frase",
      nova: false,
      frases: ["#C20"],
    });
    expect(vi.mocked(audit).mock.calls[0]![0]).toMatchObject({ action: "contact_origins.created" });
  });

  it("POST sem frase, com frase repetida ou campo estranho → 422", async () => {
    origens[0]!.frases = ["#C20"];
    for (const corpo of [
      { nome: "x", frases: [] },
      { nome: "x", frases: ["#c20"] },
      { nome: "x", frases: ["#C21"], organization_id: OUTRA },
    ]) {
      expect((await CRIAR(req(corpo, "POST"))).status).toBe(422);
    }
    expect(origens).toHaveLength(4);
  });

  it("POST exige gerente", async () => {
    vi.mocked(requireRole).mockResolvedValue({ ok: false, response: fail("forbidden", "x", 403) });
    expect((await CRIAR(req({ nome: "x", frases: ["#C21"] }, "POST"))).status).toBe(403);
    expect(createAdminClient).not.toHaveBeenCalled();
  });
});
