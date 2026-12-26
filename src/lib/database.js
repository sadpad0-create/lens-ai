import {createContext,useContext} from 'react'

export const App=createContext()
export const useApp=()=>useContext(App)

let dbPromise=null

const open=()=>{
  if(dbPromise)return dbPromise

  dbPromise=new Promise((ok,no)=>{
    const r=indexedDB.open('lens-ai',2)

    r.onupgradeneeded=()=>{
      const d=r.result

      if(!d.objectStoreNames.contains('h')){
        d.createObjectStore('h',{keyPath:'id'})
      }

      if(!d.objectStoreNames.contains('embeddings')){
        d.createObjectStore('embeddings',{keyPath:'id'})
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
      t.onabort=()=>finish(
        no,
        t.error||new Error('Transaction aborted')
      )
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

  c.getContext('2d').drawImage(
    src,0,0,c.width,c.height
  )

  return new Promise(ok=>c.toBlob(ok,'image/jpeg',.7))
}
