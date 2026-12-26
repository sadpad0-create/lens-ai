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

export const onStatus=f=>{
  subs.add(f)
  return ()=>subs.delete(f)
}

export const mem=(k,d)=>setStatus(k,{
  mem:Math.max(0,(status[k]?.mem||0)+d),
  phase:null
})
