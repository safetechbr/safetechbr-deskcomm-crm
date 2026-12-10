/** Formata o que a pessoa digita como `00000-000`, aceitando colar com ou sem hífen. */
export function mascararCep(bruto: string): string {
  const d = bruto.replace(/\D/g, "").slice(0, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
}
