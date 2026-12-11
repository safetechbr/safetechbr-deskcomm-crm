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
vi.mock("qrcode", () => ({
  default: { toDataURL: vi.fn().mockResolvedValue("data:image/png;base64,AA") },
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

const A: LinhaDeOrigem = {
  id: "a",
  nome: "Anúncio 1",
  cor: null,
  tipo: "anuncio_meta",
  nova: true,
  ativa: true,
  frases: [],
  mensagem_pronta: null,
  clientes: 3,
};
const B: LinhaDeOrigem = {
  id: "b",
  nome: "Corolla",
  cor: "#112233",
  tipo: "frase",
  nova: false,
  ativa: true,
  frases: ["#C20"],
  mensagem_pronta: "Oi #C20",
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

describe("origem por frase", () => {
  it("o cartão da frase mostra as frases e avisa da genérica", async () => {
    const user = userEvent.setup();
    render(<PainelDeOrigens origens={[B]} />);
    const campo = screen.getByLabelText("Frases da origem");
    expect((campo as HTMLInputElement).value).toBe("#C20");
    await user.clear(campo);
    await user.type(campo, "oi");
    expect(screen.getAllByRole("alert").length).toBeGreaterThan(0);
  });

  it("salvar com frases novas manda a lista no PATCH", async () => {
    const user = userEvent.setup();
    render(<PainelDeOrigens origens={[B]} />);
    const campo = screen.getByLabelText("Frases da origem");
    await user.clear(campo);
    await user.type(campo, "#C20, corolla 2020");
    await user.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() =>
      expect(apiClient.patch).toHaveBeenCalledWith(
        "/api/v1/contact-origins/b",
        expect.objectContaining({ frases: ["#C20", "corolla 2020"] }),
      ),
    );
  });

  it("gera o link wa.me e cria a origem com o código como frase", async () => {
    const user = userEvent.setup();
    render(<PainelDeOrigens origens={[]} />);
    await user.type(screen.getByLabelText("Nome da nova origem"), "Corolla 2020");
    expect((screen.getByLabelText("Código curto") as HTMLInputElement).value).toBe("#C20");
    await user.type(screen.getByPlaceholderText("(11) 99999-9999"), "11999999999");
    expect(screen.getByTestId("link-wame").textContent).toContain(
      "https://wa.me/5511999999999?text=",
    );
    await user.click(screen.getByRole("button", { name: "Criar origem" }));
    await waitFor(() => expect(apiClient.post).toHaveBeenCalledTimes(1));
    expect(apiClient.post).toHaveBeenCalledWith(
      "/api/v1/contact-origins",
      expect.objectContaining({ nome: "Corolla 2020", frases: ["#C20"] }),
    );
  });
});
