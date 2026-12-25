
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

const MOBILE_MODEL='Xenova/mobileclip_s0'
const YOLO_URL='https://huggingface.co/unileon-robotics/YOLO26-ONNX/resolve/main/yolo26n.onnx'
const YOLO_CACHE='lens-analyzer'
const UNKNOWN='No reconocido(a)'

let classifier=null
let classifierPromise=null
let candidateEmbeddingsPromise=null
let dogBreedEmbeddingsPromise=null

let yoloModel=null
let yoloPromise=null
let analyzerQueue=Promise.resolve()

// Modelos preparados exclusivamente desde AI Lab
let mobileclipReady=false
let yoloReady=false

try{
  env.useBrowserCache=true
  env.backends.onnx.wasm.numThreads=1
}catch{}

// =====================================
// EJECUCIONES EXCLUSIVAS
// =====================================

function runExclusive(task){
  const execution=analyzerQueue.then(task,task)
  analyzerQueue=execution.catch(()=>{})
  return execution
}

async function disposeResource(resource){
  if(!resource)return

  try{
    if(typeof resource.dispose==='function'){
      await resource.dispose()
    }else if(typeof resource.release==='function'){
      await resource.release()
    }
  }catch(error){
    console.warn('No se pudo liberar un recurso:',error)
  }
}

async function releaseYoloModel(){
  const model=yoloModel

  yoloModel=null
  yoloPromise=null

  await disposeResource(model)
}

// =====================================
// DESCARGA YOLO: SOLO AI LAB
// =====================================

async function downloadYoloModel(onProgress){
  const response=await fetch(YOLO_URL)

  if(!response.ok){
    throw new Error(`No se pudo descargar YOLO. HTTP ${response.status}`)
  }

  const total=Number(response.headers.get('content-length'))||0

  if(!response.body){
    const blob=await response.blob()

    if(blob.size<1000000){
      throw new Error('El archivo YOLO está incompleto.')
    }

    onProgress?.({status:'download',progress:100})
    return blob
  }

  const reader=response.body.getReader()
  const chunks=[]
  let received=0

  try{
    while(true){
      const {done,value}=await reader.read()
      if(done)break

      chunks.push(value)
      received+=value.length

      onProgress?.({
        status:'download',
        progress:total
          ?Math.min(99,Math.round(received/total*100))
          :undefined
      })
    }
  }finally{
    reader.releaseLock()
  }

  const blob=new Blob(chunks,{
    type:'application/octet-stream'
  })

  if(blob.size<1000000){
    throw new Error('El archivo YOLO descargado está incompleto.')
  }

  onProgress?.({status:'download',progress:100})
  return blob
}

async function loadYoloBlob(blob){
  if(!(blob instanceof Blob)||blob.size<1000000){
    throw new Error('El modelo YOLO no es válido.')
  }

  return YOLO.load(blob,{device:'cpu'})
}

async function getYoloModel(onProgress){
  if(yoloModel)return yoloModel

  if(!yoloPromise){
    yoloPromise=(async()=>{
      const cache=await caches.open(YOLO_CACHE)
      let cached=await cache.match(YOLO_URL)

      if(cached){
        try{
          const model=await loadYoloBlob(await cached.blob())
          yoloModel=model
          onProgress?.({status:'loading'})
          return model
        }catch(error){
          console.warn('Se volverá a descargar YOLO:',error)
          await cache.delete(YOLO_URL)
          cached=null
        }
      }

      let model=null

      try{
        onProgress?.({status:'download',progress:0})

        const blob=await downloadYoloModel(onProgress)

        onProgress?.({status:'loading'})
        model=await loadYoloBlob(blob)

        try{
          await cache.put(
            YOLO_URL,
            new Response(blob,{
              headers:{'Content-Type':'application/octet-stream'}
            })
          )
        }catch(error){
          console.warn('No se pudo guardar YOLO:',error)
        }

        yoloModel=model
        return model
      }catch(error){
        await disposeResource(model)
        throw new Error(`No se pudo cargar YOLO: ${error?.message||error}`)
      }
    })().catch(error=>{
      yoloPromise=null
      throw error
    })
  }

  return yoloPromise
}

