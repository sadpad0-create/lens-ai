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
  'Salivazo':{
    scientificName:'Cercopoidea',
    family:'Cercopidae y otras familias',
    type:'Insecto hemíptero',
    order:'Hemiptera',
    originHabitat:'Pastos, cultivos y otras plantas.',
    diet:'Savia vegetal.',
    behavior:'Las ninfas producen espuma protectora sobre las plantas.',
    lifeCycle:'Metamorfosis incompleta.',
    characteristics:'Las ninfas suelen quedar cubiertas por una espuma similar a saliva.'
  },
  'Membrácido':{
    scientificName:'Membracidae',
    family:'Membracidae',
    type:'Insecto hemíptero',
    order:'Hemiptera',
    originHabitat:'Árboles, arbustos y otras plantas.',
    diet:'Savia vegetal.',
    behavior:'Algunas especies mantienen asociaciones con hormigas.',
    lifeCycle:'Metamorfosis incompleta.',
    characteristics:'Presenta un pronoto con formas y prolongaciones variadas.'
  },
  'Cochinilla':{
    scientificName:'Coccoidea',
    family:'Varias familias',
    type:'Insecto hemíptero',
    order:'Hemiptera',
    originHabitat:'Hojas, tallos y raíces de plantas.',
    diet:'Savia vegetal.',
    behavior:'Muchas especies permanecen adheridas a la planta.',
    lifeCycle:'Desarrollo variable según el grupo.',
    characteristics:'Muchas hembras tienen aspecto de escama.'
  },
  'Mosca blanca':{
    scientificName:'Aleyrodidae',
    family:'Aleyrodidae',
    type:'Insecto hemíptero',
    order:'Hemiptera',
    originHabitat:'Hojas de plantas y cultivos.',
    diet:'Savia vegetal.',
    behavior:'Los adultos vuelan en grupo cuando la planta es perturbada.',
    lifeCycle:'Desarrollo con etapas juveniles adheridas a las hojas.',
    characteristics:'Es pequeña y suele tener alas blanquecinas.'
  },
  'Minador de hojas':{
    scientificName:'Varias especies',
    family:'Varias familias',
    type:'Insecto minador',
    order:'Diptera, Lepidoptera o Coleoptera según la especie',
    originHabitat:'Hojas de plantas y cultivos.',
    diet:'Los estados larvarios consumen tejidos internos de las hojas.',
    behavior:'Forma galerías o minas en el interior de las hojas.',
    lifeCycle:'Variable según la especie.',
    characteristics:'Se reconoce por las galerías que pueden aparecer en las hojas.'
  },
  'Chinche de calabaza':{
    scientificName:'Anasa tristis',
    family:'Coreidae',
    type:'Insecto hemíptero',
    order:'Hemiptera',
    originHabitat:'Cultivos de cucurbitáceas.',
    diet:'Savia y tejidos de plantas de la familia de las calabazas.',
    behavior:'Se alimenta de hojas y tallos.',
    lifeCycle:'Metamorfosis incompleta.',
    characteristics:'Tiene cuerpo alargado y piezas bucales succionadoras.'
  },
  'Chinche apestosa':{
    scientificName:'Pentatomidae',
    family:'Pentatomidae',
    type:'Insecto hemíptero',
    order:'Hemiptera',
    originHabitat:'Cultivos, jardines y vegetación.',
    diet:'Variable; muchas especies consumen savia o semillas y otras son depredadoras.',
    behavior:'Puede liberar sustancias olorosas como defensa.',
    lifeCycle:'Metamorfosis incompleta.',
    characteristics:'Muchas especies tienen cuerpo con forma de escudo.'
  },
  'Chinche de cama':{
    scientificName:'Cimex lectularius',
    family:'Cimicidae',
    type:'Insecto hemíptero',
    order:'Hemiptera',
    originHabitat:'Refugios cercanos a los lugares donde descansan sus hospedadores.',
    diet:'Sangre.',
    behavior:'Suele permanecer escondida y alimentarse durante la noche.',
    lifeCycle:'Metamorfosis incompleta.',
    characteristics:'Tiene cuerpo pequeño, ovalado y aplanado.'
  },
  'Escarabajo estafilínido':{
    scientificName:'Staphylinidae',
    family:'Staphylinidae',
    type:'Insecto coleóptero',
    order:'Coleoptera',
    originHabitat:'Suelos, hojarasca y materia orgánica.',
    diet:'Variable; muchas especies son depredadoras.',
    behavior:'Se desplaza rápidamente entre restos vegetales.',
    lifeCycle:'Metamorfosis completa.',
    characteristics:'Tiene élitros cortos que dejan expuesta parte del abdomen.'
  },
  'Escarabajo terrestre':{
    scientificName:'Carabidae',
    family:'Carabidae',
    type:'Insecto coleóptero',
    order:'Coleoptera',
    originHabitat:'Suelos, campos, bosques y jardines.',
    diet:'Muchas especies son depredadoras de otros invertebrados.',
    behavior:'Suele desplazarse por el suelo.',
    lifeCycle:'Metamorfosis completa.',
    characteristics:'Tiene patas adaptadas para correr.'
  },
  'Escarabajo longicornio':{
    scientificName:'Cerambycidae',
    family:'Cerambycidae',
    type:'Insecto coleóptero',
    order:'Coleoptera',
    originHabitat:'Bosques y zonas con árboles.',
    diet:'Las larvas suelen alimentarse de madera o tejidos vegetales.',
    behavior:'Muchas larvas viven dentro de troncos o ramas.',
    lifeCycle:'Metamorfosis completa.',
    characteristics:'Destaca por sus antenas largas.'
  },
  'Escarabajo joya':{
    scientificName:'Buprestidae',
    family:'Buprestidae',
    type:'Insecto coleóptero',
    order:'Coleoptera',
    originHabitat:'Bosques, árboles y vegetación.',
    diet:'Las larvas suelen desarrollarse en tejidos vegetales; los adultos pueden consumir hojas.',
    behavior:'Algunas especies presentan colores metálicos.',
    lifeCycle:'Metamorfosis completa.',
    characteristics:'Puede tener brillo metálico intenso.'
  },
  'Escarabajo vesicante':{
    scientificName:'Meloidae',
    family:'Meloidae',
    type:'Insecto coleóptero',
    order:'Coleoptera',
    originHabitat:'Praderas, campos y vegetación.',
    diet:'Variable según la fase de vida y especie.',
    behavior:'Algunas especies producen sustancias defensivas.',
    lifeCycle:'Metamorfosis completa.',
    characteristics:'Pertenece a una familia de escarabajos con defensas químicas.'
  },
  'Escarabajo soldado':{
    scientificName:'Cantharidae',
    family:'Cantharidae',
    type:'Insecto coleóptero',
    order:'Coleoptera',
    originHabitat:'Flores, praderas y vegetación.',
    diet:'Los adultos pueden consumir néctar y pequeños insectos.',
    behavior:'Frecuenta flores y puede actuar como depredador.',
    lifeCycle:'Metamorfosis completa.',
    characteristics:'Suele tener cuerpo alargado y élitros relativamente blandos.'
  }
}

function getInsectKnowledge(name){
  return INSECT_KNOWLEDGE[name]||null
}

// =====================================
// EMBEDDINGS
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
