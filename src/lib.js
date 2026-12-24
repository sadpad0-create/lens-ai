
import {createContext,useContext} from 'react'

export const App=createContext()
export const useApp=()=>useContext(App)

let dbPromise=null

const open=()=>{
  if(dbPromise)return dbPromise

  dbPromise=new Promise((ok,no)=>{
    const r=indexedDB.open('lens-ai',1)

    r.onupgradeneeded=()=>{
      if(!r.result.objectStoreNames.contains('h')){
        r.result.createObjectStore('h',{keyPath:'id'})
      }
    }

    r.onsuccess=()=>{
      const d=r.result

      d.onversionchange=()=>{
        d.close()
        dbPromise=null
      }

      ok(d)
    }

    r.onerror=()=>{
      dbPromise=null
      no(r.error)
    }
  })

  return dbPromise
}

async function tx(mode,fn){
  const d=await open()

  return new Promise((ok,no)=>{
    let settled=false

    const finish=(callback,value)=>{
      if(settled)return
      settled=true
      callback(value)
    }

    try{
      const t=d.transaction('h',mode)
      const request=fn(t.objectStore('h'))

      t.oncomplete=()=>{
        finish(ok,request?.result)
      }

      t.onerror=()=>{
        finish(no,t.error)
      }

      t.onabort=()=>{
        finish(no,t.error||new Error('Transaction aborted'))
      }
    }catch(e){
      finish(no,e)
    }
  })
}

export const db={
  all:async()=>(await tx('readonly',s=>s.getAll())).reverse(),
  put:v=>tx('readwrite',s=>s.put(v)),
  del:id=>tx('readwrite',s=>s.delete(id)),
  clear:()=>tx('readwrite',s=>s.clear())
}

export function thumb(src){
  const w=src.videoWidth||src.naturalWidth
  const h=src.videoHeight||src.naturalHeight
  const c=document.createElement('canvas')

  c.width=320
  c.height=320*h/w

  c.getContext('2d').drawImage(src,0,0,c.width,c.height)

  return new Promise(ok=>c.toBlob(ok,'image/jpeg',.7))
}

const WASM='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm'
const M='https://storage.googleapis.com/mediapipe-models/'

export const MP={
  objects:M+'object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite',
  gestures:M+'gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task'
}

export const clsId=q=>q==='high'
  ?'Xenova/vit-base-patch16-224'
  :'Xenova/mobilevit-small'

export const status={}
const subs=new Set()

export const setStatus=(k,p)=>{
  const next={mem:0,...status[k],...p}
  const previous=status[k]

  if(previous&&Object.keys(next).every(
    key=>Object.is(next[key],previous[key])
  )&&Object.keys(previous).every(
    key=>Object.is(previous[key],next[key])
  ))return

  status[k]=next

  const snapshot={...status}
  subs.forEach(f=>f(snapshot))
}

const mem=(k,d)=>setStatus(k,{
  mem:Math.max(0,(status[k]?.mem||0)+d),
  phase:null
})

export const onStatus=f=>{
  subs.add(f)
  return ()=>subs.delete(f)
}

const LANGS=['spa','eng','por','fra']

const keys=async n=>window.caches&&await caches.has(n)
  ?(await(await caches.open(n)).keys()).map(r=>r.url)
  :[]

function idb(mode,fn){
  return new Promise(async ok=>{
    try{
      if(!(await indexedDB.databases?.())?.some(d=>d.name==='keyval-store')){
        return ok(null)
      }

      const r=indexedDB.open('keyval-store')

      r.onerror=()=>ok(null)

      r.onsuccess=()=>{
        const d=r.result

        try{
          if(!d.objectStoreNames.contains('keyval')){
            d.close()
            return ok(null)
          }

          const t=d.transaction('keyval',mode)
          const q=fn(t.objectStore('keyval'))

          t.oncomplete=()=>{
            d.close()
            ok(q?.result)
          }

          t.onerror=t.onabort=()=>{
            d.close()
            ok(null)
          }
        }catch{
          d.close()
          ok(null)
        }
      }
    }catch{
      ok(null)
    }
  })
}

