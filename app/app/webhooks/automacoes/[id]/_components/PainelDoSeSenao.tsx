"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Trash } from "@/lib/ui/icons";
import { useT } from "@/hooks/i18n/useT";
import type { Conditions } from "@/lib/automation/conditions";
import {
  MAXIMO_DE_ACOES,
  condicoesDeLinhas,
  linhasDeCondicoes,
  oDesenhoEditaAsCondicoes,
  type AcaoDaRegra,
  type LinhaDeCondicao,
  type ProblemaDoDesenho,
} from "@/lib/automation/desenho-da-regra";
import { acoesQueFechamLaco, MENSAGEM_DO_LACO_DE_LEAD } from "@/lib/schemas/webhooks";
import { ActionConfigForm, defaultActionConfig, type ActionItem } from "@/app/app/webhooks/_components/ActionConfigForm";
import { ACTION_LABELS, type ActionType } from "@/app/app/webhooks/_components/labels";

import { Cabecalho, PainelDasCondicoes, Problemas } from "./PainelDaCaixa";
import { ACOES_DA_PALETA, VISUAL_DO_SE_SENAO } from "./visual";

type Acao = { type: string; config?: Record<string, unknown> };
type ConfigDoSeSenao = { conditions: Conditions; entao: Acao[]; senao: Acao[] };
type Caminho = "entao" | "senao";

function lerConfig(acao: AcaoDaRegra): ConfigDoSeSenao {
  const c = acao.config as Partial<ConfigDoSeSenao>;
  return {
    conditions: c.conditions ?? [],
    entao: Array.isArray(c.entao) ? c.entao : [],
    senao: Array.isArray(c.senao) ? c.senao : [],
  };
}

const TITULO_DO_CAMINHO: Record<Caminho, string> = { entao: "Se sim", senao: "Se não" };

/**
 * O painel do Se/Senão — a caixa única: a condição e as duas listas de ações
 * (“Se sim” e “Se não”) editadas aqui, sem duas setas no desenho. As ações são
 * as mesmas do seletor do painel de uma ação comum, com o mesmo formulário.
 *
 * As linhas da condição ficam num estado local: a API só guarda as linhas
 * completas, e uma linha recém-criada ainda vazia sumiria do painel na hora.
 * Quem usa passa `key` com o id da caixa para o estado nascer de novo a cada
 * seleção.
 */
export function PainelDoSeSenao({
  acao,
  problemas,
  etapa,
  evento,
  onAcao,
}: {
  acao: AcaoDaRegra;
  problemas?: ProblemaDoDesenho[];
  etapa?: string;
  evento: string;
  onAcao: (acao: AcaoDaRegra) => void;
}) {
  const t = useT();
  const config = lerConfig(acao);
  const editavel = oDesenhoEditaAsCondicoes(config.conditions);
  const [linhas, setLinhas] = useState<LinhaDeCondicao[]>(() => linhasDeCondicoes(config.conditions));
  const total = config.entao.length + config.senao.length;

  const gravar = (parte: Partial<ConfigDoSeSenao>) =>
    onAcao({ ...acao, config: { ...config, ...parte } as unknown as Record<string, unknown> });

  const mudarLinhas = (novas: LinhaDeCondicao[]) => {
    setLinhas(novas);
    gravar({ conditions: condicoesDeLinhas(novas) });
  };

  const mudarCaminho = (caminho: Caminho, lista: Acao[]) => gravar({ [caminho]: lista });

  return (
    <div className="space-y-5" data-testid="painel-se-senao">
      <Cabecalho visual={VISUAL_DO_SE_SENAO} titulo={t("Se / Senão")} etapa={etapa} />
      <Problemas lista={problemas} />

      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-text">{t("Se")}</h3>
        {editavel ? (
          <PainelDasCondicoes
            dados={{ kind: "condicoes", linhas }}
            evento={evento}
            semCabecalho
            introducao="Se todas as condições valerem, a automação segue o caminho “Se sim”. Se alguma não valer, segue o “Se não”."
            onLinhas={mudarLinhas}
          />
        ) : (
          <p role="note" className="rounded-md border border-border bg-muted p-3 text-sm text-text-muted">
            {t("A condição deste Se/Senão é um grupo (qualquer uma, ou um grupo dentro de outro). Este desenho não edita esse grupo: ele é gravado como está.")}
          </p>
        )}
      </section>

      {(["entao", "senao"] as const).map((caminho) => (
        <section key={caminho} className="space-y-3" data-testid={`caminho-${caminho}`}>
          <h3 className="text-sm font-semibold text-text">{t(TITULO_DO_CAMINHO[caminho])}</h3>
          {config[caminho].length === 0 ? (
            <p className="text-xs text-text-muted">{t("Nenhuma ação ainda. Escolha uma abaixo.")}</p>
          ) : null}
          {config[caminho].map((item, i) => {
            const conhecida = item.type in ACTION_LABELS;
            return (
              <div key={i} className="space-y-3 rounded-md border border-border p-3" data-testid={`${caminho}-acao-${i}`}>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium text-text">
                    {conhecida ? t(ACTION_LABELS[item.type as ActionType]) : item.type}
                  </p>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={t("Remover ação")}
                    onClick={() => mudarCaminho(caminho, config[caminho].filter((_, j) => j !== i))}
                  >
                    <Trash size={14} aria-hidden />
                  </Button>
                </div>
                {acoesQueFechamLaco(evento, [item]).length > 0 ? (
                  <p role="alert" className="rounded-md border border-error/40 bg-error-bg p-3 text-sm text-error-fg">
                    {t(MENSAGEM_DO_LACO_DE_LEAD)}
                  </p>
                ) : null}
                {conhecida ? (
                  <ActionConfigForm
                    action={item as unknown as ActionItem}
                    onChange={(next) =>
                      mudarCaminho(caminho, config[caminho].map((a, j) => (j === i ? (next as unknown as Acao) : a)))
                    }
                  />
                ) : (
                  <p className="text-sm text-text-muted">
                    {t("Esta ação não existe nesta instalação. Exclua a caixa ou escolha outra ação.")}
                  </p>
                )}
              </div>
            );
          })}
          <Select
            value=""
            onValueChange={(tipo) =>
              mudarCaminho(caminho, [...config[caminho], defaultActionConfig(tipo as ActionItem["type"]) as unknown as Acao])
            }
            disabled={total >= MAXIMO_DE_ACOES}
          >
            <SelectTrigger aria-label={`${t("Adicionar ação")} — ${t(TITULO_DO_CAMINHO[caminho])}`}>
              <Plus size={14} aria-hidden />
              <SelectValue placeholder={t("Adicionar ação")} />
            </SelectTrigger>
            <SelectContent>
              {ACOES_DA_PALETA.map((tipo) => (
                <SelectItem key={tipo} value={tipo} disabled={acoesQueFechamLaco(evento, [{ type: tipo }]).length > 0}>
                  {t(ACTION_LABELS[tipo])}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </section>
      ))}
      <p className="text-xs text-text-muted">
        {t("No máximo 10 ações no total, contando os dois caminhos.")}
      </p>
    </div>
  );
}
