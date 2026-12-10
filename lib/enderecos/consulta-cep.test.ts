import { afterEach, describe, expect, it, vi } from "vitest";

import { consultarCep, normalizarCep } from "./consulta-cep";
import { mascararCep } from "./mascara-cep";

const VIACEP = {
  cep: "01310-100",
  logradouro: "Avenida Paulista",
  bairro: "Bela Vista",
  localidade: "São Paulo",
  uf: "SP",
};

function resposta(corpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(corpo), { status });
}

afterEach(() => vi.unstubAllGlobals());

describe("normalizarCep / mascararCep", () => {
  it("aceita com ou sem hífen e recusa o que não tem 8 dígitos", () => {
    expect(normalizarCep("01310-100")).toBe("01310100");
    expect(normalizarCep("01310100")).toBe("01310100");
    expect(normalizarCep("0131010")).toBeNull();
    expect(normalizarCep("013101000")).toBeNull();
    expect(normalizarCep("../etc")).toBeNull();
  });

  it("mascara enquanto digita", () => {
    expect(mascararCep("0131")).toBe("0131");
    expect(mascararCep("013101")).toBe("01310-1");
    expect(mascararCep("01310100999")).toBe("01310-100");
  });
});

describe("consultarCep", () => {
  it("devolve rua, bairro, cidade e UF do ViaCEP", async () => {
    const f = vi.fn().mockResolvedValue(resposta(VIACEP));
    vi.stubGlobal("fetch", f);
    const r = await consultarCep("01310-100");
    expect(r).toEqual({
      status: "achado",
      endereco: {
        cep: "01310100",
        endereco: "Avenida Paulista",
        bairro: "Bela Vista",
        cidade: "São Paulo",
        uf: "SP",
      },
    });
    expect(f.mock.calls[0]?.[0]).toBe("https://viacep.com.br/ws/01310100/json/");
  });

  it("CEP inexistente (200 com erro) não consulta o segundo provedor", async () => {
    const f = vi.fn().mockResolvedValue(resposta({ erro: true }));
    vi.stubGlobal("fetch", f);
    expect(await consultarCep("99999999")).toEqual({ status: "nao_encontrado" });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("cai na BrasilAPI quando o ViaCEP está fora do ar", async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(resposta({}, 503))
      .mockResolvedValueOnce(
        resposta({ street: "Avenida Paulista", neighborhood: "Bela Vista", city: "São Paulo", state: "sp" }),
      );
    vi.stubGlobal("fetch", f);
    const r = await consultarCep("01310100");
    expect(r.status).toBe("achado");
    if (r.status === "achado") expect(r.endereco.uf).toBe("SP");
    expect(f.mock.calls[1]?.[0]).toBe("https://brasilapi.com.br/api/cep/v1/01310100");
  });

  it("os dois fora do ar: indisponível, sem lançar", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("rede")));
    expect(await consultarCep("01310100")).toEqual({ status: "indisponivel" });
  });

  it("CEP malformado nem sai para a rede", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    expect(await consultarCep("123")).toEqual({ status: "nao_encontrado" });
    expect(f).not.toHaveBeenCalled();
  });
});