export async function inventory(){
  const [mp,a,b,cdn,tess]=await Promise.all([
    keys('lens-models'),
    keys('lens-hf'),
    keys('transformers-cache'),
    keys('lens-cdn'),
    idb('readonly',s=>s.getAllKeys())
  ])

  const hf=[...a,...b]
  const has=x=>cdn.some(u=>u.includes(x))

  const disk={
    objects:mp.includes(MP.objects),
    gestures:mp.includes(MP.gestures)
  }

  for(const q of ['fast','high']){
    disk['classifier:'+q]=hf.some(u=>
      u.includes(clsId(q)+'/')&&u.includes('.onnx')
    )
  }

  for(const l of LANGS){
    disk['ocr:'+l]=!!tess?.includes(`./${l}.traineddata`)
  }

  const offline={}

  for(const k in disk){
    offline[k]=disk[k]&&(
      k.startsWith('ocr')
        ?has('tesseract.js-core')&&has('worker.min.js')
        :k.startsWith('classifier')
          ?has('ort-wasm')
          :has('vision_wasm')
    )
  }

  return {disk,offline}
}

export async function wipeData(){
  await db.clear()

  // Cerrar el traductor antes de limpiar recursos
  await closeTranslator()

  for(const n of await window.caches?.keys()||[]){
    if(n==='lens-models'||n==='lens-hf'){
      await caches.delete(n)
    }
  }

  if(await window.caches?.has('transformers-cache')){
    const c=await caches.open('transformers-cache')

    for(const r of await c.keys()){
      if(['fast','high'].some(q=>r.url.includes(clsId(q)+'/'))){
        await c.delete(r)
      }

      if(
        r.url.includes('opus-mt-es-en')||
        r.url.includes('opus-mt-en-es')
      ){
        await c.delete(r)
      }
    }
  }

  await idb('readwrite',s=>{
    LANGS.forEach(l=>s.delete(`./${l}.traineddata`))
  })

  for(const k in status){
    setStatus(k,{ok:false,error:false})
  }
}

async function modelBytes(url){
  const c=window.caches&&await caches.open('lens-models')
  let r=c&&await c.match(url)

  if(!r){
    setStatus(url===MP.objects?'objects':'gestures',{phase:'downloading'})

    r=await fetch(url)

    if(!r.ok)throw new Error('HTTP '+r.status)

    if(c)await c.put(url,r.clone()).catch(()=>{})
  }

  return new Uint8Array(await r.arrayBuffer())
}

export async function loadTask(kind,runningMode='VIDEO'){
  setStatus(kind,{phase:'loading',error:false})

  try{
    const v=await import('@mediapipe/tasks-vision')
    const buf=await modelBytes(MP[kind])

    setStatus(kind,{phase:'loading'})

    const files=await v.FilesetResolver.forVisionTasks(WASM)

    const make=delegate=>{
      const o={
        baseOptions:{
          modelAssetBuffer:buf.slice(),
          delegate
        },
        runningMode
      }

      return kind==='objects'
        ?v.ObjectDetector.createFromOptions(files,{
          ...o,
          scoreThreshold:.3,
          maxResults:20
        })
        :v.GestureRecognizer.createFromOptions(files,{
          ...o,
          numHands:2
        })
    }

    const task=await make('GPU').catch(()=>make('CPU'))

    mem(kind,1)

    let closed=false

    return {
      task,
      HAND:v.GestureRecognizer.HAND_CONNECTIONS,
      close:()=>{
        if(closed)return
        closed=true

        try{
          task.close()
        }finally{
          mem(kind,-1)
        }
      }
    }
  }catch(e){
    setStatus(kind,{phase:null,error:true})
    throw e
  }
}

