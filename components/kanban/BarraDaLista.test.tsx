/**
 * A barra de filtros da Lista do funil (#3172, fatia 2): cada controle escreve o
 * filtro por `onChange` (que vai para a URL) e o filtro ativo fica visível no
 * próprio botão. Os hooks de membros/agentes são dublados: o que se mede é a barra.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { FiltrosDaLista } from "@/lib/leads/filtros-da-lista";

import { BarraDaLista } from "./BarraDaLista";

vi.mock("@/hooks/auth/AuthProvider", () => ({ useUser: () => ({ id: "u-1" }) }));
vi.mock("@/hooks/inbox/useAssignableMembers", () => ({ useAssignableMembers: () => ({ data: [] }) }));
vi.mock("@/hooks/kanban/useAssignableAgents", () => ({ useAssignableAgents: () => ({ data: [] }) }));

function montar(filtros: FiltrosDaLista = {}, recusa: string | null = null) {
  const onChange = vi.fn();
  const onLimpar = vi.fn();
  render(
    <BarraDaLista
      filtros={filtros}
      onChange={onChange}
      settings={{ canonical_tags: ["vip"] }}
      moeda="BRL"
      recusa={recusa as never}
      onLimpar={onLimpar}
    />,
  );
  return { onChange, onLimpar };
}

describe("BarraDaLista", () => {
  it("mostra o filtro de status escolhido no próprio botão", () => {
    montar({ status: "open" });
    expect(screen.getByTestId("lista-filtro-status").textContent).toContain("Abertos");
  });

  it("escolher um status escreve o filtro sem perder os outros", async () => {
    const { onChange } = montar({ canal: "wa" } as FiltrosDaLista);
    await userEvent.click(screen.getByTestId("lista-filtro-status"));
    await userEvent.click(await screen.findByText("Ganhos"));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ status: "won", canal: "wa" }));
  });

  it("só oferece Limpar quando há filtro, e Limpar chama onLimpar", async () => {
    const vazio = montar();
    expect(screen.queryByTestId("lista-limpar-filtros")).toBeNull();
    vazio.onLimpar.mockClear();
  });

  it("com filtro ativo, Limpar chama onLimpar", async () => {
    const { onLimpar } = montar({ status: "open" });
    await userEvent.click(screen.getByTestId("lista-limpar-filtros"));
    expect(onLimpar).toHaveBeenCalledTimes(1);
  });

  it("aplicar valor mínimo em reais escreve centavos", async () => {
    const { onChange } = montar();
    await userEvent.click(screen.getByTestId("lista-filtro-valor"));
    fireEvent.change(await screen.findByLabelText("Valor mínimo"), { target: { value: "10" } });
    await userEvent.click(screen.getByText("Aplicar"));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ valor_min: 1000 }));
  });

  it("recusa mínimo maior que o máximo, sem escrever o filtro", async () => {
    const { onChange } = montar();
    await userEvent.click(screen.getByTestId("lista-filtro-valor"));
    fireEvent.change(await screen.findByLabelText("Valor mínimo"), { target: { value: "50" } });
    fireEvent.change(screen.getByLabelText("Valor máximo"), { target: { value: "10" } });
    await userEvent.click(screen.getByText("Aplicar"));
    expect(screen.getByRole("alert").textContent).toContain("mínimo");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("link inválido é dito na tela, não descartado em silêncio", () => {
    montar({}, "owner");
    expect(screen.getByTestId("lista-link-invalido")).toBeTruthy();
  });
});
