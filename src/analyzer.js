
import {
  AutoProcessor,
  AutoTokenizer,
  AutoModelForVision2Seq,
  CLIPTextModelWithProjection,
  CLIPVisionModelWithProjection,
  RawImage,
  load_image,
  dot,
  softmax,
  env
} from '@huggingface/transformers'

import {YOLO} from '@ultralytics/yolo'

const VLM_ID = 'HuggingFaceTB/SmolVLM-256M-Instruct'
const MOBILE_MODEL = 'Xenova/mobileclip_s0'

const YOLO_URL =
  'https://huggingface.co/unileon-robotics/YOLO26-ONNX/resolve/main/yolo26n.onnx'

const YOLO_CACHE = 'lens-analyzer'

let descriptionPromise = null
let classifier = null
let classifierPromise = null
let candidateEmbeddingsPromise = null

let yoloModel = null
let yoloPromise = null

const UNKNOWN = 'No reconocido(a)'

try {
  env.backends.onnx.wasm.numThreads = 1
} catch {}

// =====================================
// YOLO: CARGA CON CACHÉ PERSISTENTE
// =====================================

async function getYoloModel(onProgress) {
  if (yoloModel) return yoloModel

  if (!yoloPromise) {
    yoloPromise = (async () => {
      let objectUrl = null

      try {
        const cache = await caches.open(YOLO_CACHE)

        let response = await cache.match(YOLO_URL)

        if (!response) {
          onProgress?.({status:'download'})

          response = await fetch(YOLO_URL)

          if (!response.ok) {
            throw new Error('HTTP '+response.status)
          }

          await cache.put(YOLO_URL,response.clone())
        }

        onProgress?.({status:'loading'})

        const blob = await response.blob()
        objectUrl = URL.createObjectURL(blob)

        const model = await YOLO.load(objectUrl,{
          device:'cpu'
        })

        yoloModel = model
        return model

      } catch (error) {
        throw new Error(
          `No se pudo cargar YOLO: ${error.message}`
        )
      } finally {
        if (objectUrl) {
          URL.revokeObjectURL(objectUrl)
        }
      }
    })().catch(error => {
      yoloPromise = null
      throw error
    })
  }

  return yoloPromise
}

// =====================================
// SMOLVLM: DETECTAR WEBGPU
// =====================================

async function supportsWebGPU() {
  try {
    if (
      typeof navigator === 'undefined' ||
      !navigator.gpu
    ) {
      return false
    }

    const adapter = await navigator.gpu.requestAdapter()

    return Boolean(adapter)

  } catch {
    return false
  }
}

// =====================================
// SMOLVLM: CARGA DEL MODELO
// =====================================

async function getDescriptionModel(onProgress) {
  if (!descriptionPromise) {
    descriptionPromise = (async () => {
      onProgress?.({status:'loading'})

      const processor = await AutoProcessor.from_pretrained(
        VLM_ID,
        {progress_callback:onProgress}
      )

      const dtype = {
        embed_tokens:'q8',
        vision_encoder:'q4',
        decoder_model_merged:'q4'
      }

      let model = null

      const webgpu = await supportsWebGPU()

      // PRIMERO INTENTAR WEBGPU

      if (webgpu) {
        try {
          onProgress?.({
            status:'loading',
            message:'Preparando aceleración gráfica'
          })

          model = await AutoModelForVision2Seq.from_pretrained(
            VLM_ID,
            {
              device:'webgpu',
              dtype,
              progress_callback:onProgress
            }
          )

        } catch (error) {
          console.warn(
            'SmolVLM WebGPU no disponible. Intentando WASM:',
            error
          )

          model = null
        }
      }

      // ALTERNATIVA WASM

      if (!model) {
        onProgress?.({
          status:'loading',
          message:'Preparando procesamiento alternativo'
        })

        model = await AutoModelForVision2Seq.from_pretrained(
          VLM_ID,
          {
            device:'wasm',
            dtype,
            progress_callback:onProgress
          }
        )
      }

      return {processor,model}

    })().catch(error => {
      descriptionPromise = null
      throw new Error(
        `Error cargando SmolVLM: ${error.message}`
      )
    })
  }

  return descriptionPromise
}

// =====================================
// MOBILECLIP: CLASIFICACIÓN
// =====================================

