import { beforeAll, describe, expect, it } from "vitest";

import {
  GOV_AGENT_A,
  GOV_CONTACT_1,
  GOV_CONTACT_2,
  GOV_MANAGER,
  GOV_ORG,
  GOV_VIEWER,
  countAs,
  lastLine,
  seedGov,
  sql,
  writeCountAs,
} from "./gov-helpers";

/**
 * Origem do contato (migration 9710) — o catálogo `contact_origins` e o ponteiro
 * `contacts.origem_id` não atravessam organização, e a escrita automática só
 * grava o PRIMEIRO toque.
 *
 *  1. RLS: quem é da organização A lê as origens de A e nunca as de B;
 *  2. RLS: configurar origem é de gerente para cima; atendente não escreve,
 *     e gerente não escreve na organização de outra;
 *  3. FK composta: contato de A não aponta para origem de B (barreira no schema);
 *  4. `fn_origem_automatica` é idempotente (uma origem por chave) e não devolve
 *     a origem de outra organização;
 *  5. `fn_definir_origem_do_contato` com a organização errada casa zero linhas,
 *     com a certa grava, e não sobrescreve quem já tem origem;
 *  6. as duas funções só executam como `service_role`.
 */

const ORG_B = "cccccccc-9999-4000-8000-000000000071";
const ORIGEM_A = "cccccccc-7777-4000-8000-000000000071";
const ORIGEM_A2 = "cccccccc-7777-4000-8000-000000000072";
const ORIGEM_B = "cccccccc-7777-4000-8000-000000000073";

function comoServiceRole(script: string): string {
  return sql(`set role service_role;\n${script}`);
}

function origemDoContato(contato: string): string {
  return lastLine(
    sql(`select coalesce(origem_id::text, 'NULA') from public.contacts where id = '${contato}';`),
  );
}

beforeAll(() => {
  seedGov();
  sql(`
    insert into public.organizations (id, slug, legal_name, display_name)
      values ('${ORG_B}', 'gov-inv-origem-b', 'Gov Invariant Origem B', 'Gov Origem B')
      on conflict do nothing;

    update public.contacts set origem_id = null, origem_definida_por = null, origem_definida_em = null
     where id in ('${GOV_CONTACT_1}', '${GOV_CONTACT_2}');
    delete from public.contact_origins where organization_id in ('${GOV_ORG}', '${ORG_B}');

    insert into public.contact_origins (id, organization_id, nome, tipo, frases) values
      ('${ORIGEM_A}',  '${GOV_ORG}', 'Corolla 2020', 'frase', '{"corolla 2020"}'),
      ('${ORIGEM_A2}', '${GOV_ORG}', 'Hilux',        'frase', '{"hilux"}'),
      ('${ORIGEM_B}',  '${ORG_B}',   'Da vizinha',   'frase', '{"vizinha"}');
  `);
});

