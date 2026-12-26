const LANGUAGES = [
  { code: 'es', name: 'Español' },
  { code: 'en', name: 'Inglés' },
  { code: 'pt', name: 'Portugués' },
  { code: 'fr', name: 'Francés' },
  { code: 'de', name: 'Alemán' },
  { code: 'it', name: 'Italiano' },
  { code: 'ja', name: 'Japonés' },
  { code: 'zh', name: 'Chino' }
]

export function getLanguages() {
  return LANGUAGES
}

export function getLanguageName(code) {
  return LANGUAGES.find(lang => lang.code === code)?.name || code
}

export function getLanguageCode(name) {
  return LANGUAGES.find(
    lang => lang.name.toLowerCase() === String(name).toLowerCase()
  )?.code || null
}

const LANGUAGE_WORDS = {
  spa: new Set((
    'el la los las de del que y en un una unos unas es por para con ' +
    'como está están son pero más también este esta estos estas así ' +
    'cómo tú yo nosotros nos ella él ellos ellas mi mis tu tus su sus ' +
    'se me te lo le al si sí porque cuando donde quién qué cuál hay ' +
    'fue era ser estar tiene tienen desde hasta sobre entre página ' +
    'fecha día año número texto imagen nombre documento gracias hola'
  ).split(/\s+/)),

  eng: new Set((
    'the and that this these those is are was were of to in for with ' +
    'you your it its not on from have has had will what how who where ' +
    'when they them their we our he she his her can could would should ' +
    'do does did but or if because there here about which while after ' +
    'before than then also some any all each page date day year number ' +
    'text image name document hello thanks please welcome'
  ).split(/\s+/)),

  por: new Set((
    'não uma umas uns os as do da dos das com está estão são você ' +
    'vocês mais para por que como também isso esse essa obrigado'
  ).split(/\s+/)),

  fra: new Set((
    'le la les des une un est sont et pour avec dans pas vous sur ' +
    'mais cette ce qui que nous ils elles leur bonjour merci'
  ).split(/\s+/))
}

export function detectLanguage(text) {
  const value = String(text || '')
    .toLowerCase()
    .normalize('NFC')

  const words = value.match(/\p{L}+/gu) || []

  if (!words.length) {
    return { language: 'und', confidence: 0 }
  }

  const scores = {
    spa: 0,
    eng: 0,
    por: 0,
    fra: 0
  }

  for (const word of words) {
    for (const lang of Object.keys(LANGUAGE_WORDS)) {
      if (LANGUAGE_WORDS[lang].has(word)) {
        scores[lang]++
      }
    }
  }

  if (/[áéíóúñ¿¡]/i.test(value)) scores.spa += 3
  if (/[ãõ]/i.test(value)) scores.por += 3
  if (/[àâçèêëîïôùûüÿœ]/i.test(value)) scores.fra += 3

  if (/\b(hola|buenos|buenas|gracias|documento|página|fecha|estoy|tengo|puedo)\b/i.test(value)) {
    scores.spa += 3
  }

  if (/\b(hello|thanks|please|welcome|document|today|name|good|have|want|need|this|that)\b/i.test(value)) {
    scores.eng += 3
  }

  if (/\b(obrigado|obrigada|olá|você|vocês|não)\b/i.test(value)) {
    scores.por += 3
  }

  if (/\b(bonjour|merci|aujourd'hui|vous|avec|pour)\b/i.test(value)) {
    scores.fra += 3
  }

  const ranked = Object.entries(scores)
    .sort((a, b) => b[1] - a[1])

  const [language, score] = ranked[0]
  const second = ranked[1][1]
  const total = Object.values(scores)
    .reduce((a, b) => a + b, 0)

  if (score === 0) {
    return { language: 'und', confidence: 0 }
  }

  const confidence = score === second
    ? 0.35
    : Math.min(0.99, (score - second + 1) / (score + 2))

  return {
    language,
    confidence: Math.min(
      confidence,
      total < 2 ? 0.45 : confidence
    )
  }
}
