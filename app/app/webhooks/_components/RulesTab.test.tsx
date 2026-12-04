/**
 * O empty state da aba Automações (spec crm-automacao-fluxos, P3): explica o
 * primeiro fluxo em português de operação — Quando / Se / Então, o exemplo, e
 * que a automação nasce pausada — sem jargão de API.
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

import { IdiomaProvider } from "@/lib/i18n/IdiomaProvider";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ setQueryData: vi.fn(), invalidateQueries: vi.fn() }) }));
vi.mock("@/hooks/webhooks/useAutomationRules", () => ({
  useAutomationRules: () => ({ data: { data: [] }, isLoading: false }),
  useUpdateAutomationRule: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteAutomationRule: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("./RuleEditor", () => ({ RuleEditor: () => null }));

import { RulesTab } from "./RulesTab";

function montar(locale: "pt-BR" | "es") {
  return render(
    <IdiomaProvider locale={locale}>
      <RulesTab />
    </IdiomaProvider>,
  );
}

describe("RulesTab — lista vazia", () => {
  it("explica Quando / Se / Então, dá o exemplo e diz que nasce pausada", () => {
    montar("pt-BR");
    expect(screen.getByText("Crie sua primeira automação")).toBeTruthy();
    const passos = screen.getByTestId("empty-passos").textContent ?? "";
    expect(passos).toContain("Quando");
    expect(passos).toContain("Se");
    expect(passos).toContain("Então");
    expect(screen.getByText(/Ex\.: quando entrar um contato novo/)).toBeTruthy();
    expect(screen.getByText(/Ela nasce pausada/)).toBeTruthy();
  });

  it("não usa jargão de API", () => {
    const { container } = montar("pt-BR");
    expect(container.textContent ?? "").not.toMatch(/webhook|trigger|payload|event_log|n8n/i);
  });

  it("mantém os dois caminhos de criar", () => {
    montar("pt-BR");
    expect(screen.getByRole("button", { name: /Nova automação/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Montar no designer/ })).toBeTruthy();
  });

  it("em espanhol, o texto novo está traduzido", () => {
    montar("es");
    expect(screen.getByText(/Nace en pausa/)).toBeTruthy();
    expect(screen.queryByText(/Ela nasce pausada/)).toBeNull();
  });
});
