import {inventory} from './inventory'
import {clsId} from './models'
import {setStatus,mem} from './status'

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
