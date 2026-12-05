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

/** Dato og klokkeslett, for eksempel «tirsdag 3. juni 2026 kl. 14.00». */
export function dateText(startMs: number, gameSeconds: number): string {
  const d = new Date(startMs + gameSeconds * 1000);
  const date = new Intl.DateTimeFormat('nb-NO', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(d);
  const time = new Intl.DateTimeFormat('nb-NO', { hour: '2-digit', minute: '2-digit' }).format(d);
  return `${date} kl. ${time}`;
}

/** Kort dato, for eksempel «3. juni». */
export function shortDate(startMs: number, gameSeconds: number): string {
  return new Intl.DateTimeFormat('nb-NO', { day: 'numeric', month: 'short' }).format(
    new Date(startMs + gameSeconds * 1000),
  );
}

/** Varighet i dager og timer, for eksempel «3 d 4 t». */
export function duration(seconds: number): string {
  const s = Math.max(0, seconds);
  const d = Math.floor(s / 86_400);
  const h = Math.floor((s % 86_400) / 3600);
  if (d === 0) return `${h} t`;
  return h === 0 ? `${d} d` : `${d} d ${h} t`;
}

/** Beløp med fortegn, for loggen. */
export const signedKr = (v: number) => (v > 0 ? `+${kr(v)}` : kr(v));
