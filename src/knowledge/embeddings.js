const DB_NAME='lens-ai'
const STORE_NAME='embeddings'
const DB_VERSION=2

let dbPromise=null

function openDB(){
  if(dbPromise)return dbPromise

  dbPromise=new Promise((resolve,reject)=>{
    const request=indexedDB.open(DB_NAME,DB_VERSION)

    request.onupgradeneeded=()=>{
      const db=request.result

      if(!db.objectStoreNames.contains('h')){
        db.createObjectStore('h',{keyPath:'id'})
      }

      if(!db.objectStoreNames.contains('embeddings')){
        db.createObjectStore('embeddings',{keyPath:'id'})
      }
    }

    request.onsuccess=()=>{
      const db=request.result

      db.onversionchange=()=>{
        db.close()
        dbPromise=null
      }

      resolve(db)
    }

    request.onerror=()=>{
      dbPromise=null
      reject(request.error)
    }
  })

  return dbPromise
}

async function readEmbeddings(id){
  const db=await openDB()

  return new Promise((resolve,reject)=>{
    const transaction=db.transaction(STORE_NAME,'readonly')
    const request=transaction.objectStore(STORE_NAME).get(id)

    request.onsuccess=()=>resolve(request.result||null)
    request.onerror=()=>reject(request.error)
  })
}

async function saveEmbeddings(id,model,labels,vectors){
  const db=await openDB()

  return new Promise((resolve,reject)=>{
    const transaction=db.transaction(STORE_NAME,'readwrite')

    transaction.objectStore(STORE_NAME).put({
      id,
      model,
      labels,
      vectors,
      version:2,
      savedAt:Date.now()
    })

    transaction.oncomplete=()=>resolve(vectors)
    transaction.onerror=()=>reject(transaction.error)
    transaction.onabort=()=>reject(
      transaction.error||new Error('Transaction aborted')
    )
  })
}

export async function getOrCreateEmbeddings(
  id,
  model,
  labels,
  generate
){
  const cached=await readEmbeddings(id)

  const stored=new Map()

  if(
    cached&&
    cached.model===model&&
    (cached.version===1||cached.version===2)&&
    Array.isArray(cached.labels)&&
    Array.isArray(cached.vectors)
  ){
    for(let i=0;i<cached.labels.length;i++){
      const label=cached.labels[i]
      const vector=cached.vectors[i]

      if(
        typeof label==='string'&&
        Array.isArray(vector)&&
        vector.length>0&&
        vector.every(Number.isFinite)
      ){
        stored.set(label,vector)
      }
    }
  }

  const missing=labels.filter(label=>!stored.has(label))

  if(missing.length){
    const generated=await generate(missing)

    if(
      !Array.isArray(generated)||
      generated.length!==missing.length||
      generated.some(vector=>
        !Array.isArray(vector)||
        !vector.length||
        !vector.every(Number.isFinite)
      )
    ){
      throw new Error('Los embeddings generados no son válidos.')
    }

    missing.forEach((label,index)=>{
      stored.set(label,generated[index])
    })

    const vectors=labels.map(label=>stored.get(label))

    await saveEmbeddings(id,model,labels,vectors)

    return vectors
  }

  return labels.map(label=>stored.get(label))
}
