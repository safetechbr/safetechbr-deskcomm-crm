import { randomInt, randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

import { createClient } from "@supabase/supabase-js";
import { test, expect, type Page } from "./helpers/test";

import { credenciaisSupabaseDeTeste } from "../../scripts/lib/env-de-teste";

/**
 * MOVER A ETAPA DO FUNIL SEM SAIR DA CONVERSA — pelo chip e pela tecla `m`.
 *
 * Na `main`, o Inbox não tinha NENHUM jeito de mudar a etapa do lead (o seletor
 * do painel foi removido em 25/11/2026): quem atendia saía para o quadro do
 * funil, achava o card e o arrastava. O chip acima da caixa de resposta e a
 * paleta do atalho `m` são agora o único caminho — e o que se prova aqui é o que
 * o atendente VÊ e CLICA, com o banco como testemunha do que foi gravado.
 *
 * ─── O que este arquivo cobre ───────────────────────────────────────────────
 *
 * 1. um negócio aberto: o chip mostra a etapa, a lista marca a atual, escolher
 *    MOVE (o banco confirma) e o chip passa a mostrar a nova;
 * 2. `m` abre a paleta, "digitar parte do nome + Enter" move; e `m` DENTRO da
 *    caixa de resposta escreve a letra, não abre nada;
 * 3. dois negócios abertos: sem chip, e o `m` diz por quê — nunca move o errado;
 * 4. nenhum negócio: sem chip, e o `m` diz por quê;
 * 5. etapa de perda: não move; abre o diálogo de motivo, e cancelar deixa o banco
 *    como estava;
 * 6. a 390px: o chip cabe na tela, dentro da coluna do compositor, e o alvo de
 *    toque tem 44px. Medido por ferramenta (`getBoundingClientRect`).
 *
 * Os dados são DESTE arquivo (semeados no `beforeAll`, apagados no `afterAll`):
 * se a semeadura falhar, os casos FALHAM.
 */

interface E2ECreds {
  password: string;
  users: Record<string, { id: string; email: string; role: string }>;
}

const creds = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), ".e2e-creds.json"), "utf8"),
) as E2ECreds;
const PASTA_DE_EVIDENCIA = path.join(process.cwd(), "evidence", "inbox-mover-etapa-no-compositor");

const credenciais = credenciaisSupabaseDeTeste();
const db = createClient(credenciais.url, credenciais.serviceRole, {
  auth: { persistSession: false },
});

const SUFIXO = randomUUID().slice(0, 8);
const contatos: string[] = [];
const conversas: string[] = [];
const leads: string[] = [];
let canal = "";
let orgId = "";

/** As etapas do funil semeado: duas comuns e, se houver, a de perda. */
let etapaA = { id: "", name: "" };
let etapaB = { id: "", name: "" };
let etapaPerda: { id: string; name: string } | null = null;
let funilId = "";

/** As conversas: A tem 1 negócio aberto, B tem 2, C não tem nenhum. */
let conversaUm = "";
let leadDaConversaUm = "";
let conversaDois = "";
let conversaZero = "";

