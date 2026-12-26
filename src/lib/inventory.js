import {db} from './database'
import {status,setStatus} from './status'

import {
  MP,
  clsId,
  ANALYZER_MODELS,
  ANALYZER_IDS,
  MOBILECLIP_ID,
  YOLO_CACHE
} from './models'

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
      if(!(await indexedDB.databases?.())?.some(
        d=>d.name==='keyval-store'
      )){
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

  disk[ANALYZER_IDS.detector]=yolo.includes(
    ANALYZER_MODELS.detector
  )

  disk[MOBILECLIP_ID]=hf.some(u=>
    u.includes('mobileclip_s0')||
    u.includes('mobileclip%5Fs0')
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

  offline[ANALYZER_IDS.detector]=
    disk[ANALYZER_IDS.detector]&&has('ort-wasm')

  return {disk,offline}
}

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
        ['fast','high'].some(q=>
          r.url.includes(clsId(q)+'/')
        )||
        Object.values(TRANSLATION_MODELS).some(m=>
          r.url.includes(m+'/')
        )||
        r.url.includes('yolo26n.onnx')||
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
