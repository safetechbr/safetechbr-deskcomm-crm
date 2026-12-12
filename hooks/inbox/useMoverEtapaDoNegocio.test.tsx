import * as React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { ApiError } from "@/lib/api/types";

const { post, toast, showApiError } = vi.hoisted(() => ({
  post: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
  showApiError: vi.fn(),
}));

vi.mock("@/lib/api/client", () => ({
  apiClient: { post: (...a: unknown[]) => post(...a), get: vi.fn() },
}));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/components/feedback/ApiErrorToast", () => ({
  showApiError: (e: unknown) => showApiError(e),
}));
vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (s: string) => s }));

import { useMoverEtapaDoNegocio } from "./useMoverEtapaDoNegocio";

const CHAVE_DO_RESUMO = { queryKey: ["crm-summary", "c1"] };

const NEGOCIO = {
  id: "lead-1",
  pipeline_id: "pipe-1",
  stage_id: "e1",
  etapas_do_funil: [
    { id: "e1", name: "Novo", is_won: false, is_lost: false },
    { id: "e2", name: "Negociando", is_won: false, is_lost: false },
    { id: "e3", name: "Perdido", is_won: false, is_lost: true },
  ],
};

function montar(contactId: string | null = "c1") {
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const invalidar = vi.spyOn(qc, "invalidateQueries");
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  const hook = renderHook(() => useMoverEtapaDoNegocio(NEGOCIO, contactId), { wrapper });
  return { ...hook, invalidar };
}

describe("useMoverEtapaDoNegocio", () => {
  beforeEach(() => {
    post.mockReset();
    showApiError.mockReset();
    Object.values(toast).forEach((f) => f.mockReset());
  });

  it("move: chama o bulk com os parâmetros certos, avisa e invalida o resumo do contato", async () => {
    post.mockResolvedValueOnce({ data: { updated_count: 1 } });

    const { result, invalidar } = montar("c1");
    let r: string | undefined;
    await act(async () => {
      r = await result.current.mover("e2");
    });

    expect(r).toBe("movido");
    expect(post).toHaveBeenCalledWith("/api/v1/leads/bulk", {
      action: "move",
      lead_ids: ["lead-1"],
      params: { stage_id: "e2" },
    });
    expect(toast.success).toHaveBeenCalledWith("Etapa atualizada.");
    expect(invalidar).toHaveBeenCalledWith(CHAVE_DO_RESUMO);
  });

  it("erro da API: 'falhou', sem toast de sucesso e sem invalidar o resumo", async () => {
    post.mockRejectedValueOnce(new ApiError(500, "internal", undefined, "req-1"));

    const { result, invalidar } = montar("c1");
    let r: string | undefined;
    await act(async () => {
      r = await result.current.mover("e2");
    });

    expect(r).toBe("falhou");
    expect(toast.success).not.toHaveBeenCalled();
    expect(invalidar).not.toHaveBeenCalledWith(CHAVE_DO_RESUMO);
    expect(showApiError).toHaveBeenCalled();
  });

  it("etapa de PERDA: não chama o bulk e pede o motivo", async () => {
    const { result } = montar("c1");
    let r: string | undefined;
    await act(async () => {
      r = await result.current.mover("e3");
    });
    expect(r).toBe("precisa_motivo");
    expect(post).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("mesma etapa: 'igual', nada é chamado", async () => {
    const { result } = montar("c1");
    let r: string | undefined;
    await act(async () => {
      r = await result.current.mover("e1");
    });
    expect(r).toBe("igual");
    expect(post).not.toHaveBeenCalled();
  });

  it("sem contactId: move e avisa, mas não invalida o resumo", async () => {
    post.mockResolvedValueOnce({ data: { updated_count: 1 } });

    const { result, invalidar } = montar(null);
    await act(async () => {
      await result.current.mover("e2");
    });

    expect(toast.success).toHaveBeenCalled();
    expect(invalidar).not.toHaveBeenCalledWith(CHAVE_DO_RESUMO);
  });
});
