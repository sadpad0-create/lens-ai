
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

/* OCR — TEXTO PRINCIPAL Y EMOJIS */

function countOcrEmoji(value){
  return (String(value||'').match(/\p{Extended_Pictographic}/gu)||[]).length
}

function cleanOcrText(value){
  return String(value||'')
    .normalize('NFC')
    .replace(/\r/g,'')
    .split('\n')
    .map(line=>line
      .replace(/[^\p{L}\p{N}\p{M}\p{P}\p{S}\s\u200D\uFE0F]/gu,' ')
      .replace(/[ \t]{2,}/g,' ')
      .trim()
    )
    .filter(line=>{
      if(!line)return false

      const letters=(line.match(/\p{L}/gu)||[]).length
      const numbers=(line.match(/\p{N}/gu)||[]).length
      const emojis=countOcrEmoji(line)

      if(!letters&&!numbers&&!emojis)return false

      const withoutEmoji=line.replace(/\p{Extended_Pictographic}/gu,'')
      const symbols=(withoutEmoji.match(/[^\p{L}\p{N}\s]/gu)||[]).length

      if(symbols>letters+numbers+2)return false

      // Los iconos aislados no son texto útil.
      if(!letters&&!numbers)return false

      return true
    })
    .join('\n')
    .trim()
}

function lineQuality(line){
  const value=String(line?.text||'').trim()
  if(!value)return false

  const letters=(value.match(/\p{L}/gu)||[]).length
  const digits=(value.match(/\p{N}/gu)||[]).length

  if(!letters&&!digits)return false

  const withoutEmoji=value.replace(/\p{Extended_Pictographic}/gu,'')
  const symbols=(withoutEmoji.match(/[^\p{L}\p{N}\s]/gu)||[]).length

  if(symbols>letters+digits+2)return false

  return true
}

function getLineHeight(line){
  const box=line?.bbox
  if(!box)return 0

  return Math.max(0,(box.y1||0)-(box.y0||0))
}

function getLineConfidence(line){
  const value=Number(line?.confidence)
  return Number.isFinite(value)?value:0
}

function selectMainLines(lines){
  const valid=lines
    .filter(line=>lineQuality(line))
    .map(line=>({
      line,
      height:getLineHeight(line),
      confidence:getLineConfidence(line)
    }))

  if(!valid.length)return []

  const heights=valid
    .map(x=>x.height)
    .filter(x=>x>0)
    .sort((a,b)=>a-b)

  const median=heights.length
    ?heights[Math.floor(heights.length/2)]
    :0

  return valid
    .filter(item=>{
      const {line,height,confidence}=item
      const text=String(line.text||'').trim()

      const letters=(text.match(/\p{L}/gu)||[]).length
      const numbers=(text.match(/\p{N}/gu)||[]).length
      const length=letters+numbers

      if(confidence<15&&length<3)return false
      if(confidence<20&&length<2)return false

      // Solo filtra letras diminutas y poco confiables.
      // No descarta automáticamente texto pequeño de libros.
      if(
        median>0&&
        height>0&&
        height<median*.48&&
        confidence<35&&
        length<5
      ){
        return false
      }

      return true
    })
    .map(x=>x.line)
}

function extractMainText(data){
  const lines=data?.lines||[]

  if(!lines.length){
    return cleanOcrText(data?.text)
  }

  const selected=selectMainLines(lines)

  const result=selected
    .map(line=>String(line.text||'').trim())
    .filter(Boolean)
    .join('\n')

  return cleanOcrText(result)||cleanOcrText(data?.text)
}

/* DETECTOR VISUAL DE EMOJIS */

function loadImage(src){
  return new Promise((resolve,reject)=>{
    const img=new Image()
    img.onload=()=>resolve(img)
    img.onerror=()=>reject(new Error('No se pudo cargar la imagen'))
    img.src=src
  })
}

function colorInfo(r,g,b){
  r/=255
  g/=255
  b/=255

  const max=Math.max(r,g,b)
  const min=Math.min(r,g,b)
  const delta=max-min

  let hue=0

  if(delta){
    if(max===r)hue=60*(((g-b)/delta)%6)
    else if(max===g)hue=60*((b-r)/delta+2)
    else hue=60*((r-g)/delta+4)
  }

  if(hue<0)hue+=360

  return {
    hue,
    saturation:max===0?0:delta/max,
    brightness:max
  }
}

