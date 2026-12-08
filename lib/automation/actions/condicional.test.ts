/**
 * A ação "Se / Senão": roda só o caminho que a condição manda tomar, e o
 * resultado diz a verdade sobre o que saiu. Os executores dos caminhos são
 * dublês registrados no MESMO registro que o motor usa (as ações de verdade
 * já têm os testes delas).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { getAction, registerAction } from "@/lib/automation/actions";
import type { ActionCtx, ActionResultDetail } from "@/lib/automation/types";
import type { EventRow } from "@/lib/event-log/dispatcher";
import "@/lib/automation/actions/condicional";

const UUID = "11111111-1111-4111-8111-111111111111";

const addTag = vi.fn<(ctx: ActionCtx, c: Record<string, unknown>) => Promise<ActionResultDetail>>();
const postponeWpp = vi.fn<() => Promise<string | null>>();
const enviarWpp = vi.fn<(ctx: ActionCtx) => Promise<ActionResultDetail>>();
const assign = vi.fn<(ctx: ActionCtx) => Promise<ActionResultDetail>>();

registerAction({ type: "add_tag", execute: (ctx, c) => addTag(ctx, c) });
registerAction({ type: "send_whatsapp_message", postponeUntil: () => postponeWpp(), execute: (ctx) => enviarWpp(ctx) });
registerAction({ type: "assign_owner", execute: (ctx) => assign(ctx) });

const tag = (t: string) => ({ type: "add_tag", config: { tags: [t] } });
const wpp = { type: "send_whatsapp_message", config: { channel_session_id: UUID, template: "Oi" } };
const config = (over: Record<string, unknown> = {}) => ({
  conditions: [{ field: "lead.status", op: "eq", value: "open" }],
  entao: [tag("A")],
  senao: [tag("B")],
  ...over,
});

function ctxDe(lead: Record<string, unknown>, extra: Partial<ActionCtx> = {}): ActionCtx {
  return {
    admin: {} as never,
    organizationId: UUID,
    ruleId: UUID,
    ruleName: "R",
    event: { id: "e1", event_type: "lead.stage_changed", organization_id: UUID } as unknown as EventRow,
    context: { lead },
    requestId: "e1",
    actionIndex: 0,
    ...extra,
  };
}

const condicional = () => getAction("condicional")!;

beforeEach(() => {
  addTag.mockReset().mockResolvedValue({ type: "add_tag", status: "success" });
  enviarWpp.mockReset().mockResolvedValue({ type: "send_whatsapp_message", status: "success" });
  assign.mockReset().mockResolvedValue({ type: "assign_owner", status: "success" });
  postponeWpp.mockReset().mockResolvedValue(null);
});

describe("ação condicional (Se/Senão)", () => {
  it("é registrada no registro do motor", () => {
    expect(condicional()).toBeDefined();
  });

  it("condição verdadeira roda só o 'entao'", async () => {
    const r = await condicional().execute(ctxDe({ status: "open" }), config());
    expect(addTag).toHaveBeenCalledTimes(1);
    expect(addTag.mock.calls[0]![1]).toEqual({ tags: ["A"] });
    expect(r.status).toBe("success");
    expect(r.detail).toMatchObject({ ramo: "entao" });
  });

  it("condição falsa roda só o 'senao', e nada do outro caminho", async () => {
    const r = await condicional().execute(ctxDe({ status: "won" }), config({ entao: [tag("A"), wpp] }));
    expect(addTag).toHaveBeenCalledTimes(1);
    expect(addTag.mock.calls[0]![1]).toEqual({ tags: ["B"] });
    expect(enviarWpp).not.toHaveBeenCalled();
    expect(r.detail).toMatchObject({ ramo: "senao" });
  });

  it("falha numa ação do caminho faz o desvio valer 'failed', e as outras ainda rodam", async () => {
    addTag.mockResolvedValueOnce({ type: "add_tag", status: "failed", error: "boom" });
    const r = await condicional().execute(ctxDe({ status: "open" }), config({ entao: [tag("A"), wpp] }));
    expect(r.status).toBe("failed");
    expect(enviarWpp).toHaveBeenCalledTimes(1);
    expect((r.detail as { resultados: unknown[] }).resultados).toHaveLength(2);
  });

  it("ação pulada (skipped) não vira sucesso", async () => {
    enviarWpp.mockResolvedValueOnce({ type: "send_whatsapp_message", status: "skipped", error: "sem_contato" });
    const r = await condicional().execute(ctxDe({ status: "open" }), config({ entao: [wpp] }));
    expect(r.status).toBe("failed");
  });

  it("ação adiada sem falha vira 'postponed'", async () => {
    enviarWpp.mockResolvedValueOnce({ type: "send_whatsapp_message", status: "postponed" });
    const r = await condicional().execute(ctxDe({ status: "open" }), config({ entao: [wpp] }));
    expect(r.status).toBe("postponed");
  });

  it("executor que lança vira falha com o erro, sem derrubar o desvio", async () => {
    addTag.mockRejectedValueOnce(new Error("quebrou"));
    const r = await condicional().execute(ctxDe({ status: "open" }), config());
    expect(r.status).toBe("failed");
    expect((r.detail as { resultados: Array<{ error?: string }> }).resultados[0]!.error).toContain("quebrou");
  });

  it("config inválida (caminho vazio) falha sem executar nada", async () => {
    const r = await condicional().execute(ctxDe({ status: "open" }), config({ entao: [] }));
    expect(r).toMatchObject({ status: "failed", error: "config_invalida" });
    expect(addTag).not.toHaveBeenCalled();
  });

  it("recusa ação que fecharia laço (assign_owner em lead.assigned) e não a executa", async () => {
    const ctx = ctxDe({ status: "won" }, { event: { id: "e1", event_type: "lead.assigned", organization_id: UUID } as unknown as EventRow });
    const r = await condicional().execute(ctx, config({ senao: [{ type: "assign_owner", config: { user_id: UUID } }] }));
    expect(assign).not.toHaveBeenCalled();
    expect(r.status).toBe("failed");
    expect((r.detail as { resultados: Array<{ status: string }> }).resultados[0]!.status).toBe("skipped");
  });

  it("dois webhooks do mesmo caminho recebem índices de entrega distintos e diferentes dos de topo", async () => {
    await condicional().execute(ctxDe({ status: "open" }, { actionIndex: 2 }), config({ entao: [tag("A"), tag("B"), tag("C")] }));
    const indices = addTag.mock.calls.map(([ctx]) => ctx.actionIndex);
    expect(new Set(indices).size).toBe(3);
    expect(indices.every((i) => (i as number) >= 1000)).toBe(true);
  });
});

describe("postponeUntil do Se/Senão", () => {
  it("adia pelo caminho que será tomado", async () => {
    postponeWpp.mockResolvedValue("2026-12-03T10:00:00Z");
    const ate = await condicional().postponeUntil!(ctxDe({ status: "open" }), config({ entao: [wpp] }));
    expect(ate).toBe("2026-12-03T10:00:00Z");
  });

  it("NÃO adia pelo caminho que não será tomado", async () => {
    postponeWpp.mockResolvedValue("2026-12-03T10:00:00Z");
    const ate = await condicional().postponeUntil!(ctxDe({ status: "won" }), config({ entao: [wpp] }));
    expect(ate).toBeNull();
    expect(postponeWpp).not.toHaveBeenCalled();
  });

  it("config inválida não adia", async () => {
    expect(await condicional().postponeUntil!(ctxDe({}), { entao: [] })).toBeNull();
  });
});
