import { beforeAll, describe, expect, it } from "vitest";

import {
  GOV_CONTACT_1,
  GOV_CONTACT_2,
  GOV_CONV_AGENT_B,
  GOV_CONV_CLAIM,
  GOV_CONV_UNASSIGNED,
  GOV_MANAGER,
  GOV_ORG,
  countAs,
  lastLine,
  seedGov,
  sql,
} from "./gov-helpers";

/**
 * O filtro "Origem" da Central (migration 9711) filtra e conta pelo campo
 * calculado `origem_do_contato(conversations)`.
 *
 *  1. CONTROLE POSITIVO: o campo devolve a origem do contato da conversa, e o
 *     `eq` / `is null` que a lista e o badge aplicam separam as conversas certas;
 *  2. a origem de OUTRA organização não casa nenhuma conversa desta;
 *  3. contato sem origem aparece em `sem_origem` (IS NULL), e só ele;
 *  4. o privilégio segue fechado: `anon` não executa o campo.
 */

const ORG_B = "cccccccc-9999-4000-8000-000000000081";
const ORIGEM_A = "cccccccc-7777-4000-8000-000000000081";
const ORIGEM_B = "cccccccc-7777-4000-8000-000000000082";
const TODAS = `'${GOV_CONV_UNASSIGNED}','${GOV_CONV_AGENT_B}','${GOV_CONV_CLAIM}'`;

beforeAll(() => {
  seedGov();
  sql(`
    insert into public.organizations (id, slug, legal_name, display_name)
      values ('${ORG_B}', 'gov-inv-origem-conv-b', 'Gov Invariant Origem Conv B', 'Gov Origem Conv B')
      on conflict do nothing;

    update public.contacts set origem_id = null, origem_definida_por = null, origem_definida_em = null
     where id in ('${GOV_CONTACT_1}', '${GOV_CONTACT_2}');
    delete from public.contact_origins where id in ('${ORIGEM_A}', '${ORIGEM_B}');

    insert into public.contact_origins (id, organization_id, nome, tipo) values
      ('${ORIGEM_A}', '${GOV_ORG}', 'Corolla 2020', 'manual'),
      ('${ORIGEM_B}', '${ORG_B}',   'Da vizinha',   'manual');

    update public.contacts set origem_id = '${ORIGEM_A}', origem_definida_por = 'automatico', origem_definida_em = now()
     where id = '${GOV_CONTACT_1}';
  `);
});

describe("origem_do_contato — o campo calculado que a lista e o badge usam", () => {
  it("CONTROLE POSITIVO: devolve a origem do contato da conversa", () => {
    expect(
      lastLine(
        sql(
          `select origem_do_contato(c)::text from public.conversations c where c.id = '${GOV_CONV_UNASSIGNED}';`,
        ),
      ),
    ).toBe(ORIGEM_A);
  });

  it("eq separa só a conversa do contato com a origem; is null, as outras", () => {
    expect(
      countAs(
        GOV_MANAGER,
        `select count(*) from public.conversations c where c.id in (${TODAS}) and c.origem_do_contato = '${ORIGEM_A}';`,
      ),
    ).toBe(1);
    expect(
      countAs(
        GOV_MANAGER,
        `select count(*) from public.conversations c where c.id in (${TODAS}) and c.origem_do_contato is null;`,
      ),
    ).toBe(2);
  });

  it("origem de outra organização não casa nenhuma conversa desta", () => {
    expect(
      countAs(
        GOV_MANAGER,
        `select count(*) from public.conversations c where c.origem_do_contato = '${ORIGEM_B}';`,
      ),
    ).toBe(0);
  });

  it("anon não executa o campo calculado", () => {
    const linha = lastLine(
      sql(`
        select has_function_privilege('anon', 'public.origem_do_contato(public.conversations)', 'EXECUTE')
          || ',' || has_function_privilege('authenticated', 'public.origem_do_contato(public.conversations)', 'EXECUTE');
      `),
    );
    expect(linha).toBe("false,true");
  });
});
