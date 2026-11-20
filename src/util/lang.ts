/**
 * Plex sends languages as IETF tags ("en-US", "de-DE") and countries as
 * 2-letter codes ("US"). TVDB uses 3-letter codes for both ("eng", "usa").
 * These tables cover the common cases; anything missing falls back to the
 * configured default language / US.
 */

const LANG_2_TO_3: Record<string, string> = {
  en: 'eng', de: 'deu', fr: 'fra', es: 'spa', it: 'ita', nl: 'nld', pt: 'por',
  sv: 'swe', da: 'dan', no: 'nor', nb: 'nor', fi: 'fin', pl: 'pol', cs: 'ces',
  hu: 'hun', ru: 'rus', uk: 'ukr', tr: 'tur', el: 'ell', he: 'heb', ar: 'ara',
  ja: 'jpn', ko: 'kor', zh: 'zho', hi: 'hin', th: 'tha', vi: 'vie', id: 'ind',
  ro: 'ron', bg: 'bul', hr: 'hrv', sr: 'srp', sk: 'slk', sl: 'slv', et: 'est',
  lv: 'lav', lt: 'lit', is: 'isl', ga: 'gle', ca: 'cat', fa: 'fas', ms: 'msa',
};

const COUNTRY_2_TO_3: Record<string, string> = {
  US: 'usa', GB: 'gbr', CA: 'can', AU: 'aus', NZ: 'nzl', IE: 'irl', DE: 'deu',
  AT: 'aut', CH: 'che', FR: 'fra', BE: 'bel', NL: 'nld', ES: 'esp', IT: 'ita',
  PT: 'prt', BR: 'bra', MX: 'mex', AR: 'arg', SE: 'swe', NO: 'nor', DK: 'dnk',
  FI: 'fin', PL: 'pol', CZ: 'cze', HU: 'hun', RU: 'rus', TR: 'tur', GR: 'grc',
  IL: 'isr', JP: 'jpn', KR: 'kor', CN: 'chn', TW: 'twn', HK: 'hkg', IN: 'ind',
  ZA: 'zaf', SG: 'sgp',
};

/** "en-US" -> "eng". Unknown -> fallback. */
export function plexLangToTvdb(plexLang: string | undefined, fallback: string): string {
  if (!plexLang) return fallback;
  const two = plexLang.split(/[-_]/)[0].toLowerCase();
  if (two.length === 3) return two; // already a 3-letter code
  return LANG_2_TO_3[two] ?? fallback;
}

/** "US" -> "usa". Unknown -> "usa". */
export function plexCountryToTvdb(plexCountry: string | undefined): string {
  if (!plexCountry) return 'usa';
  return COUNTRY_2_TO_3[plexCountry.toUpperCase()] ?? plexCountry.toLowerCase();
}
