
import {
  AutoProcessor,
  AutoModelForVision2Seq,
  load_image,
  env
} from '@huggingface/transformers'

import {YOLO} from '@ultralytics/yolo'
import {translateText} from './lib'

const YOLO_URL =
  'https://huggingface.co/unileon-robotics/YOLO26-ONNX/resolve/main/yolo26n.onnx'

const VLM_ID = 'HuggingFaceTB/SmolVLM-256M-Instruct'

let detector = null
let detectorPromise = null
let descriptionPromise = null

// Reducir el uso de CPU de WASM.
try {
  env.backends.onnx.wasm.numThreads = 1
} catch {}

// ==============================
// YOLO
// ==============================

async function getDetector() {
  if (detector) return detector

  if (!detectorPromise) {
    detectorPromise = (async () => {
      const model = await YOLO.from_pretrained(
        'unileon-robotics/YOLO26-ONNX',
        {
          modelPath: YOLO_URL,
          task: 'detect'
        }
      )

      detector = model
      return model
    })().catch(error => {
      detectorPromise = null
      throw error
    })
  }

  return detectorPromise
}

export async function detectObjects(image) {
  const model = await getDetector()
  return model.predict(image)
}

// ==============================
// MODELO SmolVLM
// ==============================

async function getDescriptionModel(onProgress) {
  if (!descriptionPromise) {
    descriptionPromise = (async () => {
      const processor = await AutoProcessor.from_pretrained(
        VLM_ID,
        {
          progress_callback: onProgress
        }
      )

      const model = await AutoModelForVision2Seq.from_pretrained(
        VLM_ID,
        {
          device: 'wasm',
          dtype: {
            embed_tokens: 'q8',
            vision_encoder: 'q4',
            decoder_model_merged: 'q4'
          },
          progress_callback: onProgress
        }
      )

      return {processor, model}
    })().catch(error => {
      descriptionPromise = null
      throw error
    })
  }

  return descriptionPromise
}

// ==============================
// REDIMENSIONAR IMAGEN
// ==============================

async function resizeForVision(image, maxSide = 512) {
  let bitmap = null

  try {
    const response = await fetch(image)

    if (!response.ok) {
      throw new Error('No se pudo leer la fotografía.')
    }

    const blob = await response.blob()
    bitmap = await createImageBitmap(blob)

    const scale = Math.min(
      1,
      maxSide / Math.max(bitmap.width, bitmap.height)
    )

    const width = Math.max(
      1,
      Math.round(bitmap.width * scale)
    )

    const height = Math.max(
      1,
      Math.round(bitmap.height * scale)
    )

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height

    const context = canvas.getContext('2d')

    if (!context) {
      throw new Error('No se pudo preparar la imagen.')
    }

    context.drawImage(
      bitmap,
      0,
      0,
      width,
      height
    )

    const resized = await new Promise(resolve => {
      canvas.toBlob(
        resolve,
        'image/jpeg',
        0.78
      )
    })

    canvas.width = 1
    canvas.height = 1

    if (!resized) {
      throw new Error('No se pudo comprimir la imagen.')
    }

    return URL.createObjectURL(resized)

  } finally {
    bitmap?.close()
  }
}

// ==============================
// GENERACIÓN DE TEXTO E IMAGEN
// ==============================

async function generateImageText(
  image,
  instruction,
  onProgress,
  maxTokens = 256,
  resize = false
) {
  const {processor, model} =
    await getDescriptionModel(onProgress)

  let preparedImage = image
  let temporaryUrl = false

  try {
    if (resize) {
      preparedImage = await resizeForVision(image, 512)
      temporaryUrl = preparedImage !== image
    }

    const inputImage = await load_image(preparedImage)

    const messages = [{
      role: 'user',
      content: [
        {
          type: 'image',
          image: inputImage
        },
        {
          type: 'text',
          text: instruction
        }
      ]
    }]

    // Preparar el texto del chat.
    const prompt = processor.apply_chat_template(
      messages,
      {
        tokenize: false,
        add_generation_prompt: true
      }
    )

    // IMPORTANTE:
    // Las imágenes se pasan como un array.
    const inputs = await processor(
      prompt,
      [inputImage]
    )

    const output = await model.generate({
      ...inputs,
      max_new_tokens: maxTokens,
      do_sample: false
    })

    const decoded = processor.batch_decode(
      output,
      {
        skip_special_tokens: true
      }
    )

    return decoded?.[0] || ''

  } finally {
    if (temporaryUrl) {
      URL.revokeObjectURL(preparedImage)
    }
  }
}

