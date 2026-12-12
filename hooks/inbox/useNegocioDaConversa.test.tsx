import * as React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { ApiError } from "@/lib/api/types";

const { get } = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ apiClient: { get: (...a: unknown[]) => get(...a) } }));

import { useNegocioDaConversa } from "./useNegocioDaConversa";

const ETAPAS = [
  { id: "e1", name: "Novo", is_won: false, is_lost: false },
  { id: "e2", name: "Negociando", is_won: false, is_lost: false },
];
const lead = (over: Record<string, unknown> = {}) => ({
  id: "l1",
  status: "open",
  pipeline_id: "p1",
  stage_id: "e1",
  etapas_do_funil: ETAPAS,
  ...over,
});

function montar(contactId: string | null) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return renderHook(() => useNegocioDaConversa(contactId), { wrapper });
}

describe("useNegocioDaConversa", () => {
  beforeEach(() => get.mockReset());

  it("lê o crm-summary do contato e devolve o negócio movível", async () => {
    get.mockResolvedValueOnce({ data: { leads: [lead()] } });
    const { result } = montar("c1");
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(get).toHaveBeenCalledWith("/api/v1/contacts/c1/crm-summary");
    const d = result.current.data;
    expect(d?.ok).toBe(true);
    if (d?.ok) {
      expect(d.negocio.id).toBe("l1");
      expect(d.etapaAtual?.name).toBe("Novo");
    }
  });

  it("dois negócios abertos: ok=false, varios_negocios", async () => {
    get.mockResolvedValueOnce({ data: { leads: [lead(), lead({ id: "l2" })] } });
    const { result } = montar("c1");
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual({ ok: false, motivo: "varios_negocios" });
  });

  it("resposta sem `leads`: sem_negocio, não estoura", async () => {
    get.mockResolvedValueOnce({ data: {} });
    const { result } = montar("c1");
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual({ ok: false, motivo: "sem_negocio" });
  });

  it("erro da API fica em isError — NÃO vira 'sem negócio'", async () => {
    get.mockRejectedValueOnce(new ApiError(500, "internal", undefined, "req-1"));
    const { result } = montar("c1");
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.data).toBeUndefined();
  });

  it("contactId nulo: não consulta", () => {
    const { result } = montar(null);
    expect(result.current.fetchStatus).toBe("idle");
    expect(get).not.toHaveBeenCalled();
  });
});
