import React, { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { VistoriaDeEntrada, itensConferidos, vistoriaNova } from "./vistoria-de-entrada";
import type { Vistoria } from "@/lib/pdv/laudo-vistoria";

function Tela({ inicial = null, km = 9000 }: { inicial?: Vistoria | null; km?: number | null }) {
  const [v, setV] = useState<Vistoria | null>(inicial);
  return (
    <>
      <VistoriaDeEntrada valor={v} onChange={setV} km={km} />
      <output data-testid="saida">{JSON.stringify(v)}</output>
    </>
  );
}
const saida = () => JSON.parse(screen.getByTestId("saida").textContent!);

describe("vistoria de entrada no cadastro do veículo", () => {
  it("vistoria nova: hoje, km do cadastro e 14 itens não verificados", () => {
    const v = vistoriaNova(9000);
    expect(v.km).toBe(9000);
    expect(v.data).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Object.keys(v.itens!)).toHaveLength(14);
    expect(itensConferidos(v)).toBe(0);
  });

  it("sem vistoria, nada é gravado e o resumo diz que não foi feita", () => {
    render(<Tela />);
    expect(screen.getByText(/ainda não feita/)).toBeInTheDocument();
    expect(saida()).toBeNull();
    expect(screen.queryByTestId("vistoria-limpar")).not.toBeInTheDocument();
  });

  it("'Marcar tudo como Bom' cria a vistoria com os 14 itens bons", () => {
    render(<Tela />);
    fireEvent.click(screen.getByTestId("vistoria-marcar-tudo-bom"));
    const v = saida();
    expect(v.km).toBe(9000);
    expect(Object.values(v.itens).every((i) => (i as { estado: string }).estado === "B")).toBe(true);
    expect(screen.getByText(/14 de 14 itens conferidos/)).toBeInTheDocument();
  });

  it("muda só um item: avaria pede descrição e o resto segue bom", () => {
    render(<Tela />);
    fireEvent.click(screen.getByTestId("vistoria-marcar-tudo-bom"));
    fireEvent.change(screen.getByLabelText("Lataria e pintura"), { target: { value: "A" } });
    fireEvent.change(screen.getByLabelText("Lataria e pintura: descreva a avaria"), {
      target: { value: "Arranhão na porta" },
    });
    const v = saida();
    expect(v.itens.lataria).toMatchObject({ estado: "A", obs: "Arranhão na porta" });
    expect(v.itens.freios.estado).toBe("B");
  });

  it("'Registrar vistoria' começa tudo como não verificado, e 'Limpar' volta a nada", () => {
    render(<Tela />);
    fireEvent.click(screen.getByTestId("vistoria-registrar"));
    expect(screen.getByText(/0 de 14 itens conferidos/)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("vistoria-limpar"));
    expect(saida()).toBeNull();
  });
});
