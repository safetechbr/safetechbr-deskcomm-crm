import type { TenantInput } from "@/lib/schemas/settings";
import { Buildings as IconeDoTitulo } from "@/lib/ui/icons";
import { redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { normalizarIdioma } from "@/lib/i18n/idiomas";
import { traduzir } from "@/lib/i18n/dicionario";
import { alineasDoArt15Visiveis, art15DoControlador } from "@/lib/legal/art15";
import { moedaServidaOu } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";
import { Art15Form } from "./_art15";
import { ZonaDePerigoDaOrganizacao } from "./_danger-zone";
import { InboxDaEmpresaForm } from "./_inbox";
import { lerTaxasDeCartao } from "@/lib/pdv/taxas-de-cartao";
import { TaxasDeCartaoForm } from "./_taxas-de-cartao";
import { TenantForm } from "./_form";
import { InterfaceDaEmpresaForm } from "./_interface";
import { camposDoNegocioDosFunis } from "@/lib/leads/compras-do-contato";

export const dynamic = "force-dynamic";

interface OrgRow {
  dados_contrato?: TenantInput["dados_contrato"];
  display_name: string;
  legal_name: string;
  cnpj: string | null;
  country: string | null;
  timezone: string;
  locale: string;
  currency: string;
  media_retention_days: number;
  media_retention_enforced: boolean;
  dpo_email: string | null;
  privacy_policy_url: string | null;
  /** Portas escolhidas pela EMPRESA (issue #1341). Opaco aqui: quem lê é `lerInterface`. */
  interface_settings: unknown;
  /** `settings` inteiro é lido aqui; para o cliente vai SÓ o bloco `art15`. */
  settings: unknown;
}

export default async function TenantSettingsPage() {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) redirect("/app");
  if (!(user.is_platform_admin && !user.support) && ROLE_RANK[activeOrg.role] < ROLE_RANK.admin) {
    redirect("/403");
  }

  const supabase = await createClient();
  const { data } = await supabase
    .from("organizations")
    .select(
      "dados_contrato, display_name, legal_name, cnpj, country, timezone, locale, currency, media_retention_days, media_retention_enforced, dpo_email, privacy_policy_url, interface_settings, settings",
    )
    .eq("id", activeOrg.orgId)
    .maybeSingle();

  // Os campos do NEGÓCIO dos funis — a lista que a empresa escolhe para a linha
  // de "Últimas compras" (issue #3179). Leitura só de apresentação; a RLS decide
  // o que aparece. Vazia quando não há funil com campos.
  const { data: funis } = await supabase
    .from("crm_pipelines")
    .select("settings")
    .eq("organization_id", activeOrg.orgId);
  const camposDeCompra = camposDoNegocioDosFunis(funis ?? []);

  const row = (data ?? null) as OrgRow | null;
  const idioma = user.idioma;
  // O bloco lido pela MESMA função que o relatório lê (`art15DoControlador`):
  // o que a tela mostra é o que o PDF vai imprimir, inclusive o `null` de quem
  // deixou a alínea em branco.
  const alineas = row ? art15DoControlador(row.settings) : null;

  return (
    // Laterais menores no celular (12px) e uma margem de respiro no computador; o conteúdo é
    // que ganha largura (cada formulário limita a sua).
    <div className="flex h-full w-full max-w-7xl flex-col gap-4 p-3 sm:gap-6 sm:p-5 lg:px-8 lg:py-6">
      <header className="ds-entra flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
          <IconeDoTitulo size={22} weight="duotone" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
        <h1 className="text-2xl font-semibold tracking-tight">{traduzir("Organização", idioma)}</h1>
        <p className="text-sm text-muted-foreground">
          {traduzir("Dados da empresa, retenção de mídia, DPO. Admin only.", idioma)}
        </p>
      </div>
      </header>
      {row && (
        <TenantForm
          initial={{
            dados_contrato: row.dados_contrato ?? undefined,
            display_name: row.display_name,
            legal_name: row.legal_name,
            cnpj: row.cnpj,
            // `null` na coluna é Brasil (migration 0277): o seletor não tem
            // opção vazia, então o país padrão aparece EXPLÍCITO. Salvar sem
            // trocar nada grava `BR` onde estava `null` — mesmo país, mesma
            // lei, mesmo calendário; o que muda é a linha deixar de depender
            // do default implícito.
            country: row.country ?? "BR",
            timezone: row.timezone,
            // `en-US` saiu da lista (nunca teve tradução). Uma linha antiga
            // com ele cai no padrão em vez de quebrar a tela.
            locale: normalizarIdioma(row.locale),
            currency: moedaServidaOu(row.currency),
            media_retention_days: row.media_retention_days,
            media_retention_enforced: row.media_retention_enforced,
            dpo_email: row.dpo_email,
            privacy_policy_url: row.privacy_policy_url,
          }}
        />
      )}
      {/*
        Abaixo do formulário principal, em TELA LARGA, os blocos ficam lado a lado: o menu lateral
        (o mais alto) numa coluna e as demais preferências na outra. Em tela estreita é uma coluna só.
      */}
      <div className="grid gap-4 sm:gap-6 xl:grid-cols-2 xl:items-start">
        {row && (
          <InterfaceDaEmpresaForm
            initial={row.interface_settings}
            role={activeOrg.role}
            camposDeCompra={camposDeCompra}
          />
        )}
        <div className="flex min-w-0 flex-col gap-4 sm:gap-6">
          {row && alineas && alineasDoArt15Visiveis(row.country) && (
            <Art15Form
              pais={row.country}
              initial={{
                finalidades: alineas.finalidades ?? "",
                destinatarios: alineas.destinatarios ?? "",
                prazo_conservacao: alineas.prazo_conservacao ?? "",
              }}
            />
          )}
          {row && <TaxasDeCartaoForm initial={lerTaxasDeCartao(row.settings)} />}
          {row && <InboxDaEmpresaForm initial={row.interface_settings} />}
        </div>
      </div>
      {row && <ZonaDePerigoDaOrganizacao displayName={row.display_name} />}
    </div>
  );
}
