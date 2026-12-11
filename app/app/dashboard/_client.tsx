"use client";

import Link from "next/link";
import * as React from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { useT } from "@/hooks/i18n/useT";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { montarMes, montarResumo, variacaoPercentual, type Periodo } from "@/lib/dashboard/resumo";
import {
  ROTULO_DA_FORMA,
  tituloDoVeiculoDaNegociacao,
  type FormaDePagamento,
  type Negociacao,
} from "@/lib/pdv/regras";
import {
  CalendarBlank,
  ChatsCircle,
  Eye,
  EyeSlash,
  Plus,
  Receipt,
  Storefront,
  TrendDown,
  TrendUp,
  Users,
} from "@/lib/ui/icons";
import { formatarPreco } from "@/lib/veiculos/regras";

/**
 * Atalhos secundários. "Nova venda" não entra aqui: é o botão principal do topo.
 * O menu lateral também tem "Ações rápidas"; estes ficam discretos de propósito.
 */
const ATALHOS = [
  { href: "/app/estoque", rotulo: "Estoque", Icone: Storefront },
  { href: "/app/clientes", rotulo: "Clientes", Icone: Users },
  { href: "/app/inbox", rotulo: "Atendimento", Icone: ChatsCircle },
  { href: "/app/vendas/historico", rotulo: "Histórico de vendas", Icone: Receipt },
  { href: "/app/agenda", rotulo: "Agenda", Icone: CalendarBlank },
] as const;

type Aba = "geral" | "formas" | "modelos" | "recentes";

const ABAS: readonly (readonly [Aba, string])[] = [
  ["geral", "Desempenho"],
  ["formas", "Formas de pagamento"],
  ["modelos", "Mais vendidos"],
  ["recentes", "Vendas recentes"],
];

const eixoEmReais = (v: number) => `R$ ${v >= 1000 ? `${v / 1000}k` : v}`;

