
export const TRANSLATION_MODELS = {
  'spa-eng': 'Xenova/opus-mt-es-en',
  'eng-spa': 'Xenova/opus-mt-en-es'
}

let translator = null
let translatorModel = ''
let translatorLoading = null
let translatorQueue = Promise.resolve()

const TRANSLATION_TIMEOUT = 180000
const INFERENCE_TIMEOUT = 60000

function withTimeout(promise, ms, message) {
  let timer

  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(message)),
        ms
      )
    })
  ]).finally(() => clearTimeout(timer))
}

async function disposeTranslator() {
  const old = translator

  translator = null
  translatorModel = ''

  if (old) {
    try {
      await old.dispose?.()
    } catch (e) {
      console.warn('LENS translator dispose:', e)
    }
  }
}

async function loadTranslator(source, target, onProgress) {
  const key = source + '-' + target
  const model = TRANSLATION_MODELS[key]

  if (!model) {
    throw new Error(
      'Solo se admite traducción entre español e inglés.'
    )
  }

  if (translator && translatorModel === model) {
    onProgress?.(35)
    return translator
  }

  if (translatorLoading) {
    await withTimeout(
      translatorLoading,
      TRANSLATION_TIMEOUT,
      'La carga del traductor está tardando demasiado. Comprueba tu conexión.'
    )

    if (translator && translatorModel === model) {
      onProgress?.(35)
      return translator
    }
  }

  if (translator && translatorModel !== model) {
    await disposeTranslator()
  }

  const promise = (async () => {
    onProgress?.(2)

    const { pipeline, env } =
      await import('@huggingface/transformers')

    env.allowRemoteModels = true
    env.useBrowserCache = true
    env.useCustomCache = false

    const instance = await withTimeout(
      pipeline('translation', model, {
        dtype: 'q8',

        progress_callback: info => {
          if (
            info.status === 'initiate' ||
            info.status === 'download'
          ) {
            onProgress?.(5)
          }

          if (typeof info.progress === 'number') {
            const progress = Math.round(info.progress)

            onProgress?.(
              Math.min(34, Math.max(5, Math.round(progress * .34)))
            )
          }

          if (info.status === 'ready') {
            onProgress?.(35)
          }
        }
      }),
      TRANSLATION_TIMEOUT,
      'No se pudo descargar el modelo de traducción a tiempo. Comprueba tu conexión.'
    )

    translator = instance
    translatorModel = model

    onProgress?.(35)

    return instance
  })()

  translatorLoading = promise

  try {
    return await promise
  } finally {
    if (translatorLoading === promise) {
      translatorLoading = null
    }
  }
}

function splitTranslationText(text, max = 600) {
  const value = String(text || '')
    .replace(/[ \t]+/g, ' ')
    .trim()

  if (!value) return []

  if (value.length <= max) {
    return [value]
  }

  const chunks = []
  const sentences = value.split(/(?<=[.!?])\s+/)

  let current = ''

  for (const sentence of sentences) {
    if (sentence.length > max) {
      if (current) {
        chunks.push(current)
        current = ''
      }

      const words = sentence.split(/\s+/)
      let part = ''

      for (const word of words) {
        if (!part) {
          part = word
        } else if ((part + ' ' + word).length <= max) {
          part += ' ' + word
        } else {
          chunks.push(part)
          part = word
        }
      }

      if (part) chunks.push(part)
      continue
    }

    if (!current) {
      current = sentence
    } else if ((current + ' ' + sentence).length <= max) {
      current += ' ' + sentence
    } else {
      chunks.push(current)
      current = sentence
    }
  }

  if (current) chunks.push(current)

  return chunks
}

async function translateChunk(instance, text) {
  const maxTokens = Math.min(
    256,
    Math.max(64, Math.ceil(text.length * .9))
  )

  const result = await withTimeout(
    instance(text, {
      max_new_tokens: maxTokens,
      num_beams: 1,
      do_sample: false
    }),
    INFERENCE_TIMEOUT,
    'La traducción tardó demasiado. Prueba con un texto más corto.'
  )

  const translated = Array.isArray(result)
    ? result[0]?.translation_text
    : result?.translation_text

  if (
    typeof translated !== 'string' ||
    !translated.trim()
  ) {
    throw new Error(
      'El traductor no devolvió un resultado válido.'
    )
  }

  return translated.trim()
}

function isDateOrTime(value) {
  const text = String(value || '').trim()

  return (
    /^\d{1,4}[\/.-]\d{1,2}[\/.-]\d{1,4}$/.test(text) ||
    /^\d{1,2}:\d{2}(:\d{2})?$/.test(text) ||
    /^\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}\s+\d{1,2}:\d{2}$/.test(text) ||
    /^\d{4}$/.test(text)
  )
}

export async function translateText(
  text,
  source,
  target,
  onProgress
) {
  const input = String(text || '').trim()

  if (!input) return ''
  if (source === target) return input

  const modelKey = source + '-' + target

  if (!TRANSLATION_MODELS[modelKey]) {
    throw new Error(
      'Solo se admite traducción entre español e inglés.'
    )
  }

  const operation = async () => {
    onProgress?.(0)

    const instance = await loadTranslator(
      source,
      target,
      onProgress
    )

    if (!instance) {
      throw new Error('No se pudo iniciar el traductor.')
    }

    const paragraphs = input.split(/\n+/)
    const jobs = []

    for (const paragraph of paragraphs) {
      const part = paragraph.trim()

      if (!part) {
        jobs.push({ type: 'empty', value: '' })
        continue
      }

      if (isDateOrTime(part)) {
        jobs.push({ type: 'keep', value: part })
        continue
      }

      const chunks = splitTranslationText(part)

      for (const chunk of chunks) {
        jobs.push({
          type: 'translate',
          value: chunk
        })
      }
    }

    const total = jobs.filter(
      x => x.type === 'translate'
    ).length

    if (!total) {
      onProgress?.(100)
      return input
    }

    const output = []
    let completed = 0
    let paragraphResult = []

    for (const job of jobs) {
      if (job.type === 'empty') {
        if (paragraphResult.length) {
          output.push(paragraphResult.join(' '))
          paragraphResult = []
        }

        output.push('')
        continue
      }

      if (job.type === 'keep') {
        if (paragraphResult.length) {
          output.push(paragraphResult.join(' '))
          paragraphResult = []
        }

        output.push(job.value)
        continue
      }

      const translated = await translateChunk(
        instance,
        job.value
      )

      paragraphResult.push(translated)
      completed++

      onProgress?.(
        Math.min(
          99,
          35 + Math.round((completed / total) * 64)
        )
      )
    }

    if (paragraphResult.length) {
      output.push(paragraphResult.join(' '))
    }

    const finalText = output.join('\n').trim()

    if (!finalText) {
      throw new Error(
        'No se pudo generar la traducción.'
      )
    }

    onProgress?.(100)

    return finalText
  }

  const current = translatorQueue.then(
    operation,
    operation
  )

  translatorQueue = current.catch(() => {})

  return current
}

export async function closeTranslator() {
  await translatorQueue
  await disposeTranslator()
}
