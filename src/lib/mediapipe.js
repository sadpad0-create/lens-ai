import {MP,WASM} from './models'
import {setStatus,mem} from './status'

async function modelBytes(url){
  const c=window.caches&&await caches.open('lens-models')
  let r=c&&await c.match(url)

  if(!r){
    setStatus(
      url===MP.objects?'objects':'gestures',
      {phase:'downloading'}
    )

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
