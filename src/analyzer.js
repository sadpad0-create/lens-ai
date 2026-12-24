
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

let detector = null
let detectorPromise = null
let descriptionPromise = null

async function getDetector(){
  if(detector)return detector

  if(!detectorPromise){
    detectorPromise=(async()=>{
      const model=await YOLO.from_pretrained(
        'unileon-robotics/YOLO26-ONNX',
        {
          modelPath:YOLO_URL,
          task:'detect'
        }
      )

      detector=model
      return model
    })().catch(error=>{
      detectorPromise=null
      throw error
    })
  }

  return detectorPromise
}

async function getDescriptionModel(onProgress){
  if(!descriptionPromise){
    descriptionPromise=(async()=>{
      const processor=await AutoProcessor.from_pretrained(
        VLM_ID,
        {progress_callback:onProgress}
      )

      const model=await AutoModelForVision2Seq.from_pretrained(
        VLM_ID,
        {
          device:'wasm',
          dtype:{
            embed_tokens:'q8',
            vision_encoder:'q4',
            decoder_model_merged:'q4'
          },
          progress_callback:onProgress
        }
      )

      return {processor,model}
    })().catch(error=>{
      descriptionPromise=null
      throw error
    })
  }

  return descriptionPromise
}

export async function detectObjects(image){
  const model=await getDetector()
  return model.predict(image)
}

async function generateImageText(
  image,
  instruction,
  onProgress,
  maxTokens=320
){
  const {processor,model}=await getDescriptionModel(onProgress)

  const inputImage=await load_image(image)

  const messages=[{
    role:'user',
    content:[
      {type:'image',image:inputImage},
      {type:'text',text:instruction}
    ]
  }]

  const prompt=processor.apply_chat_template(
    messages,
    {add_generation_prompt:true}
  )

  const inputs=await processor(
    prompt,
    {images:inputImage}
  )

  const output=await model.generate({
    ...inputs,
    max_new_tokens:maxTokens,
    do_sample:false
  })

  const decoded=processor.batch_decode(
    output,
    {skip_special_tokens:true}
  )

  return decoded?.[0]||''
}

export async function describeImage(image,onProgress){
  const prompt=`
Describe the main objects in this image.
Explain their visible characteristics clearly.
Do not invent details.
`

  const text=await generateImageText(
    image,
    prompt,
    onProgress,
    180
  )

  return translateText(text)
}

const UNKNOWN='No reconocido(a)'

function extractJSON(text){
  if(!text)return null

  const cleaned=text
    .replace(/```json/gi,'')
    .replace(/```/g,'')
    .trim()

  const start=cleaned.indexOf('{')
  const end=cleaned.lastIndexOf('}')

  if(start<0||end<=start)return null

  try{
    return JSON.parse(cleaned.slice(start,end+1))
  }catch{
    return null
  }
}

function safeField(value){
  if(typeof value!=='string')return UNKNOWN

  const result=value.trim()

  if(!result)return UNKNOWN

  const lower=result.toLowerCase()

  if(
    lower==='unknown'||
    lower==='not recognized'||
    lower==='not identified'||
    lower==='n/a'||
    lower==='null'||
    lower==='desconocido'||
    lower==='no reconocido'
  ){
    return UNKNOWN
  }

  return result
}

export async function identifyImage(image,onProgress){
  const instruction=`
Analiza esta fotografía como un especialista en identificación visual.

Identifica principalmente UNA sola cosa: el elemento más importante y visible.

Primero determina su categoría:
"Planta", "Animal", "Insecto" u "Objeto".

Después completa los campos que correspondan.

Si es una PLANTA:
- nombre común
- nombre científico
- familia botánica
- origen o hábitat
- características visibles y generales
- cuidados básicos

Si es un ANIMAL o INSECTO:
- nombre común
- nombre científico
- familia
- hábitat
- alimentación
- comportamiento
- características

Si es un OBJETO:
- nombre
- tipo
- marca, únicamente si es visible y reconocible
- modelo, únicamente si es visible y reconocible
- material
- función
- características

No inventes marcas, modelos, especies ni datos.
No confundas una posibilidad con una identificación segura.
Si no puedes identificar un dato, escribe exactamente "No reconocido(a)".

La descripción debe estar en español natural del Perú.
Usa frases breves, claras y útiles.

Devuelve ÚNICAMENTE un objeto JSON válido.
Todos los valores deben ser cadenas de texto.

Formato:
{
  "category": "",
  "name": "",
  "scientificName": "",
  "family": "",
  "type": "",
  "brand": "",
  "model": "",
  "originHabitat": "",
  "material": "",
  "function": "",
  "diet": "",
  "behavior": "",
  "characteristics": "",
  "care": "",
  "description": ""
}
`

  const raw=await generateImageText(
    image,
    instruction,
    onProgress,
    320
  )

  const parsed=extractJSON(raw)

  if(!parsed){
    throw new Error(
      'El modelo no pudo generar una identificación válida. Intenta con otra fotografía más clara.'
    )
  }

  return {
    category:safeField(parsed.category),
    name:safeField(parsed.name),
    scientificName:safeField(parsed.scientificName),
    family:safeField(parsed.family),
    type:safeField(parsed.type),
    brand:safeField(parsed.brand),
    model:safeField(parsed.model),
    originHabitat:safeField(parsed.originHabitat),
    material:safeField(parsed.material),
    function:safeField(parsed.function),
    diet:safeField(parsed.diet),
    behavior:safeField(parsed.behavior),
    characteristics:safeField(parsed.characteristics),
    care:safeField(parsed.care),
    description:safeField(parsed.description)
  }
}

export function closeAnalyzer(){
  if(detector){
    detector=null
    detectorPromise=null
  }
}