function visualEmojiCandidates(data,width,height){
  const total=width*height
  const mask=new Uint8Array(total)
  const visited=new Uint8Array(total)

  for(let i=0;i<total;i++){
    const p=i*4
    const c=colorInfo(data[p],data[p+1],data[p+2])

    if(
      c.saturation>.48&&
      c.brightness>.35&&
      c.brightness<.99
    ){
      mask[i]=1
    }
  }

  const stack=new Int32Array(total)
  const found=[]

  for(let start=0;start<total;start++){
    if(!mask[start]||visited[start])continue

    let top=0
    stack[top++]=start
    visited[start]=1

    let minX=width
    let minY=height
    let maxX=0
    let maxY=0
    let area=0
    let hueTotal=0
    let saturationTotal=0

    const rowWidths=new Uint16Array(height)

    while(top){
      const index=stack[--top]
      const x=index%width
      const y=Math.floor(index/width)

      minX=Math.min(minX,x)
      maxX=Math.max(maxX,x)
      minY=Math.min(minY,y)
      maxY=Math.max(maxY,y)

      area++
      rowWidths[y]++

      const p=index*4
      const c=colorInfo(data[p],data[p+1],data[p+2])

      hueTotal+=c.hue
      saturationTotal+=c.saturation

      for(let dy=-1;dy<=1;dy++){
        for(let dx=-1;dx<=1;dx++){
          if(!dx&&!dy)continue

          const nx=x+dx
          const ny=y+dy

          if(nx<0||ny<0||nx>=width||ny>=height)continue

          const next=ny*width+nx

          if(mask[next]&&!visited[next]){
            visited[next]=1
            stack[top++]=next
          }
        }
      }
    }

    const boxW=maxX-minX+1
    const boxH=maxY-minY+1

    if(area<18||area>2200||boxW<7||boxH<7)continue

    const ratio=boxW/boxH
    const fill=area/(boxW*boxH)
    const hue=hueTotal/area
    const saturation=saturationTotal/area

    let topWidth=0
    let bottomWidth=0

    for(let y=minY;y<=maxY;y++){
      const relative=(y-minY)/boxH

      if(relative<.25){
        topWidth=Math.max(topWidth,rowWidths[y])
      }

      if(relative>.75){
        bottomWidth=Math.max(bottomWidth,rowWidths[y])
      }
    }

    const red=hue<18||hue>335
    const yellow=hue>=38&&hue<=68
    const orange=hue>=15&&hue<38

    let emoji=null

    if(
      red&&
      ratio>.68&&ratio<1.45&&
      bottomWidth<boxW*.58&&
      topWidth>boxW*.30&&
      fill>.24&&fill<.88
    ){
      emoji='❤️'
    }else if(
      yellow&&
      ratio>.78&&ratio<1.25&&
      fill>.48&&
      saturation>.48
    ){
      emoji='😀'
    }else if(
      yellow&&
      ratio>.65&&ratio<1.5&&
      fill>.16&&fill<.42&&
      boxW>=10&&boxH>=10
    ){
      emoji='⭐'
    }else if(
      (orange||red)&&
      ratio>.45&&ratio<1.05&&
      fill>.22&&fill<.78&&
      boxH>=12
    ){
      emoji='🔥'
    }

    if(emoji){
      found.push({
        emoji,
        x:(minX+maxX)/2,
        y:(minY+maxY)/2,
        width:boxW,
        height:boxH
      })
    }
  }

  return found
}

async function detectVisualEmojis(src){
  try{
    const image=await loadImage(src)

    const maxSide=360
    const scale=Math.min(
      1,
      maxSide/Math.max(image.naturalWidth,image.naturalHeight)
    )

    const canvas=document.createElement('canvas')

    canvas.width=Math.max(1,Math.round(image.naturalWidth*scale))
    canvas.height=Math.max(1,Math.round(image.naturalHeight*scale))

    const ctx=canvas.getContext('2d',{willReadFrequently:true})

    if(!ctx)return {
      items:[],
      width:canvas.width,
      height:canvas.height
    }

    ctx.drawImage(image,0,0,canvas.width,canvas.height)

    const frame=ctx.getImageData(
      0,0,
      canvas.width,
      canvas.height
    )

    return {
      items:visualEmojiCandidates(
        frame.data,
        canvas.width,
        canvas.height
      ),
      width:canvas.width,
      height:canvas.height
    }
  }catch(e){
    console.warn('LENS visual emoji detection:',e)

    return {
      items:[],
      width:0,
      height:0
    }
  }
}

/* UNIR EMOJIS CON SU TEXTO CERCANO */

function mergeVisualEmojis(text,visual,lines){
  const result=String(text||'').trim()
  const emojis=visual?.items||[]

  if(!emojis.length)return result

  const selected=selectMainLines(lines||[])
  const output=result?result.split('\n'):[]
  const used=new Set()

  for(const item of emojis){
    const emoji=item.emoji

    if(!emoji)continue

    const alreadyIncluded=output.some(line=>line.includes(emoji))

    if(alreadyIncluded)continue

    let bestIndex=-1
    let bestDistance=Infinity

    if(selected.length&&visual.height){
      selected.forEach((line,index)=>{
        const box=line.bbox

        if(!box)return

        const centerY=((box.y0+box.y1)/2)
        const normalizedY=centerY/2200
        const emojiY=item.y/visual.height

        const distance=Math.abs(normalizedY-emojiY)

        if(distance<bestDistance){
          bestDistance=distance
          bestIndex=index
        }
      })
    }

    // Si el emoji está cerca de una línea, se agrega a esa línea.
    // Si no se puede ubicar, se conserva al final.
    if(bestIndex>=0&&bestDistance<.09&&output[bestIndex]!==undefined){
      output[bestIndex]=output[bestIndex]+' '+emoji
    }else{
      output.push(emoji)
    }

    used.add(emoji)
  }

  return cleanOcrText(output.join('\n'))
}

/* PREPARACIÓN DE IMAGEN OCR */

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

      let text=extractMainText(best)

      const visualEmojis=await detectVisualEmojis(src)

      if(closed)throw new Error('OCR worker is closed')

      text=mergeVisualEmojis(
        text,
        visualEmojis,
        best.lines||[]
      )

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
        visualEmojis:(visualEmojis.items||[]).map(x=>x.emoji)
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

function isDateOrTime(value){
  const text=String(value||'').trim()

  return (
    /^\d{1,4}[\/.-]\d{1,2}[\/.-]\d{1,4}$/.test(text)||
    /^\d{1,2}:\d{2}(:\d{2})?$/.test(text)||
    /^\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}\s+\d{1,2}:\d{2}$/.test(text)||
    /^\d{4}$/.test(text)||
    /^\d+$/.test(text)
  )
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