export async function loadClassifier(quality,onProgress){
  const id='classifier:'+quality

  try{
    const {disk}=await inventory()

    setStatus(id,{
      phase:disk[id]?'loading':'downloading',
      progress:0,
      error:false
    })

    const {pipeline,env}=await import('@huggingface/transformers')

    env.allowRemoteModels=true
    env.useBrowserCache=true
    env.useCustomCache=false

    const p=await pipeline(
      'image-classification',
      clsId(quality),
      {
        dtype:quality==='high'?'q8':'fp32',

        progress_callback:info=>{
          if(info.status==='initiate'||info.status==='download'){
            setStatus(id,{phase:'downloading'})
          }

          if(info.status==='progress_total'){
            const progress=Math.round(info.progress||0)

            setStatus(id,{
              phase:progress>=100?'loading':'downloading',
              progress
            })

            onProgress?.(progress)
          }

          if(info.status==='ready'){
            setStatus(id,{
              phase:'loading',
              progress:100
            })

            onProgress?.(100)
          }
        }
      }
    )

    mem(id,1)

    let closed=false

    return {
      run:async url=>{
        if(closed)throw new Error('Classifier is closed')

        try{
          const out=await p(url,{top_k:5})

          setStatus(id,{
            ok:true,
            error:false
          })

          return out
        }catch(e){
          setStatus(id,{error:true})
          throw e
        }
      },

      close:async()=>{
        if(closed)return
        closed=true

        try{
          await p.dispose()
        }finally{
          mem(id,-1)
        }
      }
    }
  }catch(e){
    setStatus(id,{
      phase:null,
      error:true
    })

    throw e
  }
}

/* --------------------------------
   IMAGE SCANNER - OCR MEJORADO
--------------------------------- */

function cleanOcrText(value){
  return String(value||'')
    .replace(/\r/g,'')
    .replace(/[^\p{L}\p{N}\p{M}\p{P}\p{S}\s]/gu,' ')
    .replace(/[^\S\n]+/g,' ')
    .replace(/[ \t]*\n[ \t]*/g,'\n')
    .replace(/\n{3,}/g,'\n\n')
    .replace(/([^\p{L}\p{N}\p{M}])\1{3,}/gu,'')
    .trim()
}

async function sourceHeight(src){
  if(typeof src!=='string'){
    return src?.naturalHeight||src?.videoHeight||0
  }

  return new Promise(resolve=>{
    const image=new Image()

    image.onload=()=>resolve(image.naturalHeight)
    image.onerror=()=>resolve(0)
    image.src=src
  })
}

function extractMainText(data,height){
  const lines=data.lines||[]

  if(!lines.length){
    return cleanOcrText(data.text)
  }

  const valid=lines.filter(line=>{
    const confidence=Number(line.confidence??0)
    const box=line.bbox||{}
    const lineHeight=(box.y1||0)-(box.y0||0)

    // Elimina fragmentos de confianza muy baja
    if(confidence<38)return false

    // Ignora texto extremadamente pequeño
    if(height&&lineHeight>0&&lineHeight<height*.011){
      return false
    }

    const text=String(line.text||'').trim()

    if(!text)return false

    // Evita cadenas formadas casi exclusivamente por símbolos
    const letters=(text.match(/[\p{L}\p{N}]/gu)||[]).length

    if(letters<1)return false

    if(letters/text.length<.25)return false

    return true
  })

  const result=valid
    .map(line=>String(line.text||'').trim())
    .filter(Boolean)
    .join('\n')

  return cleanOcrText(result||data.text)
}

