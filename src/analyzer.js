
import {
  AutoTokenizer,
  AutoProcessor,
  CLIPTextModelWithProjection,
  CLIPVisionModelWithProjection,
  RawImage,
  dot,
  softmax,
  env
} from '@huggingface/transformers'

import {YOLO} from '@ultralytics/yolo'

const MOBILE_MODEL = 'Xenova/mobileclip_s0'

const YOLO_URL =
  'https://huggingface.co/unileon-robotics/YOLO26-ONNX/resolve/main/yolo26n.onnx'

const YOLO_CACHE = 'lens-analyzer'

let classifier = null
let classifierPromise = null
let candidateEmbeddingsPromise = null

let yoloModel = null
let yoloPromise = null

let analyzerQueue = Promise.resolve()

const UNKNOWN = 'No reconocido(a)'

try {
  env.backends.onnx.wasm.numThreads = 1
} catch {}

// =====================================
// EVITAR EJECUCIONES SIMULTÁNEAS
// =====================================

function runExclusive(task) {
  const execution = analyzerQueue.then(task,task)
  analyzerQueue = execution.catch(() => {})
  return execution
}

// =====================================
// LIBERAR RECURSOS
// =====================================

async function disposeResource(resource) {
  if (!resource) return

  try {
    if (typeof resource.dispose === 'function') {
      await resource.dispose()
    } else if (typeof resource.release === 'function') {
      await resource.release()
    }
  } catch (error) {
    console.warn('No se pudo liberar un recurso:',error)
  }
}

async function releaseYoloModel() {
  const model = yoloModel
  yoloModel = null
  yoloPromise = null
  await disposeResource(model)
}

// =====================================
// DESCARGA YOLO CON PROGRESO REAL
// =====================================

async function downloadYoloModel(onProgress) {
  const response = await fetch(YOLO_URL)

  if (!response.ok) {
    throw new Error(
      `No se pudo descargar YOLO. HTTP ${response.status}`
    )
  }

  const total = Number(response.headers.get('content-length')) || 0

  if (!response.body) {
    const blob = await response.blob()

    if (blob.size < 1000000) {
      throw new Error('El archivo YOLO descargado parece incompleto.')
    }

    onProgress?.({
      status:'download',
      progress:100
    })

    return blob
  }

  const reader = response.body.getReader()
  const chunks = []
  let received = 0

  try {
    while (true) {
      const {done,value} = await reader.read()

      if (done) break

      chunks.push(value)
      received += value.length

      if (total > 0) {
        onProgress?.({
          status:'download',
          progress:Math.min(
            99,
            Math.round(received/total*100)
          )
        })
      } else {
        onProgress?.({
          status:'download'
        })
      }
    }
  } finally {
    reader.releaseLock()
  }

  const blob = new Blob(chunks,{
    type:'application/octet-stream'
  })

  if (blob.size < 1000000) {
    throw new Error(
      'El archivo YOLO descargado está incompleto o no es válido.'
    )
  }

  onProgress?.({
    status:'download',
    progress:100
  })

  return blob
}

// =====================================
// CARGAR YOLO DESDE BLOB
// =====================================

async function loadYoloBlob(blob) {
  if (!(blob instanceof Blob) || blob.size < 1000000) {
    throw new Error('El archivo del modelo YOLO no es válido.')
  }

  return YOLO.load(blob,{
    device:'cpu'
  })
}

// =====================================
// YOLO: CARGA CON CACHÉ PERSISTENTE
// =====================================