async function getClassifier(onProgress) {
  if (classifier) return classifier

  if (!classifierPromise) {
    classifierPromise = (async () => {
      const tokenizer = await AutoTokenizer.from_pretrained(
        MOBILE_MODEL,
        {progress_callback:onProgress}
      )

      const textModel =
        await CLIPTextModelWithProjection.from_pretrained(
          MOBILE_MODEL,
          {
            progress_callback:onProgress
          }
        )

      const processor = await AutoProcessor.from_pretrained(
        MOBILE_MODEL,
        {progress_callback:onProgress}
      )

      const visionModel =
        await CLIPVisionModelWithProjection.from_pretrained(
          MOBILE_MODEL,
          {
            progress_callback:onProgress
          }
        )

      const models = {
        tokenizer,
        textModel,
        processor,
        visionModel
      }

      classifier = models
      return models

    })().catch(error => {
      classifierPromise = null
      throw error
    })
  }

  return classifierPromise
}

// =====================================
// REDIMENSIONAR IMAGEN
// =====================================

async function resizeForVision(image,maxSide=384) {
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
      maxSide / Math.max(bitmap.width,bitmap.height)
    )

    const width = Math.max(
      1,
      Math.round(bitmap.width*scale)
    )

    const height = Math.max(
      1,
      Math.round(bitmap.height*scale)
    )

    const canvas = document.createElement('canvas')

    canvas.width = width
    canvas.height = height

    const context = canvas.getContext('2d')

    if (!context) {
      throw new Error('No se pudo preparar la imagen.')
    }

    context.drawImage(bitmap,0,0,width,height)

    const resized = await new Promise(resolve => {
      canvas.toBlob(resolve,'image/jpeg',0.75)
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

// =====================================
// GENERACIÓN DE TEXTO
// =====================================

async function generateImageText(
  image,
  instruction,
  onProgress,
  maxTokens=24,
  resize=true
) {
  const {processor,model} =
    await getDescriptionModel(onProgress)

  let preparedImage = image
  let temporaryUrl = false

  try {
    if (resize) {
      preparedImage = await resizeForVision(image,384)
      temporaryUrl = preparedImage !== image
    }

    onProgress?.({status:'processing'})

    const inputImage = await load_image(preparedImage)

    const messages = [{
      role:'user',
      content:[
        {type:'image'},
        {type:'text',text:instruction}
      ]
    }]

    const prompt = processor.apply_chat_template(
      messages,
      {
        tokenize:false,
        add_generation_prompt:true
      }
    )

    const inputs = await processor(
      prompt,
      [inputImage]
    )

    onProgress?.({status:'generating'})

    const output = await model.generate({
      ...inputs,
      max_new_tokens:maxTokens,
      do_sample:false
    })

    // EXTRAER SOLAMENTE LOS TOKENS NUEVOS

    const outputIds = output.tolist()

    const inputLength =
      inputs.input_ids?.dims?.[1] || 0

    const sequences = Array.isArray(outputIds[0])
      ? outputIds
      : [outputIds]

    const generatedIds = sequences.map(sequence =>
      inputLength > 0
        ? sequence.slice(inputLength)
        : sequence
    )

    const decoded = processor.batch_decode(
      generatedIds,
      {skip_special_tokens:true}
    )

    const result = (decoded?.[0] || '')
      .replace(/^assistant\s*:/i,'')
      .trim()

    if (!result) {
      throw new Error(
        'SmolVLM no generó una descripción.'
      )
    }

    onProgress?.({status:'done'})

    return result

  } finally {
    if (temporaryUrl) {
      URL.revokeObjectURL(preparedImage)
    }
  }
}

// =====================================
// IMAGE ANALYZER: DESCRIPCIÓN GENERAL
// =====================================

export async function describeImage(image,onProgress) {
  if (!image) {
    throw new Error('No se recibió una fotografía.')
  }

  const prompt =
    'Describe brevemente esta imagen en español. ' +
    'Menciona los objetos principales, animales o personas ' +
    'y el entorno visible. Usa una sola oración sencilla.'

  return generateImageText(
    image,
    prompt,
    onProgress,
    24,
    true
  )
}

// =====================================
// OPCIONES DE IDENTIFICACIÓN
// =====================================

const CANDIDATES = [
  {label:'a potato plant',name:'Papa',category:'Planta'},
  {label:'a quinoa plant',name:'Quinua',category:'Planta'},
  {label:'a corn plant',name:'Maíz',category:'Planta'},
  {label:'a cacao tree',name:'Cacao',category:'Planta'},
  {label:'a coffee plant',name:'Café',category:'Planta'},
  {label:'a banana plant',name:'Plátano',category:'Planta'},
  {label:'an avocado tree',name:'Palta',category:'Planta'},
  {label:'a tomato plant',name:'Tomate',category:'Planta'},
  {label:'an orchid',name:'Orquídea',category:'Planta'},
  {label:'a cactus',name:'Cactus',category:'Planta'},
  {label:'a fern',name:'Helecho',category:'Planta'},
  {label:'a sunflower',name:'Girasol',category:'Planta'},
  {label:'a rose',name:'Rosa',category:'Planta'},
  {label:'an eucalyptus tree',name:'Eucalipto',category:'Planta'},
  {label:'a pine tree',name:'Pino',category:'Planta'},

  {label:'a domestic cat',name:'Gato',category:'Animal'},
  {label:'a domestic dog',name:'Perro',category:'Animal'},
  {label:'a cow',name:'Vaca',category:'Animal'},
  {label:'a horse',name:'Caballo',category:'Animal'},
  {label:'a sheep',name:'Oveja',category:'Animal'},
  {label:'a goat',name:'Cabra',category:'Animal'},
  {label:'a rabbit',name:'Conejo',category:'Animal'},
  {label:'a chicken',name:'Gallina',category:'Animal'},
  {label:'a fish',name:'Pez',category:'Animal'},
  {label:'a frog',name:'Rana',category:'Animal'},
  {label:'a snake',name:'Serpiente',category:'Animal'},
  {label:'a turtle',name:'Tortuga',category:'Animal'},
  {label:'a llama',name:'Llama',category:'Animal'},
  {label:'an alpaca',name:'Alpaca',category:'Animal'},
  {label:'a vicuna',name:'Vicuña',category:'Animal'},
  {label:'an Andean condor',name:'Cóndor andino',category:'Animal'},
  {label:'a spectacled bear',name:'Oso de anteojos',category:'Animal'},
  {label:'a jaguar',name:'Jaguar',category:'Animal'},
  {label:'a capybara',name:'Ronsoco',category:'Animal'},
  {label:'a toucan',name:'Tucán',category:'Animal'},
  {label:'a pink river dolphin',name:'Delfín rosado',category:'Animal'},

  {label:'a butterfly',name:'Mariposa',category:'Insecto'},
  {label:'a bee',name:'Abeja',category:'Insecto'},
  {label:'an ant',name:'Hormiga',category:'Insecto'},
  {label:'a dragonfly',name:'Libélula',category:'Insecto'},
  {label:'a ladybug',name:'Mariquita',category:'Insecto'},
  {label:'a grasshopper',name:'Saltamontes',category:'Insecto'},
  {label:'a mosquito',name:'Mosquito',category:'Insecto'},
  {label:'a beetle',name:'Escarabajo',category:'Insecto'},
  {label:'a moth',name:'Polilla',category:'Insecto'},
  {label:'a praying mantis',name:'Mantis',category:'Insecto'},
  {label:'a wasp',name:'Avispa',category:'Insecto'},
  {label:'a cricket',name:'Grillo',category:'Insecto'},

  {label:'a smartphone',name:'Teléfono',category:'Objeto'},
  {label:'a computer',name:'Computadora',category:'Objeto'},
  {label:'a book',name:'Libro',category:'Objeto'},
  {label:'a chair',name:'Silla',category:'Objeto'},
  {label:'a bottle',name:'Botella',category:'Objeto'},
  {label:'a cup',name:'Taza',category:'Objeto'},
  {label:'a car',name:'Automóvil',category:'Objeto'},
  {label:'a bicycle',name:'Bicicleta',category:'Objeto'},
  {label:'a backpack',name:'Mochila',category:'Objeto'},
  {label:'a shoe',name:'Zapato',category:'Objeto'},
  {label:'a table',name:'Mesa',category:'Objeto'},
  {label:'a camera',name:'Cámara',category:'Objeto'},
  {label:'a television',name:'Televisor',category:'Objeto'},
  {label:'a clock',name:'Reloj',category:'Objeto'},
  {label:'a key',name:'Llave',category:'Objeto'}
]

const CANDIDATE_MAP = new Map(
  CANDIDATES.map(item => [item.label,item])
)

// =====================================
// PREPARAR LOS TEXTOS UNA SOLA VEZ
// =====================================

async function getCandidateEmbeddings(models) {
  if (!candidateEmbeddingsPromise) {
    candidateEmbeddingsPromise = (async () => {
      const texts = CANDIDATES.map(item => item.label)

      const inputs = models.tokenizer(
        texts,
        {
          padding:'max_length',
          truncation:true
        }
      )

      const output = await models.textModel(inputs)

      return output.text_embeds
        .normalize()
        .tolist()

    })().catch(error => {
      candidateEmbeddingsPromise = null
      throw error
    })
  }

  return candidateEmbeddingsPromise
}

// =====================================
// CLASIFICADOR COMPARTIDO CON VISION AI
// =====================================

export async function identifyImage(image,onProgress) {
  const models = await getClassifier(onProgress)

  onProgress?.({status:'generating'})

  const candidateEmbeddings =
    await getCandidateEmbeddings(models)

  const inputImage = await RawImage.read(image)
  const imageInputs = await models.processor(inputImage)

  const output = await models.visionModel(imageInputs)

  const imageEmbeddings = output.image_embeds
    .normalize()
    .tolist()

  if (!imageEmbeddings?.length) {
    throw new Error('No se pudo procesar la fotografía.')
  }

  const imageVector = imageEmbeddings[0]

  const probabilities = softmax(
    candidateEmbeddings.map(vector =>
      100 * dot(imageVector,vector)
    )
  )

  const predictions = probabilities
    .map((score,index)=>({
      label:CANDIDATES[index].label,
      score
    }))
    .sort((a,b)=>b.score-a.score)

  if (!predictions.length) {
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

  const identified = CANDIDATE_MAP.get(best.label)

  if (!identified) {
    throw new Error(
      'No se pudo interpretar la identificación.'
    )
  }

  const alternatives = predictions
    .slice(1,4)
    .map(item=>CANDIDATE_MAP.get(item.label)?.name)
    .filter(Boolean)
    .join(', ')

  onProgress?.({status:'done'})

  return {
    category:identified.category,
    name:identified.name,
    scientificName:UNKNOWN,
    family:UNKNOWN,
    type:UNKNOWN,
    brand:UNKNOWN,
    model:UNKNOWN,
    originHabitat:UNKNOWN,
    material:UNKNOWN,
    function:UNKNOWN,
    diet:UNKNOWN,
    behavior:UNKNOWN,
    characteristics:
      `Puntuación relativa: ${Math.round(best.score*100)}%.`,
    care:UNKNOWN,
    description:alternatives
      ?`Otras posibilidades: ${alternatives}.`
      :UNKNOWN
  }
}

// =====================================
// CLASIFICADOR PARA IMAGE ANALYZER
// =====================================

export async function classifyImage(image,onProgress) {
  return identifyImage(image,onProgress)
}

// =====================================
// YOLO: DETECCIÓN DE OBJETOS
// =====================================

export async function detectObjects(image,onProgress) {
  if (!image) {
    throw new Error('No se recibió una imagen.')
  }

  const model = await getYoloModel(onProgress)

  onProgress?.({status:'generating'})

  const results = await model.predict(image,{
    conf:0.10,
    iou:0.50
  })

  const result = Array.isArray(results)
    ? results[0]
    : results

  const rawBoxes = result?.boxes || []

  const boxes = Array.from(rawBoxes)
    .map(box => ({
      x1:Number(box.x1),
      y1:Number(box.y1),
      x2:Number(box.x2),
      y2:Number(box.y2),
      name:box.name || 'Objeto',
      score:Number(box.conf ?? box.score ?? 0)
    }))
    .filter(box =>
      Number.isFinite(box.x1) &&
      Number.isFinite(box.y1) &&
      Number.isFinite(box.x2) &&
      Number.isFinite(box.y2) &&
      Number.isFinite(box.score) &&
      box.x2 > box.x1 &&
      box.y2 > box.y1 &&
      box.score >= 0.10
    )
    .sort((a,b)=>b.score-a.score)

  onProgress?.({status:'done'})

  return boxes
}

// =====================================
// PRECARGA DE MODELOS PARA AI LAB
// =====================================

export async function preloadAnalyzerModel(id,onProgress) {
  const report=info=>{
    onProgress?.(info)
  }

  if(id==='analyzer:yolo26n'){
    report({status:'loading'})
    await getYoloModel(report)
    report({status:'ready',progress:100})
    return true
  }

  if(id==='analyzer:smolvlm'){
    report({status:'loading'})
    await getDescriptionModel(report)
    report({status:'ready',progress:100})
    return true
  }

  if(id==='analyzer:mobileclip'){
    report({status:'loading'})
    const models=await getClassifier(report)
    await getCandidateEmbeddings(models)
    report({status:'ready',progress:100})
    return true
  }

  throw new Error('Modelo de Analyzer desconocido: '+id)
}

// =====================================
// COMPATIBILIDAD
// =====================================

export function closeAnalyzer() {
  // Conserva los modelos en memoria para reutilizarlos.
}
