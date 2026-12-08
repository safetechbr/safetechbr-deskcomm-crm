"use client";
/**
 * O MENU DE VISÕES DA LISTA DO FUNIL (crm-visoes-salvas, V8).
 *
 * Uma visão é a combinação de filtros e ordem que a pessoa quer reabrir: salvar
 * o que está na tela, abrir, renomear, apagar. É PESSOAL (a rota e a RLS só
 * devolvem as da própria pessoa) e É DO FUNIL: a lista vem pela chave do funil,
 * então trocar de funil nunca carrega a visão do outro.
 *
 * ─── Abrir não perde nada em silêncio (VISOES-07) ───────────────────────────
 *
 * A visão guarda ids. Se o critério deixou de valer — a pessoa saiu do time, o
 * agente foi arquivado, ou a versão que gravou tinha um critério que hoje não
 * existe —, a visão ABRE sem ele e um aviso NOMEIA o que ficou de fora. Nunca
 * abre "quase certa" como se estivesse inteira, e nunca recusa abrir.
 *
 * ─── Apagar pede confirmação ────────────────────────────────────────────────
 *
 * Doutrina da ação destrutiva (`docs/doctrine/destrutivo-pede-confirmacao.md`):
 * o clique da lixeira só abre o diálogo, que nomeia a visão.
 */
import { useMemo, useState } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useT } from "@/hooks/i18n/useT";
import { useAssignableMembers } from "@/hooks/inbox/useAssignableMembers";
import { useAssignableAgents } from "@/hooks/kanban/useAssignableAgents";
import {
  useApagarVisao,
  useRenomearVisao,
  useSalvarVisao,
  useVisoesSalvas,
  type VisaoSalva,
} from "@/hooks/kanban/useVisoesSalvas";
import {
  type FiltrosDaLista,
  type OrdemDaLista,
  filtrosParaParams,
  quantosFiltros,
} from "@/lib/leads/filtros-da-lista";
import {
  MAXIMO_DE_VISOES_POR_FUNIL,
  NOME_DA_VISAO_MAX,
  limparCriteriosQueSumiram,
} from "@/lib/leads/visoes-salvas";
import { cn } from "@/lib/utils";

interface Props {
  pipelineId: string;
  filtros: FiltrosDaLista;
  ordem: OrdemDaLista | null;
  /** Abre uma visão: filtros e ordem escritos de uma vez na URL da Lista. */
  onAplicar: (filtros: FiltrosDaLista, ordem: OrdemDaLista | null) => void;
}

/** A mesma pergunta que a lista faz à URL: dois estados são iguais se geram a mesma consulta. */
function mesmaConsulta(
  a: { filtros: FiltrosDaLista; ordem: OrdemDaLista | null },
  b: { filtros: FiltrosDaLista; ordem: OrdemDaLista | null },
): boolean {
  return (
    filtrosParaParams(a.filtros, a.ordem).toString() === filtrosParaParams(b.filtros, b.ordem).toString()
  );
}

