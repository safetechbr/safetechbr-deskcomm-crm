// @vitest-environment jsdom
/**
 * MENSAGENS PRONTAS: um clique ARMA, só o segundo clique ENVIA. Sem o segundo
 * clique nada sai — é a regra "quem manda é um clique humano".
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const enviar = vi.fn(async () => "enviada" as const);
const cancelar = vi.fn();
let andamento: unknown = { fase: "parado" };

vi.mock("@/hooks/inbox/useEnviarMensagemPronta", () => ({
  useEnviarMensagemPronta: () => ({ andamento, enviar, cancelar }),
}));
vi.mock("@/hooks/inbox/useMessageTemplates", () => ({
  useMessageTemplates: () => ({
    data: [
      { id: "t1", title: "Bom dia", body: "Bom dia, {{nome}}!", midias: [] },
      {
        id: "t2",
        title: "Áudio de boas-vindas",
        body: "",
        midias: [{ storage_path: "o/templates/t2/a.ogg", media_mime: "audio/ogg", media_size_bytes: 10 }],
      },
      { id: "t3", title: "Escondida", body: "x", midias: [], mostrar_na_barra: false },
    ],
  }),
}));
vi.mock("@/hooks/auth/AuthProvider", () => ({ useAuth: () => ({ user: { support: null } }) }));
vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (s: string) => s }));
vi.mock("@/hooks/inbox/useBlocoRecolhivel", () => ({
  useBlocoRecolhivel: () => [false, vi.fn()],
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn() }) }));

import { MensagensProntasDaConversa } from "@/components/inbox/MensagensProntasDaConversa";

const conversa = {
  id: "c1",
  status: "open",
  contacts: { name: "Maria", display_name: null },
} as never;

beforeEach(() => {
  enviar.mockClear();
  cancelar.mockClear();
  andamento = { fase: "parado" };
});

describe("MensagensProntasDaConversa", () => {
  it("lista só as da barra, com o tipo de cada uma", () => {
    render(<MensagensProntasDaConversa conversation={conversa} />);
    expect(screen.getAllByTestId("mensagem-pronta")).toHaveLength(2);
    expect(screen.getByText("Bom dia")).toBeTruthy();
    expect(screen.getByText("Áudio")).toBeTruthy();
    expect(screen.queryByText("Escondida")).toBeNull();
  });

  it("o primeiro clique não envia: pede confirmação", () => {
    render(<MensagensProntasDaConversa conversation={conversa} />);
    fireEvent.click(screen.getAllByTestId("mensagem-pronta-enviar")[0]!);
    expect(enviar).not.toHaveBeenCalled();
    expect(screen.getByTestId("mensagem-pronta-confirmar")).toBeTruthy();
  });

  it("o segundo clique envia, com o nome do contato para as variáveis", () => {
    render(<MensagensProntasDaConversa conversation={conversa} />);
    fireEvent.click(screen.getAllByTestId("mensagem-pronta-enviar")[0]!);
    fireEvent.click(screen.getByTestId("mensagem-pronta-confirmar"));
    expect(enviar).toHaveBeenCalledTimes(1);
    const [template, contato] = enviar.mock.calls[0] as unknown as [{ id: string }, { name: string }];
    expect(template.id).toBe("t1");
    expect(contato.name).toBe("Maria");
  });

  it("'Não' desarma sem enviar", () => {
    render(<MensagensProntasDaConversa conversation={conversa} />);
    fireEvent.click(screen.getAllByTestId("mensagem-pronta-enviar")[0]!);
    fireEvent.click(screen.getByText("Não"));
    expect(enviar).not.toHaveBeenCalled();
    expect(screen.queryByTestId("mensagem-pronta-confirmar")).toBeNull();
  });

  it("durante a gravação mostra o status e o botão Cancelar", () => {
    andamento = {
      fase: "esperando",
      templateId: "t2",
      presenca: "recording",
      restanteMs: 7_400,
      totalMs: 10_000,
      parte: 1,
      partes: 1,
    };
    render(<MensagensProntasDaConversa conversation={conversa} />);
    expect(screen.getByTestId("mensagem-pronta-andamento").textContent).toContain("Gravando áudio… 8s");
    fireEvent.click(screen.getByText("Cancelar"));
    expect(cancelar).toHaveBeenCalled();
  });
});
