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

import {PLANTS} from './data/plants.js'
import {OBJECTS} from './data/objects.js'
import {INSECTS} from './data/insects.js'
import {ANIMALS} from './data/animals.js'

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

let mobileclipReady=false
let yoloReady=false

try{
  env.useBrowserCache=true
  env.backends.onnx.wasm.numThreads=1
}catch{}

function runExclusive(task){
  const execution=analyzerQueue.then(task,task)
  analyzerQueue=execution.catch(()=>{})
  return execution
}

async function disposeResource(resource){
  if(!resource)return
  try{
    if(typeof resource.dispose==='function')await resource.dispose()
    else if(typeof resource.release==='function')await resource.release()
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
// YOLO: DESCARGA EXCLUSIVA DE AI LAB
// =====================================

async function downloadYoloModel(onProgress){
  const response=await fetch(YOLO_URL)

  if(!response.ok){
    throw new Error(`No se pudo descargar YOLO. HTTP ${response.status}`)
  }

  const total=Number(response.headers.get('content-length'))||0

  if(!response.body){
    const blob=await response.blob()
    if(blob.size<1000000)throw new Error('El archivo YOLO está incompleto.')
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
        progress:total?Math.min(99,Math.round(received/total*100)):undefined
      })
    }
  }finally{
    reader.releaseLock()
  }

  const blob=new Blob(chunks,{type:'application/octet-stream'})
  if(blob.size<1000000)throw new Error('El archivo YOLO descargado está incompleto.')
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
        }
      }

      let model=null

      try{
        onProgress?.({status:'download',progress:0})
        const blob=await downloadYoloModel(onProgress)
        onProgress?.({status:'loading'})
        model=await loadYoloBlob(blob)

        try{
          await cache.put(YOLO_URL,new Response(blob,{
            headers:{'Content-Type':'application/octet-stream'}
          }))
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
// MOBILECLIP: AI LAB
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
    throw new Error('MobileCLIP S0 no está preparado. Ve a AI Lab y verifica ese modelo.')
  }
}

function requireYOLO(){
  if(!yoloReady||!yoloModel){
    throw new Error('YOLO26n no está preparado. Ve a AI Lab y verifica ese modelo.')
  }
}

// =====================================
// CANDIDATOS IMPORTADOS DESDE src/data
// =====================================

const CANDIDATES=[
  ...PLANTS,
  ...ANIMALS,
  ...INSECTS,
  ...OBJECTS
]

const CANDIDATE_MAP=new Map(CANDIDATES.map(item=>[item.label,item]))

// =====================================
// INFORMACIÓN CIENTÍFICA DE 60 INSECTOS
// =====================================