// =====================================
// MOBILECLIP: SOLO AI LAB
// =====================================

async function getClassifier(onProgress){
  if(classifier)return classifier

  if(!classifierPromise){
    classifierPromise=(async()=>{
      const tokenizer=await AutoTokenizer.from_pretrained(
        MOBILE_MODEL,{progress_callback:onProgress}
      )

      const textModel=await CLIPTextModelWithProjection.from_pretrained(
        MOBILE_MODEL,{progress_callback:onProgress}
      )

      const processor=await AutoProcessor.from_pretrained(
        MOBILE_MODEL,{progress_callback:onProgress}
      )

      const visionModel=await CLIPVisionModelWithProjection.from_pretrained(
        MOBILE_MODEL,{progress_callback:onProgress}
      )

      classifier={tokenizer,textModel,processor,visionModel}
      return classifier
    })().catch(error=>{
      classifierPromise=null
      throw error
    })
  }

  return classifierPromise
}

function requireMobileCLIP(){
  if(!mobileclipReady||!classifier){
    throw new Error(
      'MobileCLIP S0 no está preparado. Ve a AI Lab y verifica ese modelo.'
    )
  }
}

function requireYOLO(){
  if(!yoloReady||!yoloModel){
    throw new Error(
      'YOLO26n no está preparado. Ve a AI Lab y verifica ese modelo.'
    )
  }
}

// =====================================
// CANDIDATOS: 195 IDENTIFICACIONES
// =====================================

function makeCandidates(category,items){
  return items.map(([label,name])=>({
    label,
    name,
    category
  }))
}

