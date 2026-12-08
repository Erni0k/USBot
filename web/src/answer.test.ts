import { describe, expect, it } from "vitest";
import { citedNumbers, outdatedNote, plainAnswer, sourceTitle } from "./answer";
import type { Source } from "./types";

// Tekst z tokenów: ostrzeżenie i listę „Źródła:” strona buduje z `sources`
const ANSWER = "Próg wynosi **2099,70 zł** [4]. Wcześniej podawano inną kwotę [3].";

const src = (url: string, title: string, extra: Partial<Source> = {}): Source => ({
  url, title, page_type: "news", published_at: null, dist: 0.2, rerank: null, outdated: false, ...extra,
});
const OLD = { published_at: "2025-03-24T09:03:35+00:00", outdated: true };

describe("citedNumbers", () => {
  it("[1, 2] i [3] — bez linków Markdownu", () => {
    expect(citedNumbers("a [1, 2] b [3] c [2] [x](https://y.pl) [5](https://z.pl)")).toEqual([1, 2, 3]);
  });
});

describe("outdatedNote", () => {
  const sources = [src("https://a", "A"), src("https://b", "B", OLD), src("https://c", "C", { ...OLD, page_type: "event" })];

  it("tylko cytowane źródła oznaczone przez serwer", () => {
    expect(outdatedNote(sources, [1])).toBeNull();
    expect(outdatedNote(sources, [1, 2])).toBe(
      "Źródło [2] (komunikat z 24 marca 2025 r.) ma ponad rok, więc informacje mogą być nieaktualne. Sprawdź je na us.edu.pl.",
    );
    expect(outdatedNote(sources, [2, 3])).toMatch(/^Źródła \[2\] \(komunikat z .+\), \[3\] \(wydarzenie z .+\) mają ponad rok/);
  });

  it("numer spoza listy źródeł nie psuje ostrzeżenia", () => {
    expect(outdatedNote(sources, [9])).toBeNull();
  });
});

describe("sourceTitle", () => {
  it("usuwa „| Student” i zamienia separatory", () => {
    expect(sourceTitle(src("https://a", "stypendium socjalne | Student"))).toBe("Stypendium socjalne");
    expect(sourceTitle(src("https://a", "dziekanat | Wydział Nauk Przyrodniczych"))).toBe("Dziekanat – Wydział Nauk Przyrodniczych");
    expect(sourceTitle(src("https://a", "Sieć bezprzewodowa « Uczelniana Sieć Komputerowa USNET"))).toBe("Sieć bezprzewodowa");
  });
});

describe("plainAnswer (kopiowanie)", () => {
  it("bez znaczników Markdownu, z ostrzeżeniem i adresami cytowanych źródeł", () => {
    const sources = [src("https://x/1", "A"), src("https://x/2", "B"), src("https://us.edu.pl/a", "Stary | Student", OLD), src("https://us.edu.pl/b", "Nowy")];
    const out = plainAnswer(ANSWER, sources);
    expect(out).not.toContain("**");
    expect(out).toContain("Próg wynosi 2099,70 zł [4].");
    expect(out).toContain("Uwaga: Źródło [3] (komunikat z 24 marca 2025 r.)");
    expect(out).toMatch(/Źródła:\n\[3\] Stary – https:\/\/us\.edu\.pl\/a\n\[4\] Nowy – https:\/\/us\.edu\.pl\/b$/);
  });
});
