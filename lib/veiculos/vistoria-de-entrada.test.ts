import { describe, expect, it } from "vitest";
import { COLUNAS_DO_VEICULO, veiculoCreateSchema, veiculoPatchSchema } from "./regras";
import { veiculoDaNegociacaoSchema, trocaSchema } from "@/lib/pdv/regras";

const base = { modelo: "Titan", categoria: "moto", preco_cents: 1000000 };
const vistoria = { data: "2026-12-01", km: 9000, itens: { lataria: { estado: "B" as const } } };

describe("vistoria de entrada do veículo", () => {
  it("o cadastro aceita a vistoria no mesmo formato do laudo do contrato", () => {
    const r = veiculoCreateSchema.parse({ ...base, vistoria_entrada: vistoria });
    expect(r.vistoria_entrada).toMatchObject({ data: "2026-12-01", km: 9000 });
  });
  it("sem vistoria continua valendo, e null limpa", () => {
    expect(veiculoCreateSchema.parse(base).vistoria_entrada).toBeUndefined();
    expect(veiculoPatchSchema.parse({ vistoria_entrada: null }).vistoria_entrada).toBeNull();
  });
  it("recusa estado de item inventado", () => {
    expect(
      veiculoCreateSchema.safeParse({ ...base, vistoria_entrada: { itens: { lataria: { estado: "X" } } } }).success,
    ).toBe(false);
  });
  it("a listagem do estoque traz a coluna", () => {
    expect(COLUNAS_DO_VEICULO).toContain("vistoria_entrada");
  });
  it("compra e troca guardam a vistoria no retrato da negociação", () => {
    expect(veiculoDaNegociacaoSchema.parse({ vistoria_entrada: vistoria }).vistoria_entrada?.km).toBe(9000);
    expect(trocaSchema.parse({ vistoria_entrada: vistoria }).vistoria_entrada?.data).toBe("2026-12-01");
  });
});
