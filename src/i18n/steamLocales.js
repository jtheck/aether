// Steamworks language codes, in the order Steam lists them on a store page:
// English, French, Italian, German, Spanish - Spain, then the rest A–Z.
// `id` is the string ISteamApps::GetCurrentGameLanguage() returns.
// `label` is that language's own name, shown as-is in the settings menu.
// `match` maps browser tags and short codes onto that id.

/** @type {{ id: string, label: string, htmlLang: string, match: string[] }[]} */
export const STEAM_LOCALES = [
  { id: 'english', label: 'English', htmlLang: 'en', match: ['en', 'english'] },
  { id: 'french', label: 'Français', htmlLang: 'fr', match: ['fr', 'french'] },
  { id: 'italian', label: 'Italiano', htmlLang: 'it', match: ['it', 'italian'] },
  { id: 'german', label: 'Deutsch', htmlLang: 'de', match: ['de', 'german'] },
  { id: 'spanish', label: 'Español (España)', htmlLang: 'es-ES', match: ['es', 'es-es', 'spanish'] },
  { id: 'arabic', label: 'العربية', htmlLang: 'ar', match: ['ar', 'arabic'] },
  { id: 'bulgarian', label: 'Български', htmlLang: 'bg', match: ['bg', 'bulgarian'] },
  { id: 'czech', label: 'Čeština', htmlLang: 'cs', match: ['cs', 'czech'] },
  { id: 'danish', label: 'Dansk', htmlLang: 'da', match: ['da', 'danish'] },
  { id: 'dutch', label: 'Nederlands', htmlLang: 'nl', match: ['nl', 'dutch'] },
  { id: 'finnish', label: 'Suomi', htmlLang: 'fi', match: ['fi', 'finnish'] },
  { id: 'greek', label: 'Ελληνικά', htmlLang: 'el', match: ['el', 'greek'] },
  { id: 'hungarian', label: 'Magyar', htmlLang: 'hu', match: ['hu', 'hungarian'] },
  { id: 'indonesian', label: 'Bahasa Indonesia', htmlLang: 'id', match: ['id', 'indonesian'] },
  { id: 'japanese', label: '日本語', htmlLang: 'ja', match: ['ja', 'japanese'] },
  { id: 'koreana', label: '한국어', htmlLang: 'ko', match: ['ko', 'korean', 'koreana'] },
  { id: 'malay', label: 'Bahasa Melayu', htmlLang: 'ms', match: ['ms', 'malay'] },
  { id: 'norwegian', label: 'Norsk', htmlLang: 'nb', match: ['no', 'nb', 'nn', 'norwegian'] },
  { id: 'polish', label: 'Polski', htmlLang: 'pl', match: ['pl', 'polish'] },
  { id: 'brazilian', label: 'Português (Brasil)', htmlLang: 'pt-BR', match: ['pt', 'pt-br', 'brazilian'] },
  { id: 'portuguese', label: 'Português (Portugal)', htmlLang: 'pt-PT', match: ['pt-pt', 'portuguese'] },
  { id: 'romanian', label: 'Română', htmlLang: 'ro', match: ['ro', 'romanian'] },
  { id: 'russian', label: 'Русский', htmlLang: 'ru', match: ['ru', 'russian'] },
  { id: 'schinese', label: '简体中文', htmlLang: 'zh-Hans', match: ['zh', 'zh-cn', 'zh-sg', 'zh-hans', 'schinese'] },
  {
    id: 'latam',
    label: 'Español (Latinoamérica)',
    htmlLang: 'es-419',
    match: [
      'es-419', 'es-mx', 'es-ar', 'es-cl', 'es-co', 'es-pe', 'es-ve', 'es-uy',
      'es-ec', 'es-gt', 'es-cr', 'es-pa', 'es-do', 'es-pr', 'es-bo', 'es-py',
      'es-hn', 'es-ni', 'es-sv', 'es-cu', 'latam',
    ],
  },
  { id: 'swedish', label: 'Svenska', htmlLang: 'sv', match: ['sv', 'swedish'] },
  { id: 'thai', label: 'ไทย', htmlLang: 'th', match: ['th', 'thai'] },
  { id: 'tchinese', label: '繁體中文', htmlLang: 'zh-Hant', match: ['zh-tw', 'zh-hk', 'zh-mo', 'zh-hant', 'tchinese'] },
  { id: 'turkish', label: 'Türkçe', htmlLang: 'tr', match: ['tr', 'turkish'] },
  { id: 'ukrainian', label: 'Українська', htmlLang: 'uk', match: ['uk', 'ukrainian'] },
  { id: 'vietnamese', label: 'Tiếng Việt', htmlLang: 'vi', match: ['vi', 'vietnamese'] },
];

/** @type {Record<string, string>} */
export const LOCALE_ALIASES = {};
for (const row of STEAM_LOCALES) {
  LOCALE_ALIASES[row.id] = row.id;
  for (const tag of row.match) LOCALE_ALIASES[tag] = row.id;
}

/** @param {string} id Steam code, browser tag, or short code. */
export function canonicalLocaleId(id) {
  const key = String(id ?? '').trim().toLowerCase();
  if (!key) return '';
  if (LOCALE_ALIASES[key]) return LOCALE_ALIASES[key];
  const parts = key.split('-');
  if (parts.length >= 2) {
    const two = `${parts[0]}-${parts[1]}`;
    if (LOCALE_ALIASES[two]) return LOCALE_ALIASES[two];
  }
  if (LOCALE_ALIASES[parts[0]]) return LOCALE_ALIASES[parts[0]];
  return key;
}
