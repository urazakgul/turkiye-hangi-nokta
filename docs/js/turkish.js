// Turkish case suffixes by vowel harmony, from the last vowel and last letter of the country name.
// Works for any focus country ("Almanya", "Çin", "Mısır" ...). Rule-based, no name list.
const BACK = "aıou", FRONT = "eiöü", VOWELS = BACK + FRONT;
const lower = s => s.toLocaleLowerCase("tr");

function lastVowel(w) {
  for (let i = w.length - 1; i >= 0; i--) { const c = lower(w[i]); if (VOWELS.includes(c)) return c; }
  return "e";
}

// Bare suffix without the apostrophe: "dat" (-e/-a), "gen" (-in/-ın/-un/-ün), "acc" (-i/-ı/-u/-ü),
// "pacc" (possessive + accusative: -ini/-ını/-unu/-ünü, or -sini/-sını/-sunu/-sünü after a vowel).
function suffixFor(word, kind) {
  const v = lastVowel(word);
  const endsInVowel = VOWELS.includes(lower(word.slice(-1)));
  const four = "ae".includes(v) ? (v === "a" ? "ı" : "i") : "ıu".includes(v) ? (v === "ı" ? "ı" : "u") : v === "i" ? "i" : v === "o" ? "u" : "ü";
  const two = FRONT.includes(v) ? "e" : "a";
  const buf = ch => (endsInVowel ? ch : "");
  return { dat: buf("y") + two, acc: buf("y") + four, gen: buf("n") + four + "n", pacc: buf("s") + four + "n" + four }[kind];
}

export function inflect(name, kind) {
  return `${name}'${suffixFor(name, kind)}`;
}
