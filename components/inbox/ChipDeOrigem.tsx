import { cn } from "@/lib/utils";
import type { OrigemDoCatalogo } from "@/lib/origem/catalogo";
import { corDaOrigem } from "@/lib/origem/cor";

/**
 * A origem do cliente como um selo pequeno: bolinha colorida + nome. Fica ao lado
 * das etiquetas da conversa, mas não é etiqueta — é um fato do contato (de onde
 * veio), que quem atende não edita por aqui.
 */
export function ChipDeOrigem({
  origem,
  className,
}: {
  origem: Pick<OrigemDoCatalogo, "id" | "nome" | "cor">;
  className?: string;
}) {
  return (
    <span
      data-testid="chip-de-origem"
      title={origem.nome}
      className={cn(
        "inline-flex h-4 max-w-[9rem] min-w-0 items-center gap-1 rounded-full border border-border bg-surface px-1.5 text-[10px] font-normal text-text-muted",
        className,
      )}
    >
      <span
        aria-hidden
        className="size-1.5 shrink-0 rounded-full"
        style={{ backgroundColor: corDaOrigem(origem) }}
      />
      <span className="truncate">{origem.nome}</span>
    </span>
  );
}
