/**
 * A aba Atividade diz a verdade sobre o Se/Senão (spec crm-automacao-fluxos, P2):
 * qual caminho a condição mandou tomar e o que cada ação dele fez. O run vem do
 * motor (`lib/automation/actions/condicional.ts`), com o formato exato que ele
 * grava em `automation_rule_runs.actions_result`. Run antigo, sem Se/Senão,
 * continua igual.
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";

import { IdiomaProvider } from "@/lib/i18n/IdiomaProvider";
import type { AutomationRuleRunRow } from "@/hooks/webhooks/useAutomationRules";

const runs: { current: AutomationRuleRunRow[] } = { current: [] };

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/webhooks/useAutomationRules", () => ({
  useAutomationRuns: () => ({ data: { data: runs.current }, isLoading: false, refetch: vi.fn(), isRefetching: false }),
  useResendAutomationRun: () => ({ mutate: vi.fn(), isPending: false }),
}));

import { ActivityTab } from "./ActivityTab";

function run(over: Partial<AutomationRuleRunRow>): AutomationRuleRunRow {
  return {
    id: "r1",
    organization_id: "o1",
    rule_id: "x1",
    event_id: "e1",
    status: "success",
    actions_result: [],
    error: null,
    created_at: new Date().toISOString(),
    automation_rules: { name: "Minha automação" },
    ...over,
  };
}

function montar(r: AutomationRuleRunRow, locale: "pt-BR" | "es" = "pt-BR") {
  runs.current = [r];
  return render(
    <IdiomaProvider locale={locale}>
      <ActivityTab />
    </IdiomaProvider>,
  );
}

describe("ActivityTab — Se/Senão", () => {
  it("mostra o caminho tomado e o resultado de cada ação dele", () => {
    montar(
      run({
        actions_result: [
          {
            type: "condicional",
            status: "success",
            detail: {
              ramo: "entao",
              resultados: [
                { type: "add_tag", status: "success" },
                { type: "create_task", status: "success" },
              ],
            },
          },
        ],
      }),
    );
    expect(screen.getByText("Se / Senão")).toBeTruthy();
    expect(screen.getByTestId("caminho-tomado").textContent).toBe("Caminho: Se sim");
    const dentro = within(screen.getByTestId("acoes-do-caminho"));
    expect(dentro.getByText("Adicionar tag")).toBeTruthy();
    expect(dentro.getByText(/Criar tarefa interna/)).toBeTruthy();
  });

  it("o caminho 'senao' aparece como 'Se não'", () => {
    montar(
      run({
        actions_result: [
          { type: "condicional", status: "success", detail: { ramo: "senao", resultados: [{ type: "add_tag", status: "success" }] } },
        ],
      }),
    );
    expect(screen.getByTestId("caminho-tomado").textContent).toBe("Caminho: Se não");
  });

  it("ação que falhou dentro do caminho aparece, e o desvio explica em português", () => {
    montar(
      run({
        status: "failed",
        actions_result: [
          {
            type: "condicional",
            status: "failed",
            error: "acao_do_caminho_nao_saiu",
            detail: { ramo: "entao", resultados: [{ type: "add_tag", status: "failed", error: "boom" }] },
          },
        ],
      }),
    );
    expect(screen.getByText("Uma ação do caminho não saiu. Veja abaixo qual.")).toBeTruthy();
    expect(within(screen.getByTestId("acoes-do-caminho")).getByText("boom")).toBeTruthy();
    // O código cru nunca vai para a tela.
    expect(screen.queryByText("acao_do_caminho_nao_saiu")).toBeNull();
  });

  it("webhook que falhou dentro do caminho não oferece Reenviar (a posição não é alcançável)", () => {
    montar(
      run({
        status: "failed",
        actions_result: [
          {
            type: "condicional",
            status: "failed",
            error: "acao_do_caminho_nao_saiu",
            detail: { ramo: "senao", resultados: [{ type: "call_webhook", status: "failed", error: "HTTP 500" }] },
          },
        ],
      }),
    );
    expect(screen.queryByRole("button", { name: "Reenviar" })).toBeNull();
  });

  it("webhook de topo que falhou continua oferecendo Reenviar", () => {
    montar(run({ status: "failed", actions_result: [{ type: "call_webhook", status: "failed", error: "HTTP 500" }] }));
    expect(screen.getByRole("button", { name: "Reenviar" })).toBeTruthy();
  });

  it("run sem Se/Senão não ganha linha de caminho", () => {
    montar(run({ actions_result: [{ type: "add_tag", status: "success" }] }));
    expect(screen.queryByTestId("caminho-tomado")).toBeNull();
    expect(screen.queryByTestId("acoes-do-caminho")).toBeNull();
    expect(screen.getByText("Adicionar tag")).toBeTruthy();
  });

  it("em espanhol, o caminho vem traduzido", () => {
    montar(
      run({
        actions_result: [{ type: "condicional", status: "success", detail: { ramo: "entao", resultados: [{ type: "add_tag", status: "success" }] } }],
      }),
      "es",
    );
    expect(screen.getByTestId("caminho-tomado").textContent).toBe("Camino: Si sí");
  });
});