const CANDIDATES=[
  ...makeCandidates('Planta',[
    ['a potato plant','Papa'],
    ['a quinoa plant','Quinua'],
    ['a corn plant','Maíz'],
    ['a cacao tree','Cacao'],
    ['a coffee plant','Café'],
    ['a banana plant','Plátano'],
    ['an avocado tree','Palta'],
    ['a tomato plant','Tomate'],
    ['an orchid','Orquídea'],
    ['a cactus','Cactus'],
    ['a fern','Helecho'],
    ['a sunflower','Girasol'],
    ['a rose','Rosa'],
    ['an eucalyptus tree','Eucalipto'],
    ['a pine tree','Pino'],
    ['a mango tree','Mango'],
    ['an apple tree','Manzano'],
    ['a lemon tree','Limonero'],
    ['an orange tree','Naranjo'],
    ['a grape vine','Vid'],
    ['a strawberry plant','Fresa'],
    ['a watermelon plant','Sandía'],
    ['a pumpkin plant','Calabaza'],
    ['a cucumber plant','Pepino'],
    ['a lettuce plant','Lechuga'],
    ['a spinach plant','Espinaca'],
    ['an onion plant','Cebolla'],
    ['a garlic plant','Ajo'],
    ['a carrot plant','Zanahoria'],
    ['a broccoli plant','Brócoli'],
    ['a cabbage plant','Col'],
    ['a rice plant','Arroz'],
    ['a wheat plant','Trigo'],
    ['a barley plant','Cebada'],
    ['a sugarcane plant','Caña de azúcar'],
    ['a cotton plant','Algodón'],
    ['a coconut palm','Cocotero'],
    ['a papaya tree','Papaya'],
    ['a pineapple plant','Piña'],
    ['a guava tree','Guayabo'],
    ['a passion fruit vine','Maracuyá'],
    ['a chili pepper plant','Ají'],
    ['a bell pepper plant','Pimiento'],
    ['a pea plant','Arveja'],
    ['a bean plant','Frijol'],
    ['a lavender plant','Lavanda'],
    ['a mint plant','Menta'],
    ['an aloe vera plant','Sábila'],
    ['a bamboo plant','Bambú'],
    ['a tulip','Tulipán']
  ]),

  ...makeCandidates('Animal',[
    ['a domestic cat','Gato'],
    ['a domestic dog','Perro'],
    ['a cow','Vaca'],
    ['a horse','Caballo'],
    ['a sheep','Oveja'],
    ['a goat','Cabra'],
    ['a rabbit','Conejo'],
    ['a chicken','Gallina'],
    ['a fish','Pez'],
    ['a frog','Rana'],
    ['a snake','Serpiente'],
    ['a turtle','Tortuga'],
    ['a llama','Llama'],
    ['an alpaca','Alpaca'],
    ['a vicuna','Vicuña'],
    ['an Andean condor','Cóndor andino'],
    ['a spectacled bear','Oso de anteojos'],
    ['a jaguar','Jaguar'],
    ['a capybara','Ronsoco'],
    ['a toucan','Tucán'],
    ['a pink river dolphin','Delfín rosado'],
    ['an elephant','Elefante'],
    ['a lion','León'],
    ['a tiger','Tigre'],
    ['a leopard','Leopardo'],
    ['a cheetah','Guepardo'],
    ['a giraffe','Jirafa'],
    ['a zebra','Cebra'],
    ['a hippopotamus','Hipopótamo'],
    ['a rhinoceros','Rinoceronte'],
    ['a monkey','Mono'],
    ['a gorilla','Gorila'],
    ['a chimpanzee','Chimpancé'],
    ['a kangaroo','Canguro'],
    ['a koala','Koala'],
    ['a panda','Panda'],
    ['a fox','Zorro'],
    ['a wolf','Lobo'],
    ['a deer','Venado'],
    ['a wild boar','Jabalí'],
    ['a squirrel','Ardilla'],
    ['a hedgehog','Erizo'],
    ['an otter','Nutria'],
    ['a seal','Foca'],
    ['a sea lion','Lobo marino'],
    ['a whale','Ballena'],
    ['a shark','Tiburón'],
    ['an octopus','Pulpo'],
    ['a penguin','Pingüino'],
    ['an eagle','Águila'],
    ['an owl','Búho'],
    ['a parrot','Loro'],
    ['a peacock','Pavo real'],
    ['a crocodile','Cocodrilo'],
    ['a donkey','Burro'],
    ['a pig','Cerdo'],
    ['a duck','Pato'],
    ['a goose','Ganso'],
    ['a hamster','Hámster'],
    ['a mouse','Ratón']
  ]),

  ...makeCandidates('Insecto',[
    ['a butterfly','Mariposa'],
    ['a bee','Abeja'],
    ['an ant','Hormiga'],
    ['a dragonfly','Libélula'],
    ['a ladybug','Mariquita'],
    ['a grasshopper','Saltamontes'],
    ['a mosquito','Mosquito'],
    ['a beetle','Escarabajo'],
    ['a moth','Polilla'],
    ['a praying mantis','Mantis'],
    ['a wasp','Avispa'],
    ['a cricket','Grillo'],
    ['a firefly','Luciérnaga'],
    ['a termite','Termita'],
    ['a flea','Pulga'],
    ['a louse','Piojo'],
    ['a cockroach','Cucaracha'],
    ['a cicada','Cigarra'],
    ['a weevil','Gorgojo'],
    ['a stag beetle','Ciervo volante'],
    ['a scarab beetle','Escarabajo pelotero'],
    ['a leaf insect','Insecto hoja'],
    ['a stick insect','Insecto palo'],
    ['a walking stick insect','Bicho palo'],
    ['a housefly','Mosca doméstica'],
    ['a fruit fly','Mosca de la fruta'],
    ['a horsefly','Tábano'],
    ['a leafhopper','Chicharrita'],
    ['a planthopper','Saltahojas'],
    ['a lacewing','Crisopa'],
    ['a dobsonfly','Mosca dobson'],
    ['a mayfly','Efímera'],
    ['a stonefly','Mosca de las piedras'],
    ['a caddisfly','Frigánea'],
    ['a thrips','Trips']
  ]),

  ...makeCandidates('Objeto',[
    ['a smartphone','Teléfono'],
    ['a computer','Computadora'],
    ['a book','Libro'],
    ['a chair','Silla'],
    ['a bottle','Botella'],
    ['a cup','Taza'],
    ['a car','Automóvil'],
    ['a bicycle','Bicicleta'],
    ['a backpack','Mochila'],
    ['a shoe','Zapato'],
    ['a table','Mesa'],
    ['a camera','Cámara'],
    ['a television','Televisor'],
    ['a clock','Reloj'],
    ['a key','Llave'],
    ['a laptop','Laptop'],
    ['a keyboard','Teclado'],
    ['a computer mouse','Ratón de computadora'],
    ['a monitor','Monitor'],
    ['a tablet','Tableta'],
    ['a printer','Impresora'],
    ['a refrigerator','Refrigerador'],
    ['a microwave','Microondas'],
    ['an oven','Horno'],
    ['a fan','Ventilador'],
    ['a lamp','Lámpara'],
    ['a bed','Cama'],
    ['a sofa','Sofá'],
    ['a television remote','Control remoto'],
    ['a pair of scissors','Tijeras'],
    ['a pencil','Lápiz'],
    ['a pen','Lapicero'],
    ['a notebook','Cuaderno'],
    ['a ruler','Regla'],
    ['an eraser','Borrador'],
    ['a spoon','Cuchara'],
    ['a fork','Tenedor'],
    ['a knife','Cuchillo'],
    ['a plate','Plato'],
    ['a bowl','Tazón'],
    ['a pan','Sartén'],
    ['a pot','Olla'],
    ['an umbrella','Paraguas'],
    ['a wallet','Billetera'],
    ['a suitcase','Maleta'],
    ['a helmet','Casco'],
    ['a watch','Reloj de pulsera'],
    ['a television speaker','Parlante'],
    ['a flashlight','Linterna'],
    ['a musical guitar','Guitarra']
  ])
]

