import { describe, expect, it, vi } from "vitest";

// Cifra de mentira: o teste mede QUAL coluna vira o token, não a criptografia.
vi.mock("@/lib/crypto/aes_gcm", () => ({
  byteaToBuffer: (s: string) => Buffer.from(s),
  bufToBytea: (b: Buffer) => b.toString(),
  encryptKey: (t: string) => ({ ciphertext: Buffer.from(t), iv: Buffer.from("iv"), tag: Buffer.from("tag") }),
  decryptKey: (e: { ciphertext: Buffer }) => e.ciphertext.toString(),
}));

import { carregarConfigComContexto, colunasDoToken } from "./config-servidor";

const admin = (row: Record<string, unknown>) => {
  const q = { select: () => q, eq: () => q, limit: () => q, maybeSingle: async () => ({ data: row }) };
  return { from: () => q } as never;
};

const base = { cnpj: "12345678000199", ambiente: "homologacao" };
const dois = { ...base, ...colunasDoToken("producao", "tok_prod"), ...colunasDoToken("homologacao", "tok_homol") };

describe("carregarConfigComContexto", () => {
  it("usa o token do ambiente pedido; sem pedido, o da loja", async () => {
    expect((await carregarConfigComContexto(admin(dois), "o"))?.ctx).toEqual({ cnpj: base.cnpj, ambiente: "homologacao", token: "tok_homol" });
    expect((await carregarConfigComContexto(admin(dois), "o", "producao"))?.ctx?.token).toBe("tok_prod");
    expect((await carregarConfigComContexto(admin({ ...dois, ambiente: "producao" }), "o"))?.ctx?.token).toBe("tok_prod");
  });

  it("loja anterior à 9061 (só o token antigo) continua funcionando nos dois ambientes", async () => {
    const antiga = { ...base, ...colunasDoToken("producao", "tok_unico") };
    expect((await carregarConfigComContexto(admin(antiga), "o"))?.ctx?.token).toBe("tok_unico");
    expect((await carregarConfigComContexto(admin(antiga), "o", "producao"))?.ctx?.token).toBe("tok_unico");
  });

  it("sem token nenhum não há contexto", async () => {
    expect((await carregarConfigComContexto(admin(base), "o"))?.ctx).toBeNull();
  });
});