export async function loadOcr(lang,onPct){
  const id='ocr:'+lang

  try{
    const {disk}=await inventory()

    setStatus(id,{
      phase:disk[id]?'loading':'downloading',
      error:false
    })

    const {createWorker}=await import('tesseract.js')

    const w=await createWorker(lang,1,{
      logger:m=>{
        if(m.status==='recognizing text'){
          onPct?.(Math.round(m.progress*100))
        }

        if(m.status==='loading language model'){
          onPct?.(Math.round((m.progress||0)*100))
        }
      }
    })

    // Prioriza bloques de texto y conserva espacios
    await w.setParameters({
      preserve_interword_spaces:'1',
      tessedit_pageseg_mode:'6'
    })

    mem(id,1)

    let closed=false

    return {
      read:async src=>{
        if(closed)throw new Error('OCR worker is closed')

        const {data}=await w.recognize(src)
        const height=await sourceHeight(src)

        const result=extractMainText(data,height)

        setStatus(id,{
          ok:true,
          error:false
        })

        return result
      },

      readDetailed:async src=>{
        if(closed)throw new Error('OCR worker is closed')

        const {data}=await w.recognize(src)
        const height=await sourceHeight(src)

        const result=extractMainText(data,height)

        setStatus(id,{
          ok:true,
          error:false
        })

        return {
          text:result,
          confidence:data.confidence||0,
          words:data.words||[]
        }
      },

      close:async()=>{
        if(closed)return
        closed=true

        try{
          await w.terminate()
        }finally{
          mem(id,-1)
        }
      }
    }
  }catch(e){
    setStatus(id,{phase:null,error:true})
    throw e
  }
}

/* --------------------------------
   DETECCIÓN BÁSICA DE IDIOMA
--------------------------------- */

const languageWords={
  spa:[
    'el','la','los','las','de','que','y','en','un','una',
    'por','para','con','como','pero','muy','está','son'
  ],
  eng:[
    'the','and','that','this','you','your','with','for',
    'are','was','have','from','what','when','how','not'
  ],
  por:[
    'não','uma','para','com','que','você','como','está',
    'são','por','mais','mas','dos','das','uma'
  ],
  fra:[
    'les','des','une','dans','pour','avec','est','sont',
    'vous','que','qui','pas','sur','mais'
  ]
}

export function detectLanguage(text){
  const value=String(text||'').toLowerCase()

  if(!value.trim()){
    return {
      language:'unknown',
      confidence:0
    }
  }

  // Caracteres especialmente frecuentes en español
  if(/[¿¡ñáéíóúü]/i.test(value)){
    return {
      language:'spa',
      confidence:.85
    }
  }

  if(/[ãõç]/i.test(value)){
    return {
      language:'por',
      confidence:.8
    }
  }

  if(/[àâæêëîïôœùûÿ]/i.test(value)){
    return {
      language:'fra',
      confidence:.8
    }
  }

  const words=value.match(/\p{L}+/gu)||[]
  const scores={spa:0,eng:0,por:0,fra:0}

  for(const word of words){
    for(const lang in languageWords){
      if(languageWords[lang].includes(word)){
        scores[lang]++
      }
    }
  }

  const ranked=Object.entries(scores)
    .sort((a,b)=>b[1]-a[1])

  const total=ranked.reduce((sum,item)=>sum+item[1],0)

  if(!total){
    return {
      language:'unknown',
      confidence:0
    }
  }

  return {
    language:ranked[0][0],
    confidence:ranked[0][1]/total
  }
}

/* --------------------------------
   TRADUCCIÓN LOCAL ESPAÑOL - INGLÉS
--------------------------------- */

const TRANSLATION_MODELS={
  'spa-eng':'Xenova/opus-mt-es-en',
  'eng-spa':'Xenova/opus-mt-en-es'
}

let translatorInstance=null
let translatorModel=''
let translatorLoading=null
let translatorBusy=Promise.resolve()

async function releaseTranslator(){
  if(!translatorInstance)return

  const instance=translatorInstance

  translatorInstance=null
  translatorModel=''

  try{
    await instance.dispose()
  }catch{}
}

