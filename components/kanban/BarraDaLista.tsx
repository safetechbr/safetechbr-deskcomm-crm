"use client";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import { OwnerBadge } from "@/components/kanban/OwnerBadge";
import { PontoDaEtiqueta } from "@/components/tags/PontoDaEtiqueta";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useUser } from "@/hooks/auth/AuthProvider";
import { useT } from "@/hooks/i18n/useT";
import { useAssignableMembers } from "@/hooks/inbox/useAssignableMembers";
import { useAssignableAgents } from "@/hooks/kanban/useAssignableAgents";
import { rotuloDoCanal, siglasDeCanal } from "@/lib/channels/selo-do-canal";
import { agentOwnerFilter, parseAgentOwnerFilter } from "@/lib/kanban/filters";
import { MAXIMO_DE_ETIQUETAS_NO_FILTRO } from "@/lib/inbox/marcador-da-conversa";
import { type FiltrosDaLista, quantosFiltros } from "@/lib/leads/filtros-da-lista";
import { MOEDA_PADRAO, formatCents, parseReaisToCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { OwnerKind } from "@/lib/types/leads";

interface Props {
  filtros: FiltrosDaLista;
  onChange: (proximos: FiltrosDaLista) => void;
  /** `crm_pipelines.settings`: de onde saem as etiquetas canônicas do funil. */
  settings?: Record<string, unknown>;
  /** A moeda da organização: a única em que o limite de valor se compara (#1531). */
  moeda: string | null;
  /** A URL trazia um filtro inválido: o que foi ignorado, para a tela dizer. */
  recusa: { parametro: string; mensagem: string } | null;
  onLimpar: () => void;
  /** O menu de visões salvas (opcional): mora na mesma linha de controles. */
  visoes?: ReactNode;
}

const STATUS = [
  { value: "all", label: "Todos" },
  { value: "open", label: "Abertos" },
  { value: "won", label: "Ganhos" },
  { value: "lost", label: "Perdidos" },
] as const;

const DIAS_PARADO = [7, 15, 30, 60, 90] as const;

/**
 * A BARRA DE FILTROS DA LISTA DO FUNIL (#3172, fatia 2).
 *
 * NÃO é o `FilterBar` do quadro, e é de propósito: aquele filtra EM MEMÓRIA o
 * funil que o quadro já leu, e a Lista nunca tem o funil inteiro (ela pagina no
 * banco). Estes controles escrevem o filtro na URL, e a rota o aplica NA
 * CONSULTA — filtrar a página em memória faria a lista mentir ("nenhum negócio
 * com esta etiqueta" quando existe na página 7).
 *
 * Os rótulos e a semântica seguem o quadro (mesmos nomes de parâmetro, mesmo E/OU
 * de etiquetas, mesma regra de moeda). Cada controle mostra o valor escolhido no
 * próprio botão, então o filtro ativo é visível sem abrir menu.
 *
 * ⚠️ FALTAM, nesta fatia: motivo e categoria de perda na tela (a rota já os
 * aceita). Não entram porque dependem de listar os motivos do funil, que o quadro
 * tira dos cards já lidos.
 */
export function BarraDaLista({ filtros, onChange, settings, moeda, recusa, onLimpar, visoes }: Props) {
  const t = useT();
  const user = useUser();
  const { data: members } = useAssignableMembers(true);
  const { data: agents } = useAssignableAgents(true);

  // ─── Busca (com o mesmo debounce do quadro) ──────────────────────────────
  const [busca, setBusca] = useState(filtros.q ?? "");
  const qDaUrl = filtros.q ?? "";
  const ultimoQUrl = useRef(qDaUrl);
  // O filtro mudou de fora (limpar, link): o campo acompanha. O `ref` evita
  // reescrever o campo enquanto a pessoa digita.
  useEffect(() => {
    if (ultimoQUrl.current !== qDaUrl) {
      ultimoQUrl.current = qDaUrl;
      setBusca(qDaUrl);
    }
  }, [qDaUrl]);
  useEffect(() => {
    const id = setTimeout(() => {
      const limpa = busca.trim();
      if (limpa !== qDaUrl) {
        ultimoQUrl.current = limpa;
        onChange({ ...filtros, q: limpa || undefined });
      }
    }, 250);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busca]);

  // ─── Responsável ─────────────────────────────────────────────────────────
  const donos = useMemo(() => {
    const linhas = [
      ...(members ?? [])
        .filter((m) => m.user_id !== user.id)
        .map((m) => ({
          chave: `u:${m.user_id}`,
          valor: m.user_id,
          nome: m.full_name ?? t("Sem nome"),
          tipo: "user" as OwnerKind,
          versao: null as number | null,
        })),
      ...(agents ?? []).map((a) => ({
        chave: `a:${a.agent_id}`,
        valor: agentOwnerFilter(a.agent_id),
        nome: a.name,
        tipo: "ai" as OwnerKind,
        versao: a.version_number as number | null,
      })),
    ];
    return linhas.sort((x, y) => x.nome.localeCompare(y.nome, "pt-BR"));
  }, [members, agents, user.id, t]);
  const agenteFiltrado = parseAgentOwnerFilter(filtros.owner);
  const rotuloDoDono =
    filtros.owner === "unassigned"
      ? t("Sem responsável")
      : !filtros.owner
        ? t("Todos")
        : agenteFiltrado
          ? (agents?.find((a) => a.agent_id === agenteFiltrado)?.name ?? t("Agente"))
          : filtros.owner === user.id
            ? t("Eu")
            : (members?.find((m) => m.user_id === filtros.owner)?.full_name ?? t("Responsável"));

  // ─── Etiquetas ───────────────────────────────────────────────────────────
  const etiquetas = useMemo(() => filtros.tag ?? [], [filtros.tag]);
  const canonicas = useMemo(() => {
    const cru = settings?.canonical_tags;
    return Array.isArray(cru) ? cru.filter((x): x is string => typeof x === "string") : [];
  }, [settings]);
  const opcoesDeEtiqueta = useMemo(
    () => [...new Set([...canonicas, ...etiquetas])].sort((a, b) => a.localeCompare(b, "pt-BR")),
    [canonicas, etiquetas],
  );
  const [novaEtiqueta, setNovaEtiqueta] = useState("");
  const trocaEtiquetas = (proximas: string[]) =>
    onChange({
      ...filtros,
      tag: proximas.length ? proximas : undefined,
      // O E/OU só significa algo com DUAS etiquetas.
      modo: proximas.length > 1 ? filtros.modo : undefined,
    });
  const alternaEtiqueta = (tag: string) =>
    trocaEtiquetas(etiquetas.includes(tag) ? etiquetas.filter((x) => x !== tag) : [...etiquetas, tag]);
  const adicionaEtiqueta = () => {
    const tag = novaEtiqueta.trim();
    if (!tag || etiquetas.includes(tag) || etiquetas.length >= MAXIMO_DE_ETIQUETAS_NO_FILTRO) return;
    trocaEtiquetas([...etiquetas, tag]);
    setNovaEtiqueta("");
  };
  const rotuloDaEtiqueta =
    etiquetas.length === 0
      ? t("Etiqueta: todas")
      : etiquetas.length === 1
        ? `${t("Etiqueta")}: ${etiquetas[0]}`
        : `${t("Etiqueta")}: ${etiquetas[0]} +${etiquetas.length - 1}`;

  // ─── Valor ───────────────────────────────────────────────────────────────
  const moedaDoLimite = moeda ?? MOEDA_PADRAO;
  const emReais = (centavos: number | undefined) =>
    centavos === undefined ? "" : (centavos / 100).toFixed(2).replace(".", ",");
  const [minimo, setMinimo] = useState(emReais(filtros.valor_min));
  const [maximo, setMaximo] = useState(emReais(filtros.valor_max));
  const [erroDoValor, setErroDoValor] = useState<string | null>(null);
  const [valorAberto, setValorAberto] = useState(false);
  const aplicaValor = () => {
    const min = minimo.trim() ? parseReaisToCents(minimo, moedaDoLimite) : undefined;
    const max = maximo.trim() ? parseReaisToCents(maximo, moedaDoLimite) : undefined;
    if (min === null || max === null) {
      setErroDoValor(t("Valor inválido."));
      return;
    }
    if (min !== undefined && max !== undefined && min > max) {
      setErroDoValor(t("O mínimo não pode ser maior que o máximo."));
      return;
    }
    setErroDoValor(null);
    onChange({ ...filtros, valor_min: min, valor_max: max });
    setValorAberto(false);
  };
  const limpaValor = () => {
    setMinimo("");
    setMaximo("");
    setErroDoValor(null);
    onChange({ ...filtros, valor_min: undefined, valor_max: undefined });
    setValorAberto(false);
  };
  const temValor = filtros.valor_min !== undefined || filtros.valor_max !== undefined;
  const rotuloDoValor = !temValor
    ? t("Valor: qualquer")
    : `${t("Valor")}: ${
        filtros.valor_min !== undefined ? formatCents(filtros.valor_min, moedaDoLimite) : "…"
      } – ${filtros.valor_max !== undefined ? formatCents(filtros.valor_max, moedaDoLimite) : "…"}`;

  const ativos = quantosFiltros(filtros);
  const rotuloDoStatus = t(STATUS.find((s) => s.value === (filtros.status ?? "all"))?.label ?? "Todos");

  return (
    <div className="flex flex-col gap-2" data-testid="barra-da-lista">
      {recusa ? (
        // A URL pedia algo inválido: a lista abriu SEM filtro e a tela diz o
        // porquê, em vez de mostrar tudo como se ninguém tivesse pedido nada.
        <div
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm"
          data-testid="lista-link-invalido"
        >
          {t("O endereço trazia um filtro inválido e a lista foi aberta sem filtros.")}{" "}
          <span className="text-muted-foreground">({recusa.parametro})</span>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface p-2">
        <Input
          type="search"
          placeholder={t("Buscar por título…")}
          aria-label={t("Buscar por título…")}
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          className="h-9 w-full sm:w-64"
        />

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" data-testid="lista-filtro-dono">
              {t("Responsável")}: {rotuloDoDono}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuLabel>{t("Responsável")}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => onChange({ ...filtros, owner: undefined })}>
              {t("Todos")}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onChange({ ...filtros, owner: "unassigned" })}>
              {t("Sem responsável")}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onChange({ ...filtros, owner: user.id })}>
              {t("Eu")}
            </DropdownMenuItem>
            {donos.length > 0 ? (
              <>
                <DropdownMenuSeparator />
                {donos.map((d) => (
                  <DropdownMenuItem key={d.chave} onClick={() => onChange({ ...filtros, owner: d.valor })}>
                    <OwnerBadge ownerKind={d.tipo} ownerName={d.nome} agentVersion={d.versao} />
                  </DropdownMenuItem>
                ))}
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" data-testid="lista-filtro-status">
              {t("Status")}: {rotuloDoStatus}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuRadioGroup
              value={filtros.status ?? "all"}
              onValueChange={(v) =>
                onChange({
                  ...filtros,
                  status: v === "all" ? undefined : (v as NonNullable<FiltrosDaLista["status"]>),
                })
              }
            >
              {STATUS.map((s) => (
                <DropdownMenuRadioItem key={s.value} value={s.value}>
                  {t(s.label)}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" data-testid="lista-filtro-canal">
              {t("Canal")}: {filtros.canal ? rotuloDoCanal(filtros.canal) : t("Todos")}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem onClick={() => onChange({ ...filtros, canal: undefined })}>
              {t("Todos")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {siglasDeCanal().map((c) => (
              <DropdownMenuItem key={c} onClick={() => onChange({ ...filtros, canal: c })}>
                {rotuloDoCanal(c)}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" data-testid="lista-filtro-etiqueta">
              {etiquetas[0] ? <PontoDaEtiqueta tag={etiquetas[0]} className="mr-2" /> : null}
              {rotuloDaEtiqueta}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-72 space-y-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                adicionaEtiqueta();
              }}
              className="flex gap-2"
            >
              <Input
                value={novaEtiqueta}
                onChange={(e) => setNovaEtiqueta(e.target.value)}
                placeholder={t("Digite uma etiqueta e tecle Enter")}
                aria-label={t("Adicionar etiqueta ao filtro")}
                className="h-8"
              />
            </form>
            {opcoesDeEtiqueta.length > 0 ? (
              <ul className="max-h-48 space-y-1 overflow-y-auto">
                {opcoesDeEtiqueta.map((tag) => (
                  <li key={tag}>
                    <label className="flex cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-sm hover:bg-muted/50">
                      <input
                        type="checkbox"
                        checked={etiquetas.includes(tag)}
                        onChange={() => alternaEtiqueta(tag)}
                      />
                      <PontoDaEtiqueta tag={tag} />
                      {tag}
                    </label>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-muted-foreground">
                {t("Este funil não tem etiquetas canônicas. Digite a etiqueta que quer filtrar.")}
              </p>
            )}
            {etiquetas.length > 1 ? (
              <fieldset className="space-y-1 text-sm">
                <label className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="modo-da-etiqueta"
                    checked={filtros.modo !== "ou"}
                    onChange={() => onChange({ ...filtros, modo: undefined })}
                  />
                  {t("Todas (E)")}
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="modo-da-etiqueta"
                    checked={filtros.modo === "ou"}
                    onChange={() => onChange({ ...filtros, modo: "ou" })}
                  />
                  {t("Qualquer uma (OU)")}
                </label>
              </fieldset>
            ) : null}
            {etiquetas.length > 0 ? (
              <Button variant="ghost" size="sm" onClick={() => trocaEtiquetas([])}>
                {t("Tirar etiquetas")}
              </Button>
            ) : null}
          </PopoverContent>
        </Popover>

        <Popover open={valorAberto} onOpenChange={setValorAberto}>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" data-testid="lista-filtro-valor">
              {rotuloDoValor}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-72 space-y-3">
            <p className="text-xs text-muted-foreground">
              {t("Só compara negócios na moeda da organização")} ({moedaDoLimite}).
            </p>
            <div className="flex items-center gap-2">
              <Input
                inputMode="decimal"
                value={minimo}
                onChange={(e) => setMinimo(e.target.value)}
                placeholder={t("Mínimo")}
                aria-label={t("Valor mínimo")}
                className="h-8"
              />
              <Input
                inputMode="decimal"
                value={maximo}
                onChange={(e) => setMaximo(e.target.value)}
                placeholder={t("Máximo")}
                aria-label={t("Valor máximo")}
                className="h-8"
              />
            </div>
            {erroDoValor ? (
              <p role="alert" className="text-xs text-destructive">
                {erroDoValor}
              </p>
            ) : null}
            <div className="flex justify-between">
              <Button variant="ghost" size="sm" onClick={limpaValor}>
                {t("Limpar")}
              </Button>
              <Button size="sm" onClick={aplicaValor}>
                {t("Aplicar")}
              </Button>
            </div>
          </PopoverContent>
        </Popover>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" data-testid="lista-filtro-parado">
              {filtros.dias_na_etapa_min === undefined
                ? t("Parado na etapa: qualquer")
                : t("Parado há {n}+ dias").replace("{n}", String(filtros.dias_na_etapa_min))}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem onClick={() => onChange({ ...filtros, dias_na_etapa_min: undefined })}>
              {t("Qualquer")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {DIAS_PARADO.map((n) => (
              <DropdownMenuItem key={n} onClick={() => onChange({ ...filtros, dias_na_etapa_min: n })}>
                {t("Parado há {n}+ dias").replace("{n}", String(n))}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        <label
          className={cn(
            "flex cursor-pointer select-none items-center gap-2 rounded-md border border-border px-3 py-1.5 text-sm",
            filtros.overdue && "border-accent bg-accent/10",
          )}
        >
          <input
            type="checkbox"
            checked={!!filtros.overdue}
            onChange={(e) => onChange({ ...filtros, overdue: e.target.checked ? true : undefined })}
          />
          {t("Apenas atrasados")}
        </label>

        {visoes}

        {ativos > 0 ? (
          <Button variant="ghost" size="sm" onClick={onLimpar} data-testid="lista-limpar-filtros">
            {t("Limpar filtros")}
          </Button>
        ) : null}
      </div>

      {ativos > 0 ? (
        <p className="px-1 text-xs text-muted-foreground" data-testid="lista-filtro-aviso">
          {t("Os filtros valem para o funil inteiro, não só para esta página.")}
        </p>
      ) : null}
    </div>
  );
}

