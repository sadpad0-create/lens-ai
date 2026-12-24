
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
    key=>Object.is(next[key],previous[key])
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

const OCR_LANGS=['spa','eng','spa+eng']

const TRANSLATION_MODELS={
  'spa-eng':'Xenova/opus-mt-es-en',
  'eng-spa':'Xenova/opus-mt-en-es'
}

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
    disk['ocr:'+l]=!!tess?.some(k=>
      String(k).includes(`./${l}.traineddata`)
    )
  }

  disk['ocr:spa+eng']=disk['ocr:spa']&&disk['ocr:eng']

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

  for(const n of await window.caches?.keys()||[]){
    if(n==='lens-models'||n==='lens-hf'){
      await caches.delete(n)
    }
  }

  if(await window.caches?.has('transformers-cache')){
    const c=await caches.open('transformers-cache')

    for(const r of await c.keys()){
      if(
        ['fast','high'].some(q=>r.url.includes(clsId(q)+'/'))||
        Object.values(TRANSLATION_MODELS).some(m=>r.url.includes(m+'/'))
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

/* OCR: procesamiento y extracción inteligente */

function cleanOcrText(value){
  return String(value||'')
    .normalize('NFC')
    .replace(/\r/g,'')
    .split('\n')
    .map(line=>line
      .replace(/[^\p{L}\p{N}\p{M}\p{P}\s]/gu,' ')
      .replace(/[ \t]{2,}/g,' ')
      .trim()
    )
    .filter(line=>{
      if(!line)return false

      const letters=(line.match(/\p{L}/gu)||[]).length
      const numbers=(line.match(/\p{N}/gu)||[]).length
      const symbols=(line.match(/[^\p{L}\p{N}\s]/gu)||[]).length
      const words=line.match(/\p{L}+/gu)||[]

      if(letters+numbers===0)return false
      if(symbols>letters+numbers)return false

      if(/^\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}(\s+\d{1,2}:\d{2})?$/.test(line)){
        return false
      }

      if(line.length<=2&&!/^\d{3,}$/.test(line)){
        return false
      }

      if(words.length===1&&words[0].length<=2&&numbers===0){
        return false
      }

      if(/[a-záéíóúñ]{2,}\d+[a-záéíóúñ]+/i.test(line)){
        return false
      }

      const shortWords=words.filter(w=>w.length<=2).length

      if(words.length>=3&&shortWords/words.length>.65){
        return false
      }

      return true
    })
    .join('\n')
    .trim()
}

const OCR_COMMON_WORDS=new Set((
  'el la los las de del que y en un una es por para con como está son pero más también este esta así cómo tú yo nos ella él ellos mi tu su se me te lo le a al si porque cuando donde acostumbramos somos era fue ser estar hola mundo texto imagen título nombre fecha día año número información página leer escanear documento foto gracias buenos buenas sobre entre desde hasta todo toda todos todas the and that this is are was were of to in for with you your it not on from have has will what how who where when they we he she them their because but can hello world text image title name date number information page'
).split(/\s+/))

function lineQuality(line){
  const value=String(line.text||'').trim()
  if(!value)return false

  const letters=(value.match(/\p{L}/gu)||[]).length
  const digits=(value.match(/\p{N}/gu)||[]).length
  const symbols=(value.match(/[^\p{L}\p{N}\s]/gu)||[]).length
  const words=value.match(/\p{L}+/gu)||[]

  if(!letters&&!digits)return false
  if(symbols>letters+digits)return false

  const confidence=Number(line.confidence)

  if(Number.isFinite(confidence)&&confidence<42){
    return false
  }

  if(words.length===1&&words[0].length<=2&&!digits){
    return false
  }

  const suspicious=words.filter(word=>{
    const w=word.toLowerCase()

    if(w.length<=2)return true
    if(OCR_COMMON_WORDS.has(w))return false
    if(/\d/.test(w))return true
    if(/[bcdfghjklmnpqrstvwxyz]{5,}/i.test(w))return true

    return false
  }).length

  if(words.length>=2&&suspicious===words.length){
    return false
  }

  if(words.length>=3&&suspicious/words.length>.7){
    return false
  }

  return true
}

function extractMainText(data){
  const lines=data?.lines||[]

  if(!lines.length){
    return cleanOcrText(data?.text)
  }

  const heights=lines.map(line=>{
    const b=line.bbox||{}
    return Math.max(0,(b.y1||0)-(b.y0||0))
  }).filter(n=>n>0)

  const sorted=[...heights].sort((a,b)=>a-b)
  const median=sorted.length
    ?sorted[Math.floor(sorted.length/2)]
    :0

  const selected=lines.filter(line=>{
    if(!lineQuality(line))return false

    const b=line.bbox||{}
    const height=Math.max(0,(b.y1||0)-(b.y0||0))

    if(median&&height>0&&height<median*.25){
      const value=String(line.text||'').trim()
      if(value.length<4)return false
    }

    return true
  })

  const result=selected
    .map(line=>String(line.text||'').trim())
    .join('\n')

  return cleanOcrText(result)||cleanOcrText(data?.text)
}

async function prepareOcrImage(src){
  const image=await new Promise((resolve,reject)=>{
    const img=new Image()
    img.onload=()=>resolve(img)
    img.onerror=reject
    img.src=src
  })

  const originalWidth=image.naturalWidth
  const originalHeight=image.naturalHeight
  const maxSide=Math.max(originalWidth,originalHeight)

  const scale=Math.min(
    2.5,
    2200/maxSide,
    Math.max(1,1400/maxSide)
  )

  const canvas=document.createElement('canvas')
  canvas.width=Math.max(1,Math.round(originalWidth*scale))
  canvas.height=Math.max(1,Math.round(originalHeight*scale))

  const ctx=canvas.getContext('2d',{
    willReadFrequently:true
  })

  ctx.drawImage(image,0,0,canvas.width,canvas.height)

  const frame=ctx.getImageData(0,0,canvas.width,canvas.height)
  const pixels=frame.data

  for(let i=0;i<pixels.length;i+=4){
    const gray=
      pixels[i]*.299+
      pixels[i+1]*.587+
      pixels[i+2]*.114

    const value=Math.max(
      0,
      Math.min(255,(gray-128)*1.22+128)
    )

    pixels[i]=value
    pixels[i+1]=value
    pixels[i+2]=value
  }

  ctx.putImageData(frame,0,0)
  return canvas
}

function scoreOcr(data){
  const text=extractMainText(data)
  const confidence=Number(data?.confidence)||0
  const length=(text.match(/[\p{L}\p{N}]/gu)||[]).length
  const lines=text.split('\n').filter(Boolean).length

  return confidence+Math.min(length,180)*.08+lines*1.5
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
      }
    })

    try{
      await w.setParameters({
        preserve_interword_spaces:'1',
        tessedit_pageseg_mode:'6',
        user_defined_dpi:'300'
      })
    }catch{}

    mem(id,1)

    let closed=false

    async function recognizeBest(src){
      if(closed)throw new Error('OCR worker is closed')

      const enhanced=await prepareOcrImage(src)
      const first=await w.recognize(enhanced)

      if(closed)throw new Error('OCR worker is closed')

      let second=null

      try{
        await w.setParameters({
          tessedit_pageseg_mode:'11',
          preserve_interword_spaces:'1'
        })

        second=await w.recognize(src)

        await w.setParameters({
          tessedit_pageseg_mode:'6',
          preserve_interword_spaces:'1'
        })
      }catch{}

      const best=second&&scoreOcr(second.data)>scoreOcr(first.data)
        ?second.data
        :first.data

      return {
        text:extractMainText(best),
        confidence:Number(best.confidence)||0,
        words:(best.words||[])
          .filter(word=>
            Number(word.confidence)>=45&&
            String(word.text||'').trim().length>2
          )
          .map(word=>({
            text:word.text,
            confidence:word.confidence
          }))
      }
    }

    return {
      read:async src=>{
        const result=await recognizeBest(src)

        setStatus(id,{
          ok:true,
          error:false
        })

        return result.text
      },

      readDetailed:async src=>{
        const result=await recognizeBest(src)

        setStatus(id,{
          ok:true,
          error:false
        })

        return result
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
    setStatus(id,{
      phase:null,
      error:true
    })

    throw e
  }
}

