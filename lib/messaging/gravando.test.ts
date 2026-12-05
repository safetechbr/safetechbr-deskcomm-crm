// @vitest-environment node
/**
 * "gravando áudio…" antes da resposta pronta de áudio: a espera é proporcional
 * à duração, com teto, renovada enquanto dura — e a presença é decoração: se
 * ela falhar, a espera continua e a função não lança (o envio vem depois).
 */
import { describe, expect, it, vi } from "vitest";

import { getAdapter } from "@/lib/channels";

import {
  RENOVACAO_DA_GRAVACAO_MS,
  TETO_DA_GRAVACAO_MS,
  msDeGravacaoParaEnvio,
  simularGravacao,
} from "./gravando";

function relogio() {
  const linha: string[] = [];
  let agora = 0;
  const dormir = vi.fn(async (ms: number) => {
    agora += ms;
    linha.push(`dorme ${ms}`);
  });
  return { linha, dormir, agora: () => agora };
}

const BASE = { organizationId: "org-1", sessionRef: "sessao", recipient: "5511@c.us" };

describe("simularGravacao", () => {
  it("25s: sinaliza em 0, 10s e 20s e espera 25s no total", async () => {
    const r = relogio();
    const signalRecording = vi.fn(async () => {
      r.linha.push(`grava @${r.agora()}`);
    });
    const esperado = await simularGravacao({ ...BASE, adapter: { signalRecording }, ms: 25_000, dormir: r.dormir });
    expect(esperado).toBe(25_000);
    expect(r.linha).toEqual([
      "grava @0",
      "dorme 10000",
      "grava @10000",
      "dorme 10000",
      "grava @20000",
      "dorme 5000",
    ]);
    expect(signalRecording).toHaveBeenCalledWith({ ...BASE });
  });

  it("valor enorme para no teto de 30s", async () => {
    const r = relogio();
    const esperado = await simularGravacao({
      ...BASE,
      adapter: { signalRecording: vi.fn(async () => {}) },
      ms: 600_000,
      dormir: r.dormir,
    });
    expect(esperado).toBe(TETO_DA_GRAVACAO_MS);
    expect(r.agora()).toBe(30_000);
    expect(RENOVACAO_DA_GRAVACAO_MS).toBe(10_000);
  });

  it("canal sem presença: não espera nada", async () => {
    const r = relogio();
    expect(await simularGravacao({ ...BASE, adapter: {}, ms: 12_000, dormir: r.dormir })).toBe(0);
    expect(r.dormir).not.toHaveBeenCalled();
  });

  it("presença recusada: a espera continua e nada lança", async () => {
    const r = relogio();
    const signalRecording = vi.fn(async () => {
      throw new Error("waha_404");
    });
    const esperado = await simularGravacao({ ...BASE, adapter: { signalRecording }, ms: 12_000, dormir: r.dormir });
    expect(esperado).toBe(12_000);
    expect(r.agora()).toBe(12_000);
  });

  it("zero ou negativo: nada", async () => {
    const r = relogio();
    const signalRecording = vi.fn(async () => {});
    expect(await simularGravacao({ ...BASE, adapter: { signalRecording }, ms: 0, dormir: r.dormir })).toBe(0);
    expect(signalRecording).not.toHaveBeenCalled();
  });
});

describe("msDeGravacaoParaEnvio", () => {
  it("só áudio com duração pede gravação", () => {
    expect(msDeGravacaoParaEnvio({ type: "audio", simular_gravacao_ms: 8000 })).toBe(8000);
    expect(msDeGravacaoParaEnvio({ type: "image", simular_gravacao_ms: 8000 })).toBe(0);
    expect(msDeGravacaoParaEnvio({ type: "audio" })).toBe(0);
  });
});

describe("adapters", () => {
  it("o WAHA sabe sinalizar gravação; canal intermediado não", () => {
    expect(getAdapter("waha").signalRecording).toBeTypeOf("function");
    expect(getAdapter("zernio").signalRecording).toBeUndefined();
  });
});