async function login(page: Page, email: string): Promise<void> {
  await page.goto("/login");
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(creds.password);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await page.waitForURL(/\/app\//);
}

async function insere(tabela: string, valores: Record<string, unknown>): Promise<string> {
  const { data, error } = await db.from(tabela).insert(valores).select("id").single();
  if (error) throw new Error(`${tabela}: ${error.message}`);
  return (data as { id: string }).id;
}

async function novoContatoComConversa(
  nome: string,
): Promise<{ contato: string; conversa: string }> {
  const contato = await insere("contacts", {
    organization_id: orgId,
    name: nome,
    phone_number: `+5511${randomInt(100000000, 1000000000)}`,
  });
  const conversa = await insere("conversations", {
    organization_id: orgId,
    contact_id: contato,
    channel_session_id: canal,
    status: "open",
    last_message_at: new Date().toISOString(),
  });
  await insere("messages", {
    organization_id: orgId,
    contact_id: contato,
    conversation_id: conversa,
    channel_session_id: canal,
    direction: "inbound",
    type: "text",
    status: "received",
    body: `Oi, quero saber do pedido ${SUFIXO}`,
    sent_at: new Date().toISOString(),
    external_id: `etapa-${SUFIXO}-${randomUUID()}`,
  });
  contatos.push(contato);
  conversas.push(conversa);
  return { contato, conversa };
}

async function novoNegocio(contato: string, titulo: string, etapa: string): Promise<string> {
  const id = await insere("crm_leads", {
    organization_id: orgId,
    contact_id: contato,
    pipeline_id: funilId,
    stage_id: etapa,
    title: titulo,
  });
  leads.push(id);
  return id;
}

async function etapaNoBanco(leadId: string): Promise<string> {
  const { data, error } = await db.from("crm_leads").select("stage_id").eq("id", leadId).single();
  if (error) throw new Error(`crm_leads: ${error.message}`);
  return (data as { stage_id: string }).stage_id;
}

async function abrirConversa(page: Page, conversaId: string): Promise<void> {
  await page.goto(`/app/inbox/${conversaId}`);
  await page.waitForURL(new RegExp(`/app/inbox\\?id=${conversaId}`), { timeout: 60_000 });
  await expect(
    page.getByTestId("message-bubble").first(),
    "a conversa semeada abriu sem nenhuma bolha — a semeadura falhou",
  ).toBeVisible({ timeout: 30_000 });
}

test.beforeAll(async () => {
  const { data: membro, error } = await db
    .from("user_organizations")
    .select("organization_id")
    .eq("user_id", creds.users.agent!.id)
    .limit(1)
    .maybeSingle();
  if (error || !membro) throw new Error(`organização do agente: ${error?.message ?? "não achei"}`);
  orgId = (membro as { organization_id: string }).organization_id;

  const { data: funil } = await db
    .from("crm_pipelines")
    .select("id, crm_stages(id, name, position, is_won, is_lost, is_archived)")
    .eq("organization_id", orgId)
    .eq("is_archived", false)
    .limit(1)
    .maybeSingle();
  const etapas = (
    (
      funil as {
        crm_stages?: Array<{
          id: string;
          name: string;
          position: number;
          is_won: boolean;
          is_lost: boolean;
          is_archived: boolean;
        }>;
      } | null
    )?.crm_stages ?? []
  )
    .filter((e) => !e.is_archived)
    .sort((a, b) => Number(a.position) - Number(b.position));
  const comuns = etapas.filter((e) => !e.is_won && !e.is_lost);
  if (!funil || comuns.length < 2)
    throw new Error("a org de teste não tem funil com 2 etapas comuns");
  funilId = (funil as { id: string }).id;
  etapaA = { id: comuns[0]!.id, name: comuns[0]!.name };
  etapaB = { id: comuns[1]!.id, name: comuns[1]!.name };
  const perda = etapas.find((e) => e.is_lost);
  etapaPerda = perda ? { id: perda.id, name: perda.name } : null;

  canal = await insere("channel_sessions", {
    organization_id: orgId,
    waha_session_name: `etapa-${SUFIXO}`,
    display_name: `Canal etapa ${SUFIXO}`,
    status: "WORKING",
    webhook_secret_encrypted: "\\x00",
  });

  const um = await novoContatoComConversa(`Cliente um negócio ${SUFIXO}`);
  conversaUm = um.conversa;
  leadDaConversaUm = await novoNegocio(um.contato, `Negócio único ${SUFIXO}`, etapaA.id);

  const dois = await novoContatoComConversa(`Cliente dois negócios ${SUFIXO}`);
  conversaDois = dois.conversa;
  await novoNegocio(dois.contato, `Negócio 1 ${SUFIXO}`, etapaA.id);
  await novoNegocio(dois.contato, `Negócio 2 ${SUFIXO}`, etapaA.id);

  const zero = await novoContatoComConversa(`Cliente sem negócio ${SUFIXO}`);
  conversaZero = zero.conversa;

  fs.mkdirSync(PASTA_DE_EVIDENCIA, { recursive: true });
});

test.afterAll(async () => {
  if (leads.length) await db.from("crm_leads").delete().in("id", leads);
  if (conversas.length) await db.from("conversations").delete().in("id", conversas);
  if (contatos.length) await db.from("contacts").delete().in("id", contatos);
  if (canal) await db.from("channel_sessions").delete().eq("id", canal);
});

test.describe("mover a etapa do funil pela conversa", () => {
  test("chip: mostra a etapa, marca a atual na lista, move e o banco confirma", async ({
    page,
  }) => {
    await login(page, creds.users.agent!.email);
    await abrirConversa(page, conversaUm);

    const chip = page.getByTestId("inbox-etapa-chip");
    await expect(chip).toBeVisible({ timeout: 30_000 });
    await expect(chip).toContainText(etapaA.name);
    await page.screenshot({ path: path.join(PASTA_DE_EVIDENCIA, "1-chip-fechado.png") });

    await chip.click();
    const atual = page.getByTestId(`inbox-etapa-opcao-${etapaA.id}`);
    await expect(atual).toBeVisible();
    await expect(atual.locator("xpath=ancestor::li")).toHaveAttribute("aria-selected", "true");
    await page.screenshot({ path: path.join(PASTA_DE_EVIDENCIA, "2-chip-lista-aberta.png") });

    await page.getByTestId(`inbox-etapa-opcao-${etapaB.id}`).click();
    await expect(page.getByText("Etapa atualizada.").first()).toBeVisible();
    // O banco é a testemunha: a tela não pode afirmar o que o servidor não gravou.
    await expect.poll(() => etapaNoBanco(leadDaConversaUm), { timeout: 15_000 }).toBe(etapaB.id);
    await expect(chip).toContainText(etapaB.name);
    await page.screenshot({ path: path.join(PASTA_DE_EVIDENCIA, "3-chip-depois-de-mover.png") });
  });

  test("tecla m: abre a paleta, digitar parte do nome + Enter move; dentro da caixa de resposta, m é só a letra", async ({
    page,
  }) => {
    // Volta o negócio para a etapa A, para o caso não depender da ordem dos testes.
    await db.from("crm_leads").update({ stage_id: etapaB.id }).eq("id", leadDaConversaUm);
    await login(page, creds.users.agent!.email);
    await abrirConversa(page, conversaUm);
    await expect(page.getByTestId("inbox-etapa-chip")).toContainText(etapaB.name, {
      timeout: 30_000,
    });

    // Dentro da caixa de resposta, `m` digita.
    const caixa = page.getByRole("textbox", { name: "Mensagem", exact: true });
    await page.getByRole("button", { name: "Assumir atendimento", exact: true }).click();
    await expect(caixa).toBeEditable();
    await caixa.click();
    await page.keyboard.type("mesa");
    await expect(caixa).toHaveValue("mesa");
    await expect(page.getByTestId("inbox-paleta-de-etapas")).toHaveCount(0);
    await caixa.fill("");

    // Fora dela, `m` abre a paleta.
    await page.locator("body").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("m");
    const paleta = page.getByTestId("inbox-paleta-de-etapas");
    await expect(paleta).toBeVisible();
    await expect(page.getByTestId("inbox-paleta-busca")).toBeFocused();
    await page.screenshot({ path: path.join(PASTA_DE_EVIDENCIA, "4-paleta-aberta.png") });

    // Parte do nome da etapa A, sem acento e em minúsculas.
    const trecho = etapaA.name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().slice(0, 3);
    await page.getByTestId("inbox-paleta-busca").fill(trecho);
    await page.screenshot({ path: path.join(PASTA_DE_EVIDENCIA, "5-paleta-filtrada.png") });
    await page.keyboard.press("Enter");

    await expect(paleta).toHaveCount(0);
    await expect.poll(() => etapaNoBanco(leadDaConversaUm), { timeout: 15_000 }).toBe(etapaA.id);
    await expect(page.getByTestId("inbox-etapa-chip")).toContainText(etapaA.name);
  });

  test("dois negócios abertos: sem chip, e o m diz por quê, sem mover nenhum", async ({ page }) => {
    await login(page, creds.users.agent!.email);
    await abrirConversa(page, conversaDois);
    // Espera a leitura do resumo terminar antes de afirmar a ausência.
    await page.waitForResponse((r) => r.url().includes("/crm-summary") && r.ok(), {
      timeout: 30_000,
    });
    await expect(page.getByTestId("inbox-etapa-chip")).toHaveCount(0);

    await page.locator("body").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("m");
    await expect(
      page.getByText("Há mais de um negócio aberto neste contato. Mova pelo funil."),
    ).toBeVisible();
    await expect(page.getByTestId("inbox-paleta-de-etapas")).toHaveCount(0);
    await page.screenshot({ path: path.join(PASTA_DE_EVIDENCIA, "6-dois-negocios.png") });
  });

  test("nenhum negócio: sem chip, e o m diz por quê", async ({ page }) => {
    await login(page, creds.users.agent!.email);
    await abrirConversa(page, conversaZero);
    await page.waitForResponse((r) => r.url().includes("/crm-summary") && r.ok(), {
      timeout: 30_000,
    });
    await expect(page.getByTestId("inbox-etapa-chip")).toHaveCount(0);

    await page.locator("body").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("m");
    await expect(page.getByText("Esta conversa não tem um negócio aberto no funil.")).toBeVisible();
    await expect(page.getByTestId("inbox-paleta-de-etapas")).toHaveCount(0);
  });

  test("etapa de perda: pede o motivo e, cancelando, o banco fica como estava", async ({
    page,
  }) => {
    test.skip(!etapaPerda, "o funil semeado não tem etapa de perda");
    await db.from("crm_leads").update({ stage_id: etapaA.id }).eq("id", leadDaConversaUm);
    await login(page, creds.users.agent!.email);
    await abrirConversa(page, conversaUm);

    await page.getByTestId("inbox-etapa-chip").click();
    await page.getByTestId(`inbox-etapa-opcao-${etapaPerda!.id}`).click();

    // O diálogo de motivo do quadro; a etapa NÃO mudou.
    const dialogo = page.getByRole("dialog");
    await expect(dialogo).toBeVisible();
    await page.screenshot({
      path: path.join(PASTA_DE_EVIDENCIA, "7-etapa-de-perda-pede-motivo.png"),
    });
    expect(await etapaNoBanco(leadDaConversaUm)).toBe(etapaA.id);

    await page.keyboard.press("Escape");
    await expect(dialogo).toHaveCount(0);
    expect(await etapaNoBanco(leadDaConversaUm)).toBe(etapaA.id);
    await expect(page.getByTestId("inbox-etapa-chip")).toContainText(etapaA.name);
  });

  test("a 390px: o chip cabe na tela, dentro da coluna do compositor, com alvo de toque de 44px", async ({
    page,
  }) => {
    await db.from("crm_leads").update({ stage_id: etapaA.id }).eq("id", leadDaConversaUm);
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page, creds.users.agent!.email);
    await abrirConversa(page, conversaUm);

    const chip = page.getByTestId("inbox-etapa-chip");
    await expect(chip).toBeVisible({ timeout: 30_000 });

    // Medida por ferramenta, nunca a olho.
    const medidas = await page.evaluate(() => {
      const chipEl = document.querySelector('[data-testid="inbox-etapa-chip"]') as HTMLElement;
      const linha = document.querySelector('[data-testid="inbox-etapa-chip-linha"]') as HTMLElement;
      const c = chipEl.getBoundingClientRect();
      const l = (linha.parentElement as HTMLElement).getBoundingClientRect();
      return {
        viewport: window.innerWidth,
        chip: { left: c.left, right: c.right, height: c.height },
        coluna: { left: l.left, right: l.right },
      };
    });
    expect(medidas.chip.left, "o chip começa antes da borda esquerda").toBeGreaterThanOrEqual(0);
    expect(medidas.chip.right, "o chip passa da borda direita da tela").toBeLessThanOrEqual(
      medidas.viewport,
    );
    expect(medidas.chip.right, "o chip passa da coluna do compositor").toBeLessThanOrEqual(
      medidas.coluna.right + 1,
    );
    expect(medidas.chip.height, "alvo de toque menor que 44px").toBeGreaterThanOrEqual(44);

    await page.screenshot({ path: path.join(PASTA_DE_EVIDENCIA, "8-chip-390px.png") });
    await chip.click();
    await expect(page.getByTestId(`inbox-etapa-opcao-${etapaB.id}`)).toBeVisible();
    await page.screenshot({ path: path.join(PASTA_DE_EVIDENCIA, "9-chip-390px-lista.png") });
  });
});
