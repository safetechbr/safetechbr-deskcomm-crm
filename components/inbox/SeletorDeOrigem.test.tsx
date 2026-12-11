import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { ChipDeOrigem } from "./ChipDeOrigem";
import { SeletorDeOrigem } from "./SeletorDeOrigem";

const catalogo = {
  current: [] as Array<{
    id: string;
    nome: string;
    cor: string | null;
    tipo: string;
    nova: boolean;
    ativa: boolean;
  }>,
};

vi.mock("@/hooks/auth/AuthProvider", () => ({
  useAuth: () => ({ activeOrg: { orgId: "o1", role: "manager" } }),
}));
vi.mock("@/hooks/inbox/useContactOrigins", () => ({
  useContactOrigins: () => ({ data: catalogo.current }),
}));

const COROLLA = {
  id: "o-corolla",
  nome: "Corolla 2020",
  cor: null,
  tipo: "frase",
  nova: false,
  ativa: true,
};
const FEIRAO = {
  id: "o-feirao",
  nome: "Feirão de dezembro",
  cor: "#aa3300",
  tipo: "anuncio_meta",
  nova: true,
  ativa: true,
};

function montar(value: string | undefined, onChange = vi.fn()) {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <SeletorDeOrigem value={value} onChange={onChange} />
    </QueryClientProvider>,
  );
  return onChange;
}

// jsdom não implementa captura de ponteiro; o gatilho do Select do Radix lê
// `hasPointerCapture` antes de abrir (mesmo remédio dos outros seletores).
beforeAll(() => {
  const proto = window.HTMLElement.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.setPointerCapture ??= () => undefined;
  proto.releasePointerCapture ??= () => undefined;
  proto.scrollIntoView ??= () => undefined;
});

beforeEach(() => {
  catalogo.current = [COROLLA, FEIRAO];
});
afterEach(() => cleanup());

describe("SeletorDeOrigem", () => {
  it("lista as origens do catálogo e escolhe uma", async () => {
    const user = userEvent.setup();
    const onChange = montar(undefined);
    await user.click(screen.getByRole("combobox", { name: "Filtrar por origem" }));
    expect(screen.getByRole("option", { name: "Todas as origens" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "Sem origem identificada" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "Feirão de dezembro" })).toBeTruthy();
    await user.click(screen.getByRole("option", { name: "Corolla 2020" }));
    expect(onChange).toHaveBeenCalledWith("o-corolla");
  });

  it("'Sem origem identificada' manda o valor especial; 'Todas' limpa o filtro", async () => {
    const user = userEvent.setup();
    const onChange = montar("o-corolla");
    await user.click(screen.getByRole("combobox", { name: "Filtrar por origem" }));
    await user.click(screen.getByRole("option", { name: "Sem origem identificada" }));
    expect(onChange).toHaveBeenLastCalledWith("sem_origem");
    await user.click(screen.getByRole("combobox", { name: "Filtrar por origem" }));
    await user.click(screen.getByRole("option", { name: "Todas as origens" }));
    expect(onChange).toHaveBeenLastCalledWith(undefined);
  });

  it("sem nenhuma origem cadastrada e sem filtro ativo, o seletor nem aparece", () => {
    catalogo.current = [];
    montar(undefined);
    expect(screen.queryByRole("combobox", { name: "Filtrar por origem" })).toBeNull();
  });

  it("com filtro ativo e catálogo vazio, o seletor aparece para poder limpar", () => {
    catalogo.current = [];
    montar("sem_origem");
    expect(screen.getByRole("combobox", { name: "Filtrar por origem" })).toBeTruthy();
  });
});

describe("ChipDeOrigem", () => {
  it("mostra o nome da origem, com o nome inteiro no title", () => {
    render(<ChipDeOrigem origem={FEIRAO} />);
    const chip = screen.getByTestId("chip-de-origem");
    expect(chip.textContent).toBe("Feirão de dezembro");
    expect(chip.getAttribute("title")).toBe("Feirão de dezembro");
  });
});
