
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

      t.oncomplete=()=>finish(ok,request?.result)
      t.onerror=()=>finish(no,t.error)
      t.onabort=()=>finish(no,t.error||new Error('Transaction aborted'))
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

/* MEDIAPIPE — ORIGINAL */

const WASM='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm'
const M='https://storage.googleapis.com/mediapipe-models/'

export const MP={
  objects:M+'object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite',
  gestures:M+'gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task'
}

export const clsId=q=>q==='high'
  ?'Xenova/vit-base-patch16-224'
  :'Xenova/mobilevit-small'

/* ANALYZER */

export const ANALYZER_MODELS={
  detector:'https://huggingface.co/unileon-robotics/YOLO26-ONNX/resolve/main/yolo26n.onnx',
  description:'HuggingFaceTB/SmolVLM-256M-Instruct',
  mobileclip:'Xenova/mobileclip_s0'
}

export const ANALYZER_IDS={
  detector:'analyzer:yolo26n',
  description:'analyzer:smolvlm'
}

export const MOBILECLIP_ID='analyzer:mobileclip'
export const YOLO_CACHE='lens-analyzer'

export const LAB_MODELS={
  yolo:ANALYZER_IDS.detector,
  smolvlm:ANALYZER_IDS.description,
  mobileclip:MOBILECLIP_ID
}

/* ESTADOS */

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

/* IDIOMAS Y TRADUCCIÓN */

const LANGS=['spa','eng','por','fra']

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

/* INVENTARIO */

