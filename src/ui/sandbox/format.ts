export const nb = (v: number, digits = 1) =>
  new Intl.NumberFormat('nb-NO', {
    maximumFractionDigits: digits,
    minimumFractionDigits: 0,
  }).format(v);

export const kr = (v: number) => `${nb(Math.round(v / 1000) * 1000, 0)} kr`;

export function clockText(startMs: number, gameSeconds: number): string {
  const d = new Date(startMs + gameSeconds * 1000);
  const date = new Intl.DateTimeFormat('nb-NO', { day: 'numeric', month: 'long' }).format(d);
  const time = new Intl.DateTimeFormat('nb-NO', { hour: '2-digit', minute: '2-digit' }).format(d);
  return `${date} kl. ${time}`;
}
