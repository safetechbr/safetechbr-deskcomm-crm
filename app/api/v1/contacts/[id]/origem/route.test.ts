import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

import { audit } from "@/lib/audit";
import { fail } from "@/lib/api/wrappers";
import { loadAuthUser } from "@/lib/auth/server";
import { requireRole } from "@/lib/auth/require-role";
import { createAdminClient } from "@/lib/supabase/admin";

import { GET, PATCH } from "./route";

vi.mock("@/lib/auth/server", () => ({ loadAuthUser: vi.fn() }));
vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));

const ORG = "11111111-1111-4111-8111-111111111111";
const OUTRA_ORG = "99999999-9999-4999-8999-999999999999";
const CONTATO = "22222222-2222-4222-8222-222222222222";
const CONTATO_ALHEIO = "33333333-3333-4333-8333-333333333333";
const ORIGEM = "44444444-4444-4444-8444-444444444444";
const ORIGEM_ALHEIA = "55555555-5555-4555-8555-555555555555";
const ORIGEM_DESATIVADA = "66666666-6666-4666-8666-666666666666";

/**
 * Origem do contato, trocada à mão. A rota usa o admin client, então quem prova o
 * filtro por organização é este arquivo.
 *
 * ─── SABOTAGEM ─────────────────────────────────────────────────────────────
 * - Tirar `.eq("organization_id", orgId)` da leitura do contato: o caso "contato de
 *   outra org" acusa (viraria 200 com a origem trocada).
 * - Tirar o filtro de organização da checagem da origem: o caso "origem de outra
 *   org" acusa.
 * - Trocar `"agent"` por `"manager"`/`"viewer"`: o caso do papel acusa.
 * - Pôr `display_name` no metadata da auditoria: o caso "sem nome" acusa.
 */

interface Contato {
  id: string;
  organization_id: string;
  origem_id: string | null;
  origem_definida_por: string | null;
  origem_definida_em: string | null;
}
interface Origem {
  id: string;
  organization_id: string;
  ativa: boolean;
}

let contatos: Contato[];
let origens: Origem[];

const contexto = (id = CONTATO) => ({ params: Promise.resolve({ id }) });
const patch = (corpo: unknown, id = CONTATO) =>
  new NextRequest(`http://localhost/api/v1/contacts/${id}/origem`, {
    method: "PATCH",
    body: JSON.stringify(corpo),
  });
const get = () => new NextRequest(`http://localhost/api/v1/contacts/${CONTATO}/origem`);

function fakeQuery(tabela: string) {
  let alteracao: Record<string, unknown> | null = null;
  const filtros: Record<string, unknown> = {};
  const linhas = (): Array<Contato | Origem> => (tabela === "contacts" ? contatos : origens);
  const casa = (l: Contato | Origem) =>
    Object.entries(filtros).every(([k, v]) => (l as unknown as Record<string, unknown>)[k] === v);
  const q = {
    select: () => q,
    update: (p: Record<string, unknown>) => {
      alteracao = p;
      return q;
    },
    eq: (k: string, v: unknown) => {
      filtros[k] = v;
      return q;
    },
    maybeSingle: async () => {
      const linha = linhas().find(casa);
      if (alteracao && linha) Object.assign(linha, alteracao);
      return { data: linha ? { ...linha } : null, error: null };
    },
  };
  return q;
}

beforeEach(() => {
  vi.clearAllMocks();
  contatos = [
    {
      id: CONTATO,
      organization_id: ORG,
      origem_id: null,
      origem_definida_por: null,
      origem_definida_em: null,
    },
    {
      id: CONTATO_ALHEIO,
      organization_id: OUTRA_ORG,
      origem_id: null,
      origem_definida_por: null,
      origem_definida_em: null,
    },
  ];
  origens = [
    { id: ORIGEM, organization_id: ORG, ativa: true },
    { id: ORIGEM_ALHEIA, organization_id: OUTRA_ORG, ativa: true },
    { id: ORIGEM_DESATIVADA, organization_id: ORG, ativa: false },
  ];
  vi.mocked(loadAuthUser).mockResolvedValue(null);
  vi.mocked(requireRole).mockResolvedValue({
    ok: true,
    user: { id: ORG, idioma: "pt-BR" },
    org: { orgId: ORG, role: "agent" },
  } as Awaited<ReturnType<typeof requireRole>>);
  vi.mocked(createAdminClient).mockReturnValue({
    from: (t: string) => fakeQuery(t),
  } as unknown as ReturnType<typeof createAdminClient>);
  vi.mocked(audit).mockResolvedValue(undefined);
});

