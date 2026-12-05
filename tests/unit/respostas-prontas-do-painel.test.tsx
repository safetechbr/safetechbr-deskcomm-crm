/**
 * O bloco "Respostas prontas" do painel lateral da conversa: lista as respostas
 * rápidas com o ícone do tipo (texto, foto, vídeo, áudio) e, no clique, só
 * PREPARA o Composer — entrega o recurso pelo evento de janela, nunca envia.
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { EVENTO_APLICAR_RESPOSTA, type AplicarRespostaDetalhe } from "@/lib/inbox/aplicar-resposta";

const ORG = "11111111-1111-4111-8111-111111111111";
const caminho = (id: string, ext: string) => `${ORG}/templates/${id}/0a0b0c0d-0000-4000-8000-00000000000a.${ext}`;

const LISTA = [
  { id: "t-texto", title: "Saudação", body: "Olá", shortcut: null, owner_user_id: null, midias: [] },
  { id: "t-foto", title: "Tabela", body: "", shortcut: null, owner_user_id: null, midias: [{ storage_path: caminho("t-foto", "jpg"), media_mime: "image/jpeg", media_size_bytes: 1 }] },
  { id: "t-video", title: "Tour do carro", body: "", shortcut: null, owner_user_id: null, midias: [{ storage_path: caminho("t-video", "mp4"), media_mime: "video/mp4", media_size_bytes: 1 }] },
  { id: "t-audio", title: "Boas-vindas", body: "", shortcut: null, owner_user_id: null, midias: [{ storage_path: caminho("t-audio", "ogg"), media_mime: "audio/ogg", media_size_bytes: 1 }] },
];

vi.mock("@/hooks/inbox/useMessageTemplates", () => ({
  useMessageTemplates: () => ({ data: LISTA, isLoading: false }),
}));
vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (texto: string) => texto }));

import { RespostasProntasDoPainel } from "@/components/inbox/RespostasProntasDoPainel";

beforeEach(() => {
  window.localStorage.clear();
});

describe("RespostasProntasDoPainel", () => {
  it("lista cada resposta com o tipo dela", () => {
    render(<RespostasProntasDoPainel />);
    const lista = screen.getByRole("list", { name: "Respostas prontas" });
    expect(within(lista).getByRole("button", { name: "Texto: Saudação" })).toBeTruthy();
    expect(within(lista).getByRole("button", { name: "Foto: Tabela" })).toBeTruthy();
    expect(within(lista).getByRole("button", { name: "Vídeo: Tour do carro" })).toBeTruthy();
    expect(within(lista).getByRole("button", { name: "Áudio: Boas-vindas" })).toBeTruthy();
  });

  it("clique entrega o recurso ao Composer pelo evento, sem enviar", () => {
    const recebidos: AplicarRespostaDetalhe[] = [];
    const ouvir = (e: Event) => recebidos.push((e as CustomEvent<AplicarRespostaDetalhe>).detail);
    window.addEventListener(EVENTO_APLICAR_RESPOSTA, ouvir);
    render(<RespostasProntasDoPainel />);

    fireEvent.click(screen.getByRole("button", { name: "Áudio: Boas-vindas" }));

    window.removeEventListener(EVENTO_APLICAR_RESPOSTA, ouvir);
    expect(recebidos.map((d) => d.recurso.id)).toEqual(["t-audio"]);
  });

  it("'Gerenciar' leva à tela de Respostas rápidas", () => {
    render(<RespostasProntasDoPainel />);
    expect(screen.getByRole("link", { name: "Gerenciar" }).getAttribute("href")).toBe("/app/templates");
  });

  it("recolher esconde a lista", () => {
    render(<RespostasProntasDoPainel />);
    fireEvent.click(screen.getByRole("button", { name: /respostas prontas/i, expanded: true }));
    expect(screen.queryByRole("list", { name: "Respostas prontas" })).toBeNull();
  });
});
