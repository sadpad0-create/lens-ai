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

import {
  preloadYOLO,
  detectYOLO,
  closeYOLO
} from './yolo.js'

import {PLANTS} from './data/plants.js'
import {OBJECTS} from './data/objects.js'
import {INSECTS} from './data/insects.js'
import {ANIMALS} from './data/animals.js'

import {getPlantKnowledge} from './knowledge/plants.js'
import {getInsectKnowledge} from './knowledge/insects.js'
import {getAnimalKnowledge} from './knowledge/animals.js'

import {
  OBJECT_DESCRIPTIONS,
  CANDIDATE_TYPES,
  CANDIDATE_FUNCTIONS
} from './knowledge/objects.js'

import {getOrCreateEmbeddings} from './knowledge/embeddings.js'

const MOBILE_MODEL='Xenova/mobileclip_s0'
const UNKNOWN='No reconocido(a)'

let classifier=null
let classifierPromise=null
let candidateEmbeddingsPromise=null
let dogBreedEmbeddingsPromise=null
let analyzerQueue=Promise.resolve()

try{
  env.useBrowserCache=true
  env.backends.onnx.wasm.numThreads=1
}catch{}

// =====================================
// COLA DE OPERACIONES
// =====================================

function runExclusive(task){
  const execution=analyzerQueue.then(task,task)
  analyzerQueue=execution.catch(()=>{})
  return execution
}

function yieldToBrowser(){
  return new Promise(resolve=>setTimeout(resolve,0))
}

// =====================================
// MOBILECLIP
// =====================================

async function getClassifier(onProgress){
  if(classifier)return classifier

  if(!classifierPromise){
    classifierPromise=(async()=>{
      console.log('[LENS] Cargando MobileCLIP...')

      const tokenizer=await AutoTokenizer.from_pretrained(
        MOBILE_MODEL,
        {progress_callback:onProgress}
      )

      const textModel=await CLIPTextModelWithProjection.from_pretrained(
        MOBILE_MODEL,
        {progress_callback:onProgress}
      )

      const processor=await AutoProcessor.from_pretrained(
        MOBILE_MODEL,
        {progress_callback:onProgress}
      )

      const visionModel=await CLIPVisionModelWithProjection.from_pretrained(
        MOBILE_MODEL,
        {progress_callback:onProgress}
      )

      classifier={
        tokenizer,
        textModel,
        processor,
        visionModel
      }

      console.log('[LENS] MobileCLIP preparado.')

      return classifier
    })().catch(error=>{
      classifierPromise=null
      classifier=null
      throw error
    })
  }

  return classifierPromise
}

async function requireMobileCLIP(onProgress){
  return getClassifier(onProgress)
}

// =====================================
// CANDIDATOS
// =====================================

const CANDIDATES=[
  ...PLANTS,
  ...ANIMALS,
  ...INSECTS,
  ...OBJECTS
]

const CANDIDATE_MAP=new Map(
  CANDIDATES.map(item=>[item.label,item])
)

// =====================================
// EMBEDDINGS INCREMENTALES
// =====================================

async function getCandidateEmbeddings(models,onProgress){
  if(!candidateEmbeddingsPromise){
    candidateEmbeddingsPromise=getOrCreateEmbeddings(
      'mobileclip:candidates:v1',
      MOBILE_MODEL,
      CANDIDATES.map(item=>item.label),
      async(missingLabels)=>{
        const batchSize=8
        const vectors=[]

        console.log(
          `[LENS] Generando ${missingLabels.length} embeddings nuevos`
        )

        for(let i=0;i<missingLabels.length;i+=batchSize){
          const batch=missingLabels.slice(i,i+batchSize)

          const inputs=models.tokenizer(
            batch,
            {padding:'max_length',truncation:true}
          )

          const output=await models.textModel(inputs)

          vectors.push(
            ...output.text_embeds.normalize().tolist()
          )

          const progress=Math.round(
            Math.min(i+batchSize,missingLabels.length)/
            missingLabels.length*100
          )

          console.log(`[LENS] Embeddings nuevos: ${progress}%`)

          onProgress?.({
            status:'generating',
            progress
          })

          await yieldToBrowser()
        }

        return vectors
      }
    ).catch(error=>{
      candidateEmbeddingsPromise=null
      throw error
    })
  }

  return candidateEmbeddingsPromise
}

// =====================================
// RAZAS DE PERROS
// =====================================