async function loadTranslator(pair,onProgress){
  const model=TRANSLATION_MODELS[pair]

  if(!model){
    throw new Error('Este par de idiomas todavía no está disponible.')
  }

  if(translatorInstance&&translatorModel===model){
    return translatorInstance
  }

  if(translatorLoading){
    await translatorLoading.catch(()=>{})
  }

  if(translatorInstance&&translatorModel!==model){
    await releaseTranslator()
  }

  const id='translation:'+pair

  translatorLoading=(async()=>{
    setStatus(id,{
      phase:'downloading',
      progress:0,
      error:false
    })

    const {pipeline,env}=await import('@huggingface/transformers')

    env.allowRemoteModels=true
    env.useBrowserCache=true
    env.useCustomCache=false

    const instance=await pipeline(
      'translation',
      model,
      {
        dtype:'q8',

        progress_callback:info=>{
          if(info.status==='download'||info.status==='initiate'){
            setStatus(id,{phase:'downloading'})
          }

          if(info.status==='progress'){
            const progress=Math.round(info.progress||0)

            setStatus(id,{
              phase:'downloading',
              progress
            })

            onProgress?.(progress)
          }

          if(info.status==='ready'){
            setStatus(id,{
              phase:'loading',
              progress:100
            })

            onProgress?.(100)
          }
        }
      }
    )

    translatorInstance=instance
    translatorModel=model

    setStatus(id,{
      phase:null,
      ok:true,
      error:false,
      progress:100
    })

    return instance
  })()

  try{
    return await translatorLoading
  }catch(e){
    setStatus(id,{
      phase:null,
      error:true
    })

    throw e
  }finally{
    translatorLoading=null
  }
}

export async function translateText(text,source,target,onProgress){
  const input=String(text||'').trim()

  if(!input)return ''

  if(source===target)return input

  const pair=`${source}-${target}`

  if(!TRANSLATION_MODELS[pair]){
    throw new Error('Traducción todavía no disponible para este idioma.')
  }

  // Evita cargar dos modelos o ejecutar traducciones a la vez
  const previous=translatorBusy

  let finish

  translatorBusy=new Promise(resolve=>{
    finish=resolve
  })

  await previous

  try{
    const instance=await loadTranslator(pair,onProgress)

    // Procesar párrafos por separado para reducir el uso de memoria
    const paragraphs=input.split(/\n+/)
    const translated=[]

    for(const paragraph of paragraphs){
      const part=paragraph.trim()

      if(!part){
        translated.push('')
        continue
      }

      const result=await instance(part,{
        max_new_tokens:256
      })

      translated.push(
        result?.[0]?.translation_text?.trim()||part
      )
    }

    return translated.join('\n')
  }finally{
    finish()
  }
}

export async function closeTranslator(){
  if(translatorLoading){
    await translatorLoading.catch(()=>{})
  }

  await translatorBusy.catch(()=>{})

  await releaseTranslator()
}

/* --------------------------------
   VERIFICACIÓN DE MODELOS
--------------------------------- */

export async function verify(id){
  const c=document.createElement('canvas')
  c.width=480
  c.height=200

  const g=c.getContext('2d')
  g.fillStyle='#fff'
  g.fillRect(0,0,480,200)
  g.fillStyle='#000'
  g.font='bold 90px sans-serif'
  g.fillText('HOLA 123',30,130)

  const [kind,v]=id.split(':')

  const m=await(
    kind==='classifier'
      ?loadClassifier(v)
      :kind==='ocr'
        ?loadOcr(v)
        :loadTask(kind)
  )

  try{
    if(kind==='classifier'){
      await m.run(c.toDataURL())
    }else if(kind==='ocr'){
      if(!/HOLA|123/i.test(await m.read(c))){
        throw new Error('ocr')
      }
    }else{
      m.task[
        kind==='objects'?'detectForVideo':'recognizeForVideo'
      ](c,performance.now())
    }

    setStatus(id,{
      ok:true,
      error:false
    })
  }catch(e){
    setStatus(id,{error:true})
    throw e
  }finally{
    await m.close()
  }
}
