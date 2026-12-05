import { beforeAll, describe, expect, it } from "vitest";

import {
  GOV_ORG,
  GOV_MANAGER,
  GOV_PIPELINE,
  GOV_STAGE,
  lastLine,
  seedGov,
  sql,
} from "./gov-helpers";

/**
 * `tags_do_contato(crm_leads)` e `tags_da_conversa(crm_leads)` (migration 9031):
 * os campos calculados que deixam a Lista do funil filtrar etiqueta nas três
 * caixas. Roda só via `pnpm test:db`.
 *
 * Duas perguntas, cada uma com controle positivo (senão o verde seria por vazio):
 *
 *   1. ISOLAMENTO: um negócio da organização A, mesmo apontando para um contato
 *      da organização B, nunca devolve etiqueta de B — nem do contato, nem das
 *      conversas dele.
 *   2. PRIVILÉGIO: as duas origens de EXECUTE foram revogadas (PUBLIC e anon);
 *      só `authenticated` e `service_role` executam.
 */

const ORG_B = "b3100000-0000-4000-8000-00000000000b";
const SESSION_B = "b3100000-1111-4000-8000-00000000000b";
const CONTATO_B = "b3100000-2222-4000-8000-00000000000b";
const CONVERSA_B = "b3100000-3333-4000-8000-00000000000b";

const CONTATO_A = "b3100000-2222-4000-8000-00000000000a";
const CONVERSA_A = "b3100000-3333-4000-8000-00000000000a";
const SESSION_A = "b3100000-1111-4000-8000-00000000000a";
const LEAD_A = "b3100000-4444-4000-8000-00000000000a";
const LEAD_A_APONTA_B = "b3100000-4444-4000-8000-00000000000c";

/** Roda como o gerente da organização A, no papel `authenticated`, e devolve a última linha. */
function comoGerenteDeA(consulta: string): string {
  return lastLine(
    sql(`
      set role authenticated;
      select set_config('request.jwt.claims', '{"sub":"${GOV_MANAGER}"}', false);
      ${consulta}
    `),
  );
}

beforeAll(() => {
  seedGov();
  sql(`
    insert into public.organizations (id, slug, legal_name, display_name)
      values ('${ORG_B}', 'marcadores-inv-b', 'Marcadores B', 'Marcadores B') on conflict (id) do nothing;
    do $m$ begin
      insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted)
        values ('${SESSION_B}', '${ORG_B}', 'marcadores-inv-b', '\\x00'::bytea);
      insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted)
        values ('${SESSION_A}', '${GOV_ORG}', 'marcadores-inv-a', '\\x00'::bytea);
    exception when unique_violation then null; end $m$;

    insert into public.contacts (id, organization_id, display_name, tags) values
      ('${CONTATO_B}', '${ORG_B}', 'Contato de B', array['segredo-de-b']),
      ('${CONTATO_A}', '${GOV_ORG}', 'Contato de A', array['vip-de-a'])
      on conflict (id) do nothing;
    insert into public.conversations (id, organization_id, contact_id, channel_session_id, status, tags) values
      ('${CONVERSA_B}', '${ORG_B}', '${CONTATO_B}', '${SESSION_B}', 'open', array['conversa-de-b']),
      ('${CONVERSA_A}', '${GOV_ORG}', '${CONTATO_A}', '${SESSION_A}', 'open', array['conversa-de-a'])
      on conflict (id) do nothing;
    insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, contact_id, title) values
      ('${LEAD_A}', '${GOV_ORG}', '${GOV_PIPELINE}', '${GOV_STAGE}', '${CONTATO_A}', 'Negócio de A')
      on conflict (id) do nothing;
    -- O ataque: negócio de A apontando para o contato de B. Se uma FK composta o
    -- recusar, melhor ainda: o teste abaixo continua valendo (a linha não existe).
    do $x$ begin
      insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, contact_id, title)
        values ('${LEAD_A_APONTA_B}', '${GOV_ORG}', '${GOV_PIPELINE}', '${GOV_STAGE}', '${CONTATO_B}', 'Negócio de A que aponta para B')
        on conflict (id) do nothing;
    exception when others then null; end $x$;
  `);
});

describe("tags_do_contato / tags_da_conversa — controle positivo", () => {
  it("o negócio de A lê as etiquetas do próprio contato", () => {
    expect(
      comoGerenteDeA(
        `select public.tags_do_contato(l)::text from public.crm_leads l where l.id = '${LEAD_A}';`,
      ),
    ).toBe("{vip-de-a}");
  });

  it("o negócio de A lê as etiquetas das conversas do próprio contato", () => {
    expect(
      comoGerenteDeA(
        `select public.tags_da_conversa(l)::text from public.crm_leads l where l.id = '${LEAD_A}';`,
      ),
    ).toBe("{conversa-de-a}");
  });
});

describe("isolamento entre organizações", () => {
  it("negócio de A apontando para contato de B NUNCA devolve etiqueta do contato de B", () => {
    const fora = comoGerenteDeA(`
      select coalesce(string_agg(public.tags_do_contato(l)::text, ','), '') from public.crm_leads l
       where l.id = '${LEAD_A_APONTA_B}';`);
    expect(fora).not.toContain("segredo-de-b");
  });

  it("negócio de A apontando para contato de B NUNCA devolve etiqueta de conversa de B", () => {
    const fora = comoGerenteDeA(`
      select coalesce(string_agg(public.tags_da_conversa(l)::text, ','), '') from public.crm_leads l
       where l.id = '${LEAD_A_APONTA_B}';`);
    expect(fora).not.toContain("conversa-de-b");
  });

  it("a mesma regra vale sem a RLS no caminho (organization_id dentro da função)", () => {
    // Como dono do banco a RLS não vale: só o `organization_id` da função protege.
    const fora = lastLine(
      sql(`select coalesce(string_agg(public.tags_do_contato(l)::text || public.tags_da_conversa(l)::text, ','), '')
             from public.crm_leads l where l.id = '${LEAD_A_APONTA_B}';`),
    );
    expect(fora).not.toContain("segredo-de-b");
    expect(fora).not.toContain("conversa-de-b");
  });

  it("o gerente de A não enxerga o contato de B (a RLS que a função herda)", () => {
    expect(comoGerenteDeA(`select count(*) from public.contacts where id = '${CONTATO_B}';`)).toBe(
      "0",
    );
  });
});

describe("privilégio de execução", () => {
  const assinaturas = [
    "public.tags_do_contato(public.crm_leads)",
    "public.tags_da_conversa(public.crm_leads)",
  ];
  for (const assinatura of assinaturas) {
    it(`${assinatura}: anon e PUBLIC não executam; authenticated e service_role executam`, () => {
      const q = (papel: string) =>
        lastLine(sql(`select has_function_privilege('${papel}', '${assinatura}', 'execute');`));
      expect(q("anon")).toBe("f");
      expect(q("authenticated")).toBe("t");
      expect(q("service_role")).toBe("t");
      // PUBLIC: nenhuma entrada de ACL sem grantee nomeado.
      expect(
        lastLine(
          sql(`select count(*) from pg_proc p, aclexplode(p.proacl) a
                where p.oid = '${assinatura}'::regprocedure and a.grantee = 0;`),
        ),
      ).toBe("0");
    });

    it(`${assinatura}: é SECURITY INVOKER`, () => {
      expect(
        lastLine(sql(`select prosecdef from pg_proc where oid = '${assinatura}'::regprocedure;`)),
      ).toBe("f");
    });
  }
});