const INSECT_KNOWLEDGE={
  'Mariposa':{
    scientificName:'Lepidoptera',
    family:'Varias familias',
    type:'Insecto lepidóptero',
    order:'Lepidoptera',
    originHabitat:'Jardines, praderas, bosques y otros ambientes terrestres.',
    diet:'Las orugas suelen consumir plantas; los adultos frecuentemente liban néctar.',
    behavior:'Presenta actividad diurna en muchas especies.',
    lifeCycle:'Metamorfosis completa: huevo, larva, pupa y adulto.',
    characteristics:'Posee cuatro alas generalmente cubiertas de escamas.'
  },
  'Abeja':{
    scientificName:'Anthophila',
    family:'Apidae y otras familias',
    type:'Insecto himenóptero',
    order:'Hymenoptera',
    originHabitat:'Praderas, jardines, bosques y zonas con flores.',
    diet:'Néctar y polen.',
    behavior:'Muchas especies son polinizadoras; algunas viven en colonias.',
    lifeCycle:'Metamorfosis completa.',
    characteristics:'Tiene dos pares de alas y estructuras adaptadas para recolectar polen.'
  },
  'Hormiga':{
    scientificName:'Formicidae',
    family:'Formicidae',
    type:'Insecto himenóptero',
    order:'Hymenoptera',
    originHabitat:'Suelos, bosques, jardines y viviendas.',
    diet:'Variable: semillas, néctar, hongos y pequeños animales.',
    behavior:'Vive en colonias organizadas con división de tareas.',
    lifeCycle:'Metamorfosis completa.',
    characteristics:'Posee antenas acodadas y cintura estrecha.'
  },
  'Libélula':{
    scientificName:'Anisoptera',
    family:'Varias familias',
    type:'Insecto odonato',
    order:'Odonata',
    originHabitat:'Cerca de lagunas, ríos, estanques y humedales.',
    diet:'Depredadora de otros insectos.',
    behavior:'Es una voladora ágil y cazadora.',
    lifeCycle:'Metamorfosis incompleta; ninfas acuáticas.',
    characteristics:'Tiene ojos grandes y dos pares de alas fuertes.'
  },
  'Mariquita':{
    scientificName:'Coccinellidae',
    family:'Coccinellidae',
    type:'Insecto coleóptero',
    order:'Coleoptera',
    originHabitat:'Jardines, cultivos y vegetación.',
    diet:'Muchas especies consumen pulgones y otros pequeños insectos.',
    behavior:'Puede ayudar al control natural de plagas.',
    lifeCycle:'Metamorfosis completa.',
    characteristics:'Escarabajo pequeño, generalmente redondeado y con élitros coloreados.'
  },
  'Saltamontes':{
    scientificName:'Caelifera',
    family:'Varias familias',
    type:'Insecto ortóptero',
    order:'Orthoptera',
    originHabitat:'Praderas, campos, pastizales y zonas con vegetación.',
    diet:'Principalmente hojas y otras partes vegetales.',
    behavior:'Salta usando sus patas posteriores desarrolladas.',
    lifeCycle:'Metamorfosis incompleta.',
    characteristics:'Posee patas traseras adaptadas para saltar.'
  },
  'Mosquito':{
    scientificName:'Culicidae',
    family:'Culicidae',
    type:'Insecto díptero',
    order:'Diptera',
    originHabitat:'Ambientes húmedos y lugares con agua donde se desarrollan las larvas.',
    diet:'Las larvas consumen microorganismos; los adultos obtienen sustancias azucaradas. En algunas especies las hembras necesitan sangre.',
    behavior:'Vuela y muchas especies presentan actividad al anochecer o durante la noche.',
    lifeCycle:'Metamorfosis completa; huevo, larva, pupa y adulto.',
    characteristics:'Tiene un par de alas y piezas bucales especializadas.'
  },
  'Escarabajo':{
    scientificName:'Coleoptera',
    family:'Varias familias',
    type:'Insecto coleóptero',
    order:'Coleoptera',
    originHabitat:'Suelos, bosques, cultivos y ambientes acuáticos o terrestres.',
    diet:'Muy variable según la especie.',
    behavior:'Puede ser herbívoro, depredador, descomponedor o polinizador.',
    lifeCycle:'Metamorfosis completa.',
    characteristics:'Sus alas delanteras forman cubiertas endurecidas llamadas élitros.'
  },
  'Polilla':{
    scientificName:'Lepidoptera',
    family:'Varias familias',
    type:'Insecto lepidóptero',
    order:'Lepidoptera',
    originHabitat:'Bosques, jardines, campos y ambientes urbanos.',
    diet:'Las larvas suelen consumir plantas; los adultos pueden alimentarse de néctar u otras sustancias.',
    behavior:'Muchas especies tienen actividad nocturna.',
    lifeCycle:'Metamorfosis completa.',
    characteristics:'Tiene alas cubiertas de escamas.'
  },
  'Mantis':{
    scientificName:'Mantodea',
    family:'Varias familias',
    type:'Insecto mantodeo',
    order:'Mantodea',
    originHabitat:'Vegetación, jardines, matorrales y bosques.',
    diet:'Depredadora de otros insectos y pequeños artrópodos.',
    behavior:'Espera inmóvil y captura presas con sus patas delanteras.',
    lifeCycle:'Metamorfosis incompleta.',
    characteristics:'Posee patas delanteras raptoras y cabeza móvil.'
  },
  'Avispa':{
    scientificName:'Vespidae y otras familias',
    family:'Vespidae y otras familias',
    type:'Insecto himenóptero',
    order:'Hymenoptera',
    originHabitat:'Bosques, jardines, campos y zonas urbanas.',
    diet:'Néctar, otros insectos y alimentos variados según la especie.',
    behavior:'Algunas especies son solitarias y otras forman colonias.',
    lifeCycle:'Metamorfosis completa.',
    characteristics:'Tiene cintura estrecha y, en muchas especies, aguijón.'
  },
  'Grillo':{
    scientificName:'Gryllidae',
    family:'Gryllidae',
    type:'Insecto ortóptero',
    order:'Orthoptera',
    originHabitat:'Pastizales, jardines, hojarasca y zonas húmedas.',
    diet:'Omnívoro; consume vegetación y pequeños organismos.',
    behavior:'Muchas especies producen sonidos mediante estridulación.',
    lifeCycle:'Metamorfosis incompleta.',
    characteristics:'Posee antenas largas y patas posteriores adaptadas para saltar.'
  },
  'Luciérnaga':{
    scientificName:'Lampyridae',
    family:'Lampyridae',
    type:'Insecto coleóptero',
    order:'Coleoptera',
    originHabitat:'Praderas, bosques y zonas húmedas.',
    diet:'Variable; las larvas de muchas especies son depredadoras.',
    behavior:'Produce señales luminosas para comunicarse.',
    lifeCycle:'Metamorfosis completa.',
    characteristics:'Posee órganos productores de luz en muchas especies.'
  },
  'Termita':{
    scientificName:'Isoptera',
    family:'Varias familias',
    type:'Insecto blatodeo social',
    order:'Blattodea',
    originHabitat:'Suelos, madera y ambientes cálidos o húmedos.',
    diet:'Celulosa de madera y material vegetal.',
    behavior:'Forma colonias con castas y división de tareas.',
    lifeCycle:'Metamorfosis incompleta.',
    characteristics:'Vive en sociedades organizadas.'
  },
  'Pulga':{
    scientificName:'Siphonaptera',
    family:'Varias familias',
    type:'Insecto sifonáptero',
    order:'Siphonaptera',
    originHabitat:'Asociada a mamíferos y aves, en sus nidos o lugares de descanso.',
    diet:'Los adultos consumen sangre de hospedadores.',
    behavior:'No tiene alas y se desplaza mediante saltos.',
    lifeCycle:'Metamorfosis completa.',
    characteristics:'Tiene cuerpo comprimido lateralmente y patas posteriores fuertes.'
  },
  'Piojo':{
    scientificName:'Phthiraptera',
    family:'Varias familias',
    type:'Insecto ftiráptero',
    order:'Phthiraptera',
    originHabitat:'Vive sobre aves o mamíferos hospedadores.',
    diet:'Depende de la especie; puede consumir sangre, plumas o restos de piel.',
    behavior:'Permanece asociado a su hospedador.',
    lifeCycle:'Metamorfosis incompleta.',
    characteristics:'Es pequeño, sin alas y con patas adaptadas para sujetarse.'
  },
  'Cucaracha':{
    scientificName:'Blattodea',
    family:'Varias familias',
    type:'Insecto blatodeo',
    order:'Blattodea',
    originHabitat:'Ambientes cálidos, grietas, hojarasca y espacios urbanos.',
    diet:'Omnívora y oportunista.',
    behavior:'Muchas especies tienen actividad nocturna.',
    lifeCycle:'Metamorfosis incompleta.',
    characteristics:'Tiene cuerpo aplanado y antenas largas.'
  },
  'Cigarra':{
    scientificName:'Cicadidae',
    family:'Cicadidae',
    type:'Insecto hemíptero',
    order:'Hemiptera',
    originHabitat:'Árboles y arbustos en diversos ambientes.',
    diet:'Las ninfas y adultos extraen savia de las plantas.',
    behavior:'Los machos de muchas especies producen sonidos fuertes.',
    lifeCycle:'Metamorfosis incompleta.',
    characteristics:'Tiene ojos prominentes y alas membranosas.'
  },
  'Gorgojo':{
    scientificName:'Curculionoidea',
    family:'Curculionidae y otras familias',
    type:'Insecto coleóptero',
    order:'Coleoptera',
    originHabitat:'Cultivos, semillas, granos y vegetación.',
    diet:'Plantas, semillas y tejidos vegetales.',
    behavior:'Muchas especies se alimentan de plantas.',
    lifeCycle:'Metamorfosis completa.',
    characteristics:'Muchos presentan rostro alargado y antenas acodadas.'
  },
  'Ciervo volante':{
    scientificName:'Lucanidae',
    family:'Lucanidae',
    type:'Insecto coleóptero',
    order:'Coleoptera',
    originHabitat:'Bosques con madera en descomposición.',
    diet:'Las larvas consumen madera descompuesta; los adultos pueden consumir savia.',
    behavior:'Los machos de algunas especies usan mandíbulas grandes en disputas.',
    lifeCycle:'Metamorfosis completa.',
    characteristics:'Algunas especies tienen mandíbulas muy desarrolladas.'
  },
  'Escarabajo pelotero':{
    scientificName:'Scarabaeinae',
    family:'Scarabaeidae',
    type:'Insecto coleóptero',
    order:'Coleoptera',
    originHabitat:'Pastizales, bosques y suelos con materia orgánica.',
    diet:'Excrementos y materia orgánica.',
    behavior:'Entierra materia orgánica y contribuye al reciclaje de nutrientes.',
    lifeCycle:'Metamorfosis completa.',
    characteristics:'Muchas especies forman bolas de estiércol.'
  },
  'Insecto hoja':{
    scientificName:'Phylliidae',
    family:'Phylliidae',
    type:'Insecto fasmídeo',
    order:'Phasmatodea',
    originHabitat:'Vegetación de bosques tropicales.',
    diet:'Hojas.',
    behavior:'Se camufla imitando hojas.',
    lifeCycle:'Metamorfosis incompleta.',
    characteristics:'Su cuerpo tiene apariencia de hoja.'
  },
  'Insecto palo':{
    scientificName:'Phasmatodea',
    family:'Varias familias',
    type:'Insecto fasmídeo',
    order:'Phasmatodea',
    originHabitat:'Arbustos, árboles y vegetación.',
    diet:'Hojas.',
    behavior:'Permanece inmóvil para confundirse con ramas.',
    lifeCycle:'Metamorfosis incompleta.',
    characteristics:'Tiene cuerpo alargado semejante a una rama.'
  },
  'Bicho palo':{
    scientificName:'Phasmatodea',
    family:'Varias familias',
    type:'Insecto fasmídeo',
    order:'Phasmatodea',
    originHabitat:'Vegetación y bosques.',
    diet:'Hojas.',
    behavior:'Utiliza el camuflaje para evitar depredadores.',
    lifeCycle:'Metamorfosis incompleta.',
    characteristics:'Tiene cuerpo delgado y alargado.'
  },
  'Mosca doméstica':{
    scientificName:'Musca domestica',
    family:'Muscidae',
    type:'Insecto díptero',
    order:'Diptera',
    originHabitat:'Ambientes urbanos, rurales y lugares con materia orgánica.',
    diet:'Sustancias orgánicas líquidas o disueltas.',