const DOG_BREEDS=[
  ['a Labrador Retriever dog','Labrador Retriever'],
  ['a Golden Retriever dog','Golden Retriever'],
  ['a German Shepherd dog','Pastor alemán'],
  ['a French Bulldog dog','Bulldog francés'],
  ['an English Bulldog dog','Bulldog inglés'],
  ['a Poodle dog','Caniche'],
  ['a Chihuahua dog','Chihuahua'],
  ['a Dachshund dog','Dachshund'],
  ['a Beagle dog','Beagle'],
  ['a Rottweiler dog','Rottweiler'],
  ['a Siberian Husky dog','Husky siberiano'],
  ['a Pomeranian dog','Pomerania'],
  ['a Shih Tzu dog','Shih Tzu'],
  ['a Yorkshire Terrier dog','Yorkshire Terrier'],
  ['a Boxer dog','Bóxer'],
  ['a Border Collie dog','Border Collie'],
  ['an Australian Shepherd dog','Pastor australiano'],
  ['a Doberman Pinscher dog','Dóberman'],
  ['a Great Dane dog','Gran danés'],
  ['a Cocker Spaniel dog','Cocker Spaniel'],
  ['a Maltese dog','Bichón maltés'],
  ['a Pug dog','Pug'],
  ['a mixed breed dog','Perro mestizo'],
  ['a Dalmatian dog','Dálmata'],
  ['a Saint Bernard dog','San Bernardo'],
  ['an Akita dog','Akita'],
  ['a Shiba Inu dog','Shiba Inu'],
  ['a Samoyed dog','Samoyedo'],
  ['a Chow Chow dog','Chow Chow'],
  ['a Cane Corso dog','Cane Corso'],
  ['a Bull Terrier dog','Bull Terrier'],
  ['a Staffordshire Bull Terrier dog','Staffordshire Bull Terrier'],
  ['a Miniature Schnauzer dog','Schnauzer miniatura'],
  ['a Bernese Mountain Dog','Boyero de Berna'],
  ['a Basset Hound dog','Basset Hound'],
  ['a Bloodhound dog','Bloodhound'],
  ['a Weimaraner dog','Braco de Weimar'],
  ['a Vizsla dog','Vizsla'],
  ['a Belgian Malinois dog','Pastor belga malinois'],
  ['a Collie dog','Collie'],
  ['a Papillon dog','Papillón'],
  ['a Boston Terrier dog','Boston Terrier'],
  ['a Havanese dog','Bichón habanero'],
  ['a Lhasa Apso dog','Lhasa Apso'],
  ['a Greyhound dog','Galgo'],
  ['a Whippet dog','Whippet'],
  ['a Rhodesian Ridgeback dog','Ridgeback rodesiano'],
  ['an Irish Setter dog','Setter irlandés'],
  ['a West Highland White Terrier dog','West Highland White Terrier'],
  ['a Jack Russell Terrier dog','Jack Russell Terrier']
].map(([label,name])=>({label,name}))

async function getDogBreedEmbeddings(models){
  if(!dogBreedEmbeddingsPromise){
    dogBreedEmbeddingsPromise=getOrCreateEmbeddings(
      'mobileclip:dog-breeds:v1',
      MOBILE_MODEL,
      DOG_BREEDS.map(item=>item.label),
      async(missingLabels)=>{
        const vectors=[]
        const batchSize=8

        for(let i=0;i<missingLabels.length;i+=batchSize){
          const batch=missingLabels.slice(i,i+batchSize)

          const inputs=models.tokenizer(
            batch,
            {padding:'max_length',truncation:true}
          )

          const output=await models.textModel(inputs)

          vectors.push(
            ...output.text_embeds.normalize().tolist()
          )

          await yieldToBrowser()
        }

        return vectors
      }
    ).catch(error=>{
      dogBreedEmbeddingsPromise=null
      throw error
    })
  }

  return dogBreedEmbeddingsPromise
}

async function identifyDogBreed(image,onProgress){
  const models=await requireMobileCLIP(onProgress)
  const embeddings=await getDogBreedEmbeddings(models)

  const input=await RawImage.read(image)
  const processed=await models.processor(input)
  const output=await models.visionModel(processed)

  const vectors=output.image_embeds.normalize().tolist()

  if(!vectors?.length)return null

  const scores=softmax(
    embeddings.map(vector=>100*dot(vectors[0],vector))
  )

  const predictions=scores.map((score,index)=>({
    name:DOG_BREEDS[index].name,
    score
  })).sort((a,b)=>b.score-a.score)

  if(!predictions.length)return null

  return {
    name:predictions[0].name,
    alternatives:predictions.slice(1,3).map(item=>item.name)
  }
}

// =====================================
// IDENTIFICACIÓN GENERAL
// =====================================

