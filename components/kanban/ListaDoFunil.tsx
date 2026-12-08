"use client";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { useAssignableMembers } from "@/hooks/inbox/useAssignableMembers";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { useT } from "@/hooks/i18n/useT";
import { useLeadsPaginados } from "@/hooks/kanban/useLeadsPaginados";
import { diaDeHojeLocal } from "@/lib/ai/pacing-knobs";
import { camposDoFunil, camposPorEscopo } from "@/lib/leads/campos-do-funil";
import {
  type ColunaOrdenavel,
  type FiltrosDaLista,
  type OrdemDaLista,
  consultaDaApi,
  quantosFiltros,
} from "@/lib/leads/filtros-da-lista";
import { formatValorDoNegocio } from "@/lib/money";
import type { Pipeline, Stage } from "@/lib/kanban/types";

import { LeadDossier } from "./LeadDossier";

interface Props {
  pipelineId: string;
  /**
   * O funil inteiro. É de `settings.fields` que saem os `fieldDefs` que a ficha
   * do negócio usa — a MESMA ficha do quadro e do calendário.
   */
  pipeline: Pipeline;
  /** As etapas do quadro: é delas que sai o nome da etapa de cada linha. */
  stages: Stage[];
  /** Os filtros e a ordem (vêm da URL, pelo `useFiltrosDaLista`). */
  filtros: FiltrosDaLista;
  ordem: OrdemDaLista | null;
  onOrdem: (ordem: OrdemDaLista | null) => void;
  /** A moeda da organização: o limite de valor só se compara nela. */
  moeda: string | null;
}

/**
 * A direção em que cada coluna COMEÇA ao ser clicada pela primeira vez: a que
 * responde a pergunta que quem clica faz. Valor, atividade e tempo parado
 * começam pelo maior; etapa começa pela ordem do funil. Clicar de novo inverte, e
 * uma terceira vez volta à ordem do quadro.
 */
const PRIMEIRA_DIRECAO: Record<ColunaOrdenavel, OrdemDaLista["direcao"]> = {
  etapa: "asc",
  valor: "desc",
  ultima_atividade: "desc",
  dias_na_etapa: "desc",
  criado_em: "desc",
};

function proximaOrdem(atual: OrdemDaLista | null, coluna: ColunaOrdenavel): OrdemDaLista | null {
  if (atual?.coluna !== coluna) return { coluna, direcao: PRIMEIRA_DIRECAO[coluna] };
  const primeira = PRIMEIRA_DIRECAO[coluna];
  return atual.direcao === primeira
    ? { coluna, direcao: primeira === "asc" ? "desc" : "asc" }
    : null;
}

/** Dias inteiros desde que o negócio entrou na etapa atual (`created_at` de reserva). */
function diasNaEtapa(entrou: string | null | undefined, criado: string, agora: number): number | null {
  const de = Date.parse(entrou ?? criado);
  return Number.isNaN(de) || agora <= 0 ? null : Math.max(0, Math.floor((agora - de) / 86_400_000));
}

/**
 * A VISÃO LISTA DO FUNIL (#3172, fatia 1) — a terceira aba, ao lado do Quadro e
 * do Calendário. Uma linha por negócio, paginada NO BANCO.
 *
 * ─── Por que ela existe ────────────────────────────────────────────────────
 *
 * Com 100+ cards numa coluna o quadro vira uma pilha: não dá para ver de
 * relance quem está parado há dias. Uma linha por negócio cabe dez vezes mais
 * na tela — e, principalmente, a leitura é a DA PÁGINA: a rota pede `per_page`
 * linhas com `range`, e o índice `idx_crm_leads_org_pipeline_position_id`
 * (migration 0739) é o que faz o banco parar na página em vez de avaliar o
 * funil inteiro. O quadro, esse sim, lê o funil inteiro de uma vez (e cada
 * linha passa por `fn_can_view_lead`); num funil migrado com milhares de
 * negócios isso levou 19 s, até estourar o `statement_timeout` do papel
 * `authenticated`. Sem o índice, o `range` cortaria só o que VOLTA: o custo
 * continuaria sendo o do funil.
 *
 * ─── Filtros e ordem (fatia 2) ─────────────────────────────────────────────
 *
 * A Lista tem a barra DELA (`BarraDaLista`) e cabeçalhos que ordenam. O estado
 * mora na URL e vai para a ROTA, que o aplica NA CONSULTA, antes da página:
 * filtrar a página em memória faria a lista mentir ("nenhum negócio com esta
 * etiqueta" quando existe na página 7). A barra de filtros do QUADRO continua
 * sem alcançar esta aba, de propósito: ela filtra em memória o funil que o
 * quadro leu, e aqui esse funil não existe.
 *
 * Custo: filtro ou ordem fora da ordem do quadro lê o funil inteiro pela RLS. Isso
 * custava ~3 s em 3.901 negócios (V2 e DV5 de `crm-visoes-salvas`); a migration
 * 9702 (spec `crm-rls-leads-custo`) trouxe para 2 a 5 ms.
 *
 * ─── As colunas e o que ficou FORA ─────────────────────────────────────────
 *
 * Negócio, etapa, valor, quanto tempo está na etapa e última atividade, mais o
 * clique que abre a MESMA ficha do quadro (`LeadDossier`): a lista é outro
 * ângulo do mesmo funil, não outro produto. Ficam para a fatia 3: escolha de
 * colunas, seleção em lote e visões salvas.
 */
