import * as React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  role: "agent" as string,
  leitura: { data: undefined as unknown, isError: false },
  mover: vi.fn(),
}));

vi.mock("@/hooks/auth/AuthProvider", () => ({
  useAuth: () => ({ activeOrg: { orgId: "o1", name: "Org", role: h.role } }),
}));
vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (s: string) => s }));
vi.mock("@/hooks/inbox/useNegocioDaConversa", () => ({
  useNegocioDaConversa: () => h.leitura,
  chaveDoResumoDoContato: (id: string) => ["crm-summary", id],
}));
vi.mock("@/hooks/inbox/useMoverEtapaDoNegocio", () => ({
  useMoverEtapaDoNegocio: () => ({ mover: h.mover, pending: false }),
}));
vi.mock("@/components/kanban/LoseLeadDialog", () => ({
  LoseLeadDialog: ({ open, leadId }: { open: boolean; leadId?: string }) =>
    open ? <div data-testid="dialogo-de-perda">{leadId}</div> : null,
}));

import { EtapaChip } from "./EtapaChip";

const ETAPAS = [
  { id: "e1", name: "Novo", is_won: false, is_lost: false },
  { id: "e2", name: "Negociando", is_won: false, is_lost: false },
  { id: "e3", name: "Perdido", is_won: false, is_lost: true },
];
const NEGOCIO = {
  id: "lead-1",
  status: "open",
  pipeline_id: "p1",
  stage_id: "e1",
  etapas_do_funil: ETAPAS,
};
const movivel = { ok: true, negocio: NEGOCIO, etapas: ETAPAS, etapaAtual: ETAPAS[0] };

function montar() {
  const qc = new QueryClient();
  return render(
    <QueryClientProvider client={qc}>
      <EtapaChip contactId="c1" />
    </QueryClientProvider>,
  );
}

describe("EtapaChip", () => {
  beforeEach(() => {
    h.role = "agent";
    h.leitura = { data: movivel, isError: false };
    h.mover.mockReset();
    h.mover.mockResolvedValue("movido");
  });

  it("com um negócio aberto, mostra a etapa atual", () => {
    montar();
    expect(screen.getByTestId("inbox-etapa-chip").textContent).toContain("Novo");
  });

  it.each([
    ["sem negócio", { ok: false, motivo: "sem_negocio" }],
    ["vários negócios", { ok: false, motivo: "varios_negocios" }],
    ["sem etapas", { ok: false, motivo: "sem_etapas" }],
    ["ainda lendo", undefined],
  ])("%s: não renderiza nada", (_nome, data) => {
    h.leitura = { data, isError: false };
    const { container } = montar();
    expect(container.firstChild).toBeNull();
  });

  it("erro de leitura: não renderiza nada (não inventa etapa)", () => {
    h.leitura = { data: undefined, isError: true };
    const { container } = montar();
    expect(container.firstChild).toBeNull();
  });

  it("viewer não vê o chip", () => {
    h.role = "viewer";
    const { container } = montar();
    expect(container.firstChild).toBeNull();
  });

  it("escolher uma etapa move o negócio para ela", async () => {
    const user = userEvent.setup();
    montar();
    await user.click(screen.getByTestId("inbox-etapa-chip"));
    await user.click(await screen.findByTestId("inbox-etapa-opcao-e2"));
    await waitFor(() => expect(h.mover).toHaveBeenCalledWith("e2"));
  });

  it("a lista marca a etapa atual", async () => {
    const user = userEvent.setup();
    montar();
    await user.click(screen.getByTestId("inbox-etapa-chip"));
    const atual = await screen.findByTestId("inbox-etapa-opcao-e1");
    expect(atual.closest("[role=option]")?.getAttribute("aria-selected")).toBe("true");
    const outra = screen.getByTestId("inbox-etapa-opcao-e2");
    expect(outra.closest("[role=option]")?.getAttribute("aria-selected")).toBe("false");
  });

  it("etapa de perda: o mover pede o motivo e o diálogo de perda abre", async () => {
    h.mover.mockResolvedValue("precisa_motivo");
    const user = userEvent.setup();
    montar();
    await user.click(screen.getByTestId("inbox-etapa-chip"));
    await user.click(await screen.findByTestId("inbox-etapa-opcao-e3"));
    expect((await screen.findByTestId("dialogo-de-perda")).textContent).toBe("lead-1");
  });
});