export async function identifyImage(image,onProgress){
  if(!image){
    throw new Error('No se recibió una fotografía.')
  }

  const models=await requireMobileCLIP(onProgress)

  onProgress?.({status:'generating'})

  const embeddings=await getCandidateEmbeddings(models,onProgress)

  const input=await RawImage.read(image)
  const processed=await models.processor(input)
  const output=await models.visionModel(processed)

  const vectors=output.image_embeds.normalize().tolist()

  if(!vectors?.length){
    throw new Error('No se pudo procesar la fotografía.')
  }

  const probabilities=softmax(
    embeddings.map(vector=>100*dot(vectors[0],vector))
  )

  const predictions=probabilities.map((score,index)=>({
    label:CANDIDATES[index].label,
    score
  })).sort((a,b)=>b.score-a.score)

  const best=predictions[0]

  if(!best||!Number.isFinite(best.score)){
    throw new Error('No se pudo reconocer la imagen.')
  }

  const identified=CANDIDATE_MAP.get(best.label)

  if(!identified){
    throw new Error('No se pudo interpretar la identificación.')
  }

  const alternatives=predictions.slice(1,4)
    .map(item=>CANDIDATE_MAP.get(item.label)?.name)
    .filter(Boolean).join(', ')

  const plant=identified.category==='Planta'
    ?getPlantKnowledge(identified.name)
    :null

  const insect=identified.category==='Insecto'
    ?getInsectKnowledge(identified.name)
    :null

  const animal=identified.category==='Animal'
    ?getAnimalKnowledge(identified.name)
    :null

  const knowledge=plant||insect||animal

  return {
    category:identified.category,
    name:identified.name,

    scientificName:knowledge?.scientificName||UNKNOWN,
    family:knowledge?.family||UNKNOWN,
    type:knowledge?.type||UNKNOWN,
    order:insect?.order||UNKNOWN,

    brand:UNKNOWN,
    model:UNKNOWN,
    breed:UNKNOWN,

    originHabitat:knowledge?.originHabitat||UNKNOWN,

    material:UNKNOWN,
    function:UNKNOWN,

    diet:animal?.diet||insect?.diet||UNKNOWN,
    behavior:animal?.behavior||insect?.behavior||UNKNOWN,
    lifeCycle:insect?.lifeCycle||UNKNOWN,

    characteristics:knowledge?.characteristics||
      `Puntuación relativa: ${Math.round(best.score*100)}%.`,

    uses:plant?.uses||UNKNOWN,
    care:plant?.care||UNKNOWN,

    description:alternatives
      ?`Otras posibilidades: ${alternatives}.`
      :UNKNOWN
  }
}

export async function classifyImage(image,onProgress){
  return identifyImage(image,onProgress)
}

// =====================================
// YOLO: DETECCIÓN
// =====================================

async function detectObjectsInternal(image,onProgress){
  await preloadYOLO(onProgress)
  return detectYOLO(image,onProgress)
}

export async function detectObjects(image,onProgress){
  return runExclusive(async()=>{
    if(!image){
      throw new Error('No se recibió una imagen.')
    }

    const boxes=await detectObjectsInternal(image,onProgress)

    onProgress?.({status:'done'})

    return boxes
  })
}

// =====================================
// TRADUCCIÓN DE CLASES YOLO
// =====================================

const SPANISH_LABELS={
  person:'persona',bicycle:'bicicleta',car:'automóvil',
  motorcycle:'motocicleta',airplane:'avión',bus:'autobús',
  train:'tren',truck:'camión',boat:'barco',
  traffic_light:'semáforo',fire_hydrant:'hidrante',
  stop_sign:'señal de alto',parking_meter:'parquímetro',
  bench:'banco',bird:'ave',cat:'gato',dog:'perro',
  horse:'caballo',sheep:'oveja',cow:'vaca',elephant:'elefante',
  bear:'oso',zebra:'cebra',giraffe:'jirafa',
  backpack:'mochila',umbrella:'paraguas',handbag:'bolso',
  tie:'corbata',suitcase:'maleta',frisbee:'disco volador',
  skis:'esquís',snowboard:'tabla de snowboard',
  sports_ball:'pelota',kite:'cometa',baseball_bat:'bate',
  baseball_glove:'guante de béisbol',skateboard:'patineta',
  surfboard:'tabla de surf',tennis_racket:'raqueta',
  bottle:'botella',wine_glass:'copa',cup:'taza',
  fork:'tenedor',knife:'cuchillo',spoon:'cuchara',
  bowl:'tazón',banana:'plátano',apple:'manzana',
  sandwich:'sándwich',orange:'naranja',broccoli:'brócoli',
  carrot:'zanahoria',hot_dog:'perro caliente',pizza:'pizza',
  donut:'dona',cake:'pastel',chair:'silla',couch:'sofá',
  potted_plant:'planta en maceta',bed:'cama',
  dining_table:'mesa',toilet:'inodoro',tv:'televisor',
  laptop:'computadora portátil',mouse:'ratón',
  remote:'control remoto',keyboard:'teclado',
  cell_phone:'teléfono',microwave:'microondas',oven:'horno',
  toaster:'tostadora',sink:'lavadero',
  refrigerator:'refrigerador',book:'libro',clock:'reloj',
  vase:'florero',scissors:'tijeras',teddy_bear:'oso de peluche',
  hair_drier:'secador',toothbrush:'cepillo de dientes'
}