export function DashboardClient({
  negociacoes,
  estoque,
  totalDeContatos,
  saudacao,
  nomeDaEmpresa,
  dataDeHoje,
}: {
  negociacoes: Negociacao[];
  estoque: { disponivel: number; reservado: number; vendido: number };
  totalDeContatos: number;
  saudacao: string;
  nomeDaEmpresa: string;
  dataDeHoje: string;
}) {
  const t = useT();
  const nomeDaLoja = nomeDaEmpresa.trim();
  const tagDeIdioma = useTagDeIdioma();
  const [periodo, setPeriodo] = React.useState<Periodo>(7);
  const [oculto, setOculto] = React.useState(false);
  const [aba, setAba] = React.useState<Aba>("geral");
  const abasRef = React.useRef<(HTMLButtonElement | null)[]>([]);
  const resumo = React.useMemo(
    () =>
      montarResumo(negociacoes, periodo, new Date(), (n) => tituloDoVeiculoDaNegociacao(n.veiculo)),
    [negociacoes, periodo],
  );
  const dinheiro = (cents: number) => (oculto ? "R$ •••••" : formatarPreco(cents));
  const numero = (n: number) => (oculto ? "•••" : String(n));

  const dVendas = variacaoPercentual(resumo.vendas_hoje, resumo.vendas_ontem);
  const dReceita = variacaoPercentual(resumo.receita_hoje_cents, resumo.receita_ontem_cents);
  const mes = React.useMemo(() => montarMes(negociacoes, new Date()), [negociacoes]);
  const dadosDoMes = mes.serie.map((p) => ({
    dia: p.dia.slice(8, 10),
    faturamento: p.acumulada_cents / 100,
  }));

  const dados = resumo.serie.map((p) => ({
    dia: `${p.dia.slice(8, 10)}/${p.dia.slice(5, 7)}`,
    vendas: p.vendas,
    receita: p.receita_cents / 100,
  }));
  const periodoSemVendas = resumo.serie.every((p) => p.vendas === 0);
  const dataCurta = new Intl.DateTimeFormat(tagDeIdioma, { day: "2-digit", month: "2-digit" });

  // Abas acessíveis: setas, Home e End trocam de aba e levam o foco junto.
  function aoTeclarNaAba(e: React.KeyboardEvent<HTMLButtonElement>, indice: number) {
    const ultimo = ABAS.length - 1;
    const destino =
      e.key === "ArrowRight"
        ? indice === ultimo
          ? 0
          : indice + 1
        : e.key === "ArrowLeft"
          ? indice === 0
            ? ultimo
            : indice - 1
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? ultimo
              : null;
    const alvo = destino === null ? undefined : ABAS[destino];
    if (destino === null || !alvo) return;
    e.preventDefault();
    setAba(alvo[0]);
    abasRef.current[destino]?.focus();
  }

  const seletorDePeriodo = (
    <select
      // Chrome do iOS injeta `__gcruniqueid` no select antes da hidratação.
      suppressHydrationWarning
      aria-label={t("Período")}
      value={periodo}
      onChange={(e) => setPeriodo(Number(e.target.value) as Periodo)}
      className="shrink-0 rounded-full border bg-background px-3 py-1.5 text-sm"
    >
      <option value={7}>{t("Últimos 7 dias")}</option>
      <option value={15}>{t("Últimos 15 dias")}</option>
      <option value={30}>{t("Últimos 30 dias")}</option>
    </select>
  );

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-8">
      <header className="editorial-hero flex flex-wrap items-end justify-between gap-4">
        {/* A identidade do antigo "Dashboard em foco.": rótulo pequeno em cima e o
            nome da empresa no itálico com degradê ("Boa noite, Safe Tech!"). */}
        <div className="min-w-0 space-y-3">
          <p className="editorial-eyebrow">{dataDeHoje}</p>
          <h1>
            {nomeDaLoja ? (
              <>
                {`${saudacao}, `}
                <span className="editorial-flourish">{`${nomeDaLoja}!`}</span>
              </>
            ) : (
              <span className="editorial-flourish">{`${saudacao}!`}</span>
            )}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setOculto((v) => !v)}
            aria-pressed={oculto}
            className="inline-flex min-h-10 items-center gap-2 rounded-full border px-4 text-sm hover:bg-muted"
          >
            {oculto ? (
              <Eye className="h-4 w-4" aria-hidden />
            ) : (
              <EyeSlash className="h-4 w-4" aria-hidden />
            )}
            {oculto ? t("Mostrar dados") : t("Ocultar dados")}
          </button>
          <Link
            href="/app/nova-venda"
            className="inline-flex min-h-10 items-center gap-2 rounded-full bg-accent px-5 text-sm font-medium text-accent-foreground transition-colors hover:bg-accent-hover"
          >
            <Plus className="h-4 w-4" weight="bold" aria-hidden />
            {t("Nova venda")}
          </Link>
        </div>
      </header>

      <section aria-labelledby="hoje" className="flex flex-col gap-3">
        <h2 id="hoje" className="sr-only">
          {t("Visão geral")}
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <Cartao
            rotulo={t("Vendas hoje")}
            valor={numero(resumo.vendas_hoje)}
            rodape={oculto ? null : <Variacao valor={dVendas} t={t} />}
          />
          <Cartao
            rotulo={t("Receita hoje")}
            valor={dinheiro(resumo.receita_hoje_cents)}
            rodape={oculto ? null : <Variacao valor={dReceita} t={t} />}
          />
          <Cartao
            rotulo={t("Em estoque")}
            valor={numero(estoque.disponivel)}
            rodape={`${numero(estoque.reservado)} ${t("reservados")}`}
          />
          <Cartao rotulo={t("Total de clientes")} valor={numero(totalDeContatos)} />
        </div>
      </section>

      <nav aria-labelledby="atalhos" className="flex flex-col gap-2">
        <h2 id="atalhos" className="text-sm font-medium text-muted-foreground">
          {t("Atalhos")}
        </h2>
        <ul className="flex [scrollbar-width:none] gap-2 overflow-x-auto sm:flex-wrap sm:overflow-visible [&::-webkit-scrollbar]:hidden">
          {ATALHOS.map(({ href, rotulo, Icone }) => (
            <li key={href} className="shrink-0">
              <Link
                href={href}
                className="editorial-shortcut flex min-h-10 items-center gap-2 px-4 text-sm transition-colors"
              >
                <Icone className="h-4 w-4 text-muted-foreground" aria-hidden />
                {t(rotulo)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <section aria-labelledby="mes" className="editorial-panel p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="mes" className="text-base font-semibold">
              {t("Evolução do mês")}
            </h2>
            <p className="text-xs text-muted-foreground">
              {`${t("Do dia 1º até hoje")} · ${mes.serie.length} ${t("dias")}`}
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs text-muted-foreground">{t("Faturamento")}</p>
            <p className="text-2xl font-semibold tracking-tight tabular-nums">
              {dinheiro(mes.receita_cents)}
            </p>
          </div>
        </div>
        {oculto ? (
          <Oculto t={t} />
        ) : mes.receita_cents === 0 ? (
          <SemVendas texto={t("Nenhuma venda concluída neste mês ainda.")} t={t} />
        ) : (
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={dadosDoMes}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="dia" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={eixoEmReais} />
                <Tooltip formatter={(valor) => formatarPreco(Number(valor) * 100)} />
                <Area
                  type="monotone"
                  dataKey="faturamento"
                  name={t("Faturamento")}
                  stroke="var(--editorial-pink)"
                  fill="var(--color-accent-soft)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
        <p className="mt-3 text-xs text-muted-foreground">
          {t("Lucro e despesas aparecem aqui quando o menu Financeiro estiver preenchido.")}
        </p>
      </section>

      <section aria-labelledby="detalhes" className="flex flex-col gap-3">
        <h2 id="detalhes" className="sr-only">
          {t("Detalhes das vendas")}
        </h2>
        <div
          role="tablist"
          aria-labelledby="detalhes"
          className="flex [scrollbar-width:none] gap-1 overflow-x-auto rounded-full bg-muted p-1 sm:grid sm:grid-cols-4 [&::-webkit-scrollbar]:hidden"
        >
          {ABAS.map(([id, rotulo], i) => (
            <button
              key={id}
              ref={(el) => {
                abasRef.current[i] = el;
              }}
              id={`aba-${id}`}
              type="button"
              role="tab"
              aria-selected={aba === id}
              aria-controls={`painel-${id}`}
              tabIndex={aba === id ? 0 : -1}
              onClick={() => setAba(id)}
              onKeyDown={(e) => aoTeclarNaAba(e, i)}
              className={`shrink-0 rounded-full px-4 py-2 text-sm whitespace-nowrap transition-colors ${aba === id ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
            >
              {t(rotulo)}
            </button>
          ))}
        </div>

        <div
          role="tabpanel"
          id={`painel-${aba}`}
          aria-labelledby={`aba-${aba}`}
          tabIndex={0}
          className="editorial-panel p-5 sm:p-6"
        >
          {aba === "geral" ? (
            <>
              <CabecalhoDoPainel
                titulo={t("Desempenho de vendas")}
                legenda={t("Evolução de volume e receita no período selecionado")}
                acao={seletorDePeriodo}
              />
              {oculto ? (
                <Oculto t={t} />
              ) : periodoSemVendas ? (
                <SemVendas texto={t("Nenhuma venda no período.")} t={t} />
              ) : (
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={dados}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="dia" tick={{ fontSize: 11 }} />
                      <YAxis yAxisId="v" allowDecimals={false} tick={{ fontSize: 11 }} />
                      <YAxis
                        yAxisId="r"
                        orientation="right"
                        tick={{ fontSize: 11 }}
                        tickFormatter={eixoEmReais}
                      />
                      <Tooltip
                        formatter={(valor, nome) =>
                          nome === "receita" ? formatarPreco(Number(valor) * 100) : String(valor)
                        }
                      />
                      <Area
                        yAxisId="v"
                        type="monotone"
                        dataKey="vendas"
                        name="vendas"
                        stroke="var(--color-text)"
                        fill="var(--color-accent-soft)"
                      />
                      <Area
                        yAxisId="r"
                        type="monotone"
                        dataKey="receita"
                        name="receita"
                        stroke="var(--editorial-pink)"
                        fill="transparent"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </>
          ) : null}

          {aba === "formas" ? (
            <>
              <CabecalhoDoPainel
                titulo={t("Formas de pagamento")}
                legenda={t("Quanto entrou hoje em cada forma de pagamento")}
              />
              {resumo.formas_hoje.length === 0 ? (
                <SemVendas texto={t("Nenhuma venda hoje.")} t={t} />
              ) : (
                <ul className="divide-y">
                  {resumo.formas_hoje.map((f) => (
                    <li key={f.forma} className="flex justify-between gap-3 py-3 text-sm">
                      <span>
                        {t(
                          f.forma === "troca"
                            ? "Troca"
                            : (ROTULO_DA_FORMA[f.forma as FormaDePagamento] ?? f.forma),
                        )}
                      </span>
                      <span className="font-medium tabular-nums">{dinheiro(f.valor_cents)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : null}

          {aba === "modelos" ? (
            <>
              <CabecalhoDoPainel
                titulo={t("Mais vendidos")}
                legenda={t("Modelos com mais vendas no período selecionado")}
                acao={seletorDePeriodo}
              />
              {resumo.mais_vendidos.length === 0 ? (
                <SemVendas texto={t("Nenhuma venda no período.")} t={t} />
              ) : (
                <ol className="divide-y">
                  {resumo.mais_vendidos.map((m) => (
                    <li key={m.titulo} className="flex justify-between gap-3 py-3 text-sm">
                      <span className="min-w-0 truncate">{m.titulo}</span>
                      <span className="shrink-0 font-medium tabular-nums">
                        {numero(m.quantidade)}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </>
          ) : null}

          {aba === "recentes" ? (
            <>
              <CabecalhoDoPainel
                titulo={t("Vendas recentes")}
                legenda={t("As últimas vendas concluídas")}
              />
              {resumo.recentes.length === 0 ? (
                <SemVendas texto={t("Nenhuma venda recente.")} t={t} />
              ) : (
                <ul className="divide-y">
                  {resumo.recentes.map((n) => (
                    <li key={n.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                      <span className="min-w-0">
                        <span className="block truncate">
                          {tituloDoVeiculoDaNegociacao(n.veiculo) || t("Veículo")}
                        </span>
                        <span className="block text-xs text-muted-foreground tabular-nums">
                          #{n.numero} · {dataCurta.format(new Date(n.concluida_em ?? n.created_at))}
                        </span>
                      </span>
                      <span className="shrink-0 font-medium tabular-nums">
                        {dinheiro(Math.max(0, n.valor_cents - (n.desconto_cents ?? 0)))}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : null}
        </div>
      </section>
    </div>
  );
}

function CabecalhoDoPainel({
  titulo,
  legenda,
  acao,
}: {
  titulo: string;
  legenda: string;
  acao?: React.ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h3 className="font-semibold">{titulo}</h3>
        <p className="text-xs text-muted-foreground">{legenda}</p>
      </div>
      {acao}
    </div>
  );
}

/** Sem venda não é gráfico vazio: diz o que aconteceu e oferece o próximo passo. */
function SemVendas({ texto, t }: { texto: string; t: (s: string) => string }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed px-4 py-10 text-center">
      <p className="text-sm text-muted-foreground">{texto}</p>
      <Link
        href="/app/nova-venda"
        className="inline-flex min-h-10 items-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors hover:bg-muted"
      >
        <Plus className="h-4 w-4" aria-hidden />
        {t("Registrar venda")}
      </Link>
    </div>
  );
}

function Oculto({ t }: { t: (s: string) => string }) {
  return (
    <p className="grid h-40 place-items-center text-sm text-muted-foreground">
      {t("Dados ocultos")}
    </p>
  );
}

function Variacao({ valor, t }: { valor: number | null; t: (s: string) => string }) {
  if (valor === null) return <>{t("Ontem: sem vendas")}</>;
  const subiu = valor >= 0;
  const Icone = subiu ? TrendUp : TrendDown;
  return (
    <span
      className={`inline-flex items-center gap-1 ${subiu ? "text-success-fg" : "text-error-fg"}`}
    >
      <Icone className="h-3.5 w-3.5" aria-hidden />
      {`${valor > 0 ? "+" : ""}${valor}% ${t("vs ontem")}`}
    </span>
  );
}

function Cartao({
  rotulo,
  valor,
  rodape,
}: {
  rotulo: string;
  valor: string;
  rodape?: React.ReactNode;
}) {
  return (
    <div className="editorial-metric min-w-0">
      <p className="text-xs text-muted-foreground sm:text-sm">{rotulo}</p>
      <p className="mt-2 text-2xl font-semibold tracking-tight break-words tabular-nums sm:mt-3 sm:text-3xl">
        {valor}
      </p>
      {rodape ? <p className="mt-1 text-xs text-muted-foreground">{rodape}</p> : null}
    </div>
  );
}
