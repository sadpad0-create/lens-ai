
import { YOLO } from '@ultralytics/yolo'

const MODEL_URL =
  'https://huggingface.co/unileon-robotics/YOLO26-ONNX/resolve/main/yolo26n.onnx'

let modelPromise = null

async function getModel() {
  if (!modelPromise) {
    modelPromise = YOLO.load(MODEL_URL, {
      device: 'cpu'
    }).catch(error => {
      modelPromise = null
      throw error
    })
  }

  return modelPromise
}

export async function detectObjects(image) {
  if (!image) {
    throw new Error('No se recibió ninguna imagen.')
  }

  const model = await getModel()
  const results = await model.predict(image)

  const boxes = results?.boxes

  if (!boxes) return []

  const count = boxes.length ?? boxes.data?.length ?? 0
  const detections = []

  for (let i = 0; i < count; i++) {
    const box = boxes[i]

    if (!box) continue

    detections.push({
      name: box.name || box.class_name || 'Objeto',
      score: Number(box.conf ?? box.confidence ?? 0),
      x1: Number(box.x1 ?? 0),
      y1: Number(box.y1 ?? 0),
      x2: Number(box.x2 ?? 0),
      y2: Number(box.y2 ?? 0)
    })
  }

  return detections.filter(item =>
    Number.isFinite(item.score) &&
    item.score > 0 &&
    Number.isFinite(item.x1) &&
    Number.isFinite(item.y1) &&
    Number.isFinite(item.x2) &&
    Number.isFinite(item.y2)
  )
}

export function closeAnalyzer() {
  const model = modelPromise
  modelPromise = null

  if (!model) return

  model.then(instance => {
    if (typeof instance.close === 'function') {
      instance.close()
    } else if (typeof instance.dispose === 'function') {
      instance.dispose()
    }
  }).catch(() => {})
}
