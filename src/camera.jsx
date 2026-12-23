
import {useEffect,useRef,useState} from 'react'
import {Camera,Pause,Play,Square,SwitchCamera,Save,Hand} from 'lucide-react'
import {useApp,loadTask,thumb,setStatus} from './lib'
import {translateLabel} from './labels'

const GESTURES={
  Closed_Fist:['Puño cerrado','Closed fist','✊'],
  Open_Palm:['Mano abierta','Open palm','✋'],
  Pointing_Up:['Señalando arriba','Pointing up','☝️'],
  Thumb_Down:['Pulgar abajo','Thumb down','👎'],
  Thumb_Up:['Pulgar arriba','Thumb up','👍'],
  Victory:['Victoria','Victory','✌️'],
  Pinch:['Pellizco','Pinch','🤏']
}

const translateHand=(name,lang)=>{
  if(lang==='en')return name||''
  return name==='Left'?'Izquierda':name==='Right'?'Derecha':name||''
}

const isPinching=points=>{
  if(!points||points.length<21)return false

  const wrist=points[0]
  const thumb=points[4]
  const index=points[8]
  const middleBase=points[9]
  const middleTip=points[12]

  const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)

  const palm=distance(wrist,middleBase)
  if(!palm)return false

  const pinchDistance=distance(thumb,index)/palm
  const middleExtension=distance(wrist,middleTip)/palm

  return pinchDistance<0.28&&middleExtension>1.15
}

