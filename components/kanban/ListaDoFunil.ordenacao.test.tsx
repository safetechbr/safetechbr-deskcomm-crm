/**
 * Cabeçalhos ordenáveis da Lista do funil: o primeiro clique ordena na direção
 * natural da coluna, o segundo inverte, o terceiro volta à ordem padrão.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { Pipeline, Stage } from "@/lib/kanban/types";

import { ListaDoFunil } from "./ListaDoFunil";

const dados = vi.hoisted(() => ({ leads: [] as unknown[] }));
vi.mock("@/hooks/inbox/useAssignableMembers", () => ({ useAssignableMembers: () => ({ data: [] }) }));
vi.mock("@/hooks/kanban/useLeadsPaginados", () => ({
  useLeadsPaginados: () => ({
    data: { leads: dados.leads, has_more: false },
    isLoading: false,
    error: null,
    dataUpdatedAt: 0,
  }),
}));
vi.mock("./LeadDossier", () => ({ LeadDossier: () => null }));

const UM_NEGOCIO = { id: "l-1", title: "Pedido 1", stage_id: "e-1", value_cents: 100, created_at: "2026-01-01T00:00:00Z" };

function montar(ordem: { coluna: "valor"; direcao: "asc" | "desc" } | null) {
  dados.leads = [UM_NEGOCIO];
  const onOrdem = vi.fn();
  render(
    <ListaDoFunil
      pipelineId="p-1"
      pipeline={{ id: "p-1", settings: {} } as unknown as Pipeline}
      stages={[] as Stage[]}
      filtros={{}}
      ordem={ordem}
      onOrdem={onOrdem}
      moeda="BRL"
    />,
  );
  return onOrdem;
}

describe("ordenação da Lista", () => {
  it("1º clique: direção natural do valor (maior primeiro)", async () => {
    const onOrdem = montar(null);
    await userEvent.click(screen.getByTestId("lista-ordenar-valor"));
    expect(onOrdem).toHaveBeenCalledWith({ coluna: "valor", direcao: "desc" });
  });

  it("2º clique inverte", async () => {
    const onOrdem = montar({ coluna: "valor", direcao: "desc" });
    await userEvent.click(screen.getByTestId("lista-ordenar-valor"));
    expect(onOrdem).toHaveBeenCalledWith({ coluna: "valor", direcao: "asc" });
  });

  it("3º clique volta à ordem padrão", async () => {
    const onOrdem = montar({ coluna: "valor", direcao: "asc" });
    await userEvent.click(screen.getByTestId("lista-ordenar-valor"));
    expect(onOrdem).toHaveBeenCalledWith(null);
  });

  it("sem negócio e com filtro, diz que nenhum negócio casa", () => {
    dados.leads = [];
    render(
      <ListaDoFunil
        pipelineId="p-1"
        pipeline={{ id: "p-1", settings: {} } as unknown as Pipeline}
        stages={[]}
        filtros={{ status: "won" }}
        ordem={null}
        onOrdem={vi.fn()}
        moeda="BRL"
      />,
    );
    expect(screen.getByText("Nenhum negócio com estes filtros.")).toBeTruthy();
  });
});
