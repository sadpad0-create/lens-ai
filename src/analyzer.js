
import { YOLO } from '@ultralytics/yolo'

import {
  AutoProcessor,
  AutoModelForVision2Seq,
  load_image
} from '@huggingface/transformers'

import { translateText } from './lib'

const YOLO_URL =
  'https://huggingface.co/unileon-robotics/YOLO26-ONNX/resolve/main/yolo26n.onnx'

const VLM_ID = 'HuggingFaceTB/SmolVLM-256M-Instruct'

let detectorPromise = null
let descriptionPromise = null

/* YOLO26n — DETECCIÓN LOCAL EN CPU */

async function getDetector() {
  if (!detectorPromise) {
    detectorPromise = YOLO.load(YOLO_URL, {
      device: 'cpu'
    }).catch(error => {
      detectorPromise = null
      throw error
    })
  }

  return detectorPromise
}

export async function detectObjects(image) {
  if (!image) {
    throw new Error('No se recibió ninguna imagen.')
  }

  const model = await getDetector()
  const result = await model.predict(image)

  const boxes = result?.boxes || []

  return boxes
    .map(box => ({
      name: box.name || 'Objeto',
      score: Number(box.conf || 0),
      x1: Number(box.x1),
      y1: Number(box.y1),
      x2: Number(box.x2),
      y2: Number(box.y2)
    }))
    .filter(item =>
      item.name &&
      item.score > 0 &&
      [
        item.x1,
        item.y1,
        item.x2,
        item.y2
      ].every(Number.isFinite)
    )
}

/* SMOLVLM — CARGA DEL MODELO */

async function getDescriptionModel(onProgress) {
  if (!descriptionPromise) {
    descriptionPromise = (async () => {
      const processor = await AutoProcessor.from_pretrained(
        VLM_ID,
        { progress_callback: onProgress }
      )

      const model = await AutoModelForVision2Seq.from_pretrained(
        VLM_ID,
        {
          dtype: {
            embed_tokens: 'q8',
            vision_encoder: 'q4',
            decoder_model_merged: 'q4'
          },
          progress_callback: onProgress
        }
      )

      return { processor, model }
    })().catch(error => {
      descriptionPromise = null
      throw error
    })
  }

  return descriptionPromise
}

/* DESCRIPCIÓN LOCAL Y TRADUCCIÓN */

export async function describeImage(image, onProgress) {
  if (!image) {
    throw new Error('No se recibió ninguna imagen.')
  }

  let instance = null
  let english = ''

  try {
    instance = await getDescriptionModel(onProgress)

    const loadedImage = await load_image(image)

    const messages = [{
      role: 'user',
      content: [
        { type: 'image' },
        {
          type: 'text',
          text:
            'Describe this image in detail. ' +
            'Identify the main objects, their appearance, ' +
            'positions, actions, surroundings and relationships. ' +
            'Be accurate. Do not invent details. ' +
            'Write a detailed, natural description in English. ' +
            'Only describe what is clearly visible.'
        }
      ]
    }]

    const prompt = instance.processor.apply_chat_template(
      messages,
      { add_generation_prompt: true }
    )

    const inputs = await instance.processor(
      prompt,
      [loadedImage],
      { do_image_splitting: false }
    )

    const output = await instance.model.generate({
      ...inputs,
      max_new_tokens: 256
    })

    const decoded = instance.processor.batch_decode(
      output.slice(
        null,
        [inputs.input_ids.dims.at(-1), null]
      ),
      { skip_special_tokens: true }
    )

    english = String(decoded?.[0] || '').trim()

    if (!english) {
      throw new Error('No se pudo generar la descripción.')
    }

  } finally {
    if (instance?.model) {
      try {
        await instance.model.dispose?.()
      } catch (error) {
        console.warn('SmolVLM cleanup:', error)
      }
    }

    descriptionPromise = null
    instance = null
  }

  // El traductor se ejecuta después de liberar SmolVLM.
  const spanish = await translateText(
    english,
    'eng',
    'spa',
    onProgress
  )

  if (!spanish?.trim()) {
    throw new Error('No se pudo traducir la descripción.')
  }

  return spanish
}

/* LIBERAR DETECTOR */

export async function closeAnalyzer() {
  const pending = detectorPromise
  detectorPromise = null

  if (!pending) return

  try {
    const model = await pending

    if (typeof model.close === 'function') {
      await model.close()
    } else if (typeof model.dispose === 'function') {
      await model.dispose()
    }
  } catch (error) {
    console.warn('YOLO cleanup:', error)
  }
}
