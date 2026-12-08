/**
 * Visões salvas da Lista do funil (spec `crm-visoes-salvas`, VISOES-05..09).
 *
 * Dois caminhos, pela tela de quem opera (manager, sem MFA):
 *
 * 1. Salvar "meus abertos parados há 7+ dias", sair da página, voltar e abrir a
 *    visão: a lista mostra exatamente os mesmos negócios, e o filtro vira
 *    endereço (link copiável).
 * 2. Abrir uma visão cujo responsável saiu da organização: ela abre SEM esse
 *    critério e a tela diz qual critério ficou de fora (nada some em silêncio).
 *
 * ⚠️ A spec original falava em "apagar a etiqueta usada e reabrir". Só o
 * responsável é conferido contra o que existe hoje: uma etiqueta que sumiu do
 * vocabulário continua um filtro válido (casa com zero negócios). Por isso o caso
 * 2 usa o responsável.
 *
 * Funil PRÓPRIO: o funil padrão é de outros specs, e os negócios daqui mudariam
 * o que eles contam. A medida de tempo (abrir a visão duas vezes) é gravada em
 * `evidence/visoes-salvas/tempo.json`.
 */
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

import { createClient } from "@supabase/supabase-js";

import { carregarEnvLocal } from "../../scripts/lib/env-de-teste";
import { expect, test, type Page } from "./helpers/test";
import { lerCreds } from "./helpers/login-admin";

interface CredsDoManager {
  password: string;
  org_id: string;
  users: Record<string, { email: string; id?: string }>;
}

const creds = lerCreds() as unknown as CredsDoManager;
const SUFIXO = `${Date.now()}`.slice(-7);
const EVIDENCIA = path.join(process.cwd(), "evidence", "visoes-salvas");
const DIA = 24 * 60 * 60 * 1000;

