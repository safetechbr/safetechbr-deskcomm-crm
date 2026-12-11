"use client";

import {
  ITENS_DA_VISTORIA,
  SITUACOES,
  type ItemDaVistoria,
  type SituacaoDoItem,
  type Vistoria,
} from "@/lib/pdv/laudo-vistoria";

/** Itens já conferidos: tudo que não é "não verificado". */
export function itensConferidos(v: Vistoria | null | undefined): number {
  return ITENS_DA_VISTORIA.filter(([k]) => {
    const e = v?.itens?.[k]?.estado;
    return e && e !== "NV";
  }).length;
}

const hoje = () => new Date().toLocaleDateString("sv-SE");
const dataBR = (iso?: string) => (iso ? iso.split("-").reverse().join("/") : "");

/** Vistoria nova: data de hoje, km do cadastro e os 14 itens "não verificado". */
export function vistoriaNova(km?: number | null, estado: SituacaoDoItem = "NV"): Vistoria {
  return {
    data: hoje(),
    hora: "",
    vistoriador: "",
    ...(km != null ? { km } : {}),
    itens: Object.fromEntries(ITENS_DA_VISTORIA.map(([k]) => [k, { estado }])) as Vistoria["itens"],
  };
}

/**
 * Vistoria de entrada do carro (feita quando ele chega à loja). Fica no cadastro
 * e serve de ponto de partida do laudo da venda, que o vendedor confirma.
 * `null` = ainda não feita: nada é gravado até alguém registrar.
 */
export function VistoriaDeEntrada({
  valor,
  onChange,
  km,
  disabled,
}: {
  valor: Vistoria | null | undefined;
  onChange: (v: Vistoria | null) => void;
  /** Km do cadastro do veículo, usada como sugestão. */
  km?: number | null;
  disabled?: boolean;
}) {
  const v = valor ?? null;
  const feitos = itensConferidos(v);
  const set = (p: Partial<Vistoria>) => v && onChange({ ...v, ...p });
  const setItem = (k: ItemDaVistoria, p: { estado?: SituacaoDoItem; obs?: string }) =>
    v && onChange({ ...v, itens: { ...v.itens, [k]: { ...v.itens?.[k], ...p } } });
  const marcarTudo = () => {
    const base = v ?? vistoriaNova(km);
    onChange({
      ...base,
      itens: Object.fromEntries(
        ITENS_DA_VISTORIA.map(([k]) => [k, { ...base.itens?.[k], estado: "B" as const }]),
      ) as Vistoria["itens"],
    });
  };
  const botao = "rounded-full border px-3 py-1 text-xs hover:bg-accent-soft disabled:opacity-50";
  return (
    <details className="rounded-lg border p-3" data-testid="vistoria-de-entrada">
      <summary className="cursor-pointer text-sm font-medium">
        Vistoria de entrada{" "}
        <span className="font-normal text-muted-foreground">
          {v
            ? `· feita em ${dataBR(v.data)} · ${feitos} de ${ITENS_DA_VISTORIA.length} itens conferidos`
            : "· ainda não feita"}
        </span>
      </summary>
      <div className="mt-3 space-y-3">
        <p className="text-xs text-muted-foreground">
          Opcional. Na venda, o vendedor confirma esta vistoria (ou corrige só o que mudou) em vez
          de preencher tudo de novo.
        </p>
        <div className="flex flex-wrap gap-2">
          {v ? null : (
            <button
              type="button"
              className={botao}
              disabled={disabled}
              onClick={() => onChange(vistoriaNova(km))}
              data-testid="vistoria-registrar"
            >
              Registrar vistoria
            </button>
          )}
          <button
            type="button"
            className={botao}
            disabled={disabled}
            onClick={marcarTudo}
            data-testid="vistoria-marcar-tudo-bom"
          >
            Marcar tudo como Bom
          </button>
          {v ? (
            <button
              type="button"
              className={botao}
              disabled={disabled}
              onClick={() => onChange(null)}
              data-testid="vistoria-limpar"
            >
              Limpar vistoria
            </button>
          ) : null}
        </div>
        {v ? (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="block text-xs text-muted-foreground">
                Data da vistoria
                <input
                  type="date"
                  value={v.data ?? ""}
                  disabled={disabled}
                  onChange={(e) => set({ data: e.target.value || undefined })}
                  className="mt-1 h-9 w-full rounded-md border bg-background px-3 text-sm text-foreground"
                />
              </label>
              <label className="block text-xs text-muted-foreground">
                Km na vistoria
                <input
                  type="number"
                  min={0}
                  value={v.km ?? ""}
                  disabled={disabled}
                  onChange={(e) =>
                    set({ km: e.target.value === "" ? undefined : Number(e.target.value) })
                  }
                  className="mt-1 h-9 w-full rounded-md border bg-background px-3 text-sm text-foreground"
                />
              </label>
              <label className="block text-xs text-muted-foreground">
                Vistoriador
                <input
                  value={v.vistoriador ?? ""}
                  disabled={disabled}
                  onChange={(e) => set({ vistoriador: e.target.value })}
                  className="mt-1 h-9 w-full rounded-md border bg-background px-3 text-sm text-foreground"
                />
              </label>
            </div>
            <div className="space-y-2">
              {ITENS_DA_VISTORIA.map(([k, , rotulo]) => {
                const it = v.itens?.[k] ?? {};
                return (
                  <div key={k} className="grid grid-cols-1 gap-2 sm:grid-cols-[2fr_1fr_2fr]">
                    <span className="self-center text-xs">{rotulo}</span>
                    <select
                      aria-label={rotulo}
                      value={it.estado ?? "NV"}
                      disabled={disabled}
                      onChange={(e) => setItem(k, { estado: e.target.value as SituacaoDoItem })}
                      className="h-9 rounded-md border bg-background px-2 text-sm"
                    >
                      {SITUACOES.map(([sigla, nome]) => (
                        <option key={sigla} value={sigla}>
                          {nome}
                        </option>
                      ))}
                    </select>
                    {it.estado === "A" || it.estado === "D" ? (
                      <input
                        aria-label={`${rotulo}: ${it.estado === "A" ? "descreva a avaria" : "observação"}`}
                        placeholder={it.estado === "A" ? "Descreva a avaria" : "Observação"}
                        value={it.obs ?? ""}
                        disabled={disabled}
                        onChange={(e) => setItem(k, { obs: e.target.value })}
                        className="h-9 rounded-md border bg-background px-3 text-sm"
                      />
                    ) : null}
                  </div>
                );
              })}
            </div>
          </>
        ) : null}
      </div>
    </details>
  );
}
