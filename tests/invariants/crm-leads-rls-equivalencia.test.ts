import { describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

/**
 * Matriz de visibilidade de `crm_leads` (spec `crm-rls-leads-custo`, RLSL-02).
 *
 * Quem enxerga qual negócio, para toda combinação de {papel ou condição da pessoa}
 * × {`visibility_mode` da organização} × {negócio próprio, de outra pessoa, sem
 * dono, de outra organização}. Roda só via `pnpm test:db`.
 *
 * Três lados se comparam, e é isso que faz a prova valer depois da mudança de
 * política:
 *
 *   ESPERADO  a regra escrita aqui em palavras (`deveVer`), independente do SQL;
 *   LINHAS    o que `select ... from crm_leads` devolve a quem tem a RLS valendo;
 *   FUNÇÃO    `fn_can_view_lead(org, dono)` chamada com o mesmo login.
 *
 * Hoje a política é a função, então os três coincidem por construção; depois da
 * migration 9702 a política deixa de chamá-la, e é a divergência entre LINHAS e
 * ESPERADO que acusa um negócio visto a mais ou a menos. Cada cenário roda numa
 * transação desfeita no fim: nada fica no banco.
 */

const P = "e2000000";
const ORG = `${P}-0000-4000-8000-00000000000a`; // onde ficam os negócios
const OUTRA = `${P}-0000-4000-8000-00000000000b`; // outra organização
const PREVIA = `${P}-0000-4000-8000-00000000000c`; // organização de origem de quem faz suporte
const PIPE_A = `${P}-1000-4000-8000-00000000000a`;
const PIPE_B = `${P}-1000-4000-8000-00000000000b`;
const ETAPA_A = `${P}-2000-4000-8000-00000000000a`;
const ETAPA_B = `${P}-2000-4000-8000-00000000000b`;
const EU = `${P}-3000-4000-8000-000000000001`;
const OUTRO = `${P}-3000-4000-8000-000000000002`;
const SESSAO = `${P}-4000-4000-8000-000000000001`;

type Modo = "all" | "own_and_unassigned" | "ausente" | "own_only";
const MODOS: Modo[] = ["all", "own_and_unassigned", "ausente", "own_only"];

type Quem =
  | "viewer"
  | "manager"
  | "admin"
  | "agent"
  | "agent-revogado"
  | "sem-vinculo"
  | "administrador-de-plataforma"
  | "suporte-completo"
  | "suporte-leitura"
  | "suporte-revogado";

const QUEM: Quem[] = [
  "viewer",
  "manager",
  "admin",
  "agent",
  "agent-revogado",
  "sem-vinculo",
  "administrador-de-plataforma",
  "suporte-completo",
  "suporte-leitura",
  "suporte-revogado",
];

type Negocio = "proprio" | "de-outra-pessoa" | "sem-dono" | "outra-org-meu" | "outra-org-sem-dono";
const NEGOCIOS: Negocio[] = ["proprio", "de-outra-pessoa", "sem-dono", "outra-org-meu", "outra-org-sem-dono"];

const PAPEL_DA_ORG: Partial<Record<Quem, string>> = {
  viewer: "viewer",
  manager: "manager",
  admin: "admin",
  agent: "agent",
  "agent-revogado": "agent",
};

/** A regra, em palavras. Independente do SQL: é ela que a nova leitura tem de reproduzir. */
function deveVer(quem: Quem, modo: Modo, n: Negocio): boolean {
  // Administrador de plataforma (e quem faz suporte ativo, que é um) vê tudo, em qualquer organização.
  if (["administrador-de-plataforma", "suporte-completo", "suporte-leitura"].includes(quem)) return true;
  // Suporte revogado perdeu o administrador de plataforma e o papel emprestado; vínculo revogado e ausência não dão nada.
  if (["suporte-revogado", "sem-vinculo", "agent-revogado"].includes(quem)) return false;
  // Daqui: membro ativo de ORG, só olhando negócio de ORG. Dono que não pertence mais à organização não vê.
  if (n === "outra-org-meu" || n === "outra-org-sem-dono") return false;
  if (["viewer", "manager", "admin"].includes(quem)) return true;
  // agent
  if (n === "proprio") return true;
  if (modo === "all") return true;
  if (modo === "ausente" || modo === "own_and_unassigned") return n === "sem-dono";
  return false;
}

const donoDe: Record<Negocio, string> = {
  proprio: `'${EU}'`,
  "de-outra-pessoa": `'${OUTRO}'`,
  "sem-dono": "null",
  "outra-org-meu": `'${EU}'`,
  "outra-org-sem-dono": "null",
};

function cenario(quem: Quem, modo: Modo): string {
  const settings = modo === "ausente" ? "'{}'::jsonb" : `jsonb_build_object('visibility_mode','${modo}')`;
  const papel = PAPEL_DA_ORG[quem];
  const ehSuporte = quem.startsWith("suporte");
  const claims = ehSuporte
    ? `{"sub":"${EU}","session_id":"${SESSAO}","aal":"aal1"}`
    : `{"sub":"${EU}"}`;

  return `
begin;
insert into auth.users(id,email) values ('${EU}','eu@equivalencia.test'),('${OUTRO}','outro@equivalencia.test');
insert into public.organizations(id,slug,legal_name,display_name,settings) values
  ('${ORG}','eq-a','A','A',${settings}),('${OUTRA}','eq-b','B','B','{}'::jsonb),('${PREVIA}','eq-c','C','C','{}'::jsonb);
insert into public.crm_pipelines(id,organization_id,name,slug) values
  ('${PIPE_A}','${ORG}','Funil A','eq-a'),('${PIPE_B}','${OUTRA}','Funil B','eq-b');
insert into public.crm_stages(id,organization_id,pipeline_id,name,slug,position) values
  ('${ETAPA_A}','${ORG}','${PIPE_A}','Etapa','etapa',1000),('${ETAPA_B}','${OUTRA}','${PIPE_B}','Etapa','etapa',1000);
insert into public.user_organizations(organization_id,user_id,role,accepted_at) values
  ('${ORG}','${OUTRO}','agent',now())
  ${papel ? `,('${ORG}','${EU}','${papel}',now())` : ""}
  ${ehSuporte ? `,('${PREVIA}','${EU}','admin',now())` : ""};
${quem === "agent-revogado" ? `update public.user_organizations set revoked_at = now() where organization_id='${ORG}' and user_id='${EU}';` : ""}
${
  quem === "administrador-de-plataforma" || ehSuporte
    ? `insert into public.platform_admins(user_id,granted_by,scope,mfa_required,reason) values ('${EU}','${EU}','full',false,'equivalencia');`
    : ""
}
${
  ehSuporte
    ? `insert into auth.sessions(id,user_id,aal) values ('${SESSAO}','${EU}','aal1');
       select public.fn_start_support('${EU}','${SESSAO}','${ORG}','${PREVIA}','${quem === "suporte-leitura" ? "support_readonly" : "full"}',3600);
       ${quem === "suporte-revogado" ? `update public.platform_admins set revoked_at = now() where user_id='${EU}';` : ""}`
    : ""
}
set local session_replication_role = replica;
insert into public.crm_leads(id,organization_id,pipeline_id,stage_id,title,position_in_stage,source,owner_user_id) values
${NEGOCIOS.map((n, i) => {
  const emB = n.startsWith("outra-org");
  return `  ('${P}-5000-4000-8000-00000000000${i}','${emB ? OUTRA : ORG}','${emB ? PIPE_B : PIPE_A}','${emB ? ETAPA_B : ETAPA_A}','${n}',${(i + 1) * 1000},'manual',${donoDe[n]})`;
}).join(",\n")};
set local session_replication_role = origin;
-- Todos os negócios, sem RLS (roda como o dono da tabela): o universo sobre o qual fn_can_view_lead é avaliada.
create view public.crm_leads_sem_rls_para_teste as select title, organization_id, owner_user_id from public.crm_leads;
grant select on public.crm_leads_sem_rls_para_teste to authenticated;
set local role authenticated;
select set_config('request.jwt.claims','${claims}',true);
select 'LINHA|' || title from public.crm_leads where title in (${NEGOCIOS.map((n) => `'${n}'`).join(",")}) order by title;
reset role;
set local role authenticated;
select set_config('request.jwt.claims','${claims}',true);
select 'FUNCAO|' || l.title from (
  select title, organization_id, owner_user_id from public.crm_leads_sem_rls_para_teste
) l where public.fn_can_view_lead(l.organization_id, l.owner_user_id);
rollback;`;
}

/** Os nomes que cada lado enxerga num cenário. */
function rodar(quem: Quem, modo: Modo): { linhas: Negocio[]; funcao: Negocio[] } {
  const script = cenario(quem, modo);
  const saida = sql(script).split("\n");
  const pega = (rotulo: string) =>
    saida.filter((l) => l.startsWith(`${rotulo}|`)).map((l) => l.slice(rotulo.length + 1) as Negocio);
  return { linhas: pega("LINHA").sort(), funcao: pega("FUNCAO").sort() };
}

describe("crm_leads: quem enxerga qual negócio (matriz de equivalência)", () => {
  for (const modo of MODOS) {
    for (const quem of QUEM) {
      it(`${quem} · modo ${modo}`, () => {
        const esperado = NEGOCIOS.filter((n) => deveVer(quem, modo, n)).sort();
        const { linhas, funcao } = rodar(quem, modo);
        expect(linhas, "negócios devolvidos pela leitura com RLS").toEqual(esperado);
        expect(funcao, "negócios que fn_can_view_lead aprova").toEqual(esperado);
      });
    }
  }

  it("a matriz tem controle positivo e negativo (não é verde por vazio)", () => {
    const todos = MODOS.flatMap((m) => QUEM.flatMap((q) => NEGOCIOS.map((n) => deveVer(q, m, n))));
    expect(todos.some(Boolean)).toBe(true);
    expect(todos.some((v) => !v)).toBe(true);
    // Os dois pontos delicados estão na matriz: dono que saiu da org e org sem modo definido.
    expect(deveVer("agent-revogado", "all", "proprio")).toBe(false);
    expect(deveVer("agent", "ausente", "sem-dono")).toBe(true);
  });
});