const CANDIDATE_MAP=new Map(
  CANDIDATES.map(item=>[item.label,item])
)

// =====================================
// EMBEDDINGS GENERALES
// =====================================

async function getCandidateEmbeddings(models){
  if(!candidateEmbeddingsPromise){
    candidateEmbeddingsPromise=(async()=>{
      const inputs=models.tokenizer(
        CANDIDATES.map(item=>item.label),
        {padding:'max_length',truncation:true}
      )

      const output=await models.textModel(inputs)
      return output.text_embeds.normalize().tolist()
    })().catch(error=>{
      candidateEmbeddingsPromise=null
      throw error
    })
  }

  return candidateEmbeddingsPromise
}

// =====================================
// 50 POSIBLES RAZAS DE PERROS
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
    dogBreedEmbeddingsPromise=(async()=>{
      const inputs=models.tokenizer(
        DOG_BREEDS.map(item=>item.label),
        {padding:'max_length',truncation:true}
      )

      const output=await models.textModel(inputs)
      return output.text_embeds.normalize().tolist()
    })().catch(error=>{
      dogBreedEmbeddingsPromise=null
      throw error
    })
  }

  return dogBreedEmbeddingsPromise
}

async function identifyDogBreed(image,onProgress){
  requireMobileCLIP()

  const models=classifier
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

  // No permite descargar MobileCLIP fuera de AI Lab.
  requireMobileCLIP()

  const models=classifier

  onProgress?.({status:'generating'})

  const embeddings=await getCandidateEmbeddings(models)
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
    breed:UNKNOWN,
    originHabitat:UNKNOWN,
    material:UNKNOWN,
    function:UNKNOWN,
    diet:UNKNOWN,
    behavior:UNKNOWN,
    characteristics:`Puntuación relativa: ${Math.round(best.score*100)}%.`,
    care:UNKNOWN,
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
  // No permite descargar YOLO fuera de AI Lab.
  requireYOLO()

  const model=yoloModel

  onProgress?.({status:'generating'})

  const results=await model.predict(image,{
    conf:0.10,
    iou:0.50
  })

  const result=Array.isArray(results)?results[0]:results
  const rawBoxes=result?.boxes||[]

  return Array.from(rawBoxes).map(box=>({
    x1:Number(box.x1),
    y1:Number(box.y1),
    x2:Number(box.x2),
    y2:Number(box.y2),
    name:box.name||'Objeto',
    score:Number(box.conf??box.score??0)
  })).filter(box=>
    Number.isFinite(box.x1)&&
    Number.isFinite(box.y1)&&
    Number.isFinite(box.x2)&&
    Number.isFinite(box.y2)&&
    Number.isFinite(box.score)&&
    box.x2>box.x1&&
    box.y2>box.y1&&
    box.score>=0.10
  ).sort((a,b)=>b.score-a.score)
}

