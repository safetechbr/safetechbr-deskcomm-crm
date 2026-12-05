/**
 * Resposta pronta de áudio "parece gravada na hora": o envio com
 * `simular_gravacao_ms` mostra a presença `recording` ao cliente ANTES do
 * áudio sair como voz, e a presença nunca impede o envio.
 *
 * Mesmo dublê de `messages-handler-desfechos.test.ts`; o que se asserta é o
 * que deixa o processo pela rede (a ordem presença → voz), não a chamada interna.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { sendMessageHandler } from '@/app/api/v1/messages/_handler';
import type { HandlerCtx } from '@/lib/api/handlers/types';
import { deriveActor } from '@/lib/mcp/auth';
import type { SendMessageInput } from '@/lib/schemas';
import { criarDubleDoHandler } from '@/tests/helpers/duble-do-handler';
import { env } from '@/lib/env';

const ORG = '11111111-1111-4111-8111-111111111111';
const CONV = '22222222-2222-4222-8222-222222222222';
const CONTACT = '33333333-3333-4333-8333-333333333333';
const SESSION = '44444444-4444-4444-8444-444444444444';
const USER = '55555555-5555-4555-8555-555555555555';
const WAHA_BASE = 'http://localhost:3030';
// A URL que o envio da proposta passa: assinada pelo Storage DESTA instalação.
const URL_ASSINADA_DO_PROPRIO_STORAGE = `${env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/sign/propostas/org/a.pdf?token=t`;

// A URL assinada do Storage é montada com o admin client; ele valida env no
// import, e o desfecho de mídia precisa controlar sucesso E falha da assinatura.
const signedUrl = vi.fn<() => Promise<{ data: { signedUrl: string } | null; error: { message: string } | null }>>(
  async () => ({ data: { signedUrl: 'https://signed.example/a.jpg' }, error: null }),
);
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({ storage: { from: () => ({ createSignedUrl: signedUrl }) } }),
}));
// Audit é fire-and-forget e escreve em outra tabela; fora do escopo dos desfechos.
vi.mock('@/lib/audit', () => ({ audit: vi.fn(async () => {}) }));

type Row = Record<string, unknown>;

interface ConversationShape {
  isGroup?: boolean;
  groupChatId?: string | null;
  phoneNumber?: string | null;
  waIdentity?: string | null;
  isBlocked?: boolean;
  sessionStatus?: string | null;
  provider?: string;
  /** Canal excluído pelo usuário (migration 0106) — a linha sobrevive, o canal não. */
  archivedAt?: string | null;
}

function conversationRow(shape: ConversationShape = {}): Row {
  return {
    id: CONV,
    organization_id: ORG,
    contact_id: CONTACT,
    channel_session_id: SESSION,
    is_group: shape.isGroup ?? false,
    group_chat_id: shape.groupChatId ?? null,
    contacts: {
      phone_number: shape.phoneNumber === undefined ? '+5531999998888' : shape.phoneNumber,
      wa_identity: shape.waIdentity ?? null,
      is_blocked: shape.isBlocked ?? false,
    },
    channel_sessions:
      shape.sessionStatus === null
        ? null
        : {
            // `provider` sai do banco desde a migration 0087 — o handler não
            // supõe mais o canal, então a linha falsa também não pode supor.
            provider: shape.provider ?? 'waha',
            waha_session_name: 'default',
            status: shape.sessionStatus ?? 'WORKING',
            archived_at: shape.archivedAt ?? null,
          },
  };
}

/**
 * O dublê é o COMPARTILHADO (`tests/helpers/duble-do-handler.ts`): tabela a
 * tabela, encadeável sem limite, registrando patch, filtro e insert. O que este
 * arquivo injeta POR CASO — a linha da conversa, o espelho do template, o
 * metadata do canal e o banco sem a migration 0106 — vira opção do helper, não
 * um sexto fake de `supabase.from()`.
 */
