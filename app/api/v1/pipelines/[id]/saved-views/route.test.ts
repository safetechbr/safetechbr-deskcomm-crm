/**
 * As rotas das visões salvas (V7): GET/POST da coleção e PATCH/DELETE da visão.
 *
 * O dublê de banco é uma fila de respostas por (tabela, operação) que também
 * REGISTRA cada filtro aplicado: o que importa medir é que dono, funil e
 * organização entram em TODA consulta (a segunda trava, além da RLS), e que o
 * dono sai da sessão — nunca do corpo.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

import { fail } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createClient } from "@/lib/supabase/server";

vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn(async () => null) }));
vi.mock("@/lib/api/idempotency", async (importar) => ({
  ...(await importar<Record<string, unknown>>()),
  comIdempotencia: vi.fn(),
}));

import { comIdempotencia } from "@/lib/api/idempotency";

import { DELETE, PATCH } from "./[viewId]/route";
import { GET, POST } from "./route";

const ORG = "11111111-1111-4111-8111-111111111111";
const USER = "22222222-2222-4222-8222-222222222222";
const PIPE = "33333333-3333-4333-8333-333333333333";
const VIEW = "44444444-4444-4444-8444-444444444444";

const DEF = { filtros: { status: "open" }, ordem: null };
const LINHA = {
  id: VIEW,
  name: "Só abertos",
  definition: DEF,
  created_at: "2026-12-03T10:00:00Z",
  updated_at: "2026-12-03T10:00:00Z",
};

type Resp = {
  data?: unknown;
  error?: { code?: string; message?: string } | null;
  count?: number | null;
};
interface Chamada {
  tabela: string;
  op: string;
  filtros: Array<[string, unknown]>;
  valores?: unknown;
}

/** Fila de respostas por `tabela.op`; sem item na fila, devolve a última programada. */
function fakeDb(respostas: Record<string, Resp[]>) {
  const chamadas: Chamada[] = [];
  const db = {
    from(tabela: string) {
      const c: Chamada = { tabela, op: "select", filtros: [] };
      chamadas.push(c);
      const q: Record<string, unknown> = {};
      const volta = () => q;
      for (const m of ["eq", "order", "gt"]) {
        q[m] = (...a: unknown[]) => {
          c.filtros.push([m, a]);
          return q;
        };
      }
      q.select = (...a: unknown[]) => {
        if (c.op === "select") c.valores = a;
        return q;
      };
      q.insert = (v: unknown) => {
        c.op = "insert";
        c.valores = v;
        return q;
      };
      q.update = (v: unknown) => {
        c.op = "update";
        c.valores = v;
        return q;
      };
      q.delete = () => {
        c.op = "delete";
        return q;
      };
      void volta;
      const termina = () => {
        const fila = respostas[`${tabela}.${c.op}`] ?? [];
        const r = fila.length > 1 ? fila.shift()! : (fila[0] ?? { data: null, error: null });
        return Promise.resolve({ data: null, error: null, count: null, ...r });
      };
      q.single = termina;
      q.maybeSingle = termina;
      q.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
        termina().then(res, rej);
      return q;
    },
  };
  return { db, chamadas };
}

function autorizado() {
  vi.mocked(requireRole).mockResolvedValue({
    ok: true,
    user: { id: USER, idioma: "pt-BR" },
    org: { orgId: ORG },
  } as never);
}