export async function detectObjects(image,onProgress){
  return runExclusive(async()=>{
    if(!image)throw new Error('No se recibió una imagen.')

    const boxes=await detectObjectsInternal(image,onProgress)

    onProgress?.({status:'done'})
    return boxes
  })
}

// =====================================
// TRADUCCIÓN DE CLASES YOLO
// =====================================

const SPANISH_LABELS={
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

  const items=Array.from(counts.entries())
    .slice(0,4)
    .map(([name,count])=>count>1?`${count} ${name}s`:name)

  const text=items.length===1
    ?items[0]
    :items.length===2
      ?`${items[0]} y ${items[1]}`
      :`${items.slice(0,-1).join(', ')} y ${items.at(-1)}`

  return `En la imagen se observan ${text}, formando parte de la escena capturada.`
}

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
  'Vaca','Oveja','Cabra','Gallina','Rana','Serpiente',
  'Tortuga','Llama','Alpaca','Vicuña','Mariposa',
  'Abeja','Hormiga','Libélula','Mariquita','Polilla',
  'Mantis','Avispa','Cámara','Bicicleta','Mochila',
  'Botella','Taza','Silla','Mesa','Llave','Papa',
  'Quinua','Palta','Orquídea','Rosa','Fresa','Sandía',
  'Calabaza','Lechuga','Espinaca','Cebolla','Zanahoria'
])

function getSpanishArticle(name){
  return FEMININE_NAMES.has(name)?'una':'un'
}

