// Convex splits on punctuation and does not stem. searchText is the form we store and query.
const SUFFIXES = [
  'arna', 'erna', 'orna', 'ande', 'arne', 'aste', 'aren',
  'ade', 'are', 'ast', 'ern',
  'ad', 'at', 'et', 'en', 'er', 'or', 'ar',
  'a', 'e', 'n',
]

const STOPWORDS = new Set([
  'och', 'att', 'det', 'den', 'detta', 'denna', 'dessa', 'som', 'en', 'ett', 'på', 'för', 'med', 'av', 'till', 'från',
  'är', 'var', 'varit', 'har', 'hade', 'inte', 'ej', 'icke', 'om', 'så', 'men', 'vid', 'eller', 'utan', 'under', 'över',
  'mellan', 'genom', 'mot', 'hos', 'per', 'via', 'samt', 'enligt', 'inom', 'ska', 'skall', 'kan', 'kunna', 'skulle',
  'vill', 'måste', 'bör', 'får', 'bli', 'blir', 'blev', 'vara', 'finns', 'också', 'även', 'bara', 'redan', 'här', 'där',
  'då', 'nu', 'när', 'upp', 'ut', 'in', 'man', 'vi', 'ni', 'du', 'jag', 'de', 'dem', 'sig', 'sin', 'sitt', 'sina',
  'vår', 'vårt', 'våra', 'ert', 'era', 'min', 'mitt', 'mina', 'din', 'ditt', 'dina', 'hans', 'hennes', 'deras',
  'vilken', 'vilket', 'vilka', 'vad', 'vem', 'hur', 'varför', 'varje', 'alla', 'allt', 'någon', 'något', 'några',
  'ingen', 'inget', 'inga', 'andra', 'annan', 'annat', 'själv', 'själva', 'efter', 'eller', 'the', 'and',
])

// Filename tokens and date prefixes that look like AMA codes but are not.
const SKIP_CODE_PREFIX = new Set(['rev', 'sid', 'nr', 'kap', 'fig', 'tab', 'bil', 'del'])

const CODE = /\b([A-Za-zÅÄÖåäö]{2,4})\.(\d{1,6})\b/g
const WORD = /[0-9a-zåäö]+/g

// Light inflectional stem. The same function runs on stored pages and on the query.
export function stemSwedish(word: string): string {
  if (/\d/.test(word) || word.length < 4) return word
  let stemmed = word.length > 4 && word.endsWith('s') ? word.slice(0, -1) : word
  for (let pass = 0; pass < 3 && stemmed.length >= 4; pass++) {
    const suffix = SUFFIXES.find((item) => stemmed.endsWith(item) && stemmed.length - item.length >= 3)
    if (!suffix) break
    stemmed = stemmed.slice(0, -suffix.length)
  }
  return stemmed
}

// DCB.212 → dcb212 dcb21 dcb2. The dotted form would be split into "dcb" and "212".
export function hierarchicalCodeTokens(text: string): string[] {
  const tokens: string[] = []
  for (const match of text.matchAll(CODE)) {
    const letters = match[1].toLowerCase()
    if (SKIP_CODE_PREFIX.has(letters)) continue
    const digits = match[2]
    for (let length = digits.length; length >= 1; length--) tokens.push(letters + digits.slice(0, length))
  }
  return tokens
}

export function buildSearchText(text: string): string {
  const words = (text.normalize('NFC').toLowerCase().match(WORD) ?? [])
    .filter((word) => word.length >= 2 && !STOPWORDS.has(word))
    .map(stemSwedish)
    .filter((word) => word.length >= 2)
  return [...words, ...hierarchicalCodeTokens(text)].join(' ')
}

// A chat query is short. Cap terms so a pasted paragraph cannot blow the search call.
export function searchQueryText(text: string): string {
  return buildSearchText(text).split(' ').filter(Boolean).slice(0, 32).join(' ')
}
