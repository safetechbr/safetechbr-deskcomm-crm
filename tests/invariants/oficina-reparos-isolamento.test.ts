import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { countAs, sql } from "./gov-helpers";

/**
 * `veiculo_reparos` (9043, oficina): a leitura exige `manager` — o item da OS
 * carrega custo, que é do gestor. Por isso a tabela fica fora de `TABLES` em
 * `rls-isolation.test.ts` (o usuário semeado lá é `agent`) e é medida aqui:
 * manager lê a própria organização e zero da outra; agent não lê nem grava.
 */
const orgA = randomUUID(), orgB = randomUUID();
const gerenteA = randomUUID(), gerenteB = randomUUID(), vendedorA = randomUUID();
const carroA = randomUUID(), carroB = randomUUID();
const repA = randomUUID(), repB = randomUUID();

beforeAll(() => {
  sql(`insert into auth.users (id, email) values
    ('${gerenteA}', 'oficina-ga@invariant.test'), ('${gerenteB}', 'oficina-gb@invariant.test'),
    ('${vendedorA}', 'oficina-va@invariant.test');`);
  for (const [org, gerente, carro, rep] of [
    [orgA, gerenteA, carroA, repA],
    [orgB, gerenteB, carroB, repB],
  ] as const) {
    sql(`insert into organizations (id, slug, legal_name, display_name) values ('${org}', '${org}', 'Oficina', 'Oficina');
      insert into user_organizations (user_id, organization_id, role, accepted_at) values ('${gerente}', '${org}', 'manager', now());
      insert into veiculos (id, organization_id, codigo, modelo) values ('${carro}', '${org}', 'OF-1', 'Oficina invariant');
      insert into veiculo_reparos (id, organization_id, veiculo_id, descricao) values ('${rep}', '${org}', '${carro}', 'Troca de óleo');`);
  }
  sql(`insert into user_organizations (user_id, organization_id, role, accepted_at) values ('${vendedorA}', '${orgA}', 'agent', now());`);
});

describe("veiculo_reparos: isolamento entre organizações e gate de manager", () => {
  it("manager lê o reparo da própria organização e zero da outra, nos dois sentidos", () => {
    expect(countAs(gerenteA, `select count(*) from veiculo_reparos where id = '${repA}';`)).toBe(1);
    expect(countAs(gerenteA, `select count(*) from veiculo_reparos where id = '${repB}';`)).toBe(0);
    expect(countAs(gerenteB, `select count(*) from veiculo_reparos where id = '${repA}';`)).toBe(0);
    expect(countAs(gerenteB, `select count(*) from veiculo_reparos where id = '${repB}';`)).toBe(1);
  });

  it("agent da mesma organização não lê", () => {
    expect(countAs(vendedorA, `select count(*) from veiculo_reparos where organization_id = '${orgA}';`)).toBe(0);
  });

  it("agent não grava; manager não grava na organização vizinha", () => {
    const como = (user: string, stmt: string) =>
      sql(`set role authenticated;
        select set_config('request.jwt.claims', '{"sub":"${user}","role":"authenticated"}', false);
        ${stmt}`);
    expect(() => como(vendedorA,
      `insert into veiculo_reparos (organization_id, veiculo_id, descricao) values ('${orgA}', '${carroA}', 'Tentativa');`,
    )).toThrow(/row-level security/);
    expect(() => como(gerenteA,
      `insert into veiculo_reparos (organization_id, veiculo_id, descricao) values ('${orgB}', '${carroB}', 'Tentativa');`,
    )).toThrow(/row-level security/);
  });
});
