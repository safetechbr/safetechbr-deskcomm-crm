import { beforeAll, describe, expect, it } from "vitest";

import {
  GOV_AGENT_A,
  GOV_MANAGER,
  GOV_ORG,
  GOV_PIPELINE,
  countAs,
  lastLine,
  seedGov,
  sql,
  writeCountAs,
} from "./gov-helpers";

/**
 * `crm_saved_views` (migration 9705): a visão salva da Lista do funil é PESSOAL.
 * Roda só via `pnpm test:db`.
 *
 * Cada pergunta tem controle positivo (o dono enxerga e escreve), senão o verde
 * seria por vazio:
 *
 *   1. DUAS PESSOAS DO MESMO TENANT não veem, não alteram e não apagam a visão
 *      uma da outra — nem o manager.
 *   2. DOIS TENANTS não se enxergam e ninguém grava visão apontando para o funil
 *      de outra organização.
 *   3. O NOME é único por pessoa e funil sem diferenciar maiúscula; nome e
 *      definição inválidos são recusados pelo banco.
 *   4. `anon` não tem acesso à tabela.
 */

const ORG_B = "b3200000-0000-4000-8000-00000000000b";
const USER_B = "b3200000-1111-4000-8000-00000000000b";
const PIPELINE_B = "b3200000-5555-4000-8000-00000000000b";

const VISAO_AGENTE = "b3200000-6666-4000-8000-00000000000a";
const VISAO_GERENTE = "b3200000-6666-4000-8000-00000000000c";
const VISAO_B = "b3200000-6666-4000-8000-00000000000b";

const DEF = `'{"status":"open"}'::jsonb`;

beforeAll(() => {
  seedGov();
  sql(`
    insert into auth.users (id, email) values ('${USER_B}', 'visoes-b@invariant.test') on conflict (id) do nothing;
    insert into public.organizations (id, slug, legal_name, display_name)
      values ('${ORG_B}', 'visoes-inv-b', 'Visões B', 'Visões B') on conflict (id) do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at)
      values ('${USER_B}', '${ORG_B}', 'manager', now()) on conflict do nothing;
    insert into public.crm_pipelines (id, organization_id, name, slug)
      values ('${PIPELINE_B}', '${ORG_B}', 'Funil de B', 'visoes-b') on conflict (id) do nothing;

    insert into public.crm_saved_views (id, organization_id, pipeline_id, owner_user_id, name, definition) values
      ('${VISAO_AGENTE}',  '${GOV_ORG}', '${GOV_PIPELINE}', '${GOV_AGENT_A}', 'Só abertos', ${DEF}),
      ('${VISAO_GERENTE}', '${GOV_ORG}', '${GOV_PIPELINE}', '${GOV_MANAGER}', 'Do gerente', ${DEF}),
      ('${VISAO_B}',       '${ORG_B}',   '${PIPELINE_B}',   '${USER_B}',      'De B',       ${DEF})
      on conflict (id) do nothing;
  `);
});

describe("controle positivo: o dono usa a própria visão", () => {
  it("o dono lê só as suas", () => {
    expect(countAs(GOV_AGENT_A, `select count(*) from public.crm_saved_views;`)).toBe(1);
    expect(countAs(GOV_MANAGER, `select count(*) from public.crm_saved_views;`)).toBe(1);
  });

  it("o dono cria, renomeia e apaga a própria", () => {
    expect(
      writeCountAs(
        GOV_AGENT_A,
        `insert into public.crm_saved_views (organization_id, pipeline_id, owner_user_id, name, definition)
           values ('${GOV_ORG}', '${GOV_PIPELINE}', '${GOV_AGENT_A}', 'Outra do agente', ${DEF})`,
      ),
    ).toBe(1);
    expect(
      writeCountAs(
        GOV_AGENT_A,
        `update public.crm_saved_views set name = 'Outra renomeada' where name = 'Outra do agente'`,
      ),
    ).toBe(1);
    expect(
      writeCountAs(
        GOV_AGENT_A,
        `delete from public.crm_saved_views where name = 'Outra renomeada'`,
      ),
    ).toBe(1);
  });
});

describe("duas pessoas do mesmo tenant", () => {
  it("o agente não vê a visão do gerente, e o gerente não vê a do agente", () => {
    expect(
      countAs(
        GOV_AGENT_A,
        `select count(*) from public.crm_saved_views where id = '${VISAO_GERENTE}';`,
      ),
    ).toBe(0);
    expect(
      countAs(
        GOV_MANAGER,
        `select count(*) from public.crm_saved_views where id = '${VISAO_AGENTE}';`,
      ),
    ).toBe(0);
  });

  it("o gerente não altera nem apaga a visão do agente", () => {
    expect(
      writeCountAs(
        GOV_MANAGER,
        `update public.crm_saved_views set name = 'Invadida' where id = '${VISAO_AGENTE}'`,
      ),
    ).toBe(0);
    expect(
      writeCountAs(GOV_MANAGER, `delete from public.crm_saved_views where id = '${VISAO_AGENTE}'`),
    ).toBe(0);
    expect(
      lastLine(sql(`select name from public.crm_saved_views where id = '${VISAO_AGENTE}';`)),
    ).toBe("Só abertos");
  });

  it("ninguém grava visão em nome de outra pessoa", () => {
    expect(
      writeCountAs(
        GOV_MANAGER,
        `insert into public.crm_saved_views (organization_id, pipeline_id, owner_user_id, name, definition)
           values ('${GOV_ORG}', '${GOV_PIPELINE}', '${GOV_AGENT_A}', 'Plantada', ${DEF})`,
      ),
    ).toBe(0);
  });

  it("nem passar a visão para outra pessoa por UPDATE", () => {
    expect(
      writeCountAs(
        GOV_AGENT_A,
        `update public.crm_saved_views set owner_user_id = '${GOV_MANAGER}' where id = '${VISAO_AGENTE}'`,
      ),
    ).toBe(0);
  });
});

