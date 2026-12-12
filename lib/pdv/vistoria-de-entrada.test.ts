import { describe, expect, it } from "vitest";
import { faltasDaVistoria, ITENS_DA_VISTORIA, type Vistoria } from "./laudo-vistoria";
import {
  conferirIdentificacao,
  confirmarVistoriaDeEntrada,
  diasEntre,
  identificacaoConferida,
  laudoTemItens,
  vistoriaDeEntradaVencida,
} from "./vistoria-de-entrada";

const itensBons = Object.fromEntries(ITENS_DA_VISTORIA.map(([k]) => [k, { estado: "B" as const }]));
const entrada: Vistoria = {
  data: "2026-12-01",
  km: 8800,
  vistoriador: "Paulo",
  itens: itensBons,
  identificacao: { placa: "confere" },
  comprador_acompanhou: true,
};
const HOJE = "2026-12-11";

describe("confirmar a vistoria de entrada na venda", () => {
  it("copia os itens, grava a origem e a data de hoje, e usa a km do cadastro", () => {
    const v = confirmarVistoriaDeEntrada(entrada, { hoje: HOJE, km: 9000 });
    expect(v.confirmada_da_entrada).toBe("2026-12-01");
    expect(v.data).toBe(HOJE);
    expect(v.km).toBe(9000);
    expect(Object.keys(v.itens!)).toHaveLength(14);
    expect(v.itens).toEqual(itensBons);
  });
  it("não copia a identificação nem o 'comprador acompanhou' (são desta venda)", () => {
    const v = confirmarVistoriaDeEntrada(entrada, { hoje: HOJE });
    expect(v.identificacao).toBeUndefined();
    expect(v.comprador_acompanhou).toBeUndefined();
    expect(v.km).toBe(8800);
  });
  it("a cópia não compartilha objeto com a vistoria de entrada", () => {
    const v = confirmarVistoriaDeEntrada(entrada, { hoje: HOJE });
    v.itens!.lataria = { estado: "A", obs: "risco" };
    expect(entrada.itens!.lataria?.estado).toBe("B");
  });
  it("do zero são 24 pendências do laudo; confirmando + documentos + comprador, nenhuma", () => {
    const opts = { temRepresentante: true, entregaKm: 9000 };
    expect(faltasDaVistoria({}, opts).length).toBeGreaterThanOrEqual(20);
    let v = confirmarVistoriaDeEntrada(entrada, { hoje: HOJE, km: 9000 });
    // só falta o que é desta venda: documentos e comprador
    expect(faltasDaVistoria(v, opts).map((f) => f.campo).sort()).toEqual([
      "vistoria.comprador_acompanhou",
      "vistoria.identificacao.chassi",
      "vistoria.identificacao.motor",
      "vistoria.identificacao.placa",
      "vistoria.identificacao.remarcacao",
      "vistoria.identificacao.renavam",
    ]);
    v = { ...conferirIdentificacao(v, true), comprador_acompanhou: true };
    expect(faltasDaVistoria(v, opts)).toEqual([]);
  });
  it("item não verificado na entrada continua exigindo justificativa; avaria exige descrição", () => {
    const e: Vistoria = { ...entrada, itens: { ...itensBons, freios: { estado: "NV" }, motor: { estado: "A" } } };
    const v = confirmarVistoriaDeEntrada(e, { hoje: HOJE, km: 9000 });
    const campos = faltasDaVistoria(conferirIdentificacao({ ...v, comprador_acompanhou: true }, true), {
      temRepresentante: true,
      entregaKm: 9000,
    }).map((f) => f.campo);
    expect(campos.sort()).toEqual(["vistoria.itens.freios", "vistoria.itens.motor"]);
  });
  it("divergência de documento continua bloqueando mesmo após a confirmação", () => {
    const v = confirmarVistoriaDeEntrada(entrada, { hoje: HOJE, km: 9000 });
    const diverge = { ...v, comprador_acompanhou: true, identificacao: { placa: "confere", chassi: "divergente", motor: "confere", renavam: "confere", remarcacao: "nao" } } as Vistoria;
    expect(faltasDaVistoria(diverge, { temRepresentante: true, entregaKm: 9000 }).map((f) => f.campo)).toContain("vistoria.identificacao");
  });
});

describe("validade e documentos", () => {
  it("30 dias vale; 31 pede revisão; sem data também", () => {
    expect(diasEntre("2026-12-01", "2026-12-11")).toBe(10);
    expect(vistoriaDeEntradaVencida({ data: "2026-11-11" }, "2026-12-11")).toBe(false);
    expect(vistoriaDeEntradaVencida({ data: "2026-11-10" }, "2026-12-11")).toBe(true);
    expect(vistoriaDeEntradaVencida({}, HOJE)).toBe(true);
  });
  it("a caixinha marca os cinco pontos e desmarcar limpa", () => {
    const v = conferirIdentificacao({}, true);
    expect(identificacaoConferida(v)).toBe(true);
    expect(identificacaoConferida(conferirIdentificacao(v, false))).toBe(false);
  });
  it("laudoTemItens só vê item com estado", () => {
    expect(laudoTemItens({})).toBe(false);
    expect(laudoTemItens({ itens: { lataria: { obs: "x" } } })).toBe(false);
    expect(laudoTemItens({ itens: { lataria: { estado: "B" } } })).toBe(true);
  });
});
