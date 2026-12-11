import React, { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EditorDoContrato } from "./dados-do-contrato";
import { novoContrato } from "@/lib/pdv/modelo-contrato";

/** Padrões da loja (como vêm das configurações da empresa). */
const PADROES = {
  transferencia_taxas_por: "vendedora",
  entrega_chaves: 2,
} as const;

function Venda({ padroes, faltando }: { padroes?: object; faltando?: string[] }) {
  const [contrato, setContrato] = useState(
    novoContrato({ legal_name: "Loja", dados_contrato: padroes ?? {} }),
  );
  return (
    <>
      <EditorDoContrato
        contrato={contrato}
        pagamentos={[]}
        requisitos={{ venda: true } as never}
        faltando={new Set(faltando ?? [])}
        onChange={(d) => setContrato(d)}
      />
      <output data-testid="resultado">{JSON.stringify(contrato)}</output>
    </>
  );
}

describe("Condições da venda: padrão da loja + atalho para mudar", () => {
  it("novo contrato já vem com os padrões da loja", () => {
    const c = novoContrato({ legal_name: "Loja", dados_contrato: PADROES });
    expect(c.transferencia_taxas_por).toBe("vendedora");
    expect(c.entrega_chaves).toBe(2);
  });

  it("sem padrão configurado, nada é inventado", () => {
    const c = novoContrato({ legal_name: "Loja" });
    expect(c.transferencia_taxas_por).toBeUndefined();
    expect(c.entrega_chaves).toBeUndefined();
  });

  it("com o padrão e nada faltando, mostra só o resumo e o 'Alterar'", () => {
    render(<Venda padroes={PADROES} />);
    fireEvent.click(screen.getByText("Entrega e transferência", { selector: "summary" }));
    const resumo = screen.getByTestId("pdv-condicoes-resumo");
    expect(resumo.textContent).toContain("Transferência: loja paga");
    expect(resumo.textContent).toContain("Chaves: 2");
    expect(screen.queryByText("Chaves entregues")).not.toBeInTheDocument();
  });

  it("'Alterar' abre os campos só desta venda, sem mexer no padrão, e 'Pronto' volta ao resumo", () => {
    render(<Venda padroes={PADROES} />);
    fireEvent.click(screen.getByText("Entrega e transferência", { selector: "summary" }));
    fireEvent.click(screen.getByTestId("pdv-condicoes-alterar"));
    const quem = screen.getByLabelText("Taxas de transferência pagas por");
    fireEvent.change(quem, { target: { value: "comprador" } });
    const r = JSON.parse(screen.getByTestId("resultado").textContent!);
    expect(r.transferencia_taxas_por).toBe("comprador");
    fireEvent.click(screen.getByTestId("pdv-condicoes-pronto"));
    expect(screen.getByTestId("pdv-condicoes-resumo").textContent).toContain("comprador paga");
  });

  it("sem padrão (ou com campo pendente), os campos aparecem abertos como antes", () => {
    render(<Venda />);
    fireEvent.click(screen.getByText("Entrega e transferência", { selector: "summary" }));
    expect(screen.queryByTestId("pdv-condicoes-resumo")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Taxas de transferência pagas por")).toBeInTheDocument();
  });

  it("campo pendente mantém o bloco aberto mesmo com padrão", () => {
    render(<Venda padroes={PADROES} faltando={["contrato.entrega_chaves"]} />);
    fireEvent.click(screen.getByText("Entrega e transferência", { selector: "summary" }));
    expect(screen.queryByTestId("pdv-condicoes-resumo")).not.toBeInTheDocument();
  });
});
