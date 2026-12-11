import { describe, expect, it } from "vitest";

import { listConversationsQuerySchema } from "@/lib/schemas";

import { SEM_ORIGEM, aplicarOrigem, origemDoFiltroValida } from "./origem-do-filtro";

const UUID = "11111111-1111-4111-8111-111111111111";

/** Consulta de mentira que só anota o que foi pedido. */
function consulta() {
  const chamadas: Array<[string, string, unknown]> = [];
  const q = {
    eq: (coluna: string, valor: string) => {
      chamadas.push(["eq", coluna, valor]);
      return q;
    },
    is: (coluna: string, valor: null) => {
      chamadas.push(["is", coluna, valor]);
      return q;
    },
  };
  return { q, chamadas };
}

describe("aplicarOrigem — a régua que a lista e o badge dividem", () => {
  it("id de origem → igualdade no campo calculado", () => {
    const { q, chamadas } = consulta();
    aplicarOrigem(q, UUID);
    expect(chamadas).toEqual([["eq", "origem_do_contato", UUID]]);
  });

  it("sem_origem → IS NULL no mesmo campo", () => {
    const { q, chamadas } = consulta();
    aplicarOrigem(q, SEM_ORIGEM);
    expect(chamadas).toEqual([["is", "origem_do_contato", null]]);
  });

  it("ausente ou vazio → consulta intocada", () => {
    for (const v of [undefined, null, ""]) {
      const { q, chamadas } = consulta();
      expect(aplicarOrigem(q, v)).toBe(q);
      expect(chamadas).toEqual([]);
    }
  });
});

describe("origemDoFiltroValida / schema da lista", () => {
  it("aceita uuid e sem_origem; recusa o resto", () => {
    expect(origemDoFiltroValida(UUID)).toBe(true);
    expect(origemDoFiltroValida(SEM_ORIGEM)).toBe(true);
    for (const ruim of ["", "todas", "1; drop table", UUID + "x", 42, null, undefined]) {
      expect(origemDoFiltroValida(ruim)).toBe(false);
    }
  });

  it("a rota devolve 422 para origem inválida em vez de listar tudo", () => {
    expect(listConversationsQuerySchema.safeParse({ origem: "banana" }).success).toBe(false);
    const ok = listConversationsQuerySchema.safeParse({ origem: UUID });
    expect(ok.success && ok.data.origem).toBe(UUID);
    const sem = listConversationsQuerySchema.safeParse({ origem: SEM_ORIGEM });
    expect(sem.success && sem.data.origem).toBe(SEM_ORIGEM);
    const nada = listConversationsQuerySchema.safeParse({});
    expect(nada.success && nada.data.origem).toBeUndefined();
  });
});
