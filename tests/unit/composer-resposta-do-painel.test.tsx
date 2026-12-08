/**
 * O painel lateral entrega a resposta pronta ao MESMO `applyTemplate` da barra
 * (evento de janela), e o áudio que veio de resposta pronta sai com a duração
 * em `simular_gravacao_ms` — é o que faz o servidor mostrar "gravando áudio…".
 * Mesmo andaime de `composer-legenda-so-onde-chega.test.tsx`.
 */
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { aplicarRespostaNoComposer } from "@/lib/inbox/aplicar-resposta";

const sendMock = vi.fn();
const uploadMock = vi.fn();
const getMock = vi.fn();
const fetchMock = vi.fn();

const ORG = "11111111-1111-4111-8111-111111111111";
const SO_AUDIO_ID = "dddddddd-1111-4111-8111-111111111111";
const AUDIO_IMAGEM_ID = "eeeeeeee-2222-4222-8222-222222222222";
const IMAGEM_AUDIO_ID = "ffffffff-3333-4333-8333-333333333333";

const audio = (id: string) => ({
  storage_path: `${ORG}/templates/${id}/0a0b0c0d-0000-4000-8000-00000000000a.ogg`,
  media_mime: "audio/ogg",
  media_size_bytes: 1234,
});
const imagem = (id: string) => ({
  storage_path: `${ORG}/templates/${id}/0a0b0c0d-0000-4000-8000-00000000000b.jpg`,
  media_mime: "image/jpeg",
  media_size_bytes: 4321,
});

const RECURSOS = [
  {
    id: SO_AUDIO_ID,
    title: "Áudio com recado",
    body: "Ouve o áudio, {{primeiro_nome}}",
    shortcut: null,
    owner_user_id: null,
    midias: [audio(SO_AUDIO_ID)],
  },
  {
    id: AUDIO_IMAGEM_ID,
    title: "Áudio e tabela",
    body: "Segue a tabela",
    shortcut: null,
    owner_user_id: null,
    midias: [audio(AUDIO_IMAGEM_ID), imagem(AUDIO_IMAGEM_ID)],
  },
  {
    id: IMAGEM_AUDIO_ID,
    title: "Tabela e áudio",
    body: "Olha a tabela",
    shortcut: null,
    owner_user_id: null,
    midias: [imagem(IMAGEM_AUDIO_ID), audio(IMAGEM_AUDIO_ID)],
  },
];

vi.mock("@/hooks/inbox/useSendMessage", () => ({
  useSendMessage: () => ({ mutate: sendMock, isPending: false }),
}));
vi.mock("@/hooks/inbox/useCreateNote", () => ({
  useCreateNote: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/hooks/inbox/useUploadMedia", () => ({
  useUploadMedia: () => ({ mutateAsync: uploadMock, isPending: false }),
}));
vi.mock("@/hooks/inbox/useMessageTemplates", () => ({
  useMessageTemplates: () => ({ data: RECURSOS, isLoading: false }),
}));
vi.mock("@/hooks/inbox/useDraftReply", () => ({
  useDraftReply: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/lib/api/client", () => ({
  apiClient: {
    post: vi.fn(),
    get: (...args: unknown[]) => getMock(...args) as Promise<unknown>,
  },
}));
vi.mock("@/hooks/auth/AuthProvider", () => ({
  usePermission: () => true,
  // A escolha de contato do Composer lê o país da organização (o exemplo do telefone); sem organização, o Brasil.
  usePaisDaOrgAtiva: () => null,
}));

vi.mock("@/lib/inbox/duracao-do-audio", () => ({
  duracaoDoAudioMs: vi.fn(async () => 8000),
}));

import { Composer } from "@/components/inbox/Composer";

const CONV = "aaaaaaaa-3333-4000-8000-000000000001";

function renderComposer() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <Composer conversationId={CONV} contactName="Ana" />
    </QueryClientProvider>,
  );
}

/** O que cada `send.mutate` levou, na ordem: o tipo do anexo e o `body`. */
function enviados() {
  return sendMock.mock.calls.map(([dados]) => {
    const { type, simular_gravacao_ms } = dados as { type: string; simular_gravacao_ms?: number };
    return { type, simular_gravacao_ms };
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  getMock.mockResolvedValue({ data: [], meta: { has_more: false } });
  fetchMock.mockResolvedValue({
    ok: true,
    blob: async () => new Blob([new Uint8Array([1, 2, 3])], { type: "application/octet-stream" }),
  });
  vi.stubGlobal("fetch", fetchMock);
  uploadMock.mockImplementation(async ({ file }: { file: File }) => ({
    kind: file.type.startsWith("audio/") ? "audio" : "image",
    storage_path: `${ORG}/conv/${file.name}`,
    media_mime: file.type,
    media_size_bytes: file.size,
  }));
  sendMock.mockImplementation((_dados: unknown, opcoes?: { onSuccess?: () => void }) => {
    opcoes?.onSuccess?.();
  });
});

describe("Composer: resposta pronta vinda do painel e áudio que parece gravado na hora", () => {
  it("o evento do painel prepara o campo com o texto, sem enviar", async () => {
    renderComposer();

    await act(async () => {
      aplicarRespostaNoComposer({ id: "t-1", title: "Saudação", body: "Olá, {{primeiro_nome}}" });
    });

    expect(screen.getByLabelText(/mensagem/i)).toHaveValue("Olá, Ana");
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("áudio de resposta pronta leva a duração; a imagem da mesma fila não", async () => {
    renderComposer();

    await act(async () => {
      aplicarRespostaNoComposer(RECURSOS[1]!);
    });
    const fila = await screen.findByRole("dialog");
    await act(async () => {
      fireEvent.click(within(fila).getByRole("button", { name: "Enviar" }));
    });

    expect(enviados()).toEqual([
      { type: "audio", simular_gravacao_ms: 8000 },
      { type: "image", simular_gravacao_ms: undefined },
    ]);
  });
});
