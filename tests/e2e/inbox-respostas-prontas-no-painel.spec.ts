import { randomInt, randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

import { createClient } from "@supabase/supabase-js";
import { test, expect, type Page } from "./helpers/test";

import { credenciaisSupabaseDeTeste } from "../../scripts/lib/env-de-teste";

/**
 * RESPOSTAS PRONTAS NO PAINEL DA CONVERSA — pela tela, como o atendente faz.
 *
 * O bloco fica logo abaixo de "Atendimento" no painel lateral, mostra o tipo
 * de cada resposta (texto, foto, vídeo, áudio) e o clique só PREPARA o
 * Composer: texto no campo, mídia na prévia de anexo. Nada é enviado no
 * clique — o caso conta as mensagens da conversa antes e depois.
 *
 * Não cobre o "gravando áudio…" no aparelho do cliente: isso é do canal, e
 * a ordem presença → voz é medida em `tests/unit/envio-simula-gravacao.test.ts`.
 */

interface E2ECreds {
  password: string;
  users: Record<string, { id: string; email: string; role: string }>;
}

const creds = JSON.parse(fs.readFileSync(path.join(process.cwd(), ".e2e-creds.json"), "utf8")) as E2ECreds;
const EVIDENCIA = "evidence/mensagens-prontas-no-painel";

const credenciais = credenciaisSupabaseDeTeste();
const db = createClient(credenciais.url, credenciais.serviceRole, { auth: { persistSession: false } });

const SUFIXO = randomUUID().slice(0, 8);
let orgId = "";
let canal = "";
let contato = "";
let conversa = "";

async function insere(tabela: string, valores: Record<string, unknown>): Promise<string> {
  const { data, error } = await db.from(tabela).insert(valores).select("id").single();
  if (error) throw new Error(`${tabela}: ${error.message}`);
  return (data as { id: string }).id;
}

async function login(page: Page): Promise<void> {
  await page.goto("/login");
  await page.locator("#email").fill(creds.users.agent!.email);
  await page.locator("#password").fill(creds.password);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await page.waitForURL(/\/app\//);
}

async function contarMensagens(): Promise<number> {
  const { count, error } = await db
    .from("messages")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", orgId)
    .eq("conversation_id", conversa);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

test.beforeAll(async () => {
  const { data, error } = await db
    .from("user_organizations")
    .select("organization_id")
    .eq("user_id", creds.users.agent!.id)
    .limit(1)
    .maybeSingle();
  if (error || !data) throw new Error(`organização do agente: ${error?.message ?? "não achei"}`);
  orgId = (data as { organization_id: string }).organization_id;

  canal = await insere("channel_sessions", {
    organization_id: orgId,
    waha_session_name: `prontas-${SUFIXO}`,
    display_name: `Canal prontas ${SUFIXO}`,
    status: "WORKING",
    webhook_secret_encrypted: "\\x00",
  });
  contato = await insere("contacts", {
    organization_id: orgId,
    name: `Cliente prontas ${SUFIXO}`,
    phone_number: `+5511${randomInt(100000000, 1000000000)}`,
  });
  conversa = await insere("conversations", {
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
    body: `Oi, tem o carro ainda? ${SUFIXO}`,
    sent_at: new Date().toISOString(),
    external_id: `prontas-${SUFIXO}-${randomUUID()}`,
  });
});

test.afterAll(async () => {
  if (conversa) await db.from("conversations").delete().eq("id", conversa);
  if (contato) await db.from("contacts").delete().eq("id", contato);
  if (canal) await db.from("channel_sessions").delete().eq("id", canal);
});

test("painel lista respostas prontas por tipo e o clique só prepara o Composer", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page);

  const tituloTexto = `Saudação ${SUFIXO}`;
  const corpoTexto = `Olá! Ainda temos sim ${SUFIXO}`;
  const tituloVideo = `Tour do carro ${SUFIXO}`;
  const criadas: string[] = [];
  const criar = async (title: string, body: string) => {
    const r = await page.request.post("/api/v1/message-templates", { data: { title, body } });
    expect(r.status()).toBe(201);
    const id = ((await r.json()) as { data: { id: string } }).data.id;
    criadas.push(id);
    return id;
  };

  try {
    await criar(tituloTexto, corpoTexto);
    const video = await criar(tituloVideo, "Veja por dentro");
    // Vídeo pela rota real de upload: os bytes começam pela caixa `ftyp` do MP4.
    const mp4 = Buffer.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 2, 0]);
    const upload = await page.request.post(`/api/v1/message-templates/${video}/midias`, {
      multipart: { file: { name: "tour.mp4", mimeType: "video/mp4", buffer: mp4 } },
    });
    expect(upload.status()).toBe(200);

    await page.goto(`/app/inbox/${conversa}`);
    await page.waitForURL(new RegExp(`/app/inbox\\?id=${conversa}`), { timeout: 60_000 });

    const bloco = page.getByTestId("respostas-prontas-do-painel");
    await expect(bloco).toBeVisible({ timeout: 30_000 });
    const lista = bloco.getByRole("list", { name: "Respostas prontas" });
    const botaoTexto = lista.getByRole("button", { name: `Texto: ${tituloTexto}`, exact: true });
    const botaoVideo = lista.getByRole("button", { name: `Vídeo: ${tituloVideo}`, exact: true });
    await expect(botaoTexto).toBeVisible();
    await expect(botaoVideo).toBeVisible();

    // Posição medida, não a olho: o bloco vem DEPOIS do cartão "Atendimento"
    // (quando a carteira aparece para o papel) e ANTES de "Ações da conversa".
    const caixaBloco = (await bloco.boundingBox())!;
    const atendimento = page.getByTestId("inbox-bloco-carteira");
    if (await atendimento.count()) {
      const caixaAtendimento = (await atendimento.boundingBox())!;
      expect(caixaBloco.y).toBeGreaterThan(caixaAtendimento.y + caixaAtendimento.height - 1);
    }
    const acoes = page.getByText("Ações da conversa", { exact: true }).first();
    const caixaAcoes = (await acoes.boundingBox())!;
    expect(caixaBloco.y + caixaBloco.height).toBeLessThanOrEqual(caixaAcoes.y + 1);

    fs.mkdirSync(EVIDENCIA, { recursive: true });
    await page.screenshot({ path: `${EVIDENCIA}/1-painel-com-respostas.png` });

    const campo = page.getByRole("textbox", { name: "Mensagem", exact: true });
    const assumir = page.getByRole("button", { name: "Assumir", exact: true });
    if (await assumir.isVisible().catch(() => false)) await assumir.click();
    await expect(campo).toBeEditable();

    const antes = await contarMensagens();

    await botaoTexto.click();
    await expect(campo).toHaveValue(corpoTexto);
    await page.screenshot({ path: `${EVIDENCIA}/2-texto-preparado-no-campo.png` });

    await campo.fill("");
    await botaoVideo.click();
    const previa = page.getByRole("dialog", { name: "Enviar anexo", exact: true });
    await expect(previa).toBeVisible();
    await expect(previa.getByRole("textbox", { name: "Legenda", exact: true })).toHaveValue("Veja por dentro");
    await page.screenshot({ path: `${EVIDENCIA}/3-video-na-previa-sem-enviar.png` });

    expect(await contarMensagens(), "o clique no painel não pode enviar nada").toBe(antes);
  } finally {
    for (const id of criadas) await page.request.delete(`/api/v1/message-templates/${id}`);
  }
});
