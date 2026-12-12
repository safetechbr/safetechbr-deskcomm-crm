import * as React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  role: "agent" as string,
  leitura: { data: undefined as unknown, isError: false },
  mover: vi.fn(),
  toastInfo: vi.fn(),
}));

vi.mock("@/hooks/auth/AuthProvider", () => ({
  useAuth: () => ({ activeOrg: { orgId: "o1", name: "Org", role: h.role } }),
}));
vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (s: string) => s }));
vi.mock("sonner", () => ({ toast: { info: h.toastInfo, success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/inbox/useNegocioDaConversa", () => ({
  useNegocioDaConversa: () => h.leitura,
  chaveDoResumoDoContato: (id: string) => ["crm-summary", id],
}));
vi.mock("@/hooks/inbox/useMoverEtapaDoNegocio", () => ({
  useMoverEtapaDoNegocio: () => ({ mover: h.mover, pending: false }),
}));
vi.mock("@/components/kanban/LoseLeadDialog", () => ({
  LoseLeadDialog: ({
    open,
    onOpenChange,
  }: {
    open: boolean;
    onOpenChange: (v: boolean) => void;
  }) =>
    open ? (
      <div data-testid="dialogo-de-perda">
        <button type="button" onClick={() => onOpenChange(false)}>
          cancelar-perda
        </button>
      </div>
    ) : null,
}));

import { PaletaDeEtapas } from "./PaletaDeEtapas";

const ETAPAS = [
  { id: "e1", name: "Novo", is_won: false, is_lost: false },
  { id: "e2", name: "Negociação", is_won: false, is_lost: false },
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

function montar(open = true) {
  const onOpenChange = vi.fn();
  const qc = new QueryClient();
  render(
    <QueryClientProvider client={qc}>
      <PaletaDeEtapas contactId="c1" open={open} onOpenChange={onOpenChange} />
    </QueryClientProvider>,
  );
  return { onOpenChange };
}

describe("PaletaDeEtapas", () => {
  beforeEach(() => {
    h.role = "agent";
    h.leitura = { data: movivel, isError: false };
    h.mover.mockReset();
    h.mover.mockResolvedValue("movido");
    h.toastInfo.mockReset();
  });

  it("fechada, não renderiza nada", () => {
    montar(false);
    expect(screen.queryByTestId("inbox-paleta-de-etapas")).toBeNull();
  });

  it("aberta, lista as etapas na ordem do funil e marca a atual", async () => {
    montar();
    expect(await screen.findByTestId("inbox-paleta-opcao-e1")).toBeTruthy();
    expect(screen.getByTestId("inbox-paleta-opcao-e2")).toBeTruthy();
    expect(screen.getByTestId("inbox-paleta-opcao-e1").textContent).toContain("atual");
  });

  it('digitar "neg" filtra e Enter move para "Negociação" e fecha a paleta', async () => {
    const user = userEvent.setup();
    const { onOpenChange } = montar();
    const busca = await screen.findByTestId("inbox-paleta-busca");
    await user.type(busca, "neg");
    expect(screen.queryByTestId("inbox-paleta-opcao-e1")).toBeNull();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(h.mover).toHaveBeenCalledWith("e2"));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("setas movem o destaque antes do Enter", async () => {
    const user = userEvent.setup();
    montar();
    await screen.findByTestId("inbox-paleta-busca");
    await user.keyboard("{ArrowDown}{Enter}");
    await waitFor(() => expect(h.mover).toHaveBeenCalledWith("e2"));
  });

  it("busca sem resultado mostra o aviso e o Enter não move nada", async () => {
    const user = userEvent.setup();
    montar();
    await user.type(await screen.findByTestId("inbox-paleta-busca"), "zzz");
    expect(screen.getByText("Nenhuma etapa encontrada.")).toBeTruthy();
    await user.keyboard("{Enter}");
    expect(h.mover).not.toHaveBeenCalled();
  });

  it("etapa de perda: a paleta fica aberta atrás do diálogo e só fecha quando ele fecha", async () => {
    h.mover.mockResolvedValue("precisa_motivo");
    const user = userEvent.setup();
    const { onOpenChange } = montar();
    await user.type(await screen.findByTestId("inbox-paleta-busca"), "perd");
    await user.keyboard("{Enter}");
    expect(await screen.findByTestId("dialogo-de-perda")).toBeTruthy();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    await user.click(screen.getByText("cancelar-perda"));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it.each([
    ["sem_negocio", "Esta conversa não tem um negócio aberto no funil."],
    ["varios_negocios", "Há mais de um negócio aberto neste contato. Mova pelo funil."],
    ["sem_etapas", "O funil deste negócio não tem etapas para escolher."],
  ])("%s: não abre, avisa o motivo e se fecha", async (motivo, frase) => {
    h.leitura = { data: { ok: false, motivo }, isError: false };
    const { onOpenChange } = montar();
    await waitFor(() => expect(h.toastInfo).toHaveBeenCalledWith(frase));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("enquanto lê, mostra 'Carregando…' e não avisa nada", async () => {
    h.leitura = { data: undefined, isError: false };
    const { onOpenChange } = montar();
    expect(await screen.findByText("Carregando…")).toBeTruthy();
    expect(h.toastInfo).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("erro de leitura: diz que não conseguiu ler, sem afirmar que não há negócio", async () => {
    h.leitura = { data: undefined, isError: true };
    montar();
    expect((await screen.findByRole("alert")).textContent).toContain("Não consegui ler");
    expect(h.toastInfo).not.toHaveBeenCalled();
  });

  it("viewer: não abre e se fecha", async () => {
    h.role = "viewer";
    const { onOpenChange } = montar();
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(screen.queryByTestId("inbox-paleta-de-etapas")).toBeNull();
  });
});
