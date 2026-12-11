import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { apiClient } from "@/lib/api/client";

import { PainelDeOrigens, type LinhaDeOrigem } from "./_painel";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/api/client", () => ({
  apiClient: {
    get: vi.fn(),
    post: vi.fn().mockResolvedValue({}),
    patch: vi.fn().mockResolvedValue({}),
  },
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

const A: LinhaDeOrigem = {
  id: "a",
  nome: "Anúncio 1",
  cor: null,
  tipo: "anuncio_meta",
  nova: true,
  ativa: true,
  clientes: 3,
};
const B: LinhaDeOrigem = {
  id: "b",
  nome: "Corolla",
  cor: "#112233",
  tipo: "frase",
  nova: false,
  ativa: true,
  clientes: 1,
};

beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

describe("PainelDeOrigens", () => {
  it("mostra tipo, contagem e o selo 'Novo' só na origem criada sozinha", () => {
    render(<PainelDeOrigens origens={[A, B]} />);
    expect(screen.getAllByTestId("origem-cartao")).toHaveLength(2);
    expect(screen.getAllByText("Novo — dê um nome")).toHaveLength(1);
    expect(screen.getByText("Anúncio Facebook/Instagram")).toBeTruthy();
  });

  it("renomear manda só nome e cor para a origem certa", async () => {
    const user = userEvent.setup();
    render(<PainelDeOrigens origens={[A]} />);
    const campo = screen.getByLabelText("Nome da origem");
    await user.clear(campo);
    await user.type(campo, "Feirão");
    await user.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(apiClient.patch).toHaveBeenCalledTimes(1));
    expect(apiClient.patch).toHaveBeenCalledWith(
      "/api/v1/contact-origins/a",
      expect.objectContaining({ nome: "Feirão" }),
    );
  });

  it("sem mudança o botão Salvar fica parado", () => {
    render(<PainelDeOrigens origens={[A]} />);
    expect((screen.getByRole("button", { name: "Salvar" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it("desativar chama o PATCH com ativa=false", async () => {
    const user = userEvent.setup();
    render(<PainelDeOrigens origens={[A]} />);
    await user.click(screen.getByRole("button", { name: "Desativar" }));
    await waitFor(() =>
      expect(apiClient.patch).toHaveBeenCalledWith("/api/v1/contact-origins/a", { ativa: false }),
    );
  });

  it("sem origens, explica em vez de mostrar tela vazia", () => {
    render(<PainelDeOrigens origens={[]} />);
    expect(screen.getByText(/Nenhuma origem ainda/)).toBeTruthy();
  });
});