/* Detección de idioma mejorada */

export function detectLanguage(text){
  const value=String(text||'')
    .toLowerCase()
    .normalize('NFC')

  if(!value.trim()){
    return {language:'spa',confidence:0}
  }

  const words=value.match(/\p{L}+/gu)||[]
  const has=word=>words.includes(word)

  const spanishWords=[
    'el','la','los','las','de','del','que','y','en',
    'un','una','es','por','para','con','como','está',
    'son','pero','más','también','este','esta','así',
    'cómo','tú','yo','nos','ella','él','ellos','ellas',
    'mi','tu','su','sus','se','me','te','lo','le',
    'a','al','si','sí','porque','cuando','donde',
    'acostumbramos','somos','era','fue','ser','estar'
  ]

  const englishWords=[
    'the','and','that','this','is','are','was','were',
    'of','to','in','for','with','you','your','it',
    'not','on','from','have','has','will','what',
    'how','who','where','when','they','we','he',
    'she','them','their','because','but','can'
  ]

  const portugueseWords=[
    'não','uma','umas','os','as','do','da','dos',
    'das','com','está','são','você','vocês','mais'
  ]

  const frenchWords=[
    'le','la','les','des','une','un','est','sont',
    'et','pour','avec','dans','pas','vous','sur',
    'mais','cette','ce','qui'
  ]

  const count=list=>words.filter(w=>list.includes(w)).length

  let spa=count(spanishWords)
  let eng=count(englishWords)
  let por=count(portugueseWords)
  let fra=count(frenchWords)

  if(/[áéíóúñ¿¡]/i.test(value)){
    spa+=2
  }

  if([
    'así','cómo','tú','ella','nos','acostumbramos'
  ].some(has)){
    spa+=3
  }

  const scores={spa,eng,por,fra}

  const ranked=Object.entries(scores)
    .sort((a,b)=>b[1]-a[1])

  const [language,score]=ranked[0]
  const second=ranked[1][1]

  if(score===0){
    return {language:'spa',confidence:.15}
  }

  if(language!=='spa'&&spa>=score-1){
    return {
      language:'spa',
      confidence:.65
    }
  }

  return {
    language,
    confidence:Math.min(
      .99,
      score/Math.max(1,score+second)
    )
  }
}