function dubleDo(
  conversation: Row,
  templateRow: Row | null = null,
  opts: { semColunaArquivada?: boolean; channelMetadata?: Row } = {},
) {
  return criarDubleDoHandler({
    conversation,
    templateRow,
    channelMetadata: opts.channelMetadata,
    semColunaArquivada: opts.semColunaArquivada,
  }).supabase;
}

const ctx: HandlerCtx = { organization_id: ORG, actor: { type: 'user', id: USER }, requestId: 'req-1' };

function textInput(over: Partial<SendMessageInput> = {}): SendMessageInput {
  return { conversation_id: CONV, type: 'text', body: 'oi', ...over } as SendMessageInput;
}

function wahaConfigured(configured: boolean) {
  vi.stubEnv('WAHA_API_BASE_URL', configured ? WAHA_BASE : '');
  vi.stubEnv('WAHA_API_KEY', configured ? 'hash123' : '');
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  signedUrl.mockResolvedValue({ data: { signedUrl: 'https://signed.example/a.jpg' }, error: null });
});

describe('sendMessageHandler — "gravando áudio…" antes da resposta pronta de áudio', () => {
  function urls(fetchMock: ReturnType<typeof vi.fn>): string[] {
    return fetchMock.mock.calls.map(([url, init]) => {
      const corpo = (init as RequestInit | undefined)?.body;
      const presenca = typeof corpo === 'string' && corpo.includes('presence') ? JSON.parse(corpo).presence : null;
      return presenca ? `${String(url)}#${presenca}` : String(url);
    });
  }

  it('áudio com simular_gravacao_ms: presença recording ANTES do sendVoice', async () => {
    wahaConfigured(true);
    const fetchMock = vi.fn(async (..._args: unknown[]) => Response.json({ id: { _serialized: 'VOZ1' } }));
    vi.stubGlobal('fetch', fetchMock);

    const msg = await sendMessageHandler(
      dubleDo(conversationRow()),
      ctx,
      textInput({
        type: 'audio',
        body: undefined,
        media_storage_path: `${ORG}/${CONV}/a.ogg`,
        media_mime: 'audio/ogg',
        simular_gravacao_ms: 40,
      }),
    );

    expect(msg.status).toBe('sent');
    const chamadas = urls(fetchMock);
    const gravando = chamadas.indexOf(`${WAHA_BASE}/api/default/presence#recording`);
    const voz = chamadas.indexOf(`${WAHA_BASE}/api/sendVoice`);
    expect(gravando).toBeGreaterThanOrEqual(0);
    expect(voz).toBeGreaterThan(gravando);
  });

  it('imagem com simular_gravacao_ms: nenhuma presença', async () => {
    wahaConfigured(true);
    const fetchMock = vi.fn(async (..._args: unknown[]) => Response.json({ id: { _serialized: 'IMG1' } }));
    vi.stubGlobal('fetch', fetchMock);

    await sendMessageHandler(
      dubleDo(conversationRow()),
      ctx,
      textInput({
        type: 'image',
        body: undefined,
        media_storage_path: `${ORG}/${CONV}/a.jpg`,
        media_mime: 'image/jpeg',
        simular_gravacao_ms: 40,
      }),
    );

    expect(urls(fetchMock).some((u) => u.includes('/presence'))).toBe(false);
  });

  it('presença recusada pelo canal: o áudio sai mesmo assim', async () => {
    wahaConfigured(true);
    const fetchMock = vi.fn(async (url: unknown) =>
      String(url).includes('/presence')
        ? new Response('nope', { status: 500 })
        : Response.json({ id: { _serialized: 'VOZ2' } }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const msg = await sendMessageHandler(
      dubleDo(conversationRow()),
      ctx,
      textInput({
        type: 'audio',
        body: undefined,
        media_storage_path: `${ORG}/${CONV}/a.ogg`,
        media_mime: 'audio/ogg',
        simular_gravacao_ms: 40,
      }),
    );

    expect(msg.status).toBe('sent');
    expect(msg.external_id).toBe('VOZ2');
  });
});