export async function inventory(){
  const [mp,a,b,cdn,tess,yolo]=await Promise.all([
    keys('lens-models'),
    keys('lens-hf'),
    keys('transformers-cache'),
    keys('lens-cdn'),
    idb('readonly',s=>s.getAllKeys()),
    keys(YOLO_CACHE)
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

  const detectorUrl=ANALYZER_MODELS.detector
  const descriptionId=ANALYZER_MODELS.description
  const mobileclipId=ANALYZER_MODELS.mobileclip

  // YOLO: se comprueba la caché persistente propia.
  disk[ANALYZER_IDS.detector]=yolo.includes(detectorUrl)

  // Transformers: detección aproximada de recursos descargados.
  disk[ANALYZER_IDS.description]=hf.some(u=>
    u.includes(descriptionId.replace('/','%2F'))||
    u.includes(descriptionId)
  )

  disk[MOBILECLIP_ID]=hf.some(u=>
    u.includes('mobileclip_s0')||
    u.includes('mobileclip%5Fs0')||
    u.includes(mobileclipId.replace('/','%2F'))
  )

  const offline={}

  for(const k in disk){
    offline[k]=disk[k]&&(
      k.startsWith('ocr')
        ?has('tesseract.js-core')&&has('worker.min.js')
        :k.startsWith('classifier')
          ?has('ort-wasm')
          :k.startsWith('analyzer:')
            ?false
            :has('vision_wasm')
    )
  }

  // YOLO requiere su archivo y el motor ONNX Runtime local.
  offline[ANALYZER_IDS.detector]=
    disk[ANALYZER_IDS.detector]&&has('ort-wasm')

  // No se confirma disponibilidad offline de SmolVLM ni MobileCLIP
  // mediante una coincidencia parcial de archivos.

  return {disk,offline}
}

/* BORRADO DE DATOS */

export async function wipeData(){
  await db.clear()

  for(const n of await window.caches?.keys()||[]){
    if(
      n==='lens-models'||
      n==='lens-hf'||
      n===YOLO_CACHE
    ){
      await caches.delete(n)
    }
  }

  if(await window.caches?.has('transformers-cache')){
    const c=await caches.open('transformers-cache')

    for(const r of await c.keys()){
      if(
        ['fast','high'].some(q=>r.url.includes(clsId(q)+'/'))||
        Object.values(TRANSLATION_MODELS).some(m=>r.url.includes(m+'/'))||
        r.url.includes('yolo26n.onnx')||
        r.url.includes('SmolVLM-256M-Instruct')||
        r.url.includes('mobileclip_s0')||
        r.url.includes('mobileclip%5Fs0')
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

/* DESCARGA DE MODELOS MEDIAPIPE */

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

/* TASK MEDIAPIPE — ORIGINAL */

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

/* CLASIFICADOR ORIGINAL */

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

          if(typeof info.progress==='number'){
            const progress=Math.round(info.progress)

            setStatus(id,{
              phase:progress>=100?'loading':'downloading',
              progress
            })

            onProgress?.(progress)
          }

          if(info.status==='ready'){
            setStatus(id,{phase:'loading',progress:100})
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
          setStatus(id,{ok:true,error:false})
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
    setStatus(id,{phase:null,error:true})
    throw e
  }
}

/* OCR — LIMPIEZA Y SELECCIÓN */

function countOcrEmoji(value){
  return (String(value||'').match(/\p{Extended_Pictographic}/gu)||[]).length
}

function cleanOcrLine(value){
  return String(value||'')
    .normalize('NFC')
    .replace(/[⚠⛔🚫❗‼⁉☢☣🔞🚷🚯🚱🚳🚭🔺🔻]/gu,' ')
    .replace(/[^\p{L}\p{N}\p{M}\p{P}\p{S}\s\u200D\uFE0F]/gu,' ')
    .replace(/[ \t]{2,}/g,' ')
    .trim()
}

function cleanOcrText(value){
  return String(value||'')
    .normalize('NFC')
    .replace(/\r/g,'')
    .split('\n')
    .map(cleanOcrLine)
    .filter(Boolean)
    .join('\n')
    .trim()
}

function isDateOrTime(value){
  const text=String(value||'').trim()

  return (
    /^\d{1,4}[\/.-]\d{1,2}[\/.-]\d{1,4}$/.test(text)||
    /^\d{1,2}:\d{2}(:\d{2})?$/.test(text)||
    /^\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}\s+\d{1,2}:\d{2}$/.test(text)||
    /^\d{4}$/.test(text)
  )
}

function lineQuality(line){
  const value=cleanOcrLine(line?.text||'')
  if(!value)return false

  const letters=(value.match(/\p{L}/gu)||[]).length
  const digits=(value.match(/\p{N}/gu)||[]).length

  if(!letters&&!digits){
    return /^[.…·•⋯]{1,20}$/.test(value)
  }

  const withoutEmoji=value.replace(/\p{Extended_Pictographic}/gu,'')
  const symbols=(withoutEmoji.match(/[^\p{L}\p{N}\s]/gu)||[]).length

  return symbols<=letters+digits+5
}

function getLineBox(line){
  const box=line?.bbox
  if(!box)return null

  const x0=Number(box.x0)
  const y0=Number(box.y0)
  const x1=Number(box.x1)
  const y1=Number(box.y1)

  if(![x0,y0,x1,y1].every(Number.isFinite))return null

  return {
    x0,y0,x1,y1,
    width:Math.max(0,x1-x0),
    height:Math.max(0,y1-y0),
    centerX:(x0+x1)/2,
    centerY:(y0+y1)/2
  }
}

function getLineConfidence(line){
  const value=Number(line?.confidence)
  return Number.isFinite(value)?value:0
}

function horizontalOverlap(a,b){
  if(!a||!b)return 0

  const left=Math.max(a.x0,b.x0)
  const right=Math.min(a.x1,b.x1)

  return Math.max(0,right-left)/Math.max(1,Math.min(a.width,b.width))
}

function lineDistance(a,b){
  if(!a||!b)return {vertical:Infinity,horizontal:Infinity}

  return {
    vertical:Math.max(0,Math.max(a.y0,b.y0)-Math.min(a.y1,b.y1)),
    horizontal:Math.abs(a.centerX-b.centerX)
  }
}

function selectMainLines(lines){
  const valid=(lines||[])
    .filter(line=>lineQuality(line))
    .map(line=>({
      line,
      box:getLineBox(line),
      confidence:getLineConfidence(line),
      text:cleanOcrLine(line.text||'')
    }))
    .filter(item=>item.text)

  if(!valid.length)return []

  const punctuation=item=>
    /^[.…·•⋯]{1,20}$/.test(item.text)

  const characterCount=item=>
    (item.text.match(/[\p{L}\p{N}]/gu)||[]).length

  const heights=valid
    .map(item=>item.box?.height||0)
    .filter(height=>height>0)
    .sort((a,b)=>a-b)

  const maxHeight=heights.at(-1)||0

  let anchors=valid.filter(item=>{
    const count=characterCount(item)

    if(count<2)return false
    if(!item.box)return item.confidence>=15

    const height=item.box.height

    return (
      height>=maxHeight*.42||
      (height>=maxHeight*.25&&item.confidence>=45)
    )
  })

  if(!anchors.length){
    const fallback=valid
      .filter(item=>!punctuation(item))
      .sort((a,b)=>b.confidence-a.confidence)

    if(!fallback.length){
      return valid
        .filter(punctuation)
        .sort((a,b)=>b.confidence-a.confidence)
        .slice(0,1)
        .map(item=>item.line)
    }

    const best=fallback[0]

    if(characterCount(best)===1&&best.confidence<45){
      return []
    }

    anchors=[best]
  }

  const selected=new Set(anchors)

  for(const item of valid){
    if(selected.has(item))continue

    const box=item.box
    if(!box)continue

    const count=characterCount(item)
    const isPunctuation=punctuation(item)
    const isDate=isDateOrTime(item.text)

    const nearAnchor=anchors.some(anchor=>{
      const other=anchor.box
      if(!other)return false

      const distance=lineDistance(box,other)
      const overlap=horizontalOverlap(box,other)

      if(isPunctuation){
        return (
          distance.vertical<=Math.max(maxHeight*2.5,other.height*3)&&
          distance.horizontal<=Math.max(other.width*.8,maxHeight*2)
        )
      }

      if(count===1){
        return (
          item.confidence>=85&&
          distance.vertical<=Math.max(maxHeight*.45,other.height*.6)&&
          (overlap>=.65||distance.horizontal<=maxHeight*.7)
        )
      }

      return (
        distance.vertical<=Math.max(maxHeight*1.1,other.height*1.3)&&
        (
          overlap>.18||
          distance.horizontal<Math.max(maxHeight*2,other.width*.35)
        )
      )
    })

    if(isDate&&item.confidence>=15){
      selected.add(item)
      continue
    }

    if(isPunctuation&&nearAnchor){
      selected.add(item)
      continue
    }

    if(count===1&&!nearAnchor)continue

    if(count>=2&&item.confidence>=15&&nearAnchor){
      selected.add(item)
    }
  }

  return [...selected]
    .sort((a,b)=>{
      const ay=a.box?.centerY??0
      const by=b.box?.centerY??0

      if(ay!==by)return ay-by

      return (a.box?.x0??0)-(b.box?.x0??0)
    })
    .map(item=>item.line)
}

function extractMainText(data){
  const lines=data?.lines||[]

  if(!lines.length){
    return cleanOcrText(data?.text)
  }

  const selected=selectMainLines(lines)

  const result=selected
    .map(line=>cleanOcrLine(line.text||''))
    .filter(Boolean)

  const rawLines=cleanOcrText(data?.text)
    .split('\n')
    .filter(Boolean)

  const hasPunctuation=result.some(line=>
    /^[.…·•⋯]{1,20}$/.test(line)
  )

  if(!hasPunctuation){
    const rawPunctuation=rawLines.filter(line=>
      /^[.…·•⋯]{1,20}$/.test(line)
    )

    if(rawPunctuation.length){
      result.push(rawPunctuation[0])
    }
  }

  return result.join('\n').trim()
}

/* PREPARACIÓN OCR */

function loadImage(src){
  return new Promise((resolve,reject)=>{
    const img=new Image()
    img.onload=()=>resolve(img)
    img.onerror=()=>reject(new Error('No se pudo cargar la imagen'))
    img.src=src
  })
}

async function prepareOcrImage(src){
  const image=await loadImage(src)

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

  const ctx=canvas.getContext('2d',{willReadFrequently:true})

  if(!ctx)throw new Error('No se pudo preparar la imagen.')

  ctx.drawImage(image,0,0,canvas.width,canvas.height)

  const frame=ctx.getImageData(0,0,canvas.width,canvas.height)
  const pixels=frame.data

  for(let i=0;i<pixels.length;i+=4){
    const gray=
      pixels[i]*.299+
      pixels[i+1]*.587+
      pixels[i+2]*.114

    const value=Math.max(0,Math.min(255,(gray-128)*1.22+128))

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
  const emojis=countOcrEmoji(text)
  const lines=text.split('\n').filter(Boolean).length

  return confidence+
    Math.min(length,180)*.08+
    emojis*2+
    lines*1.5
}

/* MOTOR OCR */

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

      const firstText=extractMainText(first.data)
      const firstConfidence=Number(first.data?.confidence)||0
      const firstLength=(firstText.match(/[\p{L}\p{N}]/gu)||[]).length

      let best=first.data

      if(firstConfidence<70||firstLength<12){
        try{
          await w.setParameters({
            tessedit_pageseg_mode:'11',
            preserve_interword_spaces:'1'
          })

          const second=await w.recognize(src)

          if(scoreOcr(second.data)>scoreOcr(first.data)){
            best=second.data
          }
        }catch{
          // Conserva el primer resultado si falla la segunda lectura.
        }finally{
          try{
            await w.setParameters({
              tessedit_pageseg_mode:'6',
              preserve_interword_spaces:'1'
            })
          }catch{}
        }
      }

      const text=extractMainText(best)

      if(closed)throw new Error('OCR worker is closed')

      return {
        text,
        confidence:Number(best.confidence)||0,
        words:(best.words||[])
          .filter(word=>
            Number(word.confidence)>=25&&
            String(word.text||'').trim().length>0
          )
          .map(word=>({
            text:word.text,
            confidence:word.confidence
          })),
        visualEmojis:[]
      }
    }

    return {
      read:async src=>{
        const result=await recognizeBest(src)
        setStatus(id,{ok:true,error:false})
        return result.text
      },

      readDetailed:async src=>{
        const result=await recognizeBest(src)
        setStatus(id,{ok:true,error:false})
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
    setStatus(id,{phase:null,error:true})
    throw e
  }
}

/* DETECCIÓN DE IDIOMA */

const LANGUAGE_WORDS={
  spa:new Set((
    'el la los las de del que y en un una unos unas es por para con '+
    'como está están son pero más también este esta estos estas así '+
    'cómo tú yo nosotros nos ella él ellos ellas mi mis tu tus su sus '+
    'se me te lo le al si sí porque cuando donde quién qué cuál hay '+
    'fue era ser estar tiene tienen desde hasta sobre entre página '+
    'fecha día año número texto imagen nombre documento gracias hola'
  ).split(/\s+/)),

  eng:new Set((
    'the and that this these those is are was were of to in for with '+
    'you your it its not on from have has had will what how who where '+
    'when they them their we our he she his her can could would should '+
    'do does did but or if because there here about which while after '+
    'before than then also some any all each page date day year number '+
    'text image name document hello thanks please welcome'
  ).split(/\s+/)),

  por:new Set((
    'não uma umas uns os as do da dos das com está estão são você '+
    'vocês mais para por que como também isso esse essa obrigado'
  ).split(/\s+/)),

  fra:new Set((
    'le la les des une un est sont et pour avec dans pas vous sur '+
    'mais cette ce qui que nous ils elles leur bonjour merci'
  ).split(/\s+/))
}

export function detectLanguage(text){
  const value=String(text||'').toLowerCase().normalize('NFC')
  const words=value.match(/\p{L}+/gu)||[]

  if(!words.length){
    return {language:'und',confidence:0}
  }

  const scores={spa:0,eng:0,por:0,fra:0}

  for(const word of words){
    for(const lang of Object.keys(LANGUAGE_WORDS)){
      if(LANGUAGE_WORDS[lang].has(word)){
        scores[lang]+=1
      }
    }
  }

  if(/[áéíóúñ¿¡]/i.test(value))scores.spa+=3
  if(/[ãõ]/i.test(value))scores.por+=3
  if(/[àâçèêëîïôùûüÿœ]/i.test(value))scores.fra+=3

  if(/\b(hola|buenos|buenas|gracias|documento|página|fecha|estoy|tengo|puedo)\b/i.test(value)){
    scores.spa+=3
  }

  if(/\b(hello|thanks|please|welcome|document|today|name|good|have|want|need|this|that)\b/i.test(value)){
    scores.eng+=3
  }

  if(/\b(obrigado|obrigada|olá|você|vocês|não)\b/i.test(value)){
    scores.por+=3
  }

  if(/\b(bonjour|merci|aujourd'hui|vous|avec|pour)\b/i.test(value)){
    scores.fra+=3
  }

  const ranked=Object.entries(scores).sort((a,b)=>b[1]-a[1])
  const [language,score]=ranked[0]
  const second=ranked[1][1]
  const total=Object.values(scores).reduce((a,b)=>a+b,0)

  if(score===0){
    return {language:'und',confidence:0}
  }

  const confidence=score===second
    ?0.35
    :Math.min(.99,(score-second+1)/(score+2))

  return {
    language,
    confidence:Math.min(confidence,total<2?.45:confidence)
  }
}

/* TRADUCCIÓN OPTIMIZADA */

let translator=null
let translatorModel=''
let translatorLoading=null
let translatorQueue=Promise.resolve()

const TRANSLATION_TIMEOUT=180000
const INFERENCE_TIMEOUT=60000

function withTimeout(promise,ms,message){
  let timer

  return Promise.race([
    promise,
    new Promise((_,reject)=>{
      timer=setTimeout(
        ()=>reject(new Error(message)),
        ms
      )
    })
  ]).finally(()=>clearTimeout(timer))
}

async function disposeTranslator(){
  const old=translator

  translator=null
  translatorModel=''

  if(old){
    try{
      await old.dispose?.()
    }catch(e){
      console.warn('LENS translator dispose:',e)
    }
  }
}

async function loadTranslator(source,target,onProgress){
  const key=source+'-'+target
  const model=TRANSLATION_MODELS[key]

  if(!model){
    throw new Error('Solo se admite traducción entre español e inglés.')
  }

  if(translator&&translatorModel===model){
    onProgress?.(35)
    return translator
  }

  if(translatorLoading){
    await withTimeout(
      translatorLoading,
      TRANSLATION_TIMEOUT,
      'La carga del traductor está tardando demasiado. Comprueba tu conexión.'
    )

    if(translator&&translatorModel===model){
      onProgress?.(35)
      return translator
    }
  }

  if(translator&&translatorModel!==model){
    await disposeTranslator()
  }

  const promise=(async()=>{
    onProgress?.(2)

    const {pipeline,env}=await import('@huggingface/transformers')

    env.allowRemoteModels=true
    env.useBrowserCache=true
    env.useCustomCache=false

    const instance=await withTimeout(
      pipeline(
        'translation',
        model,
        {
          dtype:'q8',

          progress_callback:info=>{
            if(info.status==='initiate'||info.status==='download'){
              onProgress?.(5)
            }

            if(typeof info.progress==='number'){
              const progress=Math.round(info.progress)

              onProgress?.(
                Math.min(34,Math.max(5,Math.round(progress*.34)))
              )
            }

            if(info.status==='ready'){
              onProgress?.(35)
            }
          }
        }
      ),
      TRANSLATION_TIMEOUT,
      'No se pudo descargar el modelo de traducción a tiempo. Comprueba tu conexión.'
    )

    translator=instance
    translatorModel=model

    onProgress?.(35)

    return instance
  })()

  translatorLoading=promise

  try{
    return await promise
  }finally{
    if(translatorLoading===promise){
      translatorLoading=null
    }
  }
}

function splitTranslationText(text,max=600){
  const value=String(text||'').replace(/[ \t]+/g,' ').trim()

  if(!value)return []

  if(value.length<=max){
    return [value]
  }

  const chunks=[]
  const sentences=value.split(/(?<=[.!?])\s+/)

  let current=''

  for(const sentence of sentences){
    if(sentence.length>max){
      if(current){
        chunks.push(current)
        current=''
      }

      const words=sentence.split(/\s+/)
      let part=''

      for(const word of words){
        if(!part){
          part=word
        }else if((part+' '+word).length<=max){
          part+=' '+word
        }else{
          chunks.push(part)
          part=word
        }
      }

      if(part)chunks.push(part)
      continue
    }

    if(!current){
      current=sentence
    }else if((current+' '+sentence).length<=max){
      current+=' '+sentence
    }else{
      chunks.push(current)
      current=sentence
    }
  }

  if(current)chunks.push(current)

  return chunks
}

async function translateChunk(instance,text){
  const maxTokens=Math.min(
    256,
    Math.max(64,Math.ceil(text.length*.9))
  )

  const result=await withTimeout(
    instance(text,{
      max_new_tokens:maxTokens,
      num_beams:1,
      do_sample:false
    }),
    INFERENCE_TIMEOUT,
    'La traducción tardó demasiado. Prueba con un texto más corto.'
  )

  const translated=Array.isArray(result)
    ?result[0]?.translation_text
    :result?.translation_text

  if(typeof translated!=='string'||!translated.trim()){
    throw new Error('El traductor no devolvió un resultado válido.')
  }

  return translated.trim()
}

export async function translateText(text,source,target,onProgress){
  const input=String(text||'').trim()

  if(!input)return ''
  if(source===target)return input

  const modelKey=source+'-'+target

  if(!TRANSLATION_MODELS[modelKey]){
    throw new Error('Solo se admite traducción entre español e inglés.')
  }

  const operation=async()=>{
    onProgress?.(0)

    const instance=await loadTranslator(
      source,
      target,
      onProgress
    )

    if(!instance){
      throw new Error('No se pudo iniciar el traductor.')
    }

    const paragraphs=input.split(/\n+/)
    const jobs=[]

    for(const paragraph of paragraphs){
      const part=paragraph.trim()

      if(!part){
        jobs.push({type:'empty',value:''})
        continue
      }

      if(isDateOrTime(part)){
        jobs.push({type:'keep',value:part})
        continue
      }

      const chunks=splitTranslationText(part)

      for(const chunk of chunks){
        jobs.push({
          type:'translate',
          value:chunk
        })
      }
    }

    const total=jobs.filter(x=>x.type==='translate').length

    if(!total){
      onProgress?.(100)
      return input
    }

    const output=[]
    let completed=0
    let paragraphResult=[]

    for(const job of jobs){
      if(job.type==='empty'){
        if(paragraphResult.length){
          output.push(paragraphResult.join(' '))
          paragraphResult=[]
        }

        output.push('')
        continue
      }

      if(job.type==='keep'){
        if(paragraphResult.length){
          output.push(paragraphResult.join(' '))
          paragraphResult=[]
        }

        output.push(job.value)
        continue
      }

      const translated=await translateChunk(
        instance,
        job.value
      )

      paragraphResult.push(translated)
      completed++

      onProgress?.(
        Math.min(
          99,
          35+Math.round((completed/total)*64)
        )
      )
    }

    if(paragraphResult.length){
      output.push(paragraphResult.join(' '))
    }

    const finalText=output.join('\n').trim()

    if(!finalText){
      throw new Error('No se pudo generar la traducción.')
    }

    onProgress?.(100)

    return finalText
  }

  const current=translatorQueue.then(operation,operation)

  translatorQueue=current.catch(()=>{})

  return current
}

/* VERIFY */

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

  if(kind==='analyzer'){
    try{
      setStatus(id,{
        phase:'loading',
        progress:0,
        error:false,
        ok:false
      })

      const analyzer=await import('./analyzer')

      await analyzer.preloadAnalyzerModel(
        id,
        info=>{
          const event=info?.status

          if(event==='ready'||event==='done'){
            setStatus(id,{
              phase:null,
              progress:100,
              ok:true,
              error:false
            })
            return
          }

          if(event==='loading'||event==='generating'){
            setStatus(id,{
              phase:'loading',
              error:false
            })
            return
          }

          if(event==='download'||event==='initiate'){
            setStatus(id,{
              phase:'downloading',
              error:false
            })
          }

          if(typeof info?.progress==='number'){
            const progress=Math.max(
              0,
              Math.min(100,Math.round(info.progress))
            )

            setStatus(id,{
              phase:progress>=100?'loading':'downloading',
              progress,
              error:false
            })
          }
        }
      )

      setStatus(id,{
        phase:null,
        progress:100,
        ok:true,
        error:false
      })

      return true

    }catch(e){
      setStatus(id,{
        phase:null,
        error:true,
        ok:false
      })

      throw e
    }
  }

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
      if(!/HOLA|123/i.test(await m.read(c.toDataURL()))){
        throw new Error('ocr')
      }
    }else{
      m.task[
        kind==='objects'?'detectForVideo':'recognizeForVideo'
      ](c,performance.now())
    }

    setStatus(id,{ok:true,error:false})
  }catch(e){
    setStatus(id,{error:true})
    throw e
  }finally{
    await m.close()
  }
}
