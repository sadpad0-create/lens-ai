const SHELL='lens-shell-__HASH__',FILES=__FILES__
self.addEventListener('install',e=>e.waitUntil(caches.open(SHELL).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting())))
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n.startsWith('lens-shell-')&&n!==SHELL).map(n=>caches.delete(n)))).then(()=>self.clients.claim())))
self.addEventListener('fetch',e=>{
  const r=e.request,u=new URL(r.url)
  if(r.method!=='GET')return
  const cdn=['cdn.jsdelivr.net','fonts.googleapis.com','fonts.gstatic.com'].includes(u.hostname)&&!u.pathname.includes('.traineddata')
  if(cdn)e.respondWith(caches.open('lens-cdn').then(async c=>{
    const hit=await c.match(r.url,{ignoreVary:true});if(hit)return hit
    const res=await fetch(r.url,{mode:'cors'});if(res.ok)await c.put(r.url,res.clone()).catch(()=>{});return res
  }))
  else if(u.origin===location.origin&&u.href.startsWith(self.registration.scope))e.respondWith(caches.open(SHELL).then(async c=>{
    if(r.mode==='navigate')return fetch(r).catch(()=>c.match('./index.html'))
    return await c.match(r,{ignoreVary:true})||fetch(r)
  }))
})
