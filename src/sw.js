
const SHELL='lens-shell-__HASH__',FILES=__FILES__

self.addEventListener('install',e=>{
  e.waitUntil(
    caches.open(SHELL)
      .then(c=>c.addAll(FILES))
      .then(()=>self.skipWaiting())
  )
})

self.addEventListener('activate',e=>{
  e.waitUntil(
    caches.keys()
      .then(keys=>Promise.all(
        keys.filter(k=>k.startsWith('lens-shell-')&&k!==SHELL)
          .map(k=>caches.delete(k))
      ))
      .then(()=>self.clients.claim())
  )
})

self.addEventListener('fetch',e=>{
  const r=e.request
  const u=new URL(r.url)

  if(r.method!=='GET')return

  if(u.origin===location.origin){
    e.respondWith((async()=>{
      const c=await caches.open(SHELL)
      const cached=await c.match(r,{ignoreVary:true})

      if(r.mode==='navigate'){
        try{
          return await fetch(r)
        }catch{
          return await c.match('./index.html')
        }
      }

      if(cached)return cached

      try{
        return await fetch(r)
      }catch{
        return new Response('Recurso no disponible sin conexión',{
          status:503,
          headers:{'Content-Type':'text/plain'}
        })
      }
    })())
  }
})