export function ListaDoFunil({
  pipelineId,
  pipeline: funil,
  stages,
  filtros,
  ordem,
  onOrdem,
  moeda,
}: Props) {
  const t = useT();
  const tag = useTagDeIdioma();
  const { data: members } = useAssignableMembers(true);
  const ownerNames = useMemo(
    () => new Map((members ?? []).map((m) => [m.user_id, m.full_name])),
    [members],
  );

  const consulta = useMemo(
    () => consultaDaApi(filtros, ordem, { hoje: diaDeHojeLocal(), moeda }),
    [filtros, ordem, moeda],
  );
  const [pagina, setPagina] = useState(1);
  // Mudou o filtro ou a ordem: a página 1 do NOVO resultado. Continuar na 4 de um
  // resultado que agora tem 2 páginas mostraria uma lista vazia sem explicação.
  // Ajuste no render (e não em efeito) para não pintar a página errada antes.
  const [consultaAnterior, setConsultaAnterior] = useState(consulta);
  if (consulta !== consultaAnterior) {
    setConsultaAnterior(consulta);
    setPagina(1);
  }
  const [dossieId, setDossieId] = useState<string | null>(null);
  const { data, isLoading, error, dataUpdatedAt } = useLeadsPaginados(pipelineId, pagina, consulta);
  const filtrada = quantosFiltros(filtros) > 0;
  // "Agora" é o instante em que a página chegou: puro (nada de relógio no render)
  // e estável entre renders. Sem ele (dublê de teste), a coluna mostra "—".
  const agora = dataUpdatedAt || 0;

  const leads = data?.leads ?? [];
  const leadDoDossie = leads.find((l) => l.id === dossieId) ?? null;

  const campoDefs = useMemo(
    () => camposPorEscopo(camposDoFunil(funil.settings), "negocio"),
    [funil.settings],
  );

  /**
   * A data da última atividade, no idioma de quem está lendo. `Intl` e não
   * date-fns: é uma data curta de tabela, sem nome de dia — o `tag` do idioma
   * já resolve, e é a mesma régua de `useTagDeIdioma`.
   */
  const diaCurto = useMemo(
    () => new Intl.DateTimeFormat(tag, { day: "2-digit", month: "2-digit", year: "numeric" }),
    [tag],
  );

  const nomeDaEtapa = (stageId: string) => stages.find((s) => s.id === stageId)?.name ?? "—";

  return (
    <div className="flex flex-1 flex-col gap-3" data-testid="lista-do-funil">
      {error ? (
        // Erro do banco NÃO vira "nenhum negócio": dizer que o funil está vazio
        // quando não se sabe ler é a resposta que o operador acredita.
        <div className="rounded-md border border-destructive/30 bg-destructive/10 p-4 text-sm">
          {t("Não consegui carregar os negócios desta lista.")}
        </div>
      ) : isLoading && leads.length === 0 ? (
        <div className="flex flex-1 animate-pulse items-center justify-center text-muted-foreground">
          {t("Carregando…")}
        </div>
      ) : leads.length === 0 ? (
        <div className="rounded-md border p-6 text-center text-sm text-muted-foreground">
          {filtrada ? t("Nenhum negócio com estes filtros.") : t("Nenhum negócio nesta página.")}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="p-3 font-medium">
                  {t("Negócio")}
                </th>
                <CabecalhoOrdenavel coluna="etapa" ordem={ordem} onOrdem={onOrdem}>
                  {t("Etapa")}
                </CabecalhoOrdenavel>
                <CabecalhoOrdenavel coluna="valor" ordem={ordem} onOrdem={onOrdem} alinha="right">
                  {t("Valor")}
                </CabecalhoOrdenavel>
                <CabecalhoOrdenavel coluna="dias_na_etapa" ordem={ordem} onOrdem={onOrdem}>
                  {t("Na etapa há")}
                </CabecalhoOrdenavel>
                <CabecalhoOrdenavel coluna="ultima_atividade" ordem={ordem} onOrdem={onOrdem}>
                  {t("Última atividade")}
                </CabecalhoOrdenavel>
              </tr>
            </thead>
            <tbody>
              {leads.map((l) => (
                <tr
                  key={l.id}
                  className="border-t transition-colors hover:bg-muted/40"
                  data-testid={`lista-negocio-${l.id}`}
                >
                  <td className="p-3">
                    {/* O clique abre a MESMA ficha do quadro. É um botão, e não
                        a linha inteira: quem navega por teclado precisa de um
                        alvo focável por negócio. */}
                    <button
                      type="button"
                      onClick={() => setDossieId(l.id)}
                      className="text-left font-medium underline-offset-2 hover:underline"
                    >
                      {l.title}
                    </button>
                  </td>
                  <td className="p-3 text-muted-foreground">{nomeDaEtapa(l.stage_id)}</td>
                  <td className="p-3 text-right tabular-nums">
                    {l.value_cents === null || l.value_cents === undefined
                      ? "—"
                      : formatValorDoNegocio(l.value_cents, l.currency ?? "BRL", {
                          semCentavos: true,
                        })}
                  </td>
                  <td className="p-3 text-muted-foreground tabular-nums">
                    {(() => {
                      const dias = diasNaEtapa(l.stage_changed_at, l.created_at, agora);
                      return dias === null ? "—" : t("{n} d").replace("{n}", String(dias));
                    })()}
                  </td>
                  <td className="p-3 text-muted-foreground">
                    {l.last_activity_at
                      ? diaCurto.format(new Date(l.last_activity_at))
                      : t("Sem atividade")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!error && (pagina > 1 || (data?.hasMore ?? false)) && (
        <div className="flex items-center justify-between text-sm">
          <Button
            variant="outline"
            size="sm"
            disabled={pagina <= 1 || isLoading}
            onClick={() => setPagina((p) => Math.max(1, p - 1))}
          >
            {t("Anterior")}
          </Button>
          {/* A página ATUAL, e só ela: o "de {total}" prometia um total exato,
              que a rota parou de contar (a contagem varria o funil inteiro —
              ver o cabeçalho da rota). Chave de dicionário com placeholder,
              literal, nunca template: chave montada em runtime não existe em
              dicionário nenhum e sairia em português para quem lê espanhol. */}
          <span className="text-xs text-muted-foreground">
            {t("página {atual}").replace("{atual}", String(pagina))}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={!(data?.hasMore ?? false) || isLoading}
            onClick={() => setPagina((p) => p + 1)}
          >
            {t("Próxima")}
          </Button>
        </div>
      )}

      {leadDoDossie && (
        <LeadDossier
          open
          onOpenChange={(aberto) => {
            if (!aberto) setDossieId(null);
          }}
          lead={leadDoDossie}
          pipelineId={pipelineId}
          fieldDefs={campoDefs}
          stageName={nomeDaEtapa(leadDoDossie.stage_id)}
          ownerNames={ownerNames}
        />
      )}
    </div>
  );
}

/**
 * O cabeçalho que ordena: um botão (alvo focável por teclado), com `aria-sort`
 * na célula para quem lê por leitor de tela. A seta mostra a direção; sem ordem
 * escolhida, a coluna não mostra nada (a ordem é a do quadro).
 */
function CabecalhoOrdenavel({
  coluna,
  ordem,
  onOrdem,
  alinha,
  children,
}: {
  coluna: ColunaOrdenavel;
  ordem: OrdemDaLista | null;
  onOrdem: (ordem: OrdemDaLista | null) => void;
  alinha?: "right";
  children: React.ReactNode;
}) {
  const ativa = ordem?.coluna === coluna;
  return (
    <th
      scope="col"
      aria-sort={ativa ? (ordem.direcao === "asc" ? "ascending" : "descending") : "none"}
      className={`p-3 font-medium ${alinha === "right" ? "text-right" : ""}`}
    >
      <button
        type="button"
        data-testid={`lista-ordenar-${coluna}`}
        onClick={() => onOrdem(proximaOrdem(ordem, coluna))}
        className="inline-flex items-center gap-1 hover:text-foreground"
      >
        {children}
        <span aria-hidden className="w-3 text-[10px]">
          {ativa ? (ordem.direcao === "asc" ? "▲" : "▼") : ""}
        </span>
      </button>
    </th>
  );
}
