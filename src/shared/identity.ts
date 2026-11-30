/** No fuzzy matching, punctuation stripping, or inferred aliases. */
export const normalizeName = (name: string) => name.normalize("NFC").trim().replace(/\s+/gu, " ").toLowerCase();