// ==============================
// DESCRIPCIÓN GENERAL
// ==============================

export async function describeImage(image, onProgress) {
  const prompt = `
Describe the main objects in this image.
Explain their visible characteristics clearly.
Do not invent details.
`

  const text = await generateImageText(
    image,
    prompt,
    onProgress,
    180,
    false
  )

  return translateText(text)
}

// ==============================
// IDENTIFICACIÓN VISION AI
// ==============================

const UNKNOWN = 'No reconocido(a)'

function extractJSON(text) {
  if (!text) return null

  const cleaned = text
    .replace(/```json/gi, '')
    .replace(/```/g, '')
    .trim()

  const start = cleaned.indexOf('{')
  const end = cleaned.lastIndexOf('}')

  if (start < 0 || end <= start) {
    return null
  }

  try {
    return JSON.parse(
      cleaned.slice(start, end + 1)
    )
  } catch {
    return null
  }
}

function safeField(value) {
  if (typeof value !== 'string') {
    return UNKNOWN
  }

  const result = value.trim()

  if (!result) return UNKNOWN

  const lower = result.toLowerCase()

  if (
    lower === 'unknown' ||
    lower === 'not recognized' ||
    lower === 'not identified' ||
    lower === 'n/a' ||
    lower === 'null' ||
    lower === 'desconocido' ||
    lower === 'no reconocido' ||
    lower === 'no reconocido(a)'
  ) {
    return UNKNOWN
  }

  return result
}

export async function identifyImage(image, onProgress) {
  const instruction = `
Identifica UNA sola cosa principal de la fotografía.

Clasifica como: Planta, Animal, Insecto u Objeto.

Completa los campos que correspondan:

Planta:
nombre común, nombre científico, familia botánica,
origen o hábitat, características y cuidados.

Animal o insecto:
nombre común, nombre científico, familia,
hábitat, alimentación, comportamiento y características.

Objeto:
nombre, tipo, marca, modelo, material,
función y características.

No inventes datos.
Si no reconoces un dato, escribe exactamente "No reconocido(a)".

Escribe en español natural y con frases breves.
Devuelve solamente JSON válido.
Todos los valores deben ser cadenas.

{
  "category": "",
  "name": "",
  "scientificName": "",
  "family": "",
  "type": "",
  "brand": "",
  "model": "",
  "originHabitat": "",
  "material": "",
  "function": "",
  "diet": "",
  "behavior": "",
  "characteristics": "",
  "care": "",
  "description": ""
}
`

  const raw = await generateImageText(
    image,
    instruction,
    onProgress,
    256,
    true
  )

  const parsed = extractJSON(raw)

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(
      'El modelo no pudo generar una identificación válida. Intenta con otra fotografía más clara.'
    )
  }

  return {
    category: safeField(parsed.category),
    name: safeField(parsed.name),
    scientificName: safeField(parsed.scientificName),
    family: safeField(parsed.family),
    type: safeField(parsed.type),
    brand: safeField(parsed.brand),
    model: safeField(parsed.model),
    originHabitat: safeField(parsed.originHabitat),
    material: safeField(parsed.material),
    function: safeField(parsed.function),
    diet: safeField(parsed.diet),
    behavior: safeField(parsed.behavior),
    characteristics: safeField(parsed.characteristics),
    care: safeField(parsed.care),
    description: safeField(parsed.description)
  }
}

// ==============================
// CERRAR ANALIZADOR
// ==============================

export function closeAnalyzer() {
  if (detector) {
    detector = null
    detectorPromise = null
  }
}
