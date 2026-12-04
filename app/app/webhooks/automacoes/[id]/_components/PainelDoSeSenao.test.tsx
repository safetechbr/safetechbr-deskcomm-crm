import type { ComponentProps } from "react";
/**
 * O Se/Senão é UMA caixa: o cartão mostra os dois caminhos e o painel edita a
 * condição e as duas listas. A régua é o que a pessoa lê na tela.
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";

import { IdiomaProvider } from "@/lib/i18n/IdiomaProvider";
import type { AcaoDaRegra } from "@/lib/automation/desenho-da-regra";
import type { DadosNaTela } from "./CaixaDaAutomacao";

vi.mock("@xyflow/react", () => ({
  Handle: () => null,
  Position: { Top: "top", Right: "right", Bottom: "bottom", Left: "left" },
}));
vi.mock("@/hooks/webhooks/useWebhookSources", () => ({
  usePipelines: () => ({ data: { data: [] } }),
  usePipelineStages: () => ({ data: { data: { stages: [] } } }),
  useWebhookSources: () => ({ data: { data: [] } }),
}));
window.HTMLElement.prototype.scrollIntoView = vi.fn();
window.HTMLElement.prototype.hasPointerCapture = vi.fn(() => false);
window.HTMLElement.prototype.setPointerCapture = vi.fn();
window.HTMLElement.prototype.releasePointerCapture = vi.fn();

import { CaixaDaAutomacao } from "./CaixaDaAutomacao";
import { PainelDoSeSenao } from "./PainelDoSeSenao";

const tag = (t: string) => ({ type: "add_tag", config: { tags: [t] } });
const SE_SENAO: AcaoDaRegra = {
  type: "condicional",
  config: {
    conditions: [{ field: "lead.title", op: "eq", value: "X" }],
    entao: [tag("A")],
    senao: [tag("B"), tag("C")],
  },
};

function painel(acao: AcaoDaRegra, onAcao = vi.fn()) {
  render(
    <IdiomaProvider locale="pt-BR">
      <PainelDoSeSenao acao={acao} evento="lead.created" onAcao={onAcao} />
    </IdiomaProvider>,
  );
  return onAcao;
}

describe("Se/Senão — cartão", () => {
  it("mostra o que cada caminho faz, numa caixa só", () => {
    const dados: DadosNaTela = { kind: "acao", acao: SE_SENAO };
    render(
      <IdiomaProvider locale="pt-BR">
        <CaixaDaAutomacao
          {...({ id: "c1", data: dados, type: "acao", dragging: false, zIndex: 0, selectable: true, deletable: true, selected: false, draggable: true, isConnectable: true, positionAbsoluteX: 0, positionAbsoluteY: 0 } as unknown as ComponentProps<typeof CaixaDaAutomacao>)}
        />
      </IdiomaProvider>,
    );
    expect(screen.getByText("Se / Senão")).toBeTruthy();
    expect(screen.getByTestId("caixa-c1-entao").textContent).toContain("Adicionar tag");
    expect(screen.getByTestId("caixa-c1-senao").textContent).toContain("Adicionar tag, Adicionar tag");
  });

  it("caminho sem ação diz 'nenhuma ação'", () => {
    const dados: DadosNaTela = { kind: "acao", acao: { type: "condicional", config: { conditions: [], entao: [], senao: [] } } };
    render(
      <IdiomaProvider locale="pt-BR">
        <CaixaDaAutomacao
          {...({ id: "c2", data: dados, type: "acao", dragging: false, zIndex: 0, selectable: true, deletable: true, selected: false, draggable: true, isConnectable: true, positionAbsoluteX: 0, positionAbsoluteY: 0 } as unknown as ComponentProps<typeof CaixaDaAutomacao>)}
        />
      </IdiomaProvider>,
    );
    expect(screen.getByTestId("caixa-c2-entao").textContent).toContain("nenhuma ação");
  });
});

describe("Se/Senão — painel", () => {
  it("desenha a condição e as duas listas de ações", () => {
    painel(SE_SENAO);
    expect(screen.getByTestId("caminho-entao")).toBeTruthy();
    expect(screen.getByTestId("caminho-senao")).toBeTruthy();
    expect(within(screen.getByTestId("caminho-entao")).getAllByRole("button", { name: "Remover ação" })).toHaveLength(1);
    expect(within(screen.getByTestId("caminho-senao")).getAllByRole("button", { name: "Remover ação" })).toHaveLength(2);
    expect(screen.getByTestId("condicao-0")).toBeTruthy();
  });

  it("remover uma ação do caminho 'Se não' grava só aquele caminho", () => {
    const onAcao = painel(SE_SENAO);
    fireEvent.click(within(screen.getByTestId("caminho-senao")).getAllByRole("button", { name: "Remover ação" })[0]!);
    const gravada = onAcao.mock.calls[0]![0] as AcaoDaRegra;
    const config = gravada.config as { entao: unknown[]; senao: unknown[] };
    expect(config.entao).toHaveLength(1);
    expect(config.senao).toEqual([tag("C")]);
  });

  it("adicionar condição não perde a linha nova, que ainda está vazia", () => {
    const onAcao = painel(SE_SENAO);
    fireEvent.click(screen.getByRole("button", { name: /Adicionar condição/ }));
    expect(screen.getByTestId("condicao-1")).toBeTruthy();
    // A linha vazia não vai para a API: só a completa é gravada.
    const config = (onAcao.mock.calls.at(-1)![0] as AcaoDaRegra).config as { conditions: unknown[] };
    expect(config.conditions).toHaveLength(1);
  });

  it("condição em grupo não é editada: avisa e deixa como está", () => {
    painel({ type: "condicional", config: { ...SE_SENAO.config, conditions: { any: [{ field: "lead.title", op: "eq", value: "X" }] } } });
    expect(screen.getByRole("note").textContent).toContain("é um grupo");
    expect(screen.queryByTestId("condicao-0")).toBeNull();
  });
});
