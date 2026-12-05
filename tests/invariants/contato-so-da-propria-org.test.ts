import { describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * Contato só da própria organização (migrations 9703 e 9704, spec
 * `crm-contato-so-da-propria-org`, C3 a C5). Roda só via `pnpm test:db`.
 *
 * Duas camadas de prova:
 *
 *   0. CERCA: toda tabela de `public` com `contact_id` e `organization_id` tem a
 *      chave composta ou está na lista curta das que se guardam por gatilho. Uma
 *      tabela nova sem nenhuma das duas reprova aqui, e a classe não volta.
 *   1. CATÁLOGO, para as 34 tabelas (20 graváveis por usuário, 12 de service role, 2 da loja): a chave composta
 *      `(contact_id, organization_id) → contacts(id, organization_id)` existe e a
 *      ação de DELETE espelha a da chave simples (senão as duas brigariam ao apagar
 *      o contato). O mecanismo de chave estrangeira é do Postgres; o que cabe provar
 *      aqui é que ele foi ligado, nas colunas certas, em cada tabela.
 *   2. COMPORTAMENTO, com dois tenants, numa amostra que cobre as três ações de
 *      DELETE e as duas tabelas mais escritas do produto: `crm_tasks` (set null),
 *      `lead_notes` (cascade), `conversations` e `messages` (restrict). Escrita
 *      cruzada recusada (insert E update), legítima e nula aceitas, e apagar o
 *      contato faz o que fazia antes.
 *
 * Cada cenário roda numa transação desfeita.
 */

const TABELAS = [
  "ai_agent_runs",
  "before_send_traces",
  "contact_field_proposals",
  "conversations",
  "crm_lead_activities",
  "crm_tasks",
  "cron_jobs",
  "demandas",
  "followup_enrollments",
  "import_rows",
  "lead_checkpoints",
  "lead_notes",
  "lead_state",
  "lead_state_transitions",
  "llm_calls",
  "messages",
  "orders",
  "send_ledger",
  "voice_calls",
  "webhook_lead_captures",
  // 9704: só service role
  "agent_case_chat_messages",
  "ai_reply_drafts",
  "campaign_recipients",
  "campaign_suppressions",
  "channel_session_groups",
  "google_ads_click_refs",
  "job_queue",
  "lgpd_requests",
  "meta_ads_click_refs",
  "meta_ctwa_click_dispatches",
  "passagens_de_atendimento",
  "prospecting_candidates",
  // 9706: tabelas da loja de veículos
  "contact_documents",
  "negociacoes_de_veiculo",
];

/**
 * Tabelas que já recusavam contato de outra organização por GATILHO antes da 9703,
 * com o erro próprio de cada uma. Ficam fora da chave composta de propósito; a
 * cerca abaixo só as aceita por estarem nesta lista.
 */
const GUARDA_POR_GATILHO: Record<string, string> = {
  crm_leads: "fn_lead_so_liga_a_propria_empresa",
  calendar_appointments: "fn_appointment_stamp",
  crm_proposals: "fn_verificar_org_da_proposta",
};

/**
 * Exceções SEM chave composta nem gatilho, cada uma com a razão. Entrar aqui é
 * decisão consciente, não esquecimento.
 */
const EXCECOES: Record<string, string> = {
  agent_turn_traces:
    "rastro técnico do turno (0721), sem FK para contacts por desenho; ligar uma chave exige decisão do catálogo de LGPD (redigir ou manter)",
};

const P = "e3000000";
const ORG_A = `${P}-0000-4000-8000-00000000000a`;
const ORG_B = `${P}-0000-4000-8000-00000000000b`;
const CONTATO_A = `${P}-1000-4000-8000-00000000000a`;
const CONTATO_A2 = `${P}-1000-4000-8000-0000000000a2`;
const CONTATO_B = `${P}-1000-4000-8000-00000000000b`;
const SESSAO_A = `${P}-2000-4000-8000-00000000000a`;
const CONVERSA_A = `${P}-3000-4000-8000-00000000000a`;

const SEMENTE = `
begin;
insert into public.organizations(id,slug,legal_name,display_name) values
  ('${ORG_A}','contato-a','A','A'),('${ORG_B}','contato-b','B','B');
insert into public.contacts(id,organization_id,name) values
  ('${CONTATO_A}','${ORG_A}','Contato de A'),('${CONTATO_A2}','${ORG_A}','Outro de A'),
  ('${CONTATO_B}','${ORG_B}','Contato de B');
insert into public.channel_sessions(id,organization_id,waha_session_name,webhook_secret_encrypted)
  values ('${SESSAO_A}','${ORG_A}','contato-a','\\x00'::bytea);
`;

/** Roda `corpo` depois da semente e desfaz tudo; devolve 'ok' ou o SQLSTATE do erro. */
function resultado(corpo: string): string {
  const saida = sql(`${SEMENTE}
create temporary table _r(v text) on commit drop;
do $t$ begin
  begin
    ${corpo}
    insert into _r values ('ok');
  exception when others then
    insert into _r values (sqlstate);
  end;
end $t$;
select 'RESULTADO|' || v from _r;
rollback;`);
  const linha = saida.split("\n").find((l) => l.startsWith("RESULTADO|"));
  if (!linha) throw new Error(`sem resultado:\n${saida}`);
  return linha.slice("RESULTADO|".length);
}

/** Roda um script depois da semente e devolve a última linha (desfeito no fim). */
function consulta(corpo: string): string {
  // psql imprime a etiqueta de cada comando (BEGIN, INSERT 0 1, ROLLBACK…): o valor é
  // a última linha que não é etiqueta.
  const etiqueta = /^(BEGIN|ROLLBACK|INSERT \d+ \d+|DELETE \d+|UPDATE \d+|CREATE TABLE|GRANT|SET|DO)$/;
  const saida = sql(`${SEMENTE}\n${corpo}\nrollback;`)
    .split("\n")
    .filter((l) => !etiqueta.test(l));
  return saida[saida.length - 1] ?? "";
}

describe("cerca: nenhuma tabela com contact_id e organization_id fica sem a regra", () => {
  const linhas = sql(`
    select c.relname,
      exists (select 1 from pg_constraint k
               where k.conrelid = c.oid and k.contype = 'f'
                 and k.confrelid = 'public.contacts'::regclass
                 and pg_get_constraintdef(k.oid) like 'FOREIGN KEY (contact_id, organization_id) REFERENCES contacts(id, organization_id)%'),
      coalesce((select string_agg(p.proname, ',') from pg_trigger tg join pg_proc p on p.oid = tg.tgfoid
                 where tg.tgrelid = c.oid and not tg.tgisinternal), '')
      from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
       and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'contact_id' and not a.attisdropped)
       and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'organization_id' and not a.attisdropped)
     order by 1;
  `)
    .split("\n")
    .map((l) => l.split("|"));

  it("a consulta achou as tabelas (controle: não é verde por vazio)", () => {
    expect(linhas.length).toBeGreaterThanOrEqual(
      TABELAS.length + Object.keys(GUARDA_POR_GATILHO).length + Object.keys(EXCECOES).length,
    );
  });

  it("toda tabela tem a chave composta ou a guarda por gatilho declarada", () => {
    const semRegra = linhas
      .filter(([tabela, composta, gatilhos]) => {
        if (composta === "t") return false;
        if (EXCECOES[tabela!]) return false;
        const guarda = GUARDA_POR_GATILHO[tabela!];
        return !(guarda && gatilhos!.split(",").includes(guarda));
      })
      .map(([tabela]) => tabela);
    expect(
      semRegra,
      "tabela com contact_id e organization_id sem a chave composta: siga o desenho das migrations 9703/9704",
    ).toEqual([]);
  });
});

describe("catálogo: a chave composta está ligada nas 34 tabelas", () => {
  const linhas = sql(`
    select t,
      exists (
        select 1 from pg_constraint c
         where c.conrelid = ('public.' || t)::regclass
           and c.conname = t || '_contato_da_mesma_org_fkey'
           and c.contype = 'f'
           and c.confrelid = 'public.contacts'::regclass
           and pg_get_constraintdef(c.oid) like 'FOREIGN KEY (contact_id, organization_id) REFERENCES contacts(id, organization_id)%'
      ),
      (select c.confdeltype from pg_constraint c
        where c.conrelid = ('public.' || t)::regclass and c.conname = t || '_contato_da_mesma_org_fkey'),
      (select c.confdeltype from pg_constraint c
        where c.conrelid = ('public.' || t)::regclass and c.contype = 'f'
          and c.confrelid = 'public.contacts'::regclass
          and pg_get_constraintdef(c.oid) ~ '^FOREIGN KEY \\(contact_id\\) ' limit 1)
    from unnest(array[${TABELAS.map((t) => `'${t}'`).join(",")}]) t
    order by t;
  `)
    .split("\n")
    .map((l) => l.split("|"));

  it("mede as 34 tabelas (controle: a consulta não voltou vazia)", () => {
    expect(linhas).toHaveLength(TABELAS.length);
  });

  for (const t of TABELAS) {
    it(`${t}: composta presente e DELETE igual ao da chave simples`, () => {
      const linha = linhas.find((l) => l[0] === t);
      expect(linha, `${t} não apareceu na consulta`).toBeDefined();
      const [, existe, acaoComposta, acaoSimples] = linha!;
      expect(existe).toBe("t");
      expect(acaoComposta).toBe(acaoSimples);
    });
  }
});

describe("comportamento com dois tenants", () => {
  describe("crm_tasks (on delete set null)", () => {
    it("recusa inserir tarefa da A com contato da B", () => {
      expect(
        resultado(
          `insert into public.crm_tasks(organization_id,title,contact_id) values ('${ORG_A}','x','${CONTATO_B}');`,
        ),
      ).toBe("23503");
    });
    it("aceita contato da própria organização e contato nulo", () => {
      expect(
        resultado(`
          insert into public.crm_tasks(organization_id,title,contact_id) values ('${ORG_A}','x','${CONTATO_A}');
          insert into public.crm_tasks(organization_id,title,contact_id) values ('${ORG_A}','y',null);`),
      ).toBe("ok");
    });
    it("recusa trocar para contato da B num update", () => {
      expect(
        resultado(`
          insert into public.crm_tasks(id,organization_id,title,contact_id)
            values ('${P}-4000-4000-8000-00000000000a','${ORG_A}','x','${CONTATO_A}');
          update public.crm_tasks set contact_id='${CONTATO_B}' where id='${P}-4000-4000-8000-00000000000a';`),
      ).toBe("23503");
    });
    it("apagar o contato anula só contact_id e mantém a organização", () => {
      expect(
        consulta(`
          insert into public.crm_tasks(id,organization_id,title,contact_id)
            values ('${P}-4000-4000-8000-00000000000b','${ORG_A}','x','${CONTATO_A2}');
          delete from public.contacts where id='${CONTATO_A2}';
          select coalesce(contact_id::text,'nulo') || '|' || organization_id from public.crm_tasks
           where id='${P}-4000-4000-8000-00000000000b';`),
      ).toBe(`nulo|${ORG_A}`);
    });
  });

  describe("lead_notes (on delete cascade)", () => {
    it("recusa nota da A com contato da B e aceita a legítima", () => {
      expect(
        resultado(
          `insert into public.lead_notes(organization_id,contact_id,headline,body) values ('${ORG_A}','${CONTATO_B}','h','b');`,
        ),
      ).toBe("23503");
      expect(
        resultado(
          `insert into public.lead_notes(organization_id,contact_id,headline,body) values ('${ORG_A}','${CONTATO_A}','h','b');`,
        ),
      ).toBe("ok");
    });
    it("apagar o contato continua apagando a nota", () => {
      expect(
        consulta(`
          insert into public.lead_notes(organization_id,contact_id,headline,body) values ('${ORG_A}','${CONTATO_A2}','h','b');
          delete from public.contacts where id='${CONTATO_A2}';
          select count(*) from public.lead_notes where organization_id='${ORG_A}' and headline='h';`),
      ).toBe("0");
    });
  });

  describe("conversations e messages (on delete restrict, as mais escritas)", () => {
    it("recusa conversa da A com contato da B e aceita a legítima", () => {
      expect(
        resultado(
          `insert into public.conversations(organization_id,contact_id,channel_session_id) values ('${ORG_A}','${CONTATO_B}','${SESSAO_A}');`,
        ),
      ).toBe("23503");
      expect(
        resultado(
          `insert into public.conversations(organization_id,contact_id,channel_session_id) values ('${ORG_A}','${CONTATO_A}','${SESSAO_A}');`,
        ),
      ).toBe("ok");
    });
    it("recusa mensagem da A com contato da B numa conversa da A", () => {
      expect(
        resultado(`
          insert into public.conversations(id,organization_id,contact_id,channel_session_id)
            values ('${CONVERSA_A}','${ORG_A}','${CONTATO_A}','${SESSAO_A}');
          insert into public.messages(organization_id,conversation_id,channel_session_id,contact_id,type,direction)
            values ('${ORG_A}','${CONVERSA_A}','${SESSAO_A}','${CONTATO_B}','text','inbound');`),
      ).toBe("23503");
    });
    it("aceita a mensagem legítima", () => {
      expect(
        resultado(`
          insert into public.conversations(id,organization_id,contact_id,channel_session_id)
            values ('${CONVERSA_A}','${ORG_A}','${CONTATO_A}','${SESSAO_A}');
          insert into public.messages(organization_id,conversation_id,channel_session_id,contact_id,type,direction)
            values ('${ORG_A}','${CONVERSA_A}','${SESSAO_A}','${CONTATO_A}','text','inbound');`),
      ).toBe("ok");
    });
  });

  it("a recusa vale também pela RLS, como o gerente da A pelo PostgREST", () => {
    expect(
      consulta(`
        insert into auth.users(id,email) values ('${P}-5000-4000-8000-00000000000a','gerente@contato.test');
        insert into public.user_organizations(organization_id,user_id,role,accepted_at)
          values ('${ORG_A}','${P}-5000-4000-8000-00000000000a','manager',now());
        create temporary table _r(v text);
        grant all on _r to authenticated;
        set local role authenticated;
        select set_config('request.jwt.claims','{"sub":"${P}-5000-4000-8000-00000000000a"}',true);
        do $t$ begin
          insert into public.crm_tasks(organization_id,title,contact_id) values ('${ORG_A}','x','${CONTATO_B}');
          insert into _r values ('ok');
        exception when others then insert into _r values (sqlstate);
        end $t$;
        select v from _r;`),
    ).toBe("23503");
  });
});
