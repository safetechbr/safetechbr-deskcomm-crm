/**
 * Configurações → Origens dos clientes. Onde a empresa dá nome ao que o sistema
 * descobriu sozinho (um anúncio, uma campanha, um link) e arruma a lista: renomear,
 * escolher a cor do selo, juntar as que são a mesma e desativar.
 *
 * `manager` para cima, como as etiquetas. A leitura usa o client da SESSÃO — a RLS
 * de `contact_origins` isola a organização; o admin client aqui mostraria as
 * origens de qualquer empresa se alguém trocasse o id.
 */
import { Megaphone as IconeDoTitulo } from "@/lib/ui/icons";
import { redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { traduzir } from "@/lib/i18n/dicionario";
import { createClient } from "@/lib/supabase/server";

import { PainelDeOrigens, type LinhaDeOrigem } from "./_painel";

export const metadata = { title: "Origens dos clientes" };
export const dynamic = "force-dynamic";

const LIMITE = 500;

export default async function OrigensPage() {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) redirect("/app");
  if (ROLE_RANK[activeOrg.role] < ROLE_RANK.manager) redirect("/403");

  const t = (texto: string) => traduzir(texto, user.idioma);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("contact_origins" as never)
    .select("id, nome, cor, tipo, nova, ativa, junta_em, frases, mensagem_pronta")
    .eq("organization_id", activeOrg.orgId)
    .is("junta_em", null)
    .order("nome", { ascending: true })
    .limit(LIMITE);

  const origens = (data ?? []) as unknown as Omit<LinhaDeOrigem, "clientes">[];
  const linhas: LinhaDeOrigem[] = await Promise.all(
    origens.map(async (o) => {
      const { count } = await supabase
        .from("contacts")
        .select("id", { count: "exact", head: true })
        .eq("organization_id", activeOrg.orgId)
        .eq("origem_id", o.id);
      return { ...o, clientes: count ?? 0 };
    }),
  );

  return (
    <div className="flex h-full flex-col gap-6 overflow-y-auto md:p-6">
      <header className="ds-entra flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
          <IconeDoTitulo size={22} weight="duotone" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold tracking-tight">{t("Origens dos clientes")}</h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            {t(
              "De onde seus clientes vêm. Quando um anúncio novo traz alguém, a origem aparece aqui sozinha — dê um nome para reconhecer na Central de conversas.",
            )}
          </p>
        </div>
      </header>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {t("Não foi possível carregar as origens.")}
        </p>
      ) : (
        <PainelDeOrigens origens={linhas} />
      )}
    </div>
  );
}