export function MenuDeVisoes({ pipelineId, filtros, ordem, onAplicar }: Props) {
  const t = useT();
  const { data: visoes } = useVisoesSalvas(pipelineId);
  const { data: members } = useAssignableMembers(true);
  const { data: agents } = useAssignableAgents(true);
  const salvar = useSalvarVisao(pipelineId);
  const renomear = useRenomearVisao(pipelineId);
  const apagar = useApagarVisao(pipelineId);

  const [aberto, setAberto] = useState(false);
  const [nome, setNome] = useState("");
  const [editando, setEditando] = useState<{ id: string; nome: string } | null>(null);
  const [aApagar, setAApagar] = useState<VisaoSalva | null>(null);
  const [aviso, setAviso] = useState<{ visao: string; criterios: string[] } | null>(null);

  const rotulosDosCriterios: Record<string, string> = useMemo(
    () => ({
      owner: t("Responsável"),
      status: t("Status"),
      tag: t("Etiqueta"),
      modo: t("Etiqueta"),
      q: t("Busca"),
      canal: t("Canal"),
      valor_min: t("Valor mínimo"),
      valor_max: t("Valor máximo"),
      overdue: t("Apenas atrasados"),
      dias_na_etapa_min: t("Parado na etapa"),
      motivo: t("Motivo de perda"),
      categoria: t("Categoria de perda"),
      ordem: t("Ordem"),
      filtros: t("Filtros"),
      definition: t("Filtros"),
    }),
    [t],
  );

  const pessoasVivas = useMemo(() => (members ? new Set(members.map((m) => m.user_id)) : null), [members]);
  const agentesVivos = useMemo(() => (agents ? new Set(agents.map((a) => a.agent_id)) : null), [agents]);

  const algoParaSalvar = quantosFiltros(filtros) > 0 || ordem !== null;
  const lista = visoes ?? [];
  const noLimite = lista.length >= MAXIMO_DE_VISOES_POR_FUNIL;

  const abrir = (v: VisaoSalva) => {
    const limpa = limparCriteriosQueSumiram(v.definition, { pessoas: pessoasVivas, agentes: agentesVivos });
    const criterios = [...new Set([...v.descartados, ...limpa.descartados])];
    onAplicar(limpa.definicao.filtros, limpa.definicao.ordem);
    setAviso(criterios.length > 0 ? { visao: v.name, criterios } : null);
    setAberto(false);
  };

  const salvarAtual = () => {
    const limpo = nome.trim();
    if (!limpo || !algoParaSalvar) return;
    salvar.mutate(
      { name: limpo, definition: { filtros: semDiaEMoeda(filtros), ordem } },
      { onSuccess: () => setNome("") },
    );
  };

  const confirmarRenomear = () => {
    if (!editando) return;
    const limpo = editando.nome.trim();
    if (limpo) renomear.mutate({ id: editando.id, name: limpo });
    setEditando(null);
  };

  return (
    <>
      <Popover open={aberto} onOpenChange={setAberto}>
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm" data-testid="lista-visoes">
            {t("Visões")}
            {lista.length > 0 ? ` (${lista.length})` : ""}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-80 space-y-3">
          {lista.length === 0 ? (
            <p className="text-sm text-muted-foreground" data-testid="visoes-vazio">
              {t("Você ainda não salvou nenhuma visão neste funil.")}
            </p>
          ) : (
            <ul className="space-y-1" data-testid="visoes-lista">
              {lista.map((v) => {
                const ativa = mesmaConsulta({ filtros, ordem }, v.definition);
                return (
                  <li key={v.id} className="flex items-center gap-1" data-testid={`visao-${v.id}`}>
                    {editando?.id === v.id ? (
                      <Input
                        autoFocus
                        value={editando.nome}
                        maxLength={NOME_DA_VISAO_MAX}
                        aria-label={t("Novo nome da visão")}
                        onChange={(e) => setEditando({ id: v.id, nome: e.target.value })}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") confirmarRenomear();
                          if (e.key === "Escape") setEditando(null);
                        }}
                        onBlur={confirmarRenomear}
                        className="h-8"
                      />
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => abrir(v)}
                          aria-current={ativa ? "true" : undefined}
                          data-testid={`visao-abrir-${v.id}`}
                          className={cn(
                            "min-w-0 flex-1 truncate rounded-sm px-2 py-1.5 text-left text-sm hover:bg-muted",
                            ativa && "bg-muted font-medium",
                          )}
                        >
                          {v.name}
                        </button>
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`${t("Renomear")} ${v.name}`}
                          data-testid={`visao-renomear-${v.id}`}
                          onClick={() => setEditando({ id: v.id, nome: v.name })}
                        >
                          {t("Renomear")}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`${t("Apagar")} ${v.name}`}
                          data-testid={`visao-apagar-${v.id}`}
                          onClick={() => setAApagar(v)}
                        >
                          {t("Apagar")}
                        </Button>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          <div className="space-y-2 border-t border-border pt-3">
            <Input
              value={nome}
              maxLength={NOME_DA_VISAO_MAX}
              placeholder={t("Nome da visão")}
              aria-label={t("Nome da visão")}
              onChange={(e) => setNome(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") salvarAtual();
              }}
              disabled={noLimite}
              className="h-8"
            />
            <Button
              size="sm"
              className="w-full"
              onClick={salvarAtual}
              disabled={!nome.trim() || !algoParaSalvar || noLimite || salvar.isPending}
              data-testid="visao-salvar"
            >
              {t("Salvar filtros atuais")}
            </Button>
            {noLimite ? (
              <p className="text-xs text-muted-foreground">
                {t("Você já tem 20 visões neste funil. Apague uma para salvar outra.")}
              </p>
            ) : !algoParaSalvar ? (
              <p className="text-xs text-muted-foreground">
                {t("Escolha algum filtro ou ordem para poder salvar.")}
              </p>
            ) : null}
          </div>
        </PopoverContent>
      </Popover>

      {aviso ? (
        <div
          role="status"
          className="basis-full rounded-md border border-border bg-muted/50 p-2 text-sm"
          data-testid="visao-aviso"
        >
          {t("A visão abriu sem")}{" "}
          <strong>{aviso.criterios.map((c) => rotulosDosCriterios[c] ?? c).join(", ")}</strong>
          {": "}
          {t("esse critério não existe mais. O resto dos filtros foi aplicado.")}{" "}
          <span className="text-muted-foreground">({aviso.visao})</span>
          <Button variant="ghost" size="sm" onClick={() => setAviso(null)} data-testid="visao-aviso-fechar">
            {t("Entendi")}
          </Button>
        </div>
      ) : null}

      <AlertDialog open={aApagar !== null} onOpenChange={(o) => !o && setAApagar(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("Apagar a visão")} «{aApagar?.name}»?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("Só a visão salva é apagada, não os negócios. Não há como desfazer.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Cancelar")}</AlertDialogCancel>
            <AlertDialogAction
              data-testid="visao-apagar-confirmar"
              onClick={() => {
                if (aApagar) apagar.mutate(aApagar.id);
                setAApagar(null);
              }}
            >
              {t("Apagar")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/** `hoje` e `moeda` nunca entram na visão: a rota os recusa, e a tela os põe a cada chamada. */
function semDiaEMoeda(f: FiltrosDaLista): FiltrosDaLista {
  const { hoje: _hoje, moeda: _moeda, ...resto } = f;
  return resto;
}
