/**
 * O menu de visões da Lista (V8): salvar, abrir, renomear, apagar e o AVISO de
 * critério que sumiu. Os hooks de dados são dublados; o que se mede é o
 * comportamento do menu: o que ele escreve na URL (`onAplicar`) e o que pede ao
 * servidor.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { VisaoSalva } from "@/hooks/kanban/useVisoesSalvas";

import { MenuDeVisoes } from "./MenuDeVisoes";

const h = vi.hoisted(() => ({
  visoes: [] as unknown[],
  membros: undefined as unknown,
  agentes: undefined as unknown,
  salvar: vi.fn(),
  renomear: vi.fn(),
  apagar: vi.fn(),
}));

vi.mock("@/hooks/kanban/useVisoesSalvas", () => ({
  useVisoesSalvas: () => ({ data: h.visoes }),
  useSalvarVisao: () => ({ mutate: h.salvar, isPending: false }),
  useRenomearVisao: () => ({ mutate: h.renomear }),
  useApagarVisao: () => ({ mutate: h.apagar }),
}));
vi.mock("@/hooks/inbox/useAssignableMembers", () => ({
  useAssignableMembers: () => ({ data: h.membros }),
}));
vi.mock("@/hooks/kanban/useAssignableAgents", () => ({
  useAssignableAgents: () => ({ data: h.agentes }),
}));

const visao = (id: string, name: string, over: Partial<VisaoSalva> = {}): VisaoSalva => ({
  id,
  name,
  definition: { filtros: { status: "open" }, ordem: null },
  descartados: [],
  created_at: "2026-12-03T10:00:00Z",
  updated_at: "2026-12-03T10:00:00Z",
  ...over,
});

function montar(filtros = {}, ordem: { coluna: "valor"; direcao: "desc" } | null = null) {
  const onAplicar = vi.fn();
  render(<MenuDeVisoes pipelineId="p-1" filtros={filtros} ordem={ordem} onAplicar={onAplicar} />);
  return { onAplicar };
}
const abrirMenu = () => userEvent.click(screen.getByTestId("lista-visoes"));

beforeEach(() => {
  vi.clearAllMocks();
  h.visoes = [];
  h.membros = [{ user_id: "u-1", full_name: "Ana" }];
  h.agentes = [{ agent_id: "a-1", name: "Bot", version_number: 1 }];
});

describe("MenuDeVisoes", () => {
  it("sem visão salva, diz isso em vez de mostrar lista vazia", async () => {
    montar();
    await abrirMenu();
    expect(screen.getByTestId("visoes-vazio")).toBeTruthy();
  });

  it("⭐ abrir uma visão escreve filtros E ordem de uma vez", async () => {
    h.visoes = [
      visao("v1", "Só abertos", {
        definition: { filtros: { status: "open" }, ordem: { coluna: "valor", direcao: "desc" } },
      }),
    ];
    const { onAplicar } = montar();
    await abrirMenu();
    await userEvent.click(screen.getByTestId("visao-abrir-v1"));
    expect(onAplicar).toHaveBeenCalledWith(
      { status: "open" },
      { coluna: "valor", direcao: "desc" },
    );
    expect(screen.queryByTestId("visao-aviso")).toBeNull();
  });

  it("⭐ responsável que saiu do time: a visão ABRE sem ele e o aviso NOMEIA o critério", async () => {
    h.visoes = [
      visao("v1", "Da Maria", {
        definition: { filtros: { owner: "u-morto", status: "open" }, ordem: null },
      }),
    ];
    const { onAplicar } = montar();
    await abrirMenu();
    await userEvent.click(screen.getByTestId("visao-abrir-v1"));
    expect(onAplicar).toHaveBeenCalledWith({ status: "open" }, null);
    const aviso = screen.getByTestId("visao-aviso");
    expect(aviso.textContent).toContain("Responsável");
    expect(aviso.textContent).toContain("Da Maria");
  });

  it("agente arquivado também é descartado com aviso", async () => {
    h.visoes = [
      visao("v1", "Do bot", { definition: { filtros: { owner: "agent:a-morto" }, ordem: null } }),
    ];
    const { onAplicar } = montar();
    await abrirMenu();
    await userEvent.click(screen.getByTestId("visao-abrir-v1"));
    expect(onAplicar).toHaveBeenCalledWith({}, null);
    expect(screen.getByTestId("visao-aviso")).toBeTruthy();
  });

  it("responsável que ainda existe passa sem aviso", async () => {
    h.visoes = [visao("v1", "Da Ana", { definition: { filtros: { owner: "u-1" }, ordem: null } })];
    const { onAplicar } = montar();
    await abrirMenu();
    await userEvent.click(screen.getByTestId("visao-abrir-v1"));
    expect(onAplicar).toHaveBeenCalledWith({ owner: "u-1" }, null);
    expect(screen.queryByTestId("visao-aviso")).toBeNull();
  });

  it("lista de pessoas ainda não carregada: NÃO descarta o responsável (não ler não é sumir)", async () => {
    h.membros = undefined;
    h.visoes = [visao("v1", "Da Ana", { definition: { filtros: { owner: "u-1" }, ordem: null } })];
    const { onAplicar } = montar();
    await abrirMenu();
    await userEvent.click(screen.getByTestId("visao-abrir-v1"));
    expect(onAplicar).toHaveBeenCalledWith({ owner: "u-1" }, null);
    expect(screen.queryByTestId("visao-aviso")).toBeNull();
  });

  it("critério que o SERVIDOR não conseguiu ler também é dito", async () => {
    h.visoes = [visao("v1", "Antiga", { descartados: ["valor_min"] })];
    montar();
    await abrirMenu();
    await userEvent.click(screen.getByTestId("visao-abrir-v1"));
    expect(screen.getByTestId("visao-aviso").textContent).toContain("Valor mínimo");
  });

  it("a visão que bate com o que está na tela fica marcada como ativa", async () => {
    h.visoes = [
      visao("v1", "Só abertos"),
      visao("v2", "Ganhos", { definition: { filtros: { status: "won" }, ordem: null } }),
    ];
    montar({ status: "open" });
    await abrirMenu();
    expect(screen.getByTestId("visao-abrir-v1").getAttribute("aria-current")).toBe("true");
    expect(screen.getByTestId("visao-abrir-v2").getAttribute("aria-current")).toBeNull();
  });

  describe("salvar", () => {
    it("⭐ salva o que está na tela com o nome; `hoje` e `moeda` ficam de fora", async () => {
      montar(
        { status: "open", hoje: "2026-12-03", moeda: "BRL" },
        { coluna: "valor", direcao: "desc" },
      );
      await abrirMenu();
      fireEvent.change(screen.getByLabelText("Nome da visão"), {
        target: { value: "  Maiores abertos " },
      });
      await userEvent.click(screen.getByTestId("visao-salvar"));
      expect(h.salvar).toHaveBeenCalledTimes(1);
      expect(h.salvar.mock.calls[0]![0]).toEqual({
        name: "Maiores abertos",
        definition: { filtros: { status: "open" }, ordem: { coluna: "valor", direcao: "desc" } },
      });
    });

    it("sem filtro nem ordem não há o que salvar: o botão fica desligado e explica", async () => {
      montar();
      await abrirMenu();
      fireEvent.change(screen.getByLabelText("Nome da visão"), { target: { value: "Nada" } });
      expect((screen.getByTestId("visao-salvar") as HTMLButtonElement).disabled).toBe(true);
    });

    it("sem nome o botão fica desligado", async () => {
      montar({ status: "open" });
      await abrirMenu();
      expect((screen.getByTestId("visao-salvar") as HTMLButtonElement).disabled).toBe(true);
    });

    it("no limite de 20, não deixa salvar e diz por quê", async () => {
      h.visoes = Array.from({ length: 20 }, (_, i) => visao(`v${i}`, `Visão ${i}`));
      montar({ status: "open" });
      await abrirMenu();
      expect((screen.getByLabelText("Nome da visão") as HTMLInputElement).disabled).toBe(true);
      expect(screen.getByText(/Você já tem 20 visões/)).toBeTruthy();
    });
  });

  describe("renomear", () => {
    it("Enter confirma o nome novo; Esc desiste", async () => {
      h.visoes = [visao("v1", "Antigo")];
      montar();
      await abrirMenu();
      await userEvent.click(screen.getByTestId("visao-renomear-v1"));
      const campo = screen.getByLabelText("Novo nome da visão");
      fireEvent.change(campo, { target: { value: "Novo nome" } });
      fireEvent.keyDown(campo, { key: "Enter" });
      expect(h.renomear).toHaveBeenCalledWith({ id: "v1", name: "Novo nome" });

      h.renomear.mockClear();
      await userEvent.click(screen.getByTestId("visao-renomear-v1"));
      const outro = screen.getByLabelText("Novo nome da visão");
      fireEvent.change(outro, { target: { value: "Desisti" } });
      fireEvent.keyDown(outro, { key: "Escape" });
      expect(h.renomear).not.toHaveBeenCalled();
    });
  });

  describe("apagar", () => {
    it("⭐ o clique da lixeira só ABRE a confirmação, que nomeia a visão; nada é apagado ainda", async () => {
      h.visoes = [visao("v1", "Só abertos")];
      montar();
      await abrirMenu();
      await userEvent.click(screen.getByTestId("visao-apagar-v1"));
      expect(h.apagar).not.toHaveBeenCalled();
      expect(screen.getByText(/Só abertos/, { selector: "h2" })).toBeTruthy();
    });

    it("confirmar apaga; cancelar não", async () => {
      h.visoes = [visao("v1", "Só abertos")];
      montar();
      await abrirMenu();
      await userEvent.click(screen.getByTestId("visao-apagar-v1"));
      await userEvent.click(screen.getByText("Cancelar"));
      expect(h.apagar).not.toHaveBeenCalled();

      // O diálogo fecha o menu por trás (foco fora): reabre para tentar de novo.
      if (!screen.queryByTestId("visao-apagar-v1")) await abrirMenu();
      await userEvent.click(screen.getByTestId("visao-apagar-v1"));
      await userEvent.click(screen.getByTestId("visao-apagar-confirmar"));
      expect(h.apagar).toHaveBeenCalledWith("v1");
    });
  });
});
