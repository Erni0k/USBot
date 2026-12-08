import type { Source } from "./types";

const CITATION = /\[\s*(\d{1,2}(?:\s*,\s*\d{1,2})*)\s*\](?!\()/g;

/** Numery źródeł użyte w tekście, rosnąco (numer n = sources[n - 1]). */
export function citedNumbers(text: string): number[] {
  const out = new Set<number>();
  for (const m of text.matchAll(CITATION)) for (const n of m[1].split(",")) out.add(Number(n));
  return [...out].sort((a, b) => a - b);
}

/** Tytuł strony bez dopisków serwisu („| Student”, „« Uczelniana Sieć…”) i bez krzyku. */
export function sourceTitle(s: Source): string {
  let t = (s.title ?? "").trim().replace(/^FAQ:\s*/i, "");
  if (!t) return domain(s.url);
  t = t.replace(
    /\s+[|«–-]\s+(?:Student|Uczelniana Sieć Komputerowa USNET|eduroam|Nowy serwis rekrutacyjny UŚ)\s*$/i,
    "",
  );
  t = t.replace(/\s+[|«]\s+/g, " – ");
  if (!/\p{Ll}/u.test(t) && t.length > 4) t = t.charAt(0) + t.slice(1).toLocaleLowerCase("pl");
  return t.charAt(0).toLocaleUpperCase("pl") + t.slice(1);
}

export const isFaq = (url: string) => url.startsWith("faq://");

/** Wpis FAQ ma adres `faq://f01#<strona>`: link prowadzi do strony źródłowej, jeśli jest. */
export function sourceHref(url: string): string | undefined {
  if (!isFaq(url)) return /^https?:\/\//i.test(url) ? url : undefined;
  const page = url.split("#")[1];
  return page && /^https?:\/\//i.test(page) ? page : undefined;
}

export function domain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Rodzaje stron z datą publikacji; przy stronach informacyjnych data to data utworzenia. */
export const KINDS: Record<string, string> = {
  news: "komunikat",
  event: "wydarzenie",
};

/** „22 marca 2024” */
export function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString("pl-PL", { day: "numeric", month: "long", year: "numeric" });
}

/**
 * Ostrzeżenie pod odpowiedzią, gdy cytuje źródła oznaczone przez serwer jako `outdated`
 * (stary komunikat przy pytaniu o bieżące zasady); null, gdy nie ma czego ostrzegać.
 * Numery [n] zostają — Markdown robi z nich przyciski do źródeł.
 */
export function outdatedNote(sources: Source[], cited: number[]): string | null {
  const old = cited.filter((n) => sources[n - 1]?.outdated);
  if (old.length === 0) return null;
  const describe = (n: number) => {
    const s = sources[n - 1];
    return `[${n}] (${KINDS[s.page_type] ?? "strona"} z ${formatDate(s.published_at ?? "")} r.)`;
  };
  const subject =
    old.length === 1 ? `Źródło ${describe(old[0])} ma` : `Źródła ${old.map(describe).join(", ")} mają`;
  return `${subject} ponad rok, więc informacje mogą być nieaktualne. Sprawdź je na us.edu.pl.`;
}

/**
 * Odpowiedź do schowka: zwykły tekst bez znaczników Markdownu, z ostrzeżeniem i listą
 * cytowanych źródeł z adresami — żeby dało się ją wkleić do notatki albo maila.
 */
export function plainAnswer(answer: string, sources: Source[]): string {
  const cited = citedNumbers(answer);
  const note = outdatedNote(sources, cited);
  const plain = (t: string) =>
    t
      .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, "$1 ($2)")
      .replace(/(\*\*|__)(.+?)\1/g, "$2")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/^#{1,6}\s+/gm, "")
      .replace(/^\s*[*+]\s+/gm, "- ");
  const parts = [plain(answer).trim()];
  if (note) parts.push(`Uwaga: ${plain(note)}`);
  const list = cited
    .filter((n) => n >= 1 && n <= sources.length)
    .map((n) => {
      const s = sources[n - 1];
      const href = sourceHref(s.url);
      return `[${n}] ${sourceTitle(s)}${isFaq(s.url) ? " (FAQ, wpis sprawdzony ręcznie)" : ""}${href ? ` – ${href}` : ""}`;
    });
  if (list.length) parts.push(`Źródła:\n${list.join("\n")}`);
  return parts.join("\n\n");
}