export default function Live({kind}){
  const {t,cfg,toast,save}=useApp()

  const video=useRef()
  const canvas=useRef()
  const stream=useRef()
  const model=useRef()
  const timer=useRef()
  const loading=useRef()
  const paused=useRef(false)
  const alive=useRef(true)
  const session=useRef(0)
  const lastUiUpdate=useRef(0)

  const handsFreeRef=useRef(false)
  const handsPausedRef=useRef(false)
  const candidateRef=useRef('')
  const candidateCount=useRef(0)
  const armedRef=useRef(true)
  const neutralCount=useRef(0)

  const [state,setState]=useState('off')
  const [isPaused,setPaused]=useState(false)
  const [res,setRes]=useState([])
  const [err,setErr]=useState('')
  const [cams,setCams]=useState([])
  const [perm,setPerm]=useState('prompt')
  const [handsFree,setHandsFree]=useState(false)
  const [handsPaused,setHandsPaused]=useState(false)

  const updateResults=items=>{
    const now=performance.now()

    if(now-lastUiUpdate.current>=100){
      lastUiUpdate.current=now
      setRes(items)
    }
  }

  const release=()=>{
    session.current++
    clearTimeout(timer.current)
    stream.current?.getTracks().forEach(x=>x.stop())
    stream.current=null
  }

  const stop=()=>{
    release()
    paused.current=false
    handsFreeRef.current=false
    handsPausedRef.current=false
    candidateRef.current=''
    candidateCount.current=0
    armedRef.current=true
    neutralCount.current=0
    lastUiUpdate.current=0
    setHandsFree(false)
    setHandsPaused(false)
    setPaused(false)
    setState('off')
    setRes([])
    canvas.current?.getContext('2d')?.clearRect(0,0,canvas.current.width,canvas.current.height)
  }

  const toggle=()=>{
    if(!stream.current||!model.current)return

    paused.current=!paused.current
    setPaused(paused.current)

    if(paused.current){
      clearTimeout(timer.current)
      video.current.pause()
    }else{
      video.current.play().then(loop,stop)
    }
  }

  const dispose=()=>{
    const p=loading.current
    loading.current=model.current=null
    p?.then(m=>m.close(),()=>{})
  }

  const toggleHandsFree=()=>{
    const next=!handsFreeRef.current
    handsFreeRef.current=next
    handsPausedRef.current=false
    candidateRef.current=''
    candidateCount.current=0
    armedRef.current=true
    neutralCount.current=0
    setHandsFree(next)
    setHandsPaused(false)

    toast(next
      ?t('Modo manos libres activado','Hands-free mode enabled')
      :t('Modo manos libres desactivado','Hands-free mode disabled')
    )
  }

  const handleGesture=(name,score)=>{
    if(!handsFreeRef.current)return

    if(!name||name==='None'||name==='Open_Palm'||name==='ILoveYou'||score<0.70){
      neutralCount.current++
      candidateRef.current=''
      candidateCount.current=0

      if(neutralCount.current>=4){
        armedRef.current=true
      }
      return
    }

    neutralCount.current=0

    if(!armedRef.current)return

    if(name==='Pinch'){
      armedRef.current=false
      candidateRef.current=''
      candidateCount.current=0

      if(!handsPausedRef.current){
        dispatchEvent(new CustomEvent('lens-gesture-action',{
          detail:'mode-toggle'
        }))
      }
      return
    }

    if(candidateRef.current!==name){
      candidateRef.current=name
      candidateCount.current=1
      return
    }

    candidateCount.current++

    if(candidateCount.current<2)return

    armedRef.current=false
    candidateRef.current=''
    candidateCount.current=0

    if(name==='Closed_Fist'){
      const next=!handsPausedRef.current
      handsPausedRef.current=next
      setHandsPaused(next)

      toast(next
        ?t('Acciones manos libres pausadas','Hands-free actions paused')
        :t('Acciones manos libres reanudadas','Hands-free actions resumed')
      )
      return
    }

    if(handsPausedRef.current)return

    const actions={
      Pointing_Up:'next',
      Victory:'previous',
      Thumb_Up:'confirm',
      Thumb_Down:'home'
    }

    const action=actions[name]

    if(action){
      dispatchEvent(new CustomEvent('lens-gesture-action',{detail:action}))
    }
  }

  async function start(deviceId){
    release()
    const id=session.current
    setErr('')
    setState('loading')
    paused.current=false
    setPaused(false)

    handsFreeRef.current=false
    handsPausedRef.current=false
    setHandsFree(false)
    setHandsPaused(false)

    candidateRef.current=''
    candidateCount.current=0
    armedRef.current=true
    neutralCount.current=0
    lastUiUpdate.current=0

    try{
      if(!navigator.mediaDevices)throw {name:'Insecure'}

      const get=video=>navigator.mediaDevices.getUserMedia({audio:false,video})

      const s=await get({
        frameRate:{ideal:24,max:30},
        ...(deviceId?{deviceId:{exact:deviceId}}:{facingMode:kind==='objects'?'environment':'user'}),
        width:{ideal:cfg.quality==='high'?960:640}
      }).catch(e=>{
        if(e.name==='OverconstrainedError')return get(true)
        throw e
      })

      if(id!==session.current)return s.getTracks().forEach(x=>x.stop())

      stream.current=s
      s.getVideoTracks()[0].onended=()=>{
        stop()
        setErr(t('La cámara se desconectó.','Camera disconnected.'))
      }

      setPerm('granted')
      video.current.srcObject=s
      await video.current.play()

      setCams((await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='videoinput'))

      loading.current||=loadTask(kind)

      const m=await loading.current.catch(e=>{
        loading.current=null
        throw e
      })

      if(!alive.current)return

      model.current=m

      if(id!==session.current)return

      setState('on')
      loop()

    }catch(e){
      if(id!==session.current)return

      stop()

      if(e.name==='NotAllowedError')setPerm('denied')

      setErr({
        NotAllowedError:t('Permiso de cámara denegado. Actívalo en los ajustes del sitio.','Camera permission denied. Enable it in site settings.'),
        NotFoundError:t('No se encontró ninguna cámara.','No camera found.'),
        NotReadableError:t('Otra aplicación está usando la cámara.','Another app is using the camera.'),
        Insecure:t('La cámara requiere HTTPS o localhost.','Camera requires HTTPS or localhost.')
      }[e.name]||t('No se pudo cargar. Revisa tu conexión.','Loading failed. Check your connection.'))
    }
  }

  function loop(){
    clearTimeout(timer.current)
    let verified=false

    const tick=()=>{
      const v=video.current
      const c=canvas.current
      const began=performance.now()
      const base=cfg.quality==='high'?90:160

      if(paused.current||!stream.current)return

      if(v.readyState<2){
        timer.current=setTimeout(tick,base)
        return
      }

      try{
        if(c.width!==v.videoWidth){
          c.width=v.videoWidth
          c.height=v.videoHeight
        }

        const g=c.getContext('2d')
        g.clearRect(0,0,c.width,c.height)

        const s=Math.max(1,c.width/640)

        g.lineWidth=2*s
        g.strokeStyle=g.fillStyle='#22e4ff'
        g.font=`600 ${15*s}px Manrope,sans-serif`

        const {task,HAND}=model.current

        if(kind==='objects'){
          const detections=task.detectForVideo(v,began).detections
          const items=[]

          for(const d of detections){
            const {originX:x,originY:y,width:w,height:h}=d.boundingBox
            const {categoryName,score}=d.categories[0]
            const name=translateLabel(categoryName)

            g.strokeRect(x,y,w,h)
            g.fillText(`${name} ${Math.round(score*100)}%`,x+4,Math.max(y-6,16*s))

            items.push({name,score})
          }

          updateResults(items)

        }else{
          const r=task.recognizeForVideo(v,began)

          r.landmarks.forEach(p=>{
            HAND.forEach(({start,end})=>{
              g.beginPath()
              g.moveTo(p[start].x*c.width,p[start].y*c.height)
              g.lineTo(p[end].x*c.width,p[end].y*c.height)
              g.stroke()
            })

            p.forEach(q=>{
              g.beginPath()
              g.arc(q.x*c.width,q.y*c.height,4*s,0,7)
              g.fill()
            })
          })

          const first=r.gestures?.[0]?.[0]
          const pinching=isPinching(r.landmarks?.[0])

          const detectedName=pinching?'Pinch':first?.categoryName||'None'
          const detectedScore=pinching?0.98:first?.score||0

          handleGesture(detectedName,detectedScore)

          const now=performance.now()

          if(now-lastUiUpdate.current>=100){
            const items=r.landmarks.map((p,i)=>{
              const isPinch=pinching&&i===0
              const n=isPinch?GESTURES.Pinch:GESTURES[r.gestures?.[i]?.[0]?.categoryName]

              return {
                name:n?`${n[2]} ${t(n[0],n[1])}`:t('Sin gesto reconocido','No gesture recognized'),
                score:isPinch?0.98:r.gestures?.[i]?.[0]?.score||0,
                hand:translateHand(r.handedness[i]?.[0].categoryName,cfg.lang)
              }
            })

            updateResults(items)
          }
        }

        if(!verified){
          verified=true
          setStatus(kind,{ok:true,error:false})
        }

        timer.current=setTimeout(tick,Math.max(base,(performance.now()-began)*1.5))

      }catch{
        stop()
        dispose()
        setStatus(kind,{error:true})
        setErr(t('El análisis falló. Activa la cámara de nuevo.','Analysis failed. Start the camera again.'))
      }
    }

    tick()
  }

  useEffect(()=>{
    alive.current=true

    navigator.permissions?.query({name:'camera'}).then(p=>setPerm(p.state)).catch(()=>{})

    const hide=()=>{
      if(document.hidden)stop()
    }

    document.addEventListener('visibilitychange',hide)
    addEventListener('pagehide',stop)
    addEventListener('lens-pause',toggle)
    addEventListener('lens-stop',stop)

    return()=>{
      alive.current=false
      release()
      dispose()
      document.removeEventListener('visibilitychange',hide)
      removeEventListener('pagehide',stop)
      removeEventListener('lens-pause',toggle)
      removeEventListener('lens-stop',stop)
    }
  },[])

  const next=()=>{
    if(!cams.length)return
    const cur=stream.current.getVideoTracks()[0].getSettings().deviceId
    const i=cams.findIndex(c=>c.deviceId===cur)
    start(cams[(i+1)%cams.length].deviceId)
  }

  const record=()=>{
    save(
      kind,
      res.map(r=>`${r.name}: ${Math.round(r.score*100)}%`).join('\n'),
      cfg.thumbs?thumb(video.current):null
    )
  }

  return <>
    <p className={'perm '+perm}>
      {t('Permiso de cámara','Camera permission')}: {{
        granted:t('concedido','granted'),
        denied:t('denegado','denied'),
        prompt:t('sin solicitar','not requested')
      }[perm]}
    </p>

    <div className={'stage '+state}>
      <video ref={video} playsInline muted/>
      <canvas ref={canvas}/>

      {state!=='on'&&<div className="veil">
        {state==='loading'
          ?<><i className="spin"/>{t('Cargando cámara y modelo…','Loading camera and model…')}</>
          :<button className="primary" onClick={()=>start()}>
            <Camera/>{t('Activar cámara','Start camera')}
          </button>
        }
      </div>}
    </div>

    {err&&<p className="error" role="alert">{err}</p>}

    {state==='on'&&<div className="row">
      <button onClick={toggle}>
        {isPaused?<Play/>:<Pause/>}
        {isPaused?t('Reanudar','Resume'):t('Pausar','Pause')}
      </button>

      <button onClick={stop}>
        <Square/>{t('Detener','Stop')}
      </button>

      {cams.length>1&&<button onClick={next}>
        <SwitchCamera/>{t('Cambiar','Switch')}
      </button>}

      {kind!=='objects'&&<button
        className={handsFree?'primary':''}
        onClick={toggleHandsFree}
      >
        <Hand/>
        {handsFree
          ?t('Manos libres: ON','Hands-free: ON')
          :t('Manos libres: OFF','Hands-free: OFF')}
      </button>}

      {kind==='objects'&&<button disabled={!res.length} onClick={record}>
        <Save/>{t('Guardar','Save')}
      </button>}
    </div>}

    {kind!=='objects'&&handsFree&&
      <p className="muted" role="status">
        {handsPaused
          ?t('⏸ Modo manos libres pausado. Haz el gesto de puño cerrado para reanudar.','⏸ Hands-free paused. Make a closed fist to resume.')
          :t('● Modo manos libres activo. La cámara analiza tus gestos.','● Hands-free mode active. Camera is detecting gestures.')}
      </p>
    }

    <Bars items={res} empty={state==='on'?t('Nada detectado todavía.','Nothing detected yet.'):''}/>
  </>
}

export const Bars=({items,empty})=>
  items.length
    ?<ul className="bars">
      {items.map((r,i)=><li key={i}>
        <span>{r.name}{r.hand&&` (${r.hand})`}</span>
        <b>{Math.round(r.score*100)}%</b>
        <meter max="1" value={r.score}/>
      </li>)}
    </ul>
    :<p className="muted">{empty}</p>