describe("dois tenants", () => {
  it("A não vê a visão de B, e B não vê as de A", () => {
    expect(
      countAs(GOV_MANAGER, `select count(*) from public.crm_saved_views where id = '${VISAO_B}';`),
    ).toBe(0);
    expect(countAs(USER_B, `select count(*) from public.crm_saved_views;`)).toBe(1);
    expect(
      countAs(
        USER_B,
        `select count(*) from public.crm_saved_views where organization_id = '${GOV_ORG}';`,
      ),
    ).toBe(0);
  });

  it("não grava visão de A apontando para o funil de B", () => {
    expect(
      writeCountAs(
        GOV_MANAGER,
        `insert into public.crm_saved_views (organization_id, pipeline_id, owner_user_id, name, definition)
           values ('${GOV_ORG}', '${PIPELINE_B}', '${GOV_MANAGER}', 'Funil alheio', ${DEF})`,
      ),
    ).toBe(0);
  });

  it("não grava visão dentro da organização de B", () => {
    expect(
      writeCountAs(
        GOV_MANAGER,
        `insert into public.crm_saved_views (organization_id, pipeline_id, owner_user_id, name, definition)
           values ('${ORG_B}', '${PIPELINE_B}', '${GOV_MANAGER}', 'Em B', ${DEF})`,
      ),
    ).toBe(0);
  });

  it("não move a própria visão para o funil de B", () => {
    expect(
      writeCountAs(
        GOV_MANAGER,
        `update public.crm_saved_views set pipeline_id = '${PIPELINE_B}' where id = '${VISAO_GERENTE}'`,
      ),
    ).toBe(0);
  });
});

describe("forma dos dados", () => {
  it("nome repetido, mesmo em outra caixa, é recusado (único por pessoa e funil)", () => {
    const r = sql(`
      do $t$ begin
        insert into public.crm_saved_views (organization_id, pipeline_id, owner_user_id, name, definition)
          values ('${GOV_ORG}', '${GOV_PIPELINE}', '${GOV_AGENT_A}', 'SÓ ABERTOS', ${DEF});
        raise exception 'ACEITOU';
      exception when unique_violation then null; end $t$;
      select 'recusou';`);
    expect(lastLine(r)).toBe("recusou");
  });

  it("o mesmo nome em OUTRA pessoa é aceito", () => {
    const r = sql(`
      insert into public.crm_saved_views (organization_id, pipeline_id, owner_user_id, name, definition)
        values ('${GOV_ORG}', '${GOV_PIPELINE}', '${GOV_MANAGER}', 'Só abertos', ${DEF});
      select count(*) from public.crm_saved_views where lower(name) = 'só abertos';`);
    expect(lastLine(r)).toBe("2");
  });

  it("nome vazio, com espaço nas pontas ou acima de 80 caracteres é recusado", () => {
    for (const nome of ["", " espaço", "espaço ", "x".repeat(81)]) {
      const r = sql(`
        do $t$ begin
          insert into public.crm_saved_views (organization_id, pipeline_id, owner_user_id, name, definition)
            values ('${GOV_ORG}', '${GOV_PIPELINE}', '${GOV_AGENT_A}', '${nome}', ${DEF});
          raise exception 'ACEITOU';
        exception when check_violation then null; end $t$;
        select 'recusou';`);
      expect(lastLine(r)).toBe("recusou");
    }
  });

  it("definition que não é objeto é recusada", () => {
    const r = sql(`
      do $t$ begin
        insert into public.crm_saved_views (organization_id, pipeline_id, owner_user_id, name, definition)
          values ('${GOV_ORG}', '${GOV_PIPELINE}', '${GOV_AGENT_A}', 'Lista', '[1,2]'::jsonb);
        raise exception 'ACEITOU';
      exception when check_violation then null; end $t$;
      select 'recusou';`);
    expect(lastLine(r)).toBe("recusou");
  });

  it("apagar o funil leva as visões junto (cascade)", () => {
    const r = sql(`
      delete from public.crm_pipelines where id = '${PIPELINE_B}';
      select count(*) from public.crm_saved_views where id = '${VISAO_B}';`);
    expect(lastLine(r)).toBe("0");
  });
});

describe("privilégio", () => {
  it("anon e PUBLIC não têm acesso; authenticated tem os quatro comandos", () => {
    const p = (papel: string, priv: string) =>
      lastLine(sql(`select has_table_privilege('${papel}', 'public.crm_saved_views', '${priv}');`));
    for (const priv of ["select", "insert", "update", "delete"]) {
      expect(p("anon", priv)).toBe("f");
      expect(p("authenticated", priv)).toBe("t");
    }
  });

  it("a RLS está ligada e não há política FOR ALL", () => {
    expect(
      lastLine(
        sql(`select relrowsecurity from pg_class where oid = 'public.crm_saved_views'::regclass;`),
      ),
    ).toBe("t");
    expect(
      lastLine(
        sql(
          `select count(*) from pg_policies where tablename = 'crm_saved_views' and cmd = 'ALL';`,
        ),
      ),
    ).toBe("0");
  });
});