test.describe("visões salvas da Lista do funil", () => {
  test.describe.configure({ timeout: 240_000, mode: "serial" });

  const env = carregarEnvLocal();
  const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL!, env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  let funilId = "";
  let managerId = "";
  /** Meus (do manager) e parados há 10 dias: o que a visão tem de mostrar. */
  const esperados: string[] = [];
  /** Os que a visão tem de deixar de fora. */
  const excluidos: string[] = [];

  async function limpar(): Promise<void> {
    const { data } = await admin
      .from("crm_pipelines")
      .select("id")
      .eq("organization_id", creds.org_id)
      .like("name", "Visoes E2E %");
    const ids = ((data ?? []) as { id: string }[]).map((p) => p.id);
    if (ids.length === 0) return;
    await admin.from("crm_saved_views").delete().in("pipeline_id", ids);
    await admin.from("crm_lead_activities").delete().in("pipeline_id", ids);
    await admin.from("crm_leads").delete().in("pipeline_id", ids);
    await admin.from("crm_stages").delete().in("pipeline_id", ids);
    await admin.from("crm_pipelines").delete().in("id", ids);
  }

  test.beforeAll(async () => {
    managerId = creds.users.manager?.id ?? "";
    expect(managerId, "o seed de credenciais não gravou o id do manager").toBeTruthy();
    await limpar();

    const { data: funil, error } = await admin
      .from("crm_pipelines")
      .insert({
        organization_id: creds.org_id,
        name: `Visoes E2E ${SUFIXO}`,
        slug: `visoes-e2e-${SUFIXO}`,
      })
      .select("id")
      .single();
    if (error) throw new Error(`funil: ${error.message}`);
    funilId = (funil as { id: string }).id;

    const { data: etapa, error: erroEtapa } = await admin
      .from("crm_stages")
      .insert({
        organization_id: creds.org_id,
        pipeline_id: funilId,
        name: "Entrada",
        slug: `entrada-${SUFIXO}`,
        position: 1000,
      })
      .select("id")
      .single();
    if (erroEtapa) throw new Error(`etapa: ${erroEtapa.message}`);
    const etapaId = (etapa as { id: string }).id;

    // [título, responsável, dias parado]
    const negocios: [string, string | null, number][] = [
      ["Meu parado A", managerId, 10],
      ["Meu parado B", managerId, 20],
      ["Meu recente", managerId, 1],
      ["Sem dono parado", null, 30],
    ];
    let posicao = 1000;
    for (const [titulo, dono, dias] of negocios) {
      const { data, error: erroLead } = await admin
        .from("crm_leads")
        .insert({
          organization_id: creds.org_id,
          pipeline_id: funilId,
          stage_id: etapaId,
          title: `${titulo} ${SUFIXO}`,
          owner_user_id: dono,
          position_in_stage: posicao,
          source: "manual",
          stage_changed_at: new Date(Date.now() - dias * DIA).toISOString(),
        })
        .select("id")
        .single();
      if (erroLead) throw new Error(`lead ${titulo}: ${erroLead.message}`);
      posicao += 1000;
      const id = (data as { id: string }).id;
      (dono === managerId && dias >= 7 ? esperados : excluidos).push(id);
    }
  });

  test.afterAll(async () => {
    await limpar();
  });

  async function entrar(page: Page): Promise<void> {
    await page.goto("/login");
    await page.locator("#email").fill(creds.users.manager!.email);
    await page.locator("#password").fill(creds.password);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.waitForURL(/\/app\//);
  }

  async function abrirALista(page: Page, query = ""): Promise<void> {
    await page.goto(`/app/pipelines/${funilId}?visao=lista${query}`);
    await expect(page.getByTestId("lista-do-funil")).toBeVisible({ timeout: 60_000 });
  }

  async function idsNaLista(page: Page): Promise<string[]> {
    const ids = await page
      .locator('[data-testid^="lista-negocio-"]')
      .evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")!.replace("lista-negocio-", "")));
    return ids.sort();
  }

  test("salva, sai, volta e abre: a mesma lista, e o filtro vira endereço", async ({ page }) => {
    await entrar(page);
    await abrirALista(page);

    // Sem filtro: os quatro negócios.
    await expect(page.locator('[data-testid^="lista-negocio-"]')).toHaveCount(4);

    await page.getByTestId("lista-filtro-dono").click();
    await page.getByRole("menuitem", { name: "Eu", exact: true }).click();
    await expect(page).toHaveURL(/owner=/);
    await page.getByTestId("lista-filtro-parado").click();
    await page.getByRole("menuitem", { name: "Parado há 7+ dias" }).click();

    await expect(page).toHaveURL(/owner=/);
    await expect(page).toHaveURL(/dias_na_etapa_min=7/);
    await expect(page.locator('[data-testid^="lista-negocio-"]')).toHaveCount(esperados.length);
    const antes = await idsNaLista(page);
    expect(antes).toEqual([...esperados].sort());

    // Salva a visão.
    await page.getByTestId("lista-visoes").click();
    await page.getByLabel("Nome da visão").fill(`Meus abertos parados ${SUFIXO}`);
    await page.getByTestId("visao-salvar").click();
    await expect(page.getByRole("button", { name: `Meus abertos parados ${SUFIXO}`, exact: true })).toBeVisible();
    fs.mkdirSync(EVIDENCIA, { recursive: true });
    await page.screenshot({ path: path.join(EVIDENCIA, "e2e-1-visao-salva.png") });

    // Sai da página (outra tela do app) e volta para a Lista sem filtro nenhum.
    await page.goto("/app");
    await page.waitForURL(/\/app/);
    await abrirALista(page);
    await expect(page.locator('[data-testid^="lista-negocio-"]')).toHaveCount(4);

    // Abre a visão: mesma lista de antes. Duas aberturas, para medir o tempo.
    const tempos: number[] = [];
    for (let volta = 0; volta < 2; volta++) {
      if (volta > 0) await abrirALista(page);
      await page.getByTestId("lista-visoes").click();
      const inicio = Date.now();
      await page.getByRole("button", { name: `Meus abertos parados ${SUFIXO}`, exact: true }).click();
      await expect(page.locator('[data-testid^="lista-negocio-"]')).toHaveCount(esperados.length);
      tempos.push(Date.now() - inicio);
      expect(await idsNaLista(page)).toEqual(antes);
      await expect(page).toHaveURL(/dias_na_etapa_min=7/);
      await expect(page.getByTestId("visao-aviso")).toHaveCount(0);
    }
    fs.writeFileSync(
      path.join(EVIDENCIA, "tempo.json"),
      JSON.stringify({ aberturas_ms: tempos, negocios_no_funil: 4, medido_em: new Date().toISOString() }, null, 2),
    );
    await page.screenshot({ path: path.join(EVIDENCIA, "e2e-2-visao-aberta.png") });
  });

  test("responsável que saiu: a visão abre sem ele e a tela avisa", async ({ page }) => {
    // Visão gravada com um responsável que não é mais da organização, como ficaria
    // depois de a pessoa sair do time. Inserida pelo servidor: pela API o valor
    // seria aceito (a escrita só confere o formato), mas a pessoa não existe mais.
    const { error } = await admin.from("crm_saved_views").insert({
      organization_id: creds.org_id,
      pipeline_id: funilId,
      owner_user_id: managerId,
      name: `Da pessoa que saiu ${SUFIXO}`,
      definition: { filtros: { owner: randomUUID(), dias_na_etapa_min: 7 }, ordem: null },
    });
    if (error) throw new Error(`visão: ${error.message}`);

    await entrar(page);
    await abrirALista(page);
    await page.getByTestId("lista-visoes").click();
    await page.getByRole("button", { name: `Da pessoa que saiu ${SUFIXO}`, exact: true }).click();

    const aviso = page.getByTestId("visao-aviso");
    await expect(aviso).toBeVisible();
    await expect(aviso).toContainText(/respons/i);
    // Sem o responsável, só o filtro de dias vale: os três parados do funil.
    await expect(page).not.toHaveURL(/owner=/);
    await expect(page).toHaveURL(/dias_na_etapa_min=7/);
    await expect(page.locator('[data-testid^="lista-negocio-"]')).toHaveCount(
      esperados.length + 1,
    );
    await page.screenshot({ path: path.join(EVIDENCIA, "e2e-3-aviso-criterio-sumido.png") });
  });
});