function translateDetectedName(name){
  const key=String(name||'Objeto')
    .toLowerCase()
    .trim()
    .replaceAll(' ','_')

  return SPANISH_LABELS[key]||String(name||'objeto')
}

function buildGeneralDescription(detections=[]){
  if(!detections.length){
    return 'No se detectaron objetos reconocibles; intenta una fotografía más clara y cercana.'
  }

  const counts=new Map()

  for(const detection of detections){
    const name=translateDetectedName(detection.name)
    counts.set(name,(counts.get(name)||0)+1)
  }

  const items=Array.from(counts.entries()).slice(0,4)
    .map(([name,count])=>count>1?`${count} ${name}s`:name)

  const text=items.length===1?items[0]:
    items.length===2?`${items[0]} y ${items[1]}`:
    `${items.slice(0,-1).join(', ')} y ${items.at(-1)}`

  return `En la imagen se observan ${text}, formando parte de la escena capturada.`
}

// =====================================
// DESCRIPCIÓN
// =====================================

export async function describeImage(image,onProgress,previousDetections=null){
  return runExclusive(async()=>{
    if(!image&&!previousDetections){
      throw new Error('No se recibió una fotografía.')
    }

    const detections=Array.isArray(previousDetections)
      ?previousDetections
      :await detectObjectsInternal(image,onProgress)

    const description=buildGeneralDescription(detections)

    onProgress?.({status:'done'})

    return description
  })
}

// =====================================
// VISION AI
// =====================================

function loadVisionImage(src){
  return new Promise((resolve,reject)=>{
    const image=new Image()

    image.onload=()=>resolve(image)

    image.onerror=()=>reject(
      new Error('No se pudo preparar la imagen para YOLO.')
    )

    image.src=src
  })
}

const FEMININE_NAMES=new Set([
  'Vaca','Oveja','Cabra','Gallina','Rana','Serpiente','Tortuga',
  'Llama','Alpaca','Vicuña','Mariposa','Abeja','Hormiga',
  'Libélula','Mariquita','Polilla','Mantis','Avispa','Cámara',
  'Bicicleta','Mochila','Botella','Taza','Silla','Mesa','Llave',
  'Papa','Quinua','Palta','Orquídea','Rosa','Fresa','Sandía',
  'Calabaza','Lechuga','Espinaca','Cebolla','Zanahoria',
  'Cucaracha','Cigarra','Pulga','Mosca','Tijereta','Crisopa',
  'Cochinilla','Chicharrita','Chinche','Termita'
])

function getSpanishArticle(name){
  return FEMININE_NAMES.has(name)?'una':'un'
}

