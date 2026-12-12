import { describe, it, expect } from "vitest";

import { negocioMovivel, type NegocioDoResumo } from "./negocio-da-conversa";

const ETAPAS = [
  { id: "e1", name: "Novo", is_won: false, is_lost: false },
  { id: "e2", name: "Negociando", is_won: false, is_lost: false },
  { id: "e3", name: "Perdido", is_won: false, is_lost: true },
];

function lead(over: Partial<NegocioDoResumo> = {}): NegocioDoResumo {
  return {
    id: "l1",
    status: "open",
    pipeline_id: "p1",
    stage_id: "e1",
    etapas_do_funil: ETAPAS,
    ...over,
  };
}

describe("negocioMovivel — só com exatamente um negócio aberto", () => {
  it("um negócio aberto com etapas: devolve o negócio e as etapas", () => {
    const r = negocioMovivel([lead()]);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.negocio.id).toBe("l1");
      expect(r.etapas).toHaveLength(3);
      expect(r.etapaAtual?.name).toBe("Novo");
    }
  });

  it("nenhum negócio: sem_negocio", () => {
    expect(negocioMovivel([])).toEqual({ ok: false, motivo: "sem_negocio" });
  });

  it("lista indisponível (null/undefined): sem_negocio, não estoura", () => {
    expect(negocioMovivel(null)).toEqual({ ok: false, motivo: "sem_negocio" });
    expect(negocioMovivel(undefined)).toEqual({ ok: false, motivo: "sem_negocio" });
  });

  it("dois negócios abertos: varios_negocios — nunca escolhe um", () => {
    const r = negocioMovivel([lead({ id: "l1" }), lead({ id: "l2" })]);
    expect(r).toEqual({ ok: false, motivo: "varios_negocios" });
  });

  it("um aberto e um ganho: o ganho é histórico e não conta", () => {
    const r = negocioMovivel([lead({ id: "l1" }), lead({ id: "l2", status: "won" })]);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.negocio.id).toBe("l1");
  });

  it("só negócios encerrados (ganho/perdido): sem_negocio", () => {
    const r = negocioMovivel([lead({ status: "won" }), lead({ id: "l2", status: "lost" })]);
    expect(r).toEqual({ ok: false, motivo: "sem_negocio" });
  });

  it("aberto sem stage_id: sem_etapas", () => {
    expect(negocioMovivel([lead({ stage_id: undefined })])).toEqual({
      ok: false,
      motivo: "sem_etapas",
    });
  });

  it("aberto sem etapas no funil: sem_etapas", () => {
    expect(negocioMovivel([lead({ etapas_do_funil: [] })])).toEqual({
      ok: false,
      motivo: "sem_etapas",
    });
    expect(negocioMovivel([lead({ etapas_do_funil: undefined })])).toEqual({
      ok: false,
      motivo: "sem_etapas",
    });
  });

  it("etapaAtual é null quando o stage_id não está na lista (etapa arquivada)", () => {
    const r = negocioMovivel([lead({ stage_id: "arquivada" })]);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.etapaAtual).toBeNull();
  });
});