describe("PATCH /contacts/:id/origem", () => {
  it("atendente troca a origem: grava como manual e audita sem nome do contato", async () => {
    const r = await PATCH(patch({ origem_id: ORIGEM }), contexto());
    expect(r.status).toBe(200);
    expect(contatos[0]).toMatchObject({ origem_id: ORIGEM, origem_definida_por: "manual" });
    expect(contatos[0]!.origem_definida_em).toBeTruthy();
    expect(audit).toHaveBeenCalledTimes(1);
    const chamada = vi.mocked(audit).mock.calls[0]![0];
    expect(chamada).toMatchObject({
      action: "contacts.origem_changed",
      organizationId: ORG,
      resourceId: CONTATO,
    });
    expect(JSON.stringify(chamada.metadata)).not.toMatch(/display_name|nome/);
    expect(chamada.metadata).toMatchObject({ de: null, para: ORIGEM });
  });

  it("origem_id null tira a origem", async () => {
    contatos[0]!.origem_id = ORIGEM;
    contatos[0]!.origem_definida_por = "automatico";
    const r = await PATCH(patch({ origem_id: null }), contexto());
    expect(r.status).toBe(200);
    expect(contatos[0]).toMatchObject({
      origem_id: null,
      origem_definida_por: null,
      origem_definida_em: null,
    });
  });

  it("repetir o mesmo gesto não grava nem audita de novo", async () => {
    contatos[0]!.origem_id = ORIGEM;
    const r = await PATCH(patch({ origem_id: ORIGEM }), contexto());
    expect(r.status).toBe(200);
    expect(audit).not.toHaveBeenCalled();
  });

  it("exige papel de atendente — viewer recebe 403 sem tocar o banco", async () => {
    vi.mocked(requireRole).mockResolvedValue({
      ok: false,
      response: fail("forbidden", "Acesso negado.", 403),
    });
    const r = await PATCH(patch({ origem_id: ORIGEM }), contexto());
    expect(r.status).toBe(403);
    expect(requireRole).toHaveBeenCalledWith(
      "agent",
      expect.objectContaining({ resource: "contacts" }),
    );
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it("suporte readonly nega antes do service role", async () => {
    vi.mocked(loadAuthUser).mockResolvedValue({
      id: ORG,
      is_platform_admin: true,
      support: { organization_id: ORG, status: "active", access_mode: "support_readonly" },
    } as Awaited<ReturnType<typeof loadAuthUser>>);
    expect((await PATCH(patch({ origem_id: ORIGEM }), contexto())).status).toBe(403);
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it("contato de outra organização → 404, nada alterado", async () => {
    const r = await PATCH(patch({ origem_id: ORIGEM }, CONTATO_ALHEIO), contexto(CONTATO_ALHEIO));
    expect(r.status).toBe(404);
    expect(contatos[1]!.origem_id).toBeNull();
    expect(audit).not.toHaveBeenCalled();
  });

  it("origem de outra organização ou desativada → 422, nada alterado", async () => {
    for (const origem_id of [ORIGEM_ALHEIA, ORIGEM_DESATIVADA]) {
      const r = await PATCH(patch({ origem_id }), contexto());
      expect(r.status).toBe(422);
    }
    expect(contatos[0]!.origem_id).toBeNull();
    expect(audit).not.toHaveBeenCalled();
  });

  it("corpo inválido → 422", async () => {
    for (const corpo of [{}, { origem_id: "x" }, { origem_id: ORIGEM, extra: 1 }, null]) {
      expect((await PATCH(patch(corpo), contexto())).status).toBe(422);
    }
    expect(
      (await PATCH(patch({ origem_id: ORIGEM }, "nao-e-uuid"), contexto("nao-e-uuid"))).status,
    ).toBe(422);
  });
});

describe("GET /contacts/:id/origem", () => {
  it("devolve a origem do contato da PRÓPRIA organização", async () => {
    contatos[0]!.origem_id = ORIGEM;
    contatos[0]!.origem_definida_por = "automatico";
    const r = await GET(get(), contexto());
    expect(r.status).toBe(200);
    const corpo = (await r.json()) as { data: { origem_id: string; definida_por: string } };
    expect(corpo.data).toMatchObject({ origem_id: ORIGEM, definida_por: "automatico" });
  });

  it("contato de outra organização → 404", async () => {
    expect((await GET(get(), contexto(CONTATO_ALHEIO))).status).toBe(404);
  });
});
