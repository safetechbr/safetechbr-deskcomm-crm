// @vitest-environment node
//
// `fail("internal_error", error.message, 500)` não pode devolver o texto cru do
// Postgres ao cliente — mas a frase escrita para o operador segue intacta.

import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn() } }));

import { fail } from "@/lib/api/wrappers";

async function mensagem(msg: string, status = 500, code = "internal_error") {
  const res = fail(code, msg, status, { requestId: "req-1" });
  return ((await res.json()) as { error: { message: string } }).error.message;
}

describe("fail() — 500 com erro cru do banco", () => {
  it("troca o texto do Postgres pelo código da requisição", async () => {
    const m = await mensagem('crm_leads: column "foo" does not exist');
    expect(m).toBe("Erro interno. Informe o código req-1 ao suporte.");
    expect(m).not.toContain("crm_leads");
  });

  it("mantém a frase humana da rota", async () => {
    expect(await mensagem("Falhou ao apagar; nada foi apagado.")).toBe("Falhou ao apagar; nada foi apagado.");
  });

  it("não mexe em erro que não é 500 internal_error", async () => {
    expect(await mensagem('duplicate key value violates unique constraint "x"', 409, "conflict")).toContain("duplicate key");
  });
});
