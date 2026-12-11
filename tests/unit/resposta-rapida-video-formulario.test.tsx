/**
 * O formulário da resposta rápida de VÍDEO: um MP4 (até 16 MB), legenda opcional,
 * e a mesma disciplina do áudio — recusa antes de criar, e criação desfeita se o
 * upload falha.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  ordem: [] as string[],
  post: vi.fn(),
  patch: vi.fn(),
  del: vi.fn(),
  upload: vi.fn(),
}));

vi.mock("@/lib/api/client", () => ({
  apiClient: {
    post: async (url: string, corpo: unknown) => {
      h.ordem.push("post");
      return h.post(url, corpo);
    },
    patch: async (url: string, corpo: unknown) => {
      h.ordem.push("patch");
      h.patch(url, corpo);
      return { data: {} };
    },
    delete: async (url: string) => {
      h.ordem.push("delete");
      return h.del(url);
    },
  },
}));
vi.mock("@/hooks/templates/useUploadTemplateMedia", () => ({
  useUploadTemplateMedia: () => ({
    isPending: false,
    mutateAsync: async (args: { templateId: string; file: File }) => {
      h.ordem.push(`upload:${args.file.name}`);
      return h.upload(args);
    },
  }),
}));

import { TemplateFormDialog } from "@/app/app/templates/_components/TemplateFormDialog";

const ORG = "11111111-1111-4111-8111-111111111111";
const TPL = "22222222-2222-4222-8222-222222222222";
const video = (n: number) => ({
  storage_path: `${ORG}/templates/${TPL}/0000000${n}-0000-4000-8000-000000000000.mp4`,
  media_mime: "video/mp4",
  media_size_bytes: 3,
});
const arquivo = (nome: string, type: string) => new File([new Uint8Array([1, 2, 3])], nome, { type });

function abrir(template: Record<string, unknown> | null) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TemplateFormDialog open onOpenChange={() => {}} canShare={false} template={template as never} />
    </QueryClientProvider>,
  );
}
const escolherVideo = (file: File) =>
  fireEvent.change(document.getElementById("tpl-video")!, { target: { files: [file] } });

beforeEach(() => {
  h.ordem = [];
  for (const m of [h.post, h.patch, h.del, h.upload]) m.mockReset();
});

describe("resposta rápida de vídeo", () => {
  it("só aceita MP4, MOV e 3GP: outro formato é recusado e nada é criado", async () => {
    abrir(null);
    fireEvent.click(screen.getByRole("button", { name: "Vídeo" }));
    fireEvent.change(screen.getByLabelText("Título"), { target: { value: "Apresentação" } });
    escolherVideo(arquivo("filme.avi", "video/x-msvideo"));
    fireEvent.submit(screen.getByLabelText("Título").closest("form")!);
    await new Promise((r) => setTimeout(r, 20));
    expect(h.post).not.toHaveBeenCalled();
    expect(h.upload).not.toHaveBeenCalled();
  });

  it("aceita o MOV do iPhone, mesmo com o tipo vazio (só a extensão)", async () => {
    abrir(null);
    h.post.mockResolvedValue({ data: { id: TPL } });
    h.upload.mockResolvedValue([video(1)]);
    fireEvent.click(screen.getByRole("button", { name: "Vídeo" }));
    fireEvent.change(screen.getByLabelText("Título"), { target: { value: "iPhone" } });
    escolherVideo(arquivo("IMG_0001.MOV", ""));
    fireEvent.submit(screen.getByLabelText("Título").closest("form")!);
    await waitFor(() => expect(h.ordem).toEqual(["post", "upload:IMG_0001.MOV"]));
  });

  it("cria o template e sobe o MP4; a legenda vai no corpo", async () => {
    abrir(null);
    h.post.mockResolvedValue({ data: { id: TPL } });
    h.upload.mockResolvedValue([video(1)]);
    fireEvent.click(screen.getByRole("button", { name: "Vídeo" }));
    fireEvent.change(screen.getByLabelText("Título"), { target: { value: "Apresentação" } });
    fireEvent.change(screen.getByLabelText("Legenda (opcional)"), { target: { value: "Veja!" } });
    escolherVideo(arquivo("apresentacao.mp4", "video/mp4"));
    fireEvent.submit(screen.getByLabelText("Título").closest("form")!);
    await waitFor(() => expect(h.ordem).toEqual(["post", "upload:apresentacao.mp4"]));
    expect(h.post.mock.calls[0]![1]).toMatchObject({ title: "Apresentação", body: "Veja!" });
  });

  it("o upload falha na criação: o template recém-criado é apagado", async () => {
    abrir(null);
    h.post.mockResolvedValue({ data: { id: TPL } });
    h.upload.mockRejectedValue(new Error("unsupported_media_type"));
    h.del.mockResolvedValue(undefined);
    fireEvent.click(screen.getByRole("button", { name: "Vídeo" }));
    fireEvent.change(screen.getByLabelText("Título"), { target: { value: "Apresentação" } });
    escolherVideo(arquivo("a.mp4", "video/mp4"));
    fireEvent.submit(screen.getByLabelText("Título").closest("form")!);
    await waitFor(() => expect(h.ordem).toEqual(["post", "upload:a.mp4", "delete"]));
  });

  it("trocar o vídeo: o novo sobe ANTES do PATCH que tira o antigo", async () => {
    abrir({ id: TPL, title: "V", body: "", shortcut: null, owner_user_id: "u1", midias: [video(1)] });
    h.upload.mockResolvedValue([video(1), video(2)]);
    escolherVideo(arquivo("novo.mp4", "video/mp4"));
    fireEvent.click(screen.getByRole("button", { name: /^salvar$/i }));
    await waitFor(() => expect(h.ordem).toEqual(["upload:novo.mp4", "patch"]));
    const corpo = h.patch.mock.calls[0]![1] as { midias: { storage_path: string }[] };
    expect(corpo.midias.map((m) => m.storage_path)).toEqual([video(2).storage_path]);
  });
});
