
import {YOLO} from '@ultralytics/yolo'

const YOLO_URL='https://huggingface.co/unileon-robotics/YOLO26-ONNX/resolve/main/yolo26n.onnx'
const YOLO_CACHE='lens-analyzer'

let yoloModel=null
let yoloPromise=null
let yoloReady=false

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
          onProgress?.({status:'loading'})

          const model=await loadYoloBlob(
            await cached.blob()
          )

          yoloModel=model
          yoloReady=true

          return model
        }catch(error){
          console.warn(
            'Se volverá a descargar YOLO:',
            error
          )

          await cache.delete(YOLO_URL)
        }
      }

      let model=null

      try{
        onProgress?.({
          status:'download',
          progress:0
        })

        const blob=await downloadYoloModel(onProgress)

        onProgress?.({status:'loading'})

        model=await loadYoloBlob(blob)

        try{
          await cache.put(
            YOLO_URL,
            new Response(blob,{
              headers:{
                'Content-Type':'application/octet-stream'
              }
            })
          )
        }catch(error){
          console.warn(
            'No se pudo guardar YOLO:',
            error
          )
        }

        yoloModel=model
        yoloReady=true

        return model

      }catch(error){
        await disposeResource(model)

        throw new Error(
          `No se pudo cargar YOLO: ${error?.message||error}`
        )
      }
    })().catch(error=>{
      yoloPromise=null
      yoloModel=null
      yoloReady=false
      throw error
    })
  }

  return yoloPromise
}

export async function preloadYOLO(onProgress){
  onProgress?.({status:'loading'})

  try{
    const model=await getYoloModel(onProgress)

    if(!model){
      throw new Error('No se pudo preparar YOLO26n.')
    }

    yoloReady=true

    onProgress?.({
      status:'ready',
      progress:100
    })

    return true

  }catch(error){
    yoloReady=false
    throw error
  }
}

/* VERIFICACIÓN */

export async function requireYOLO(onProgress){
  const model=await getYoloModel(onProgress)

  if(!model){
    throw new Error('YOLO26n no está preparado.')
  }

  yoloReady=true

  return model
}

/* DETECCIÓN */

export async function detectYOLO(image,onProgress){
  const model=await requireYOLO(onProgress)

  onProgress?.({status:'generating'})

  const results=await model.predict(
    image,
    {
      conf:0.10,
      iou:0.50
    }
  )

  const result=Array.isArray(results)
    ?results[0]
    :results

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

/* CIERRE */

export async function closeYOLO(){
  const model=yoloModel

  yoloModel=null
  yoloPromise=null
  yoloReady=false

  await disposeResource(model)
}
