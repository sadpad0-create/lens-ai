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