async function getYoloModel(onProgress) {
  if (yoloModel) return yoloModel

  if (!yoloPromise) {
    yoloPromise = (async () => {
      const cache = await caches.open(YOLO_CACHE)

      let cachedResponse = await cache.match(YOLO_URL)
      let model = null

      if (cachedResponse) {
        try {
          const cachedBlob = await cachedResponse.blob()

          model = await loadYoloBlob(cachedBlob)

          yoloModel = model

          onProgress?.({
            status:'loading'
          })

          return model

        } catch (error) {
          console.warn(
            'La copia guardada de YOLO no pudo cargarse. Se descargará nuevamente.',
            error
          )

          await cache.delete(YOLO_URL)
          cachedResponse = null
        }
      }

      try {
        onProgress?.({
          status:'download',
          progress:0
        })

        const blob = await downloadYoloModel(onProgress)

        onProgress?.({
          status:'loading'
        })

        model = await loadYoloBlob(blob)

        try {
          await cache.put(
            YOLO_URL,
            new Response(blob,{
              headers:{
                'Content-Type':'application/octet-stream'
              }
            })
          )
        } catch (error) {
          console.warn(
            'No se pudo guardar YOLO en la caché:',
            error
          )
        }

        yoloModel = model

        return model

      } catch (error) {
        await disposeResource(model)

        throw new Error(
          `No se pudo cargar YOLO: ${error?.message||error}`
        )
      }
    })().catch(error => {
      yoloPromise = null
      throw error
    })
  }

  return yoloPromise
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
          {progress_callback:onProgress}
        )

      const processor = await AutoProcessor.from_pretrained(
        MOBILE_MODEL,
        {progress_callback:onProgress}
      )

      const visionModel =
        await CLIPVisionModelWithProjection.from_pretrained(
          MOBILE_MODEL,
          {progress_callback:onProgress}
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

      const inputs = models.tokenizer(texts,{
        padding:'max_length',
        truncation:true
      })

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
// CLASIFICADOR COMPARTIDO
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

export async function classifyImage(image,onProgress) {
  return identifyImage(image,onProgress)
}

// =====================================
// YOLO: DETECCIÓN DE OBJETOS
// =====================================

async function detectObjectsInternal(image,onProgress) {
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

  return Array.from(rawBoxes)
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
}

export async function detectObjects(image,onProgress) {
  return runExclusive(async () => {
    if (!image) {
      throw new Error('No se recibió una imagen.')
    }

    try {
      const boxes = await detectObjectsInternal(image,onProgress)
      onProgress?.({status:'done'})
      return boxes
    } finally {
      await releaseYoloModel()
    }
  })
}

// =====================================
// DESCRIPCIÓN GENERAL PARA IMAGE ANALYZER
// =====================================

const SPANISH_LABELS = {
  person:'persona',
  bicycle:'bicicleta',
  car:'automóvil',
  motorcycle:'motocicleta',
  airplane:'avión',
  bus:'autobús',
  train:'tren',
  truck:'camión',
  boat:'barco',
  traffic_light:'semáforo',
  fire_hydrant:'hidrante',
  stop_sign:'señal de alto',
  parking_meter:'parquímetro',
  bench:'banco',
  bird:'ave',
  cat:'gato',
  dog:'perro',
  horse:'caballo',
  sheep:'oveja',
  cow:'vaca',
  elephant:'elefante',
  bear:'oso',
  zebra:'cebra',
  giraffe:'jirafa',
  backpack:'mochila',
  umbrella:'paraguas',
  handbag:'bolso',
  tie:'corbata',
  suitcase:'maleta',
  frisbee:'disco volador',
  skis:'esquís',
  snowboard:'tabla de snowboard',
  sports_ball:'pelota',
  kite:'cometa',
  baseball_bat:'bate',
  baseball_glove:'guante de béisbol',
  skateboard:'patineta',
  surfboard:'tabla de surf',
  tennis_racket:'raqueta',
  bottle:'botella',
  wine_glass:'copa',
  cup:'taza',
  fork:'tenedor',
  knife:'cuchillo',
  spoon:'cuchara',
  bowl:'tazón',
  banana:'plátano',
  apple:'manzana',
  sandwich:'sándwich',
  orange:'naranja',
  broccoli:'brócoli',
  carrot:'zanahoria',
  hot_dog:'perro caliente',
  pizza:'pizza',
  donut:'dona',
  cake:'pastel',
  chair:'silla',
  couch:'sofá',
  potted_plant:'planta en maceta',
  bed:'cama',
  dining_table:'mesa',
  toilet:'inodoro',
  tv:'televisor',
  laptop:'computadora portátil',
  mouse:'ratón',
  remote:'control remoto',
  keyboard:'teclado',
  cell_phone:'teléfono',
  microwave:'microondas',
  oven:'horno',
  toaster:'tostadora',
  sink:'lavadero',
  refrigerator:'refrigerador',
  book:'libro',
  clock:'reloj',
  vase:'florero',
  scissors:'tijeras',
  teddy_bear:'oso de peluche',
  hair_drier:'secador',
  toothbrush:'cepillo de dientes'
}

function translateDetectedName(name) {
  const key = String(name || 'Objeto')
    .toLowerCase()
    .trim()
    .replaceAll(' ','_')

  return SPANISH_LABELS[key] || String(name || 'objeto')
}

function buildGeneralDescription(detections = []) {
  if (!detections.length) {
    return 'No se detectaron objetos reconocibles; intenta una fotografía más clara y cercana.'
  }

  const counts = new Map()

  for (const detection of detections) {
    const name = translateDetectedName(detection.name)
    counts.set(name,(counts.get(name) || 0) + 1)
  }

  const items = Array.from(counts.entries())
    .slice(0,4)
    .map(([name,count]) =>
      count > 1 ? `${count} ${name}s` : name
    )

  let objectsText = ''

  if (items.length === 1) {
    objectsText = items[0]
  } else if (items.length === 2) {
    objectsText = `${items[0]} y ${items[1]}`
  } else {
    objectsText =
      `${items.slice(0,-1).join(', ')} y ${items.at(-1)}`
  }

  return `En la imagen se observan ${objectsText}, formando parte de la escena capturada.`
}

export async function describeImage(
  image,
  onProgress,
  previousDetections = null
) {
  return runExclusive(async () => {
    if (!image && !previousDetections) {
      throw new Error('No se recibió una fotografía.')
    }

    let detections = previousDetections

    try {
      if (!Array.isArray(detections)) {
        detections = await detectObjectsInternal(image,onProgress)
      }

      const description = buildGeneralDescription(detections)

      onProgress?.({status:'done'})

      return description

    } finally {
      if (!previousDetections) {
        await releaseYoloModel()
      }
    }
  })
}

// =====================================
// VISION AI: DESCRIPCIÓN SIN CAJAS
// =====================================

function loadVisionImage(src) {
  return new Promise((resolve,reject)=>{
    const image = new Image()

    image.onload = ()=>resolve(image)

    image.onerror = ()=>reject(
      new Error('No se pudo preparar la imagen para YOLO.')
    )

    image.src = src
  })
}

function visionDescription(detections) {
  if (!detections.length) {
    return 'No se reconocieron elementos mediante la detección automática. La fotografía podría necesitar mejor iluminación, enfoque o una perspectiva más clara para facilitar su análisis.'
  }

  const names = [...new Set(
    detections
      .slice(0,3)
      .map(item=>translateDetectedName(item.name))
  )]

  const elements = names.length===1
    ?names[0]
    :names.length===2
      ?`${names[0]} y ${names[1]}`
      :`${names[0]}, ${names[1]} y ${names[2]}`

  return `La fotografía muestra ${elements}. YOLO reconoce estos elementos visuales; detalles como marca, modelo, material o contexto pueden requerir una revisión adicional.`
}

function visionFunction(name) {
  const functions = {
    smartphone:'Comunicación y uso de aplicaciones.',
    cell_phone:'Comunicación y uso de aplicaciones.',
    laptop:'Procesamiento de información y trabajo digital.',
    computer:'Procesamiento de información y trabajo digital.',
    backpack:'Transportar objetos personales.',
    bottle:'Contener líquidos.',
    cup:'Contener bebidas.',
    chair:'Permitir sentarse.',
    car:'Transporte de personas o carga.',
    bicycle:'Transporte mediante pedales.',
    potted_plant:'Uso ornamental o decorativo.',
    dog:'Animal doméstico de compañía.',
    cat:'Animal doméstico de compañía.',
    person:'No aplica.'
  }

  return functions[name]||UNKNOWN
}

function visionType(name) {
  const types = {
    smartphone:'Teléfono inteligente',
    cell_phone:'Teléfono móvil',
    laptop:'Computadora portátil',
    backpack:'Mochila',
    car:'Automóvil',
    bicycle:'Bicicleta',
    potted_plant:'Planta ornamental en maceta',
    dog:'Perro doméstico',
    cat:'Gato doméstico',
    person:'Ser humano'
  }

  return types[name]||UNKNOWN
}

export async function analyzeVisionImage(image,onProgress) {
  if (!image) {
    throw new Error('No se recibió una fotografía.')
  }

  const result = await identifyImage(image,onProgress)

  const imageElement = await loadVisionImage(image)

  const detections = await runExclusive(async()=>{
    try {
      return await detectObjectsInternal(
        imageElement,
        onProgress
      )
    } finally {
      await releaseYoloModel()
    }
  })

  const bestDetection = detections[0] || null

  const personDetection = detections.find(
    item=>String(item.name).toLowerCase()==='person'
  )

  const dogDetection = detections.find(
    item=>String(item.name).toLowerCase()==='dog'
  )

  // La detección de persona tiene prioridad.
  if (personDetection) {
    return {
      category:'Persona',
      name:'Persona',
      scientificName:UNKNOWN,
      family:UNKNOWN,
      type:'Ser humano',
      brand:UNKNOWN,
      model:UNKNOWN,
      breed:'No aplica',
      originHabitat:UNKNOWN,
      material:UNKNOWN,
      function:'No aplica',
      diet:UNKNOWN,
      behavior:UNKNOWN,
      characteristics:'Se detectó una persona en la fotografía.',
      care:UNKNOWN,
      confidence:Math.round(personDetection.score*100),
      description:'La fotografía muestra una persona. El sistema reconoce la presencia humana, pero no identifica su identidad ni determina características personales.'
    }
  }

  const relativeScore = Number(
    result.characteristics?.match(/[\d.]+/)?.[0]||0
  )

  const confidence = Math.max(
    0,
    Math.min(100,Math.round(relativeScore))
  )

  const detectedName = bestDetection?.name||''

  const type = visionType(detectedName)

  return {
    ...result,

    type:type!==UNKNOWN
      ?type
      :result.type,

    function:visionFunction(detectedName),

    breed:dogDetection
      ?'Raza no identificada con precisión'
      :'Solo en perros',

    confidence,

    description:visionDescription(detections)
  }
}

// =====================================
// PRECARGA DE MODELOS PARA AI LAB
// =====================================

export async function preloadAnalyzerModel(id,onProgress) {
  return runExclusive(async () => {
    const report = info => onProgress?.(info)

    if (id === 'analyzer:yolo26n') {
      try {
        report({
          status:'loading'
        })

        await getYoloModel(report)

        report({
          status:'ready',
          progress:100
        })

        return true

      } finally {
        await releaseYoloModel()
      }
    }

    if (id === 'analyzer:mobileclip') {
      report({
        status:'loading'
      })

      const models = await getClassifier(report)

      await getCandidateEmbeddings(models)

      report({
        status:'ready',
        progress:100
      })

      return true
    }

    throw new Error('Modelo de Analyzer desconocido: '+id)
  })
}

// =====================================
// LIBERAR MODELOS
// =====================================

export async function closeAnalyzer() {
  await runExclusive(async () => {
    await releaseYoloModel()

    if (classifier) {
      await disposeResource(classifier.textModel)
      await disposeResource(classifier.visionModel)
    }

    classifier = null
    classifierPromise = null
    candidateEmbeddingsPromise = null
  })
}
