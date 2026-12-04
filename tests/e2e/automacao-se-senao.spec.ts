/**
 * O SE / SENÃO no designer: uma caixa só, dois caminhos (spec crm-automacao-fluxos, P2).
 *
 * A prova é pela tela, do jeito que um gerente usaria:
 *   1. montar a automação no designer — Se (condição) → "Se sim" e "Se não", cada
 *      um com uma ação — e conferir o corpo que sai para `POST /api/v1/automation-rules`;
 *   2. o cartão do Se/Senão mostra o que cada caminho faz, e reabrir o designer
 *      desenha a mesma caixa;
 *   3. "Editar" na lista leva ao designer (o formulário em lista não conhece o
 *      Se/Senão e perderia os caminhos);
 *   4. caminho sem ação não sai do designer: o motivo aparece NA CAIXA, sem API.
 *
 * Sem dependência externa: o gatilho é "lead ganhou tag" e as ações são tags.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { execFileSync } from "node:child_process";

import { test, expect, type Page, type Request } from "./helpers/test";

const APP_URL = `http://localhost:${process.env.E2E_PORT ?? "3001"}`;
const CREDS_PATH = path.join(process.cwd(), ".e2e-creds.json");
const EVIDENCIA = path.join(process.cwd(), "evidence", "automacao-se-senao-20261202");

interface Creds {
  password: string;
  users: Record<string, { email: string }>;
}

function loadCreds(): Creds {
  if (!fs.existsSync(CREDS_PATH)) {
    execFileSync("npx", ["tsx", "scripts/seed-e2e-credentials.ts"], { stdio: "inherit" });
  }
  return JSON.parse(fs.readFileSync(CREDS_PATH, "utf8")) as Creds;
}

const creds = loadCreds();
const RULE_NAME = `E2E Se/Senão ${Date.now()}`;

async function login(page: Page, email: string): Promise<void> {
  await page.goto(`${APP_URL}/login`);
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(creds.password);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await page.waitForURL(/\/app\//);
}

const ehRegra = (metodo: string) => (r: Request) =>
  r.url().includes("/api/v1/automation-rules") && r.method() === metodo;

async function escolher(page: Page, rotulo: string, opcao: string | RegExp): Promise<void> {
  await page.getByRole("combobox", { name: rotulo }).click();
  await page.getByRole("option", { name: opcao }).click();
}

async function adicionarTag(page: Page, caminho: "entao" | "senao", rotuloDoCaminho: string, tag: string): Promise<void> {
  await escolher(page, `Adicionar ação — ${rotuloDoCaminho}`, "Adicionar tag");
  await page.getByTestId(`caminho-${caminho}`).getByPlaceholder("boas-vindas, novo-lead").fill(tag);
}

test.describe("designer de automações — Se / Senão", () => {
  test.setTimeout(150_000);
  test.use({ actionTimeout: 15_000 });

  test("monta o Se/Senão, grava os dois caminhos e reabre igual", async ({ page }) => {
    let ruleId: string | undefined;
    fs.mkdirSync(EVIDENCIA, { recursive: true });
    try {
      await login(page, creds.users.manager!.email);
      await page.goto(`${APP_URL}/app/webhooks/automacoes/nova`);
      await expect(page.getByTestId("caixa-gatilho")).toBeVisible();
      await page.getByRole("textbox", { name: "Nome da automação" }).fill(RULE_NAME);

      await page.getByTestId("caixa-gatilho").click();
      await escolher(page, "O que dispara a automação", "Quando um lead ganhar uma tag");

      // ── O Se/Senão entra pela paleta, como UMA caixa ─────────────────────
      await page.getByTestId("paleta-se_senao").click();
      await expect(page.getByTestId("caixa-acao-1")).toBeVisible();
      await expect(page.getByTestId("painel-se-senao")).toBeVisible();
      // Um por automação: com ele no desenho, o item da paleta trava.
      await expect(page.getByTestId("paleta-se_senao")).toBeDisabled();

      // ── Se: a condição (campo avançado, sem depender da lista curada) ────
      await page.getByRole("button", { name: /Adicionar condição/ }).click();
      await page.getByRole("button", { name: "usar campo avançado" }).click();
      await page.getByPlaceholder("ex: lead.custom_fields.minha_chave").fill("lead.title");
      await page.getByRole("textbox", { name: "Valor" }).fill("Cliente VIP");

      // ── Se sim / Se não: uma tag em cada caminho ─────────────────────────
      await adicionarTag(page, "entao", "Se sim", "caminho-sim");
      await adicionarTag(page, "senao", "Se não", "caminho-nao");

      // O cartão mostra o que cada caminho faz.
      await expect(page.getByTestId("caixa-acao-1-entao")).toContainText("Adicionar tag");
      await expect(page.getByTestId("caixa-acao-1-senao")).toContainText("Adicionar tag");
      await page.screenshot({ path: path.join(EVIDENCIA, "designer-se-senao.png"), fullPage: true });

      // ── Salvar: UMA ação `condicional`, com a condição e os dois caminhos ─
      const [criacao] = await Promise.all([
        page.waitForRequest(ehRegra("POST")),
        page.getByTestId("designer-salvar").click(),
      ]);
      expect(criacao.postDataJSON()).toEqual({
        name: RULE_NAME,
        trigger_event: "lead.tag_added",
        conditions: [],
        actions: [
          {
            type: "condicional",
            config: {
              conditions: [{ field: "lead.title", op: "eq", value: "Cliente VIP" }],
              entao: [{ type: "add_tag", config: { tags: ["caminho-sim"] } }],
              senao: [{ type: "add_tag", config: { tags: ["caminho-nao"] } }],
            },
          },
        ],
        trigger_config: {},
      });
      const resposta = await criacao.response();
      expect(resposta?.ok()).toBeTruthy();
      ruleId = ((await resposta!.json()) as { data: { id: string } }).data.id;
      await page.waitForURL(new RegExp(`/app/webhooks/automacoes/${ruleId}$`));

      // ── Reabrir: a mesma caixa, e salvar sem mexer não muda nada ─────────
      await page.reload();
      await expect(page.getByTestId("caixa-acao-1-entao")).toContainText("Adicionar tag");
      await expect(page.getByTestId("caixa-acao-1-senao")).toContainText("Adicionar tag");
      await expect(page.getByTestId("designer-alteracoes")).toHaveCount(0);

      // ── "Editar" na lista leva ao designer, não ao formulário em lista ───
      await page.goto(`${APP_URL}/app/webhooks?aba=automacoes`);
      const cartao = page
        .getByText(RULE_NAME, { exact: true })
        .locator("xpath=ancestor::div[contains(concat(' ', normalize-space(@class), ' '), ' border-border ')][1]");
      await cartao.getByRole("button", { name: "Editar automação" }).click();
      await page.waitForURL(new RegExp(`/app/webhooks/automacoes/${ruleId}$`));
    } finally {
      if (ruleId) await page.request.delete(`${APP_URL}/api/v1/automation-rules/${ruleId}`);
    }
  });

  test("caminho sem ação não sai do designer, e o motivo aparece na caixa", async ({ page }) => {
    await login(page, creds.users.manager!.email);
    await page.goto(`${APP_URL}/app/webhooks/automacoes/nova`);
    await page.getByRole("textbox", { name: "Nome da automação" }).fill(`${RULE_NAME} recusa`);
    await page.getByTestId("caixa-gatilho").click();
    await escolher(page, "O que dispara a automação", "Quando um lead ganhar uma tag");
    await page.getByTestId("paleta-se_senao").click();
    await adicionarTag(page, "entao", "Se sim", "so-um-caminho");

    let chegouNaApi = false;
    page.on("request", (r) => {
      if (ehRegra("POST")(r)) chegouNaApi = true;
    });
    await page.getByTestId("designer-salvar").click();
    await expect(page.getByTestId("caixa-acao-1-problema")).toBeVisible();
    expect(chegouNaApi, "um Se/Senão incompleto não pode chegar à API").toBe(false);
    await page.screenshot({ path: path.join(EVIDENCIA, "designer-se-senao-recusa.png"), fullPage: true });
  });
});
