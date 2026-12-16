/** Lowercases and strips diacritics so "Müller" matches a search for "muller". */
export function normalizeForSearch(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
}

/**
 * German transliteration variant: "Müller" → "mueller", "Straße" → "strasse". Combined with
 * `normalizeForSearch` ("muller") so both spellings find each other: typing "Mueller" matches a
 * stored "Müller", and typing "Muller" still does too.
 */
function normalizeUmlautsExpanded(value: string): string {
  return value
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
}

/** "ß" is not decomposed by NFD, so fold it here for the plain variant. */
function normalizePlain(value: string): string {
  return normalizeForSearch(value.replace(/ß/g, 'ss').replace(/ẞ/g, 'ss'))
}

const NORMALIZERS = [normalizePlain, normalizeUmlautsExpanded]

export function matchesSearch(term: string, ...fields: string[]): boolean {
  if (!term.trim()) return true
  return NORMALIZERS.some((normalize) => {
    const normalizedTerm = normalize(term.trim())
    return fields.some((field) => normalize(field).includes(normalizedTerm))
  })
}

/**
 * Splits `term` on whitespace/commas/parentheses and requires every token to appear somewhere
 * across `fields` combined — order-independent, so "Michael Sommer" matches a stored
 * "Sommer, Michael" just as well as "Sommer Michael" or "Sommer" alone. Each token may match
 * via either umlaut spelling ("Mueller"/"Muller" → "Müller"), independently of the others.
 */
export function matchesAllTokens(term: string, ...fields: string[]): boolean {
  const rawTokens = term.split(/[\s,()]+/).filter(Boolean)
  if (rawTokens.length === 0) return true
  const haystacks = NORMALIZERS.map((normalize) => fields.map((field) => normalize(field)).join(' '))
  return rawTokens.every((raw) =>
    NORMALIZERS.some((normalize, i) => haystacks[i].includes(normalize(raw))),
  )
}
