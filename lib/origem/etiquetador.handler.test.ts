import { beforeEach, describe, expect, it, vi } from "vitest";

import type { EventRow } from "@/lib/event-log/dispatcher";

const estado = vi.hoisted(() => ({
  contato: null as null | { id: string; origem_id: string | null; source_metadata: unknown },
  erroContato: null as null | { message: string },
  frases: [] as Array<{ id: string; frases: string[]; junta_em: string | null }>,
  primeira: true,
  rpcs: [] as Array<{ nome: string; args: Record<string, unknown> }>,
  respostaRpc: {} as Record<string, { data: unknown; error: { message: string } | null }>,
  filtros: [] as Array<{ tabela: string; coluna: string; valor: unknown }>,
}));

vi.mock("@/lib/leads/origem-do-site", () => ({
  ehAPrimeiraMensagemDoContato: vi.fn(async () => estado.primeira),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (tabela: string) => {
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.eq = (coluna: string, valor: unknown) => {
        estado.filtros.push({ tabela, coluna, valor });
        return q;
      };
      q.order = async () => ({ data: estado.frases, error: null });
      q.maybeSingle = async () => ({ data: estado.contato, error: estado.erroContato });
      return q;
    },
    rpc: async (nome: string, args: Record<string, unknown>) => {
      estado.rpcs.push({ nome, args });
      return estado.respostaRpc[nome] ?? { data: null, error: null };
    },
  }),
}));

import { CHAVE_DO_ETIQUETADOR, etiquetadorDeOrigemHandler } from "./etiquetador.handler";

const ORG = "11111111-1111-4111-8111-111111111111";
const CONTATO = "22222222-2222-4222-8222-222222222222";
const MSG = "33333333-3333-4333-8333-333333333333";

function evento(payload: Record<string, unknown> = {}, tipo = "message.received"): EventRow {
  return {
    id: "ev-1",
    organization_id: ORG,
    event_type: tipo,
    entity_kind: "message",
    entity_id: MSG,
    payload: { contact_id: CONTATO, message_id: MSG, body_preview: "Olá", ...payload },
    metadata: {},
    consumed_by: [],
    attempts: 0,
    created_at: new Date().toISOString(),
  };
}

beforeEach(() => {
  estado.contato = { id: CONTATO, origem_id: null, source_metadata: {} };
  estado.erroContato = null;
  estado.frases = [];
  estado.primeira = true;
  estado.rpcs = [];
  estado.filtros = [];
  estado.respostaRpc = {
    fn_origem_automatica: { data: "44444444-4444-4444-8444-444444444444", error: null },
    fn_definir_origem_do_contato: { data: true, error: null },
  };
});

describe("etiquetador de origem", () => {
  it("é consumidor de message.received e roda com org parada", () => {
    expect(etiquetadorDeOrigemHandler.key).toBe(CHAVE_DO_ETIQUETADOR);
    expect(etiquetadorDeOrigemHandler.events).toEqual(["message.received"]);
    expect(etiquetadorDeOrigemHandler.naOrgParada).toBe("roda");
  });

  it("anúncio gravado no contato → cria/acha a origem e grava no contato", async () => {
    estado.contato!.source_metadata = {
      ad_platform: "meta_ads",
      ad_id: "1202",
      ad_title: "Feirão",
    };
    const r = await etiquetadorDeOrigemHandler.handle(evento());
    expect(r).toMatchObject({ status: "ok", detail: "origem_anuncio_meta" });
    expect(estado.rpcs.map((x) => x.nome)).toEqual([
      "fn_origem_automatica",
      "fn_definir_origem_do_contato",
    ]);
    expect(estado.rpcs[0]!.args).toEqual({
      p_org: ORG,
      p_tipo: "anuncio_meta",
      p_chave: "1202",
      p_nome: "Feirão",
    });
    expect(estado.rpcs[1]!.args).toEqual({
      p_org: ORG,
      p_contact: CONTATO,
      p_origem: "44444444-4444-4444-8444-444444444444",
    });
  });

  it("toda leitura filtra a organização do EVENTO", async () => {
    estado.frases = [{ id: "o-1", frases: ["corolla"], junta_em: null }];
    await etiquetadorDeOrigemHandler.handle(evento({ body_preview: "corolla" }));
    const porTabela = (t: string) =>
      estado.filtros.filter((f) => f.tabela === t && f.coluna === "organization_id");
    expect(porTabela("contacts")).toEqual([
      { tabela: "contacts", coluna: "organization_id", valor: ORG },
    ]);
    expect(porTabela("contact_origins")).toEqual([
      { tabela: "contact_origins", coluna: "organization_id", valor: ORG },
    ]);
  });

  it("frase na primeira mensagem → origem da frase, sem criar origem", async () => {
    estado.frases = [
      { id: "55555555-5555-4555-8555-555555555555", frases: ["corolla 2020"], junta_em: null },
    ];
    const r = await etiquetadorDeOrigemHandler.handle(
      evento({ body_preview: "Vi o Corolla 2020!" }),
    );
    expect(r).toMatchObject({ status: "ok", detail: "origem_frase" });
    expect(estado.rpcs.map((x) => x.nome)).toEqual(["fn_definir_origem_do_contato"]);
    expect(estado.rpcs[0]!.args.p_origem).toBe("55555555-5555-4555-8555-555555555555");
  });

  it("frase fora da primeira mensagem não vale", async () => {
    estado.primeira = false;
    estado.frases = [{ id: "o-1", frases: ["corolla"], junta_em: null }];
    const r = await etiquetadorDeOrigemHandler.handle(evento({ body_preview: "corolla" }));
    expect(r).toMatchObject({ status: "skipped", detail: "sem_origem_identificada" });
    expect(estado.rpcs).toEqual([]);
  });

  it("contato que já tem origem não é tocado (primeiro toque)", async () => {
    estado.contato!.origem_id = "outra";
    estado.contato!.source_metadata = { ad_platform: "meta_ads", ad_id: "1202" };
    const r = await etiquetadorDeOrigemHandler.handle(evento());
    expect(r).toMatchObject({ status: "skipped", detail: "ja_tem_origem" });
    expect(estado.rpcs).toEqual([]);
  });

  it("corrida perdida para outro evento vira skipped, não erro", async () => {
    estado.contato!.source_metadata = { ad_platform: "google_ads" };
    estado.respostaRpc.fn_definir_origem_do_contato = { data: false, error: null };
    const r = await etiquetadorDeOrigemHandler.handle(evento());
    expect(r).toMatchObject({ status: "skipped", detail: "primeiro_toque_ja_decidido" });
  });

  it("falha de banco reagenda em vez de perder", async () => {
    estado.erroContato = { message: "timeout" };
    const r = await etiquetadorDeOrigemHandler.handle(evento());
    expect(r.status).toBe("retry");
    expect(r.retry_at).toBeTruthy();

    estado.erroContato = null;
    estado.contato!.source_metadata = { ad_platform: "meta_ads", ad_id: "1" };
    estado.respostaRpc.fn_origem_automatica = { data: null, error: { message: "x" } };
    expect((await etiquetadorDeOrigemHandler.handle(evento())).status).toBe("retry");
  });

  it("evento sem contato válido ou de outro tipo é pulado", async () => {
    expect((await etiquetadorDeOrigemHandler.handle(evento({ contact_id: "x" }))).status).toBe(
      "skipped",
    );
    expect((await etiquetadorDeOrigemHandler.handle(evento({}, "message.sent"))).status).toBe(
      "skipped",
    );
    expect(estado.rpcs).toEqual([]);
  });
});
