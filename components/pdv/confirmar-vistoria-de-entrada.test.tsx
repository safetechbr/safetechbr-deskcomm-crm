import React, { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EditorDoContrato } from "./dados-do-contrato";
import { novoContrato } from "@/lib/pdv/modelo-contrato";
import { ITENS_DA_VISTORIA, type Vistoria } from "@/lib/pdv/laudo-vistoria";

const itens = Object.fromEntries(ITENS_DA_VISTORIA.map(([k]) => [k, { estado: "B" as const }]));

function Venda({ entrada }: { entrada?: Vistoria | null }) {
  const [c, setC] = useState(novoContrato({ legal_name: "Loja" }));
  return (
    <>
      <EditorDoContrato
        contrato={c}
        pagamentos={[]}
        requisitos={{ venda: true } as never}
        vistoriaDeEntrada={entrada}
        kmDoVeiculo={9000}
        hoje="2026-12-11"
        onChange={(d) => setC(d)}
      />
      <output data-testid="saida">{JSON.stringify(c.vistoria ?? null)}</output>
    </>
  );
}
const saida = () => JSON.parse(screen.getByTestId("saida").textContent!);

describe("confirmar vistoria de entrada no contrato da venda", () => {
  it("sem vistoria de entrada, nada aparece", () => {
    render(<Venda />);
    expect(screen.queryByTestId("pdv-vistoria-entrada")).not.toBeInTheDocument();
  });

  it("um clique copia, registra a origem e mostra a caixinha dos documentos", () => {
    render(<Venda entrada={{ data: "2026-12-01", km: 8800, itens }} />);
    expect(screen.queryByTestId("pdv-vistoria-entrada-vencida")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("pdv-vistoria-confirmar"));
    expect(saida()).toMatchObject({ confirmada_da_entrada: "2026-12-01", data: "2026-12-11", km: 9000 });
    expect(screen.getByText(/Vistoria confirmada com base na de entrada \(01\/12\/2026\)/)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("pdv-vistoria-documentos"));
    expect(saida().identificacao).toMatchObject({ placa: "confere", renavam: "confere", remarcacao: "nao" });
  });

  it("vistoria de entrada antiga avisa e pede revisão", () => {
    render(<Venda entrada={{ data: "2026-09-01", itens }} />);
    expect(screen.getByTestId("pdv-vistoria-entrada-vencida")).toBeInTheDocument();
    expect(screen.getByTestId("pdv-vistoria-confirmar").textContent).toContain("revisar");
  });
});
