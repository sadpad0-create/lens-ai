
import {
  AutoProcessor,
  AutoModelForVision2Seq,
  load_image,
  pipeline,
  env
} from '@huggingface/transformers'

import {YOLO} from '@ultralytics/yolo'
import {translateText} from './lib'

const YOLO_URL =
  'https://huggingface.co/unileon-robotics/YOLO26-ONNX/resolve/main/yolo26n.onnx'

const VLM_ID = 'HuggingFaceTB/SmolVLM-256M-Instruct'
const MOBILE_MODEL = 'onnx-community/mobilenet_v2_1.0_224'

let detector = null
let detectorPromise = null
let descriptionPromise = null
let classifier = null
let classifierPromise = null

const UNKNOWN = 'No reconocido(a)'

try {
  env.backends.onnx.wasm.numThreads = 1
} catch {}

// YOLO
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

// SmolVLM para Image Analyzer
async function getDescriptionModel(onProgress) {
  if (!descriptionPromise) {
    descriptionPromise = (async () => {
      const processor = await AutoProcessor.from_pretrained(
        VLM_ID,
        {progress_callback: onProgress}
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

// MobileNetV2 para Vision AI
async function getClassifier(onProgress) {
  if (classifier) return classifier

  if (!classifierPromise) {
    classifierPromise = pipeline(
      'image-classification',
      MOBILE_MODEL,
      {
        device: 'wasm',
        dtype: 'q8',
        progress_callback: onProgress
      }
    ).then(model => {
      classifier = model
      return model
    }).catch(error => {
      classifierPromise = null
      throw error
    })
  }

  return classifierPromise
}

// Reducir tamaño de imagen para Image Analyzer
async function resizeForVision(image, maxSide = 320) {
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

    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height

    const context = canvas.getContext('2d')

    if (!context) {
      throw new Error('No se pudo preparar la imagen.')
    }

    context.drawImage(bitmap, 0, 0, width, height)

    const resized = await new Promise(resolve => {
      canvas.toBlob(resolve, 'image/jpeg', 0.70)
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

// Generación de texto para Image Analyzer
async function generateImageText(
  image,
  instruction,
  onProgress,
  maxTokens = 128,
  resize = false
) {
  const {processor, model} =
    await getDescriptionModel(onProgress)

  let preparedImage = image
  let temporaryUrl = false

  try {
    if (resize) {
      preparedImage = await resizeForVision(image, 320)
      temporaryUrl = preparedImage !== image
    }

    const inputImage = await load_image(preparedImage)

    const messages = [{
      role: 'user',
      content: [
        {type: 'image'},
        {type: 'text', text: instruction}
      ]
    }]

    const prompt = processor.apply_chat_template(
      messages,
      {
        tokenize: false,
        add_generation_prompt: true
      }
    )

    const inputs = await processor(
      prompt,
      [inputImage]
    )

    onProgress?.({status: 'generating'})

    await new Promise(resolve => setTimeout(resolve, 50))

    const output = await model.generate({
      ...inputs,
      max_new_tokens: maxTokens,
      do_sample: false
    })

    const decoded = processor.batch_decode(
      output,
      {skip_special_tokens: true}
    )

    return decoded?.[0] || ''

  } finally {
    if (temporaryUrl) {
      URL.revokeObjectURL(preparedImage)
    }
  }
}

// Image Analyzer
export async function describeImage(image, onProgress) {
  const prompt = `
Describe the main objects in this image.
Explain their visible characteristics.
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

// Clasificación general de Vision AI
function detectCategory(label) {
  const value = label.toLowerCase().replace(/_/g, ' ')

  const plantWords = [
    'daisy',
    'yellow lady',
    'rose',
    'sunflower',
    'orchid',
    'tulip',
    'corn',
    'rapeseed',
    'acorn',
    'hip',
    'banana',
    'lemon',
    'orange',
    'strawberry',
    'pineapple',
    'fig',
    'jackfruit',
    'pomegranate',
    'broccoli',
    'cauliflower',
    'cucumber',
    'bell pepper',
    'mushroom'
  ]

  const insectWords = [
    'bee',
    'ant',
    'butterfly',
    'monarch',
    'ladybug',
    'grasshopper',
    'cricket',
    'cockroach',
    'dragonfly',
    'damselfly',
    'mantis',
    'mosquito',
    'fly',
    'wasp',
    'hornet',
    'beetle',
    'moth',
    'caterpillar'
  ]

  const animalWords = [
    'dog',
    'cat',
    'bird',
    'fish',
    'horse',
    'cow',
    'sheep',
    'goat',
    'pig',
    'rabbit',
    'hamster',
    'mouse',
    'rat',
    'elephant',
    'lion',
    'tiger',
    'bear',
    'monkey',
    'gorilla',
    'snake',
    'lizard',
    'turtle',
    'frog',
    'toad',
    'crocodile',
    'alligator',
    'whale',
    'dolphin',
    'shark',
    'penguin',
    'eagle',
    'owl',
    'parrot',
    'flamingo',
    'fox',
    'wolf',
    'deer',
    'zebra',
    'giraffe',
    'kangaroo',
    'panda',
    'leopard',
    'cheetah',
    'otter',
    'squirrel'
  ]

  if (plantWords.some(word => value.includes(word))) {
    return 'Planta'
  }

  if (insectWords.some(word => value.includes(word))) {
    return 'Insecto'
  }

  if (animalWords.some(word => value.includes(word))) {
    return 'Animal'
  }

  return 'Objeto'
}

export async function identifyImage(image, onProgress) {
  const model = await getClassifier(onProgress)

  onProgress?.({status: 'generating'})

  const predictions = await model(image, {
    topk: 5
  })

  if (!Array.isArray(predictions) || !predictions.length) {
    throw new Error(
      'No se pudo reconocer la imagen. Prueba con otra fotografía.'
    )
  }

  const best = predictions[0]

  if (
    !best ||
    typeof best.label !== 'string' ||
    !Number.isFinite(best.score)
  ) {
    throw new Error(
      'El modelo no devolvió una identificación válida.'
    )
  }

  if (best.score < 0.08) {
    throw new Error(
      'No se pudo reconocer claramente el elemento de la fotografía.'
    )
  }

  const category = detectCategory(best.label)
  const translatedName = await translateText(
    best.label.replace(/_/g, ' ')
  )

  const name =
    typeof translatedName === 'string' && translatedName.trim()
      ? translatedName.trim()
      : best.label.replace(/_/g, ' ')

  const alternatives = predictions
    .slice(1, 4)
    .map(item => item.label?.replace(/_/g, ' '))
    .filter(Boolean)
    .join(', ')

  onProgress?.({status: 'done'})

  return {
    category,
    name,
    scientificName: UNKNOWN,
    family: UNKNOWN,
    type: UNKNOWN,
    brand: UNKNOWN,
    model: UNKNOWN,
    originHabitat: UNKNOWN,
    material: UNKNOWN,
    function: UNKNOWN,
    diet: UNKNOWN,
    behavior: UNKNOWN,
    characteristics: `Confianza del modelo: ${Math.round(best.score * 100)}%.`,
    care: UNKNOWN,
    description: alternatives
      ? `Otras posibilidades: ${alternatives}.`
      : UNKNOWN
  }
}

export function closeAnalyzer() {
  if (detector) {
    detector = null
    detectorPromise = null
  }
}
