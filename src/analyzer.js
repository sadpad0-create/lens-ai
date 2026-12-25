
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
let dogBreedEmbeddingsPromise = null

let yoloModel = null
let yoloPromise = null

let analyzerQueue = Promise.resolve()

const UNKNOWN = 'No reconocido(a)'

// =====================================
// CONFIGURACIÓN DE CACHÉ
// =====================================

try {
  env.useBrowserCache = true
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
// MOBILECLIP: IDENTIFICACIÓN DE RAZAS
// =====================================

const DOG_BREEDS = [
  {label:'a Labrador Retriever dog',name:'Labrador Retriever'},
  {label:'a Golden Retriever dog',name:'Golden Retriever'},
  {label:'a German Shepherd dog',name:'Pastor alemán'},
  {label:'a French Bulldog dog',name:'Bulldog francés'},
  {label:'an English Bulldog dog',name:'Bulldog inglés'},
  {label:'a Poodle dog',name:'Caniche (Poodle)'},
  {label:'a Chihuahua dog',name:'Chihuahua'},
  {label:'a Dachshund dog',name:'Perro salchicha (Dachshund)'},
  {label:'a Beagle dog',name:'Beagle'},
  {label:'a Rottweiler dog',name:'Rottweiler'},
  {label:'a Siberian Husky dog',name:'Husky siberiano'},
  {label:'a Pomeranian dog',name:'Pomerania'},
  {label:'a Shih Tzu dog',name:'Shih Tzu'},
  {label:'a Yorkshire Terrier dog',name:'Yorkshire Terrier'},
  {label:'a Boxer dog',name:'Bóxer'},
  {label:'a Border Collie dog',name:'Border Collie'},
  {label:'an Australian Shepherd dog',name:'Pastor australiano'},
  {label:'a Doberman Pinscher dog',name:'Dóberman'},
  {label:'a Great Dane dog',name:'Gran danés'},
  {label:'a Cocker Spaniel dog',name:'Cocker Spaniel'},
  {label:'a Maltese dog',name:'Bichón maltés'},
  {label:'a Pug dog',name:'Pug (Carlino)'},
  {label:'a mixed breed dog',name:'Perro mestizo'}
]

async function getDogBreedEmbeddings(models) {
  if (!dogBreedEmbeddingsPromise) {
    dogBreedEmbeddingsPromise = (async () => {
      const inputs = models.tokenizer(
        DOG_BREEDS.map(item => item.label),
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
      dogBreedEmbeddingsPromise = null
      throw error
    })
  }

  return dogBreedEmbeddingsPromise
}

async function identifyDogBreed(image,onProgress) {
  const models = await getClassifier(onProgress)
  const embeddings = await getDogBreedEmbeddings(models)

  const inputImage = await RawImage.read(image)
  const imageInputs = await models.processor(inputImage)
  const output = await models.visionModel(imageInputs)

  const vectors = output.image_embeds.normalize().tolist()

  if (!vectors?.length) {
    return null
  }

  const scores = softmax(
    embeddings.map(vector =>
      100 * dot(vectors[0],vector)
    )
  )

  const predictions = scores
    .map((score,index) => ({
      name:DOG_BREEDS[index].name,
      score
    }))
    .sort((a,b) => b.score-a.score)

  if (!predictions.length) {
    return null
  }

  return {
    name:predictions[0].name,
    alternatives:predictions.slice(1,3).map(item=>item.name)
  }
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
// VISION AI: PREPARAR IMAGEN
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

// =====================================
// VISION AI: DESCRIPCIÓN
// =====================================

function visionDescription(detections,result) {
  const name = result?.name || 'elemento'
  const category = result?.category

  if (category === 'Animal') {
    const knowledge = getAnimalKnowledge(name)

    if (knowledge) {
      const diet = knowledge.diet.split('.')[0]

      return `En la fotografía se observa ${getSpanishArticle(name)} ${name.toLowerCase()}. Es ${knowledge.type.toLowerCase()}. Su alimentación es ${diet.toLowerCase()}. ${knowledge.behavior}`
    }

    return `En la fotografía se observa un animal identificado como ${name.toLowerCase()}. La identificación se basa en el análisis visual y puede requerir confirmación.`
  }

  if (category === 'Planta') {
    return `En la fotografía se observa una planta identificada como ${name.toLowerCase()}. La identificación se basa en sus características visuales y puede requerir confirmación.`
  }

  if (category === 'Insecto') {
    return `En la fotografía se observa ${getSpanishArticle(name)} ${name.toLowerCase()}. La identificación se basa en el análisis visual y puede requerir confirmación.`
  }

  if (category === 'Objeto') {
    const description = OBJECT_DESCRIPTIONS[name]

    if (description) {
      return `En la fotografía se observa ${getSpanishArticle(name)} ${name.toLowerCase()}. ${description}`
    }

    return `En la fotografía se observa ${getSpanishArticle(name)} ${name.toLowerCase()}. El sistema reconoce el objeto mediante el análisis visual, pero no confirma su marca, modelo ni material.`
  }

  if (!detections.length) {
    return `En la fotografía se identifica posiblemente ${name.toLowerCase()}. No se detectaron suficientes elementos adicionales para describir la escena.`
  }

  const names = [...new Set(
    detections
      .slice(0,3)
      .map(item=>translateDetectedName(item.name))
  )]

  const elements = names.length === 1
    ? names[0]
    : names.length === 2
      ? `${names[0]} y ${names[1]}`
      : `${names.slice(0,-1).join(', ')} y ${names.at(-1)}`

  return `En la fotografía se observan ${elements}. El análisis reconoce estos elementos visuales, aunque algunos detalles pueden requerir una revisión adicional.`
}

// =====================================
// ARTÍCULOS EN ESPAÑOL
// =====================================

const FEMININE_NAMES = new Set([
  'Vaca','Oveja','Cabra','Gallina','Rana','Serpiente',
  'Tortuga','Llama','Alpaca','Vicuña','Mariposa',
  'Abeja','Hormiga','Libélula','Mariquita','Polilla',
  'Mantis','Avispa','Cámara','Bicicleta','Mochila',
  'Botella','Taza','Silla','Mesa','Llave','Papa',
  'Quinua','Palta','Orquídea','Planta','Rosa'
])

function getSpanishArticle(name) {
  return FEMININE_NAMES.has(name) ? 'una' : 'un'
}

// =====================================
// DESCRIPCIONES DE OBJETOS
// =====================================

const OBJECT_DESCRIPTIONS = {
  'Cámara':'Es un dispositivo utilizado para capturar fotografías y grabar vídeos.',
  'Automóvil':'Es un vehículo diseñado para transportar personas o carga.',
  'Teléfono':'Es un dispositivo electrónico utilizado para comunicarse y ejecutar aplicaciones.',
  'Computadora':'Es un equipo electrónico utilizado para procesar información.',
  'Libro':'Es un objeto que contiene textos, imágenes o información.',
  'Silla':'Es un mueble diseñado para permitir que una persona se siente.',
  'Botella':'Es un recipiente utilizado para contener líquidos.',
  'Taza':'Es un recipiente utilizado para contener bebidas.',
  'Bicicleta':'Es un vehículo de dos ruedas que funciona mediante pedales.',
  'Mochila':'Es un accesorio utilizado para transportar objetos personales.',
  'Zapato':'Es una prenda utilizada para proteger los pies.',
  'Mesa':'Es un mueble que proporciona una superficie de apoyo.',
  'Televisor':'Es un dispositivo electrónico que reproduce contenido audiovisual.',
  'Reloj':'Es un instrumento utilizado para indicar la hora.',
  'Llave':'Es un objeto que puede utilizarse para abrir o cerrar una cerradura.'
}

// =====================================
// FUNCIONES Y TIPOS DE OBJETOS
// =====================================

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

// =====================================
// TIPOS Y FUNCIONES DE CANDIDATOS
// =====================================

const CANDIDATE_TYPES = {
  'Cámara':'Cámara fotográfica',
  'Automóvil':'Vehículo terrestre',
  'Teléfono':'Dispositivo electrónico',
  'Computadora':'Equipo informático',
  'Libro':'Material de lectura',
  'Silla':'Mueble',
  'Botella':'Recipiente',
  'Taza':'Recipiente para bebidas',
  'Bicicleta':'Vehículo de dos ruedas',
  'Mochila':'Accesorio para transportar objetos',
  'Zapato':'Calzado',
  'Mesa':'Mueble',
  'Televisor':'Dispositivo electrónico',
  'Reloj':'Instrumento para medir el tiempo',
  'Llave':'Herramienta'
}

const CANDIDATE_FUNCTIONS = {
  'Cámara':'Capturar fotografías y grabar vídeos.',
  'Automóvil':'Transportar personas o carga.',
  'Teléfono':'Comunicación y uso de aplicaciones.',
  'Computadora':'Procesamiento de información.',
  'Libro':'Contener información y textos.',
  'Silla':'Permitir sentarse.',
  'Botella':'Contener líquidos.',
  'Taza':'Contener bebidas.',
  'Bicicleta':'Transporte mediante pedales.',
  'Mochila':'Transportar objetos personales.',
  'Zapato':'Proteger los pies.',
  'Mesa':'Servir como superficie de apoyo.',
  'Televisor':'Reproducir contenido audiovisual.',
  'Reloj':'Indicar la hora.',
  'Llave':'Abrir o cerrar cerraduras.'
}

// =====================================
// BASE DE CONOCIMIENTOS DE ANIMALES
// =====================================

const ANIMAL_KNOWLEDGE = {
  'Vaca': {
    type:'Mamífero doméstico',
    scientificName:'Bos taurus',
    family:'Bovidae',
    originHabitat:'Origen: desciende del uro, actualmente extinto. Hábitat habitual: granjas, pastizales y praderas.',
    diet:'Herbívora. Se alimenta principalmente de pasto, hierbas y forraje.',
    behavior:'Social y generalmente tranquila. Vive en grupos, pasta durante varias horas y establece vínculos con otros miembros del rebaño.'
  },

  'Caballo': {
    type:'Mamífero',
    scientificName:'Equus ferus caballus',
    family:'Equidae',
    originHabitat:'Praderas, pastizales y campos abiertos. Actualmente también vive en entornos domésticos.',
    diet:'Herbívoro. Consume pasto, hierbas y forraje.',
    behavior:'Social, activo y alerta. Suele vivir en grupos y mantiene fuertes vínculos sociales.'
  },

  'Perro': {
    type:'Mamífero doméstico',
    scientificName:'Canis lupus familiaris',
    family:'Canidae',
    originHabitat:'Convive con los seres humanos en hogares, granjas y otros entornos domésticos.',
    diet:'Omnívoro. Su alimentación doméstica suele incluir alimentos de origen animal y vegetal.',
    behavior:'Social, comunicativo y generalmente territorial. Puede formar vínculos estrechos con personas y otros animales.'
  },

  'Gato': {
    type:'Mamífero doméstico',
    scientificName:'Felis catus',
    family:'Felidae',
    originHabitat:'Convive con los seres humanos en hogares y también puede vivir en entornos rurales y urbanos.',
    diet:'Carnívoro. Se alimenta principalmente de pequeños animales y alimentos de origen animal.',
    behavior:'Territorial, curioso e independiente. Alterna periodos de actividad con largos descansos.'
  },

  'Oveja': {
    type:'Mamífero doméstico',
    scientificName:'Ovis aries',
    family:'Bovidae',
    originHabitat:'Pastizales, praderas y zonas rurales. Se cría habitualmente en rebaños.',
    diet:'Herbívora. Consume pasto, hierbas y otras plantas.',
    behavior:'Social y gregaria. Se desplaza y descansa en grupos.'
  },

  'Cabra': {
    type:'Mamífero',
    scientificName:'Capra hircus',
    family:'Bovidae',
    originHabitat:'Zonas montañosas, rocosas, pastizales y granjas.',
    diet:'Herbívora. Consume hierbas, hojas, arbustos y brotes.',
    behavior:'Curiosa, ágil y sociable. Puede trepar por terrenos rocosos y desplazarse en grupos.'
  },

  'Conejo': {
    type:'Mamífero',
    scientificName:'Oryctolagus cuniculus',
    family:'Leporidae',
    originHabitat:'Praderas, matorrales y zonas con vegetación donde puede refugiarse en madrigueras.',
    diet:'Herbívoro. Consume hierbas, hojas y vegetación.',
    behavior:'Generalmente cauteloso y social. Busca refugio y suele estar más activo durante el amanecer y el atardecer.'
  },

  'Gallina': {
    type:'Ave doméstica',
    scientificName:'Gallus gallus domesticus',
    family:'Phasianidae',
    originHabitat:'Granjas, corrales y espacios rurales. Su antepasado silvestre procede del sudeste asiático.',
    diet:'Omnívora. Consume semillas, granos, insectos y vegetación.',
    behavior:'Social. Vive en grupos, busca alimento en el suelo y establece jerarquías.'
  },

  'Pez': {
    type:'Animal vertebrado acuático',
    scientificName:UNKNOWN,
    family:UNKNOWN,
    originHabitat:'Ambientes acuáticos como ríos, lagos, mares y océanos, según la especie.',
    diet:'Variable según la especie. Puede alimentarse de algas, plantas, plancton u otros animales.',
    behavior:'Variable según la especie. Puede vivir en grupos o de forma solitaria.'
  },

  'Rana': {
    type:'Anfibio',
    scientificName:UNKNOWN,
    family:UNKNOWN,
    originHabitat:'Humedales, charcas, lagunas, ríos y lugares húmedos con vegetación.',
    diet:'Principalmente insectívora. Consume insectos y pequeños invertebrados.',
    behavior:'Suele permanecer cerca del agua o en lugares húmedos. Muchas especies son más activas durante la noche.'
  },

  'Serpiente': {
    type:'Reptil',
    scientificName:UNKNOWN,
    family:UNKNOWN,
    originHabitat:'Bosques, selvas, desiertos, pastizales y humedales, dependiendo de la especie.',
    diet:'Carnívora. Puede alimentarse de roedores, aves, anfibios u otros animales.',
    behavior:'Generalmente solitaria. Su actividad y comportamiento dependen de la especie y del ambiente.'
  },

  'Tortuga': {
    type:'Reptil',
    scientificName:UNKNOWN,
    family:UNKNOWN,
    originHabitat:'Puede habitar océanos, ríos, lagos, humedales o ambientes terrestres, según la especie.',
    diet:'Variable según la especie. Puede ser herbívora, omnívora o carnívora.',
    behavior:'Generalmente tranquila. Sus hábitos y actividad varían según la especie y el ambiente.'
  },

  'Llama': {
    type:'Mamífero',
    scientificName:'Lama glama',
    family:'Camelidae',
    originHabitat:'Originaria de los Andes sudamericanos. Habita zonas montañosas y pastizales de altura.',
    diet:'Herbívora. Consume pastos, hierbas y otras plantas.',
    behavior:'Social y gregaria. Vive en grupos y está adaptada a terrenos de gran altitud.'
  },

  'Alpaca': {
    type:'Mamífero',
    scientificName:'Vicugna pacos',
    family:'Camelidae',
    originHabitat:'Originaria de los Andes centrales. Habita pastizales y bofedales de gran altitud.',
    diet:'Herbívora. Se alimenta principalmente de pastos y vegetación.',
    behavior:'Social y tranquila. Vive en grupos y suele permanecer cerca de otros miembros de su rebaño.'
  },

  'Vicuña': {
    type:'Mamífero silvestre',
    scientificName:'Vicugna vicugna',
    family:'Camelidae',
    originHabitat:'Andes de Sudamérica. Habita zonas altoandinas, puna y pastizales de gran altitud.',
    diet:'Herbívora. Consume pastos y vegetación propia de los Andes.',
    behavior:'Silvestre y gregaria. Suele formar grupos familiares y permanece alerta ante posibles amenazas.'
  },

  'Cóndor andino': {
    type:'Ave',
    scientificName:'Vultur gryphus',
    family:'Cathartidae',
    originHabitat:'Cordillera de los Andes. Habita montañas, acantilados y zonas abiertas de gran altitud.',
    diet:'Carroñero. Se alimenta principalmente de animales muertos.',
    behavior:'Planea durante largos periodos aprovechando las corrientes de aire y puede desplazarse grandes distancias.'
  },

  'Oso de anteojos': {
    type:'Mamífero',
    scientificName:'Tremarctos ornatus',
    family:'Ursidae',
    originHabitat:'Bosques andinos y bosques nublados de Sudamérica.',
    diet:'Omnívoro. Consume frutos, plantas, bromelias y ocasionalmente animales.',
    behavior:'Generalmente solitario y principalmente arborícola. Puede trepar árboles en busca de alimento.'
  },

  'Jaguar': {
    type:'Mamífero',
    scientificName:'Panthera onca',
    family:'Felidae',
    originHabitat:'Selvas tropicales, bosques y humedales de América.',
    diet:'Carnívoro. Caza diferentes mamíferos, reptiles y otros animales.',
    behavior:'Solitario y territorial. Es un excelente nadador y suele desarrollar gran parte de su actividad de forma discreta.'
  },

  'Ronsoco': {
    type:'Mamífero',
    scientificName:'Hydrochoerus hydrochaeris',
    family:'Caviidae',
    originHabitat:'Humedales, pantanos, riberas de ríos y lagunas de Sudamérica.',
    diet:'Herbívoro. Consume pastos y plantas acuáticas.',
    behavior:'Social y semiacuático. Vive en grupos y pasa bastante tiempo cerca del agua.'
  },

  'Tucán': {
    type:'Ave',
    scientificName:UNKNOWN,
    family:'Ramphastidae',
    originHabitat:'Selvas tropicales y bosques húmedos de América Central y Sudamérica.',
    diet:'Principalmente frugívoro. Consume frutos y también pequeños animales.',
    behavior:'Arborícola y generalmente social. Busca alimento entre las ramas de los árboles.'
  },

  'Delfín rosado': {
    type:'Mamífero acuático',
    scientificName:'Inia geoffrensis',
    family:'Iniidae',
    originHabitat:'Ríos, lagunas y bosques inundables de la cuenca amazónica y del Orinoco.',
    diet:'Carnívoro. Consume principalmente peces y otros animales acuáticos.',
    behavior:'Acuático y generalmente solitario o presente en grupos pequeños. Utiliza la ecolocalización para orientarse.'
  }
}

function getAnimalKnowledge(name) {
  return ANIMAL_KNOWLEDGE[name] || null
}

// =====================================
// ANALYZE VISION AI
// =====================================

export async function analyzeVisionImage(image,onProgress) {
  if (!image) {
    throw new Error('No se recibió una fotografía.')
  }

  // MobileCLIP realiza la identificación principal.
  const result = await identifyImage(image,onProgress)

  // Si se identifica un perro, se estima su posible raza.
  let dogBreed = null

  if (result.category === 'Animal' && result.name === 'Perro') {
    try {
      dogBreed = await identifyDogBreed(image,onProgress)
    } catch (error) {
      console.warn('No se pudo estimar la raza:',error)
    }
  }

  const imageElement = await loadVisionImage(image)

  // YOLO detecta elementos y personas.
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

  // La detección de personas tiene prioridad.
  const personDetection = detections.find(
    item=>String(item.name).toLowerCase()==='person'
  )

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

  // La puntuación pertenece a MobileCLIP.
  const relativeScore = Number(
    result.characteristics?.match(/[\d.]+/)?.[0]||0
  )

  const confidence = Math.max(
    0,
    Math.min(100,Math.round(relativeScore))
  )

  const knowledge = result.category === 'Animal'
    ? getAnimalKnowledge(result.name)
    : null

  const isObject = result.category === 'Objeto'

  const type = knowledge?.type ||
    (isObject
      ? CANDIDATE_TYPES[result.name] || 'Objeto'
      : result.type)

  const objectFunction = isObject
    ? CANDIDATE_FUNCTIONS[result.name] || UNKNOWN
    : UNKNOWN

  return {
    ...result,

    ...(knowledge || {}),

    type,

    function:knowledge
      ? 'No aplica.'
      : objectFunction,

    breed:result.name === 'Perro'
      ? dogBreed
        ? `Posible raza: ${dogBreed.name}${dogBreed.alternatives.length
            ? `. Otras posibilidades: ${dogBreed.alternatives.join(', ')}`
            : ''}`
        : 'Raza no identificada'
      : 'Solo en perros',

    confidence,

    description:visionDescription(detections,result)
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
// LIBERAR SOLO YOLO
// =====================================

export async function closeYoloAnalyzer() {
  await runExclusive(async () => {
    await releaseYoloModel()
  })
}

// =====================================
// LIBERAR TODOS LOS MODELOS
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
    dogBreedEmbeddingsPromise = null
  })
}