const ctxColecao = (id = PIPE) => ({ params: Promise.resolve({ id }) });
const ctxVisao = (id = PIPE, viewId = VIEW) => ({ params: Promise.resolve({ id, viewId }) });
const req = (metodo: string, corpo?: unknown, cabecalhos: Record<string, string> = {}) =>
  new NextRequest(`http://localhost/api/v1/pipelines/${PIPE}/saved-views`, {
    method: metodo,
    headers: { "content-type": "application/json", ...cabecalhos },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
const lerErro = async (res: Response) =>
  ((await res.json()) as { error: { code: string; details?: { parametro?: string } } }).error;

const FUNIL_OK = { "crm_pipelines.select": [{ data: { id: PIPE } }] };

beforeEach(() => {
  vi.clearAllMocks();
  autorizado();
  vi.mocked(requireSupportWrite).mockResolvedValue(null);
  vi.mocked(comIdempotencia).mockImplementation(async (e) => {
    const r = await e.executar();
    return { tipo: "executou", resposta: r.resposta, status: r.status };
  });
});

describe("GET /pipelines/[id]/saved-views", () => {
  it("exige viewer: ler as próprias visões não pede papel acima de ler a lista", async () => {
    const { db } = fakeDb({ ...FUNIL_OK, "crm_saved_views.select": [{ data: [] }] });
    vi.mocked(createClient).mockResolvedValue(db as never);
    await GET(req("GET"), ctxColecao());
    expect(vi.mocked(requireRole).mock.calls[0]?.[0]).toBe("viewer");
  });

  it("sem sessão → repassa o portão, sem tocar o banco", async () => {
    vi.mocked(requireRole).mockResolvedValue({
      ok: false,
      response: fail("unauthenticated", "x", 401, {}),
    });
    const { db, chamadas } = fakeDb({});
    vi.mocked(createClient).mockResolvedValue(db as never);
    const res = await GET(req("GET"), ctxColecao());
    expect(res.status).toBe(401);
    expect(chamadas).toEqual([]);
  });

  it("⭐ filtra por organização, funil E dono (a sessão, não o corpo)", async () => {
    const { db, chamadas } = fakeDb({ ...FUNIL_OK, "crm_saved_views.select": [{ data: [LINHA] }] });
    vi.mocked(createClient).mockResolvedValue(db as never);
    const res = await GET(req("GET"), ctxColecao());
    expect(res.status).toBe(200);
    const lista = chamadas.find((c) => c.tabela === "crm_saved_views")!;
    expect(lista.filtros).toEqual(
      expect.arrayContaining([
        ["eq", ["organization_id", ORG]],
        ["eq", ["pipeline_id", PIPE]],
        ["eq", ["owner_user_id", USER]],
      ]),
    );
  });

  it("devolve a definição LIDA, com o que foi descartado dito", async () => {
    const antiga = {
      ...LINHA,
      definition: { filtros: { status: "open", cor: "azul" }, ordem: null },
    };
    const { db } = fakeDb({ ...FUNIL_OK, "crm_saved_views.select": [{ data: [antiga] }] });
    vi.mocked(createClient).mockResolvedValue(db as never);
    const corpo = (await (await GET(req("GET"), ctxColecao())).json()) as {
      data: Array<{ definition: unknown; descartados: string[] }>;
    };
    expect(corpo.data[0]?.definition).toEqual({ filtros: { status: "open" }, ordem: null });
    expect(corpo.data[0]?.descartados).toEqual(["cor"]);
  });

  it("funil de outra organização (ou inexistente) → 404, não lista vazia", async () => {
    const { db } = fakeDb({ "crm_pipelines.select": [{ data: null }] });
    vi.mocked(createClient).mockResolvedValue(db as never);
    expect((await GET(req("GET"), ctxColecao())).status).toBe(404);
  });

  it("id que não é UUID → 404 sem ir ao banco", async () => {
    const { db, chamadas } = fakeDb({});
    vi.mocked(createClient).mockResolvedValue(db as never);
    expect((await GET(req("GET"), ctxColecao("abc"))).status).toBe(404);
    expect(chamadas).toEqual([]);
  });
});

describe("POST /pipelines/[id]/saved-views", () => {
  const corpoValido = { name: "  Só abertos  ", definition: DEF };

  it("⭐ declara requireSupportWrite ANTES de qualquer efeito, e o recusa sem tocar o banco", async () => {
    vi.mocked(requireSupportWrite).mockResolvedValue(fail("support_readonly", "x", 403, {}));
    const { db, chamadas } = fakeDb({});
    vi.mocked(createClient).mockResolvedValue(db as never);
    const res = await POST(req("POST", corpoValido), ctxColecao());
    expect(res.status).toBe(403);
    expect(chamadas).toEqual([]);
    expect(vi.mocked(audit)).not.toHaveBeenCalled();
  });

  it("⭐ cria com o dono da SESSÃO, nome aparado, e audita sem a definição", async () => {
    const { db, chamadas } = fakeDb({
      ...FUNIL_OK,
      "crm_saved_views.select": [{ count: 3 }],
      "crm_saved_views.insert": [{ data: LINHA }],
    });
    vi.mocked(createClient).mockResolvedValue(db as never);
    const res = await POST(req("POST", { ...corpoValido, owner_user_id: "outro" }), ctxColecao());
    // `owner_user_id` no corpo é campo desconhecido: 422, nunca aceito como dono.
    expect(res.status).toBe(422);
    expect(chamadas.some((c) => c.op === "insert")).toBe(false);

    const ok = await POST(req("POST", corpoValido), ctxColecao());
    expect(ok.status).toBe(201);
    const insercao = chamadas.find((c) => c.op === "insert")!;
    expect(insercao.valores).toEqual({
      organization_id: ORG,
      pipeline_id: PIPE,
      owner_user_id: USER,
      name: "Só abertos",
      definition: DEF,
    });
    const auditado = vi.mocked(audit).mock.calls[0]![0];
    expect(auditado.action).toBe("saved_view.created");
    expect(auditado.metadata).toEqual({ pipeline_id: PIPE, name: "Só abertos" });
  });

  it("⭐ o 21º registro → 409 saved_view_limit, sem inserir", async () => {
    const { db, chamadas } = fakeDb({ ...FUNIL_OK, "crm_saved_views.select": [{ count: 20 }] });
    vi.mocked(createClient).mockResolvedValue(db as never);
    const res = await POST(req("POST", corpoValido), ctxColecao());
    expect(res.status).toBe(409);
    expect((await lerErro(res)).code).toBe("saved_view_limit");
    expect(chamadas.some((c) => c.op === "insert")).toBe(false);
    expect(vi.mocked(audit)).not.toHaveBeenCalled();
  });

  it("a 20ª ainda passa (o limite é do 21º)", async () => {
    const { db } = fakeDb({
      ...FUNIL_OK,
      "crm_saved_views.select": [{ count: 19 }],
      "crm_saved_views.insert": [{ data: LINHA }],
    });
    vi.mocked(createClient).mockResolvedValue(db as never);
    expect((await POST(req("POST", corpoValido), ctxColecao())).status).toBe(201);
  });

  it("⭐ nome repetido (23505 do índice único) → 409 saved_view_name_taken", async () => {
    const { db } = fakeDb({
      ...FUNIL_OK,
      "crm_saved_views.select": [{ count: 1 }],
      "crm_saved_views.insert": [{ error: { code: "23505", message: "dup" } }],
    });
    vi.mocked(createClient).mockResolvedValue(db as never);
    const res = await POST(req("POST", corpoValido), ctxColecao());
    expect(res.status).toBe(409);
    expect((await lerErro(res)).code).toBe("saved_view_name_taken");
  });

  it.each([
    ["nome vazio", { name: "   ", definition: DEF }, "name"],
    ["nome longo demais", { name: "x".repeat(81), definition: DEF }, "name"],
    [
      "filtro inválido",
      { name: "A", definition: { filtros: { status: "tudo" }, ordem: null } },
      "definition.filtros.status",
    ],
    [
      "`hoje` salvo",
      { name: "A", definition: { filtros: { hoje: "2026-12-03" }, ordem: null } },
      "definition.filtros",
    ],
  ])("422 que nomeia o parâmetro: %s", async (_n, corpo, parametro) => {
    const { db, chamadas } = fakeDb({});
    vi.mocked(createClient).mockResolvedValue(db as never);
    const res = await POST(req("POST", corpo), ctxColecao());
    expect(res.status).toBe(422);
    expect((await lerErro(res)).details?.parametro).toBe(parametro);
    expect(chamadas).toEqual([]);
  });

  it("corpo que não é JSON → 400", async () => {
    const { db } = fakeDb({});
    vi.mocked(createClient).mockResolvedValue(db as never);
    const r = new NextRequest(`http://localhost/x`, {
      method: "POST",
      body: "{nao",
      headers: { "content-type": "application/json" },
    });
    expect((await POST(r, ctxColecao())).status).toBe(400);
  });

  it("funil que não é da organização → 404, sem inserir", async () => {
    const { db, chamadas } = fakeDb({ "crm_pipelines.select": [{ data: null }] });
    vi.mocked(createClient).mockResolvedValue(db as never);
    expect((await POST(req("POST", corpoValido), ctxColecao())).status).toBe(404);
    expect(chamadas.some((c) => c.op === "insert")).toBe(false);
  });

  describe("Idempotency-Key", () => {
    it("sem a chave, não passa pela reserva", async () => {
      const { db } = fakeDb({
        ...FUNIL_OK,
        "crm_saved_views.select": [{ count: 0 }],
        "crm_saved_views.insert": [{ data: LINHA }],
      });
      vi.mocked(createClient).mockResolvedValue(db as never);
      await POST(req("POST", corpoValido), ctxColecao());
      expect(vi.mocked(comIdempotencia)).not.toHaveBeenCalled();
    });

    it("chave que não é UUID → 400", async () => {
      const { db } = fakeDb({});
      vi.mocked(createClient).mockResolvedValue(db as never);
      const res = await POST(req("POST", corpoValido, { "Idempotency-Key": "abc" }), ctxColecao());
      expect(res.status).toBe(400);
    });

    it("a identidade da operação leva funil e dono; replay devolve a resposta gravada", async () => {
      const { db } = fakeDb(FUNIL_OK);
      vi.mocked(createClient).mockResolvedValue(db as never);
      vi.mocked(comIdempotencia).mockResolvedValue({
        tipo: "replay",
        resposta: { id: VIEW },
        status: 201,
      });
      const res = await POST(
        req("POST", corpoValido, { "Idempotency-Key": "55555555-5555-4555-8555-555555555555" }),
        ctxColecao(),
      );
      expect(res.status).toBe(201);
      const entrada = vi.mocked(comIdempotencia).mock.calls[0]![0];
      expect(entrada.organizationId).toBe(ORG);
      expect(entrada.corpo).toMatchObject({ pipeline_id: PIPE, owner: USER });
      expect(((await res.json()) as { data: { id: string } }).data.id).toBe(VIEW);
    });

    it("mesma chave, outro conteúdo → 409 idempotency_conflict; em curso → 409 idempotency_in_progress", async () => {
      const { db } = fakeDb(FUNIL_OK);
      vi.mocked(createClient).mockResolvedValue(db as never);
      const cab = { "Idempotency-Key": "55555555-5555-4555-8555-555555555555" };
      vi.mocked(comIdempotencia).mockResolvedValue({ tipo: "conflito" });
      expect((await lerErro(await POST(req("POST", corpoValido, cab), ctxColecao()))).code).toBe(
        "idempotency_conflict",
      );
      vi.mocked(comIdempotencia).mockResolvedValue({ tipo: "em_curso" });
      expect((await lerErro(await POST(req("POST", corpoValido, cab), ctxColecao()))).code).toBe(
        "idempotency_in_progress",
      );
    });
  });
});

describe("PATCH /pipelines/[id]/saved-views/[viewId]", () => {
  it("⭐ requireSupportWrite antes do efeito", async () => {
    vi.mocked(requireSupportWrite).mockResolvedValue(fail("support_readonly", "x", 403, {}));
    const { db, chamadas } = fakeDb({});
    vi.mocked(createClient).mockResolvedValue(db as never);
    expect((await PATCH(req("PATCH", { name: "Novo" }), ctxVisao())).status).toBe(403);
    expect(chamadas).toEqual([]);
  });

  it("⭐ renomeia só a PRÓPRIA: dono, funil e organização entram no UPDATE; audita", async () => {
    const { db, chamadas } = fakeDb({
      "crm_saved_views.update": [{ data: { ...LINHA, name: "Novo" } }],
    });
    vi.mocked(createClient).mockResolvedValue(db as never);
    const res = await PATCH(req("PATCH", { name: " Novo " }), ctxVisao());
    expect(res.status).toBe(200);
    const upd = chamadas.find((c) => c.op === "update")!;
    expect(upd.valores).toEqual({ name: "Novo" });
    expect(upd.filtros).toEqual(
      expect.arrayContaining([
        ["eq", ["id", VIEW]],
        ["eq", ["organization_id", ORG]],
        ["eq", ["pipeline_id", PIPE]],
        ["eq", ["owner_user_id", USER]],
      ]),
    );
    const auditado = vi.mocked(audit).mock.calls[0]![0];
    expect(auditado.action).toBe("saved_view.updated");
    expect(auditado.metadata).toMatchObject({ campos: ["name"] });
  });

  it("visão de outra pessoa (nenhuma linha afetada) → 404, sem auditar", async () => {
    const { db } = fakeDb({ "crm_saved_views.update": [{ data: null }] });
    vi.mocked(createClient).mockResolvedValue(db as never);
    expect((await PATCH(req("PATCH", { name: "X" }), ctxVisao())).status).toBe(404);
    expect(vi.mocked(audit)).not.toHaveBeenCalled();
  });

  it("nome já usado → 409; corpo vazio ou com dono → 422; definição inválida → 422 nomeada", async () => {
    const { db } = fakeDb({ "crm_saved_views.update": [{ error: { code: "23505" } }] });
    vi.mocked(createClient).mockResolvedValue(db as never);
    expect((await lerErro(await PATCH(req("PATCH", { name: "X" }), ctxVisao()))).code).toBe(
      "saved_view_name_taken",
    );
    expect((await PATCH(req("PATCH", {}), ctxVisao())).status).toBe(422);
    expect((await PATCH(req("PATCH", { owner_user_id: USER }), ctxVisao())).status).toBe(422);
    const res = await PATCH(
      req("PATCH", { definition: { filtros: { status: "x" }, ordem: null } }),
      ctxVisao(),
    );
    expect((await lerErro(res)).details?.parametro).toBe("definition.filtros.status");
  });

  it("ids que não são UUID → 404 sem ir ao banco", async () => {
    const { db, chamadas } = fakeDb({});
    vi.mocked(createClient).mockResolvedValue(db as never);
    expect((await PATCH(req("PATCH", { name: "X" }), ctxVisao(PIPE, "abc"))).status).toBe(404);
    expect(chamadas).toEqual([]);
  });
});

describe("DELETE /pipelines/[id]/saved-views/[viewId]", () => {
  it("⭐ requireSupportWrite antes do efeito", async () => {
    vi.mocked(requireSupportWrite).mockResolvedValue(fail("support_readonly", "x", 403, {}));
    const { db, chamadas } = fakeDb({});
    vi.mocked(createClient).mockResolvedValue(db as never);
    expect((await DELETE(req("DELETE"), ctxVisao())).status).toBe(403);
    expect(chamadas).toEqual([]);
  });

  it("⭐ apaga só a própria, audita com o nome", async () => {
    const { db, chamadas } = fakeDb({
      "crm_saved_views.delete": [{ data: { id: VIEW, name: "Só abertos" } }],
    });
    vi.mocked(createClient).mockResolvedValue(db as never);
    const res = await DELETE(req("DELETE"), ctxVisao());
    expect(res.status).toBe(200);
    const del = chamadas.find((c) => c.op === "delete")!;
    expect(del.filtros).toEqual(
      expect.arrayContaining([
        ["eq", ["organization_id", ORG]],
        ["eq", ["pipeline_id", PIPE]],
        ["eq", ["owner_user_id", USER]],
      ]),
    );
    const auditado = vi.mocked(audit).mock.calls[0]![0];
    expect(auditado.action).toBe("saved_view.deleted");
    expect(auditado.metadata).toEqual({ pipeline_id: PIPE, name: "Só abertos" });
  });

  it("visão que não é sua → 404, sem auditar", async () => {
    const { db } = fakeDb({ "crm_saved_views.delete": [{ data: null }] });
    vi.mocked(createClient).mockResolvedValue(db as never);
    expect((await DELETE(req("DELETE"), ctxVisao())).status).toBe(404);
    expect(vi.mocked(audit)).not.toHaveBeenCalled();
  });
});