describe("origem do contato — isolamento entre organizações", () => {
  it("RLS de leitura: membro de A lê as origens de A e nenhuma de B", () => {
    expect(
      countAs(
        GOV_VIEWER,
        `select count(*) from public.contact_origins where organization_id = '${GOV_ORG}';`,
      ),
    ).toBe(2);
    expect(
      countAs(
        GOV_VIEWER,
        `select count(*) from public.contact_origins where organization_id = '${ORG_B}';`,
      ),
    ).toBe(0);
  });

  it("RLS de escrita: atendente não cria; gerente cria na própria e não na vizinha", () => {
    expect(
      writeCountAs(
        GOV_AGENT_A,
        `insert into public.contact_origins (organization_id, nome, tipo) values ('${GOV_ORG}', 'X', 'manual')`,
      ),
    ).toBe(0);
    expect(
      writeCountAs(
        GOV_MANAGER,
        `insert into public.contact_origins (organization_id, nome, tipo) values ('${ORG_B}', 'X', 'manual')`,
      ),
    ).toBe(0);
    expect(
      writeCountAs(
        GOV_MANAGER,
        `update public.contact_origins set nome = 'invadido' where id = '${ORIGEM_B}'`,
      ),
    ).toBe(0);
    // CONTROLE POSITIVO: sem isto, as três recusas acima passariam com a RLS fechada para todos.
    expect(
      writeCountAs(
        GOV_MANAGER,
        `insert into public.contact_origins (organization_id, nome, tipo) values ('${GOV_ORG}', 'Cartaz da loja', 'manual')`,
      ),
    ).toBe(1);
  });

  it("FK composta: contato de A não aponta para origem de B", () => {
    expect(() =>
      sql(`update public.contacts set origem_id = '${ORIGEM_B}' where id = '${GOV_CONTACT_1}';`),
    ).toThrow(/contacts_origem_fk|foreign key/i);
    expect(origemDoContato(GOV_CONTACT_1)).toBe("NULA");
  });

  it("fn_origem_automatica: uma origem por chave, e só na organização pedida", () => {
    const primeira = lastLine(
      comoServiceRole(
        `select public.fn_origem_automatica('${GOV_ORG}', 'anuncio_meta', 'AD-INV-1', 'Feirão');`,
      ),
    );
    const segunda = lastLine(
      comoServiceRole(
        `select public.fn_origem_automatica('${GOV_ORG}', 'anuncio_meta', 'AD-INV-1', 'Outro nome');`,
      ),
    );
    expect(segunda).toBe(primeira);
    const daVizinha = lastLine(
      comoServiceRole(
        `select public.fn_origem_automatica('${ORG_B}', 'anuncio_meta', 'AD-INV-1', 'Feirão');`,
      ),
    );
    expect(daVizinha).not.toBe(primeira);
    expect(
      lastLine(
        sql(
          `select count(*) from public.contact_origins where chave_externa = 'AD-INV-1' and organization_id = '${GOV_ORG}';`,
        ),
      ),
    ).toBe("1");
    // A primeira chamada nomeia; a segunda não renomeia.
    expect(
      lastLine(
        sql(`select nome || ',' || nova from public.contact_origins where id = '${primeira}';`),
      ),
    ).toBe("Feirão,true");
  });

  it("fn_definir_origem_do_contato: org errada não escreve; certa escreve; primeiro toque não muda", () => {
    comoServiceRole(
      `select public.fn_definir_origem_do_contato('${ORG_B}', '${GOV_CONTACT_2}', '${ORIGEM_B}');`,
    );
    expect(origemDoContato(GOV_CONTACT_2)).toBe("NULA");

    expect(
      lastLine(
        comoServiceRole(
          `select public.fn_definir_origem_do_contato('${GOV_ORG}', '${GOV_CONTACT_2}', '${ORIGEM_A}');`,
        ),
      ),
    ).toBe("t");
    expect(origemDoContato(GOV_CONTACT_2)).toBe(ORIGEM_A);

    expect(
      lastLine(
        comoServiceRole(
          `select public.fn_definir_origem_do_contato('${GOV_ORG}', '${GOV_CONTACT_2}', '${ORIGEM_A2}');`,
        ),
      ),
    ).toBe("f");
    expect(origemDoContato(GOV_CONTACT_2)).toBe(ORIGEM_A);
  });

  it("as duas funções só executam como service_role", () => {
    for (const assinatura of [
      "public.fn_origem_automatica(uuid, text, text, text)",
      "public.fn_definir_origem_do_contato(uuid, uuid, uuid)",
    ]) {
      const linha = lastLine(
        sql(`
          select has_function_privilege('service_role', '${assinatura}', 'EXECUTE')
            || ',' || has_function_privilege('anon', '${assinatura}', 'EXECUTE')
            || ',' || has_function_privilege('authenticated', '${assinatura}', 'EXECUTE');
        `),
      );
      expect(linha, assinatura).toBe("true,false,false");
    }
  });
});