/* Traducción sin conexión: español e inglés */

let translator=null
let translatorModel=''
let translatorLoading=null

async function closeTranslator(){
  if(translator){
    const old=translator
    translator=null
    translatorModel=''

    try{
      await old.dispose()
    }catch{}
  }
}

async function loadTranslator(source,target,onProgress){
  const key=source+'-'+target
  const model=TRANSLATION_MODELS[key]

  if(!model){
    throw new Error('Translation pair not supported')
  }

  if(translator&&translatorModel===model){
    return translator
  }

  if(translatorLoading){
    await translatorLoading

    if(translator&&translatorModel===model){
      return translator
    }
  }

  translatorLoading=(async()=>{
    await closeTranslator()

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
          if(info.status==='progress_total'){
            onProgress?.(Math.round(info.progress||0))
          }

          if(info.status==='ready'){
            onProgress?.(100)
          }
        }
      }
    )

    translator=instance
    translatorModel=model

    return instance
  })()

  try{
    return await translatorLoading
  }finally{
    translatorLoading=null
  }
}

export async function translateText(text,source,target,onProgress){
  const input=String(text||'').trim()

  if(!input)return ''

  if(source===target)return input

  const modelKey=source+'-'+target

  if(!TRANSLATION_MODELS[modelKey]){
    throw new Error('Translation language not supported')
  }

  const instance=await loadTranslator(source,target,onProgress)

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

    const output=Array.isArray(result)
      ?result[0]?.translation_text
      :result?.translation_text

    translated.push(output||part)
  }

  return translated.join('\n').trim()
}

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
