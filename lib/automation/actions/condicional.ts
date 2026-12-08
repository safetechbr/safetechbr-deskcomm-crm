/**
 * A ação "Se / Senão" (spec crm-automacao-fluxos, P2).
 *
 * Um desvio da regra: avalia uma condição sobre o MESMO contexto que as
 * condições da regra veem (`evaluateConditions`) e executa SÓ um dos dois
 * caminhos — `entao` ou `senao`. Mora em `automation_rules.actions` como o
 * `ai_decide`, sem coluna nova: o motor continua um loop sobre `actions`.
 *
 * Os executores dos caminhos são os de sempre (`getAction`). O schema
 * (`condicionalSchema`) já proíbe `condicional`/`ai_decide` dentro dos
 * caminhos; aqui a recusa se repete porque a regra pode chegar por SQL ou
 * import (defesa em profundidade, como no `ai_decide`).
 *
 * Honestidade do resultado: devolve UM `ActionResultDetail` e o motor soma o de
 * cima. Qualquer ação do caminho que falhou ou foi pulada faz o desvio inteiro
 * valer `failed` — nunca "sucesso" para o que não saiu. Quem lê a aba
 * Atividade vê o caminho tomado e o resultado de cada ação em
 * `detail.ramo` / `detail.resultados`.
 *
 * LIMITE CONHECIDO (shortcut): o Reenviar do `call_webhook` lê as posições de
 * `actions_result` no nível de cima; um webhook dentro do Se/Senão sai com id
 * de entrega único e estável, mas o Reenviar não o alcança. Subir quando
 * alguém precisar reenviar webhook de dentro de um caminho.
 */
import { getAction, registerAction } from "@/lib/automation/actions";
import { evaluateConditions } from "@/lib/automation/conditions";
import { mensagemDeErro } from "@/lib/automation/actions/erro-legivel";
import type { ActionCtx, ActionResultDetail } from "@/lib/automation/types";
import { ACAO_CONDICIONAL, acoesQueFechamLaco, condicionalSchema } from "@/lib/schemas/webhooks";

type Ramo = "entao" | "senao";
type Acao = { type: string; config?: Record<string, unknown> };

const configSchema = condicionalSchema.shape.config;

function lerConfig(config: Record<string, unknown>) {
  const lido = configSchema.safeParse(config);
  return lido.success ? lido.data : null;
}

/** O caminho que a condição manda tomar, sobre o contexto do evento. */
function ramoTomado(conditions: Parameters<typeof evaluateConditions>[0], ctx: ActionCtx): Ramo {
  return evaluateConditions(conditions, ctx.context) ? "entao" : "senao";
}

/**
 * Índice de cada ação de dentro do caminho. A entrega do webhook de saída
 * (#1529) é função do índice: dois webhooks do mesmo caminho com o índice da
 * ação de fora colidiriam no mesmo id e o receptor descartaria o segundo como
 * duplicata. `(fora + 1) * 1000` fica acima de qualquer índice de topo (máx. 9).
 */
function indiceInterno(indiceDeFora: number | undefined, ramo: Ramo, i: number): number {
  return ((indiceDeFora ?? 0) + 1) * 1000 + (ramo === "senao" ? 100 : 0) + i;
}

function ctxDaAcao(ctx: ActionCtx, ramo: Ramo, i: number): ActionCtx {
  return { ...ctx, actionIndex: indiceInterno(ctx.actionIndex, ramo, i) };
}

async function postponeUntil(ctx: ActionCtx, config: Record<string, unknown>): Promise<string | null> {
  const c = lerConfig(config);
  if (!c) return null; // config inválida falha no execute, não adia
  // Só o caminho que SERÁ tomado pode adiar o evento: adiar pelo outro atrasaria
  // as demais regras do gatilho por uma ação que nunca vai rodar.
  const ramo = ramoTomado(c.conditions, ctx);
  for (const [i, acao] of (c[ramo] as Acao[]).entries()) {
    const alvo = getAction(acao.type);
    if (!alvo?.postponeUntil) continue;
    const ate = await alvo.postponeUntil(ctxDaAcao(ctx, ramo, i), acao.config ?? {});
    if (ate) return ate;
  }
  return null;
}

async function execute(ctx: ActionCtx, config: Record<string, unknown>): Promise<ActionResultDetail> {
  const c = lerConfig(config);
  if (!c) {
    return { type: ACAO_CONDICIONAL, status: "failed", error: "config_invalida", detail: { reason: "config_invalida" } };
  }

  const ramo = ramoTomado(c.conditions, ctx);
  const resultados: ActionResultDetail[] = [];
  for (const [i, acao] of (c[ramo] as Acao[]).entries()) {
    const executor = acao.type === ACAO_CONDICIONAL ? undefined : getAction(acao.type);
    if (!executor) {
      resultados.push({ type: acao.type, status: "failed", error: "unknown_action" });
      continue;
    }
    // Mesma defesa do motor (#1528): regravar o lead reemitiria o gatilho.
    if (acoesQueFechamLaco(ctx.event.event_type, [acao]).length) {
      resultados.push({ type: acao.type, status: "skipped", error: "acao_fecharia_laco" });
      continue;
    }
    try {
      resultados.push(await executor.execute(ctxDaAcao(ctx, ramo, i), acao.config ?? {}));
    } catch (err) {
      resultados.push({ type: acao.type, status: "failed", error: mensagemDeErro(err) });
    }
  }

  // Falha/skip vence adiamento, como no agregador do motor.
  const naoSaiu = resultados.some((r) => r.status === "failed" || r.status === "skipped");
  const adiou = resultados.some((r) => r.status === "postponed");
  const status = naoSaiu ? "failed" : adiou ? "postponed" : "success";
  return {
    type: ACAO_CONDICIONAL,
    status,
    ...(naoSaiu ? { error: "acao_do_caminho_nao_saiu" } : {}),
    detail: { ramo, resultados },
  };
}

registerAction({ type: ACAO_CONDICIONAL, postponeUntil, execute });