function visionDescription(detections,result){
  const name=result?.name||'elemento'
  const category=result?.category

  if(category==='Planta'){
    const knowledge=getPlantKnowledge(name)

    if(knowledge){
      return `En la fotografía se observa una planta identificada como ${name.toLowerCase()}. Su nombre científico es ${knowledge.scientificName}. Pertenece a la familia ${knowledge.family}. ${knowledge.characteristics} ${knowledge.originHabitat}`
    }

    return `En la fotografía se observa una planta identificada como ${name.toLowerCase()}. La identificación visual puede requerir confirmación.`
  }

  if(category==='Animal'){
    const knowledge=getAnimalKnowledge(name)

    if(knowledge){
      return `En la fotografía se observa ${getSpanishArticle(name)} ${name.toLowerCase()}. Es ${knowledge.type.toLowerCase()}. Su alimentación es ${knowledge.diet.toLowerCase()} ${knowledge.behavior}`
    }

    return `En la fotografía se observa un animal identificado como ${name.toLowerCase()}. La identificación se basa en el análisis visual y puede requerir confirmación.`
  }

  if(category==='Insecto'){
    const knowledge=getInsectKnowledge(name)

    if(knowledge){
      return `En la fotografía se observa ${getSpanishArticle(name)} ${name.toLowerCase()}. Es ${knowledge.type.toLowerCase()} del orden ${knowledge.order}. ${knowledge.characteristics} ${knowledge.behavior}`
    }

    return `En la fotografía se observa un insecto identificado como ${name.toLowerCase()}. La identificación puede requerir confirmación.`
  }

  if(category==='Objeto'){
    const description=OBJECT_DESCRIPTIONS[name]

    return description
      ?`En la fotografía se observa ${getSpanishArticle(name)} ${name.toLowerCase()}. ${description}`
      :`En la fotografía se observa ${getSpanishArticle(name)} ${name.toLowerCase()}. El sistema reconoce el objeto visualmente, pero no confirma su marca, modelo ni material.`
  }

  if(!detections.length){
    return `En la fotografía se identifica posiblemente ${name.toLowerCase()}. No se detectaron suficientes elementos adicionales.`
  }

  const names=[...new Set(
    detections.slice(0,3).map(item=>translateDetectedName(item.name))
  )]

  const elements=names.length===1?names[0]:
    names.length===2?`${names[0]} y ${names[1]}`:
    `${names.slice(0,-1).join(', ')} y ${names.at(-1)}`

  return `En la fotografía se observan ${elements}.`
}

// =====================================
// ANALYZE VISION AI
// =====================================

export async function analyzeVisionImage(image,onProgress){
  if(!image){
    throw new Error('No se recibió una fotografía.')
  }

  const result=await identifyImage(image,info=>{
    if(info?.status==='generating'){
      onProgress?.(info)
    }
  })

  let dogBreed=null

  if(result.category==='Animal'&&result.name==='Perro'){
    try{
      dogBreed=await identifyDogBreed(image,onProgress)
    }catch(error){
      console.warn('No se pudo estimar la raza:',error)
    }
  }

  const imageElement=await loadVisionImage(image)

  const detections=await runExclusive(async()=>{
    return detectObjectsInternal(imageElement,onProgress)
  })

  const personDetection=detections.find(
    item=>String(item.name).toLowerCase()==='person'
  )

  if(personDetection){
    const personResult={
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
      description:'La fotografía muestra una persona. El sistema reconoce su presencia, pero no identifica su identidad ni determina características personales.'
    }

    onProgress?.({status:'done'})

    return personResult
  }

  const relativeScore=Number(
    result.characteristics?.match(/[\d.]+/)?.[0]||0
  )

  const confidence=Math.max(
    0,
    Math.min(100,Math.round(relativeScore))
  )

  const plant=result.category==='Planta'
    ?getPlantKnowledge(result.name)
    :null

  const knowledge=result.category==='Animal'
    ?getAnimalKnowledge(result.name)
    :null

  const insect=result.category==='Insecto'
    ?getInsectKnowledge(result.name)
    :null

  const isObject=result.category==='Objeto'

  const type=
    plant?.type||
    knowledge?.type||
    insect?.type||
    (isObject?CANDIDATE_TYPES[result.name]||'Objeto':result.type)

  const objectFunction=isObject
    ?CANDIDATE_FUNCTIONS[result.name]||UNKNOWN
    :UNKNOWN

  const finalResult={
    ...result,

    ...(plant||{}),
    ...(knowledge||{}),
    ...(insect||{}),

    type,

    function:plant||knowledge||insect
      ?'No aplica.'
      :objectFunction,

    breed:result.name==='Perro'
      ?dogBreed
        ?`Posible raza: ${dogBreed.name}${dogBreed.alternatives.length
          ?`. Otras posibilidades: ${dogBreed.alternatives.join(', ')}`
          :''}`
        :'Raza no identificada'
      :'Solo en perros',

    confidence,

    description:visionDescription(detections,result)
  }

  onProgress?.({status:'done'})

  return finalResult
}

// =====================================
// PRECARGA PARA AI LAB
// =====================================

export async function preloadAnalyzerModel(id,onProgress){
  return runExclusive(async()=>{
    const report=info=>onProgress?.(info)

    if(id==='analyzer:yolo26n'){
      return preloadYOLO(report)
    }

    if(id==='analyzer:mobileclip'){
      report({status:'loading'})

      const models=await getClassifier(report)

      await getCandidateEmbeddings(models,report)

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
// LIBERAR YOLO MANUALMENTE
// =====================================

export async function closeYoloAnalyzer(){
  await runExclusive(async()=>{
    await closeYOLO()
  })
}

// =====================================
// COMPATIBILIDAD CON PAGES.JSX
// =====================================

export async function closeAnalyzer(){
  return true
}