const OBJECT_DESCRIPTIONS={
  'Cámara':'Es un dispositivo utilizado para capturar fotografías y grabar vídeos.',
  'Automóvil':'Es un vehículo diseñado para transportar personas o carga.',
  'Teléfono':'Es un dispositivo electrónico utilizado para comunicarse.',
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

const CANDIDATE_TYPES={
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

const CANDIDATE_FUNCTIONS={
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

const ANIMAL_KNOWLEDGE={
  'Vaca':{
    type:'Mamífero doméstico',
    scientificName:'Bos taurus',
    family:'Bovidae',
    originHabitat:'Granjas, pastizales y praderas.',
    diet:'Herbívora. Consume pasto, hierbas y forraje.',
    behavior:'Es social y suele vivir en grupos.'
  },
  'Caballo':{
    type:'Mamífero',
    scientificName:'Equus ferus caballus',
    family:'Equidae',
    originHabitat:'Praderas, pastizales y campos abiertos.',
    diet:'Herbívoro. Consume pasto y forraje.',
    behavior:'Es social, activo y alerta.'
  },
  'Perro':{
    type:'Mamífero doméstico',
    scientificName:'Canis lupus familiaris',
    family:'Canidae',
    originHabitat:'Convive con los seres humanos en hogares y otros entornos.',
    diet:'Omnívoro. Su alimentación doméstica puede incluir alimentos animales y vegetales.',
    behavior:'Es social y puede formar vínculos con personas y otros animales.'
  },
  'Gato':{
    type:'Mamífero doméstico',
    scientificName:'Felis catus',
    family:'Felidae',
    originHabitat:'Hogares y entornos rurales o urbanos.',
    diet:'Carnívoro. Consume principalmente alimentos de origen animal.',
    behavior:'Es curioso, territorial e independiente.'
  },
  'Oveja':{
    type:'Mamífero doméstico',
    scientificName:'Ovis aries',
    family:'Bovidae',
    originHabitat:'Pastizales, praderas y zonas rurales.',
    diet:'Herbívora. Consume pasto y hierbas.',
    behavior:'Es social y vive en rebaños.'
  },
  'Cabra':{
    type:'Mamífero',
    scientificName:'Capra hircus',
    family:'Bovidae',
    originHabitat:'Zonas montañosas, rocosas y granjas.',
    diet:'Herbívora. Consume hierbas, hojas y arbustos.',
    behavior:'Es curiosa, ágil y sociable.'
  },
  'Conejo':{
    type:'Mamífero',
    scientificName:'Oryctolagus cuniculus',
    family:'Leporidae',
    originHabitat:'Praderas y matorrales.',
    diet:'Herbívoro. Consume hierbas y hojas.',
    behavior:'Es cauteloso y suele buscar refugio.'
  },
  'Gallina':{
    type:'Ave doméstica',
    scientificName:'Gallus gallus domesticus',
    family:'Phasianidae',
    originHabitat:'Granjas y corrales.',
    diet:'Omnívora. Consume semillas, granos e insectos.',
    behavior:'Es social y busca alimento en el suelo.'
  },
  'Llama':{
    type:'Mamífero',
    scientificName:'Lama glama',
    family:'Camelidae',
    originHabitat:'Andes sudamericanos.',
    diet:'Herbívora. Consume pastos y hierbas.',
    behavior:'Es social y está adaptada a terrenos de altura.'
  },
  'Alpaca':{
    type:'Mamífero',
    scientificName:'Vicugna pacos',
    family:'Camelidae',
    originHabitat:'Pastizales y bofedales andinos.',
    diet:'Herbívora. Consume pastos.',
    behavior:'Es social y suele vivir en grupos.'
  },
  'Vicuña':{
    type:'Mamífero silvestre',
    scientificName:'Vicugna vicugna',
    family:'Camelidae',
    originHabitat:'Andes sudamericanos y zonas altoandinas.',
    diet:'Herbívora. Consume pastos.',
    behavior:'Es gregaria y permanece alerta.'
  },
  'Cóndor andino':{
    type:'Ave',
    scientificName:'Vultur gryphus',
    family:'Cathartidae',
    originHabitat:'Cordillera de los Andes.',
    diet:'Carroñero. Consume animales muertos.',
    behavior:'Planea aprovechando las corrientes de aire.'
  },
  'Oso de anteojos':{
    type:'Mamífero',
    scientificName:'Tremarctos ornatus',
    family:'Ursidae',
    originHabitat:'Bosques andinos y bosques nublados.',
    diet:'Omnívoro. Consume frutos y plantas.',
    behavior:'Es generalmente solitario y puede trepar árboles.'
  },
  'Jaguar':{
    type:'Mamífero',
    scientificName:'Panthera onca',
    family:'Felidae',
    originHabitat:'Selvas, bosques y humedales de América.',
    diet:'Carnívoro. Consume diferentes animales.',
    behavior:'Es solitario y territorial.'
  },
  'Ronsoco':{
    type:'Mamífero',
    scientificName:'Hydrochoerus hydrochaeris',
    family:'Caviidae',
    originHabitat:'Humedales y riberas de Sudamérica.',
    diet:'Herbívoro. Consume pastos y plantas acuáticas.',
    behavior:'Es social y semiacuático.'
  },
  'Tucán':{
    type:'Ave',
    scientificName:UNKNOWN,
    family:'Ramphastidae',
    originHabitat:'Selvas tropicales y bosques húmedos.',
    diet:'Principalmente frugívoro.',
    behavior:'Vive y busca alimento entre los árboles.'
  },
  'Delfín rosado':{
    type:'Mamífero acuático',
    scientificName:'Inia geoffrensis',
    family:'Iniidae',
    originHabitat:'Ríos y lagunas de la cuenca amazónica.',
    diet:'Carnívoro. Consume principalmente peces.',
    behavior:'Utiliza la ecolocalización para orientarse.'
  },
  'Elefante':{
    type:'Mamífero',
    scientificName:UNKNOWN,
    family:'Elephantidae',
    originHabitat:'Sabanas y bosques de África y Asia.',
    diet:'Herbívoro.',
    behavior:'Es social y suele vivir en grupos familiares.'
  },
  'León':{
    type:'Mamífero',
    scientificName:'Panthera leo',
    family:'Felidae',
    originHabitat:'Sabanas y pastizales africanos.',
    diet:'Carnívoro.',
    behavior:'Vive en grupos sociales llamados manadas.'
  },
  'Tigre':{
    type:'Mamífero',
    scientificName:'Panthera tigris',
    family:'Felidae',
    originHabitat:'Bosques y otros hábitats asiáticos.',
    diet:'Carnívoro.',
    behavior:'Es generalmente solitario y territorial.'
  },
  'Mono':{
    type:'Mamífero',
    scientificName:UNKNOWN,
    family:UNKNOWN,
    originHabitat:'Bosques y selvas, según la especie.',
    diet:'Variable según la especie.',
    behavior:'Muchas especies son sociales y arborícolas.'
  },
  'Zorro':{
    type:'Mamífero',
    scientificName:UNKNOWN,
    family:'Canidae',
    originHabitat:'Bosques, praderas y otros ambientes.',
    diet:'Omnívoro.',
    behavior:'Suele ser cauteloso y adaptable.'
  },
  'Lobo':{
    type:'Mamífero',
    scientificName:'Canis lupus',
    family:'Canidae',
    originHabitat:'Bosques, tundras y praderas.',
    diet:'Carnívoro.',
    behavior:'Es social y puede vivir en manadas.'
  },
  'Venado':{
    type:'Mamífero',
    scientificName:UNKNOWN,
    family:'Cervidae',
    originHabitat:'Bosques y pastizales.',
    diet:'Herbívoro.',
    behavior:'Suele ser cauteloso y puede vivir en grupos.'
  },
  'Cerdo':{
    type:'Mamífero',
    scientificName:'Sus scrofa domesticus',
    family:'Suidae',
    originHabitat:'Granjas y entornos domésticos.',
    diet:'Omnívoro.',
    behavior:'Es social y tiene un olfato desarrollado.'
  },
  'Pato':{
    type:'Ave',
    scientificName:UNKNOWN,
    family:'Anatidae',
    originHabitat:'Lagos, ríos y humedales.',
    diet:'Variable según la especie.',
    behavior:'Suele permanecer cerca del agua.'
  }
}

function getAnimalKnowledge(name){
  return ANIMAL_KNOWLEDGE[name]||null
}

function visionDescription(detections,result){
  const name=result?.name||'elemento'
  const category=result?.category

  if(category==='Animal'){
    const knowledge=getAnimalKnowledge(name)

    if(knowledge){
      return `En la fotografía se observa ${getSpanishArticle(name)} ${name.toLowerCase()}. Es ${knowledge.type.toLowerCase()}. Su alimentación es ${knowledge.diet.toLowerCase()} ${knowledge.behavior}`
    }

    return `En la fotografía se observa un animal identificado como ${name.toLowerCase()}. La identificación se basa en el análisis visual y puede requerir confirmación.`
  }

  if(category==='Planta'){
    return `En la fotografía se observa una planta identificada como ${name.toLowerCase()}. La identificación visual puede requerir confirmación.`
  }

  if(category==='Insecto'){
    return `En la fotografía se observa ${getSpanishArticle(name)} ${name.toLowerCase()}. La identificación se basa en el análisis visual.`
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

  const elements=names.length===1
    ?names[0]
    :names.length===2
      ?`${names[0]} y ${names[1]}`
      :`${names.slice(0,-1).join(', ')} y ${names.at(-1)}`

  return `En la fotografía se observan ${elements}.`
}

// =====================================
// ANALYZE VISION AI
// =====================================

export async function analyzeVisionImage(image,onProgress){
  if(!image){
    throw new Error('No se recibió una fotografía.')
  }

  // Vision AI nunca inicia descargas por su cuenta.
  requireMobileCLIP()
  requireYOLO()

  const result=await identifyImage(image,onProgress)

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
    // YOLO permanece cargado para reutilizarlo.
    return detectObjectsInternal(imageElement,onProgress)
  })

  const personDetection=detections.find(
    item=>String(item.name).toLowerCase()==='person'
  )

  if(personDetection){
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
      description:'La fotografía muestra una persona. El sistema reconoce su presencia, pero no identifica su identidad ni determina características personales.'
    }
  }

  const relativeScore=Number(
    result.characteristics?.match(/[\d.]+/)?.[0]||0
  )

  const confidence=Math.max(
    0,
    Math.min(100,Math.round(relativeScore))
  )

  const knowledge=result.category==='Animal'
    ?getAnimalKnowledge(result.name)
    :null

  const isObject=result.category==='Objeto'

  const type=knowledge?.type||
    (isObject
      ?CANDIDATE_TYPES[result.name]||'Objeto'
      :result.type)

  const objectFunction=isObject
    ?CANDIDATE_FUNCTIONS[result.name]||UNKNOWN
    :UNKNOWN

  return {
    ...result,
    ...(knowledge||{}),
    type,
    function:knowledge?'No aplica.':objectFunction,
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
}

// =====================================
// PRECARGA PARA AI LAB
// =====================================

export async function preloadAnalyzerModel(id,onProgress){
  return runExclusive(async()=>{
    const report=info=>onProgress?.(info)

    if(id==='analyzer:yolo26n'){
      report({status:'loading'})

      try{
        const model=await getYoloModel(report)

        if(!model){
          yoloReady=false
          throw new Error('No se pudo preparar YOLO26n.')
        }

        yoloReady=true

        report({status:'ready',progress:100})
        return true
      }catch(error){
        yoloReady=false
        throw error
      }
    }

    if(id==='analyzer:mobileclip'){
      report({status:'loading'})

      try{
        const models=await getClassifier(report)

        // Embeddings de las 195 identificaciones.
        await getCandidateEmbeddings(models)

        // Embeddings de las 50 posibles razas de perros.
        await getDogBreedEmbeddings(models)

        mobileclipReady=true

        report({status:'ready',progress:100})
        return true
      }catch(error){
        mobileclipReady=false
        throw error
      }
    }

    throw new Error('Modelo de Analyzer desconocido: '+id)
  })
}

// =====================================
// LIBERAR YOLO MANUALMENTE
// =====================================

export async function closeYoloAnalyzer(){
  await runExclusive(async()=>{
    await releaseYoloModel()
    yoloReady=false
  })
}

// =====================================
// COMPATIBILIDAD CON PAGES.JSX
// =====================================

export async function closeAnalyzer(){
  // Se conserva esta función porque pages.jsx la utiliza.
  // No libera modelos compartidos ni provoca nuevas descargas.
  return true
}
