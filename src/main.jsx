
import {useEffect,useRef,useState,useMemo,useCallback} from 'react'
import {createRoot} from 'react-dom/client'
import {House,ScanEye,ScanText,Hand,Image,FlaskConical,History as Hist,Settings as Cog} from 'lucide-react'
import {
  App,
  db,
  inventory,
  verify,
  ANALYZER_IDS,
  MOBILECLIP_ID
} from './lib'
import Live from './camera'
import Vision from './vision'
import {Home,Scanner,Analyzer,Lab,History,Settings,Notice} from './pages'
import './styles.css'

const DEF={theme:'dark',lang:'es',quality:'fast',anim:true,thumbs:false}
const read=()=>{try{return {...DEF,...JSON.parse(localStorage.getItem('lens-cfg'))}}catch{return DEF}}

// Evita preparar los modelos varias veces durante la misma sesión.
let analyzerStartupPromise=null

async function prepareAnalyzerModels(){
  try{
    const stored=await inventory()

    const models=[
      ANALYZER_IDS.detector,
      MOBILECLIP_ID
    ]

    for(const id of models){
      if(!stored?.disk?.[id])continue

      try{
        await verify(id)
      }catch(error){
        console.warn(`No se pudo preparar ${id}:`,error)
      }
    }
  }catch(error){
    console.warn('No se pudo comprobar la caché de los modelos:',error)
  }
}

function Root(){
  const [cfg,setCfg]=useState(read)
  const [page,setPage]=useState(location.hash.slice(1)||'home')
  const [history,setHistory]=useState([])
  const [msg,setMsg]=useState('')
  const [online,setOnline]=useState(navigator.onLine)
  const [selectMode,setSelectMode]=useState(false)
  const [bubble,setBubble]=useState(null)

  const selected=useRef(location.hash.slice(1)||'home')
  const cursor=useRef(null)
  const modeRef=useRef(false)
  const navRef=useRef(null)
  const audioRef=useRef(null)

  const t=useCallback((es,en)=>cfg.lang==='en'?en:es,[cfg.lang])
  const toast=setMsg

  const refresh=useCallback(
    ()=>db.all().then(setHistory).catch(()=>toast(t('No se pudo abrir el almacenamiento.','Storage unavailable.'))),
    [t]
  )

  // ACTIVACIÓN DEL AUDIO
  const unlockAudio=useCallback(async()=>{
    try{
      if(!audioRef.current){
        const AudioContextClass=window.AudioContext||window.webkitAudioContext
        if(!AudioContextClass)return
        audioRef.current=new AudioContextClass()
      }

      if(audioRef.current.state!=='running'){
        await audioRef.current.resume()
      }
    }catch{}
  },[])

  // SISTEMA DE AUDIO MEJORADO
  const playSound=useCallback((kind='tap')=>{
    const ctx=audioRef.current
    if(!ctx)return

    if(ctx.state!=='running'){
      ctx.resume().then(()=>{
        if(ctx.state==='running')playSound(kind)
      }).catch(()=>{})
      return
    }

    try{
      if(!ctx.masterBus){
        const compressor=ctx.createDynamicsCompressor()
        const master=ctx.createGain()

        compressor.threshold.value=-20
        compressor.knee.value=12
        compressor.ratio.value=10
        compressor.attack.value=.003
        compressor.release.value=.16

        master.gain.value=1.35

        compressor.connect(master)
        master.connect(ctx.destination)

        ctx.masterBus=compressor
        ctx.masterGain=master
      }

      const melodies={
        tap:[
          {f:880,at:0,d:.20,v:.045},
          {f:1174.66,at:.045,d:.25,v:.022}
        ],
        page:[
          {f:523.25,at:0,d:.30,v:.038},
          {f:659.25,at:.10,d:.32,v:.032},
          {f:783.99,at:.20,d:.38,v:.027}
        ],
        success:[
          {f:587.33,at:0,d:.25,v:.035},
          {f:739.99,at:.09,d:.30,v:.032},
          {f:880,at:.18,d:.34,v:.029},
          {f:1174.66,at:.27,d:.42,v:.022}
        ]
      }

      const notes=melodies[kind]||melodies.tap
      const now=ctx.currentTime

      notes.forEach(note=>{
        const start=now+note.at

        const osc=ctx.createOscillator()
        const harmonic=ctx.createOscillator()
        const filter=ctx.createBiquadFilter()
        const gain=ctx.createGain()
        const harmonicGain=ctx.createGain()

        osc.type='sine'
        osc.frequency.setValueAtTime(note.f*1.18,start)
        osc.frequency.exponentialRampToValueAtTime(
          note.f*.78,
          start+note.d*.65
        )
        osc.frequency.exponentialRampToValueAtTime(
          note.f*.88,
          start+note.d
        )

        harmonic.type='sine'
        harmonic.frequency.setValueAtTime(note.f*2.02,start)
        harmonic.frequency.exponentialRampToValueAtTime(
          note.f*1.65,
          start+note.d
        )

        filter.type='lowpass'
        filter.frequency.setValueAtTime(2600,start)
        filter.frequency.exponentialRampToValueAtTime(
          950,
          start+note.d
        )
        filter.Q.value=.65

        gain.gain.setValueAtTime(.0001,start)
        gain.gain.exponentialRampToValueAtTime(
          note.v*2.2,
          start+.018
        )
        gain.gain.exponentialRampToValueAtTime(
          .0001,
          start+note.d
        )

        harmonicGain.gain.setValueAtTime(.0001,start)
        harmonicGain.gain.exponentialRampToValueAtTime(
          note.v*.352,
          start+.025
        )
        harmonicGain.gain.exponentialRampToValueAtTime(
          .0001,
          start+note.d*.75
        )

        osc.connect(gain)
        harmonic.connect(harmonicGain)
        gain.connect(filter)
        harmonicGain.connect(filter)
        filter.connect(ctx.masterBus)

        osc.start(start)
        harmonic.start(start)

        osc.stop(start+note.d+.02)
        harmonic.stop(start+note.d+.02)
      })
    }catch{}
  },[])

  const save=useCallback(async(type,text,image)=>{
    try{
      await db.put({id:Date.now(),type,text,image})
      await refresh()
      toast(t('Guardado en historial','Saved to history'))
      playSound('success')
    }catch{
      toast(t('No se pudo guardar.','Could not save.'))
    }
  },[refresh,t,playSound])

  const tools=useMemo(()=>[
    ['vision','Vision AI',ScanEye,t('Identifica plantas, animales y objetos desde una foto','Identify plants, animals and objects from a photo')],
    ['scanner','Image Scanner',ScanText,t('Extrae texto de fotos','Extract text from photos')],
    ['gestures','Gesture AI',Hand,t('Reconoce manos y gestos','Hand and gesture recognition')],
    ['analyzer','Image Analyzer',Image,t('Clasifica imágenes','Classify images')],
    ['lab','AI Lab',FlaskConical,t('Modelos y su estado','Models and status')]
  ],[t])

  const nav=useMemo(()=>[
    ['home',t('Inicio','Home'),House],
    ...tools,
    ['history',t('Historial','History'),Hist],
    ['settings',t('Ajustes','Settings'),Cog]
  ],[tools,t])

  const clearCursor=()=>{
    if(cursor.current){
      cursor.current.classList.remove('gesture-cursor')
      cursor.current=null
    }
  }

  const getTargets=()=>{
    return Array.from(document.querySelectorAll(
      'main a[href],main button:not(:disabled),main input:not(:disabled):not([type="hidden"]),main select:not(:disabled),main textarea:not(:disabled),main summary,main [tabindex]:not([tabindex="-1"])'
    )).filter(el=>{
      const style=getComputedStyle(el)
      return el.getClientRects().length>0&&
        style.visibility!=='hidden'&&
        style.display!=='none'&&
        !el.closest('[aria-hidden="true"]')
    })
  }

  const moveCursor=direction=>{
    const targets=getTargets()

    if(!targets.length){
      clearCursor()
      toast(t('No hay controles disponibles.','No controls available.'))
      return
    }

    let index=targets.indexOf(cursor.current)

    if(index<0)index=direction>0?-1:0

    index=(index+direction+targets.length)%targets.length

    clearCursor()

    const target=targets[index]
    cursor.current=target
    target.classList.add('gesture-cursor')
    target.scrollIntoView({block:'nearest',behavior:'smooth'})

    const name=target.getAttribute('aria-label')||
      target.innerText?.trim().replace(/\s+/g,' ').slice(0,45)||
      target.tagName.toLowerCase()

    toast(t('Control: ','Control: ')+name)
  }

  const confirmCursor=()=>{
    const targets=getTargets()
    const target=targets.includes(cursor.current)?cursor.current:null

    if(!target){
      toast(t('Primero selecciona un control.','Select a control first.'))
      return
    }

    if(target.tagName==='SELECT'){
      try{
        if(target.showPicker){
          target.showPicker()
          return
        }
      }catch{}

      target.focus()
      target.click()
      return
    }

    if(target.matches('input[type="text"],input[type="search"],input[type="email"],input[type="number"],input[type="password"],textarea')){
      target.focus()
      toast(t('Campo listo para escribir','Field ready for typing'))
      return
    }

    target.focus({preventScroll:true})
    target.click()
  }

  const changePage=direction=>{
    const ids=['home','vision','scanner','gestures','analyzer','lab','history','settings']
    let index=ids.indexOf(selected.current)

    if(index<0)index=0

    index=(index+direction+ids.length)%ids.length

    const next=ids[index]
    selected.current=next

    clearCursor()
    toast(t('Ventana: ','Page: ')+(nav.find(x=>x[0]===next)?.[1]||next))
    location.hash=next
  }

  const toggleMode=()=>{
    const next=!modeRef.current

    modeRef.current=next
    setSelectMode(next)
    clearCursor()

    if(next)moveCursor(1)

    toast(next
      ?t('Modo selección activado','Selection mode enabled')
      :t('Modo navegación activado','Navigation mode enabled')
    )
  }

  // GUARDAR CONFIGURACIÓN
  useEffect(()=>{
    try{localStorage.setItem('lens-cfg',JSON.stringify(cfg))}catch{}
    const d=document.documentElement
    d.dataset.theme=cfg.theme
    d.dataset.anim=cfg.anim
    d.lang=cfg.lang
  },[cfg])

  // PREPARACIÓN AUTOMÁTICA DE YOLO Y MOBILECLIP
  useEffect(()=>{
    if(!analyzerStartupPromise){
      analyzerStartupPromise=prepareAnalyzerModels()
    }
  },[])

  useEffect(()=>{
    if(!msg)return
    const x=setTimeout(()=>setMsg(''),3000)
    return()=>clearTimeout(x)
  },[msg])

  useEffect(()=>{
    const uiSound=e=>{
      const target=e.target.closest?.(
        'button,.btn,[role="button"],nav.bottom-nav a'
      )

      if(!target||target.disabled||target.getAttribute('aria-disabled')==='true')return

      unlockAudio().then(()=>playSound('tap'))
    }

    const net=()=>setOnline(navigator.onLine)

    refresh()

    document.addEventListener('pointerdown',uiSound,true)
    addEventListener('online',net)
    addEventListener('offline',net)

    if(import.meta.env.PROD)
      navigator.serviceWorker?.register('./sw.js').catch(()=>toast(t('No se pudo activar el modo sin conexión.','Offline mode unavailable.')))

    const hash=()=>{
      const id=location.hash.slice(1)||'home'
      setPage(id)
      selected.current=id
      clearCursor()
      scrollTo(0,0)
      playSound('page')
    }

    const gesture=e=>{
      const action=e.detail

      if(action==='mode-toggle'){
        toggleMode()
        return
      }

      if(action==='next'){
        if(modeRef.current)moveCursor(1)
        else changePage(1)
      }

      if(action==='previous'){
        if(modeRef.current)moveCursor(-1)
        else changePage(-1)
      }

      if(action==='confirm'){
        if(modeRef.current)confirmCursor()
      }

      if(action==='home'){
        clearCursor()
        selected.current='home'
        location.hash='home'
      }
    }

    const key=e=>{
      if(e.ctrlKey||e.metaKey||e.altKey||/INPUT|TEXTAREA|SELECT|BUTTON/.test(e.target.tagName))return

      const ids=['home','vision','scanner','gestures','analyzer','lab','history','settings']

      if(ids[e.key-1])location.hash=ids[e.key-1]

      if(e.code==='Space'){
        e.preventDefault()
        dispatchEvent(new Event('lens-pause'))
      }

      if(e.key==='Escape')dispatchEvent(new Event('lens-stop'))
    }

    addEventListener('hashchange',hash)
    addEventListener('keydown',key)
    addEventListener('lens-gesture-action',gesture)

    return()=>{
      document.removeEventListener('pointerdown',uiSound,true)
      removeEventListener('online',net)
      removeEventListener('offline',net)
      removeEventListener('hashchange',hash)
      removeEventListener('keydown',key)
      removeEventListener('lens-gesture-action',gesture)
      clearCursor()
    }
  },[t,refresh,unlockAudio,playSound])

  const id=page==='gestures'?'gestures':page==='vision'||page==='scanner'||page==='analyzer'||page==='lab'||page==='history'||page==='settings'?page:'home'

  const view=useMemo(()=>({
    home:<Home tools={tools} history={history}/>,
    vision:<Vision/>,
    scanner:<Scanner/>,
    analyzer:<Analyzer/>,
    lab:<Lab/>,
    history:<History history={history} refresh={refresh}/>,
    settings:<Settings setCfg={setCfg} refresh={refresh} history={history}/>
  }),[tools,history,refresh])

  useEffect(()=>{
    const updateBubble=()=>{
      const navElement=navRef.current
      if(!navElement)return

      const active=navElement.querySelector('a[aria-current]')
      if(!active)return

      setBubble({
        x:active.offsetLeft,
        y:active.offsetTop,
        w:active.offsetWidth,
        h:active.offsetHeight
      })
    }

    updateBubble()

    const timer=setTimeout(updateBubble,100)
    window.addEventListener('resize',updateBubble)

    return()=>{
      clearTimeout(timer)
      window.removeEventListener('resize',updateBubble)
    }
  },[id])

  const contextValue=useMemo(
    ()=>({t,cfg,toast,save,online}),
    [t,cfg,toast,save,online]
  )

  return <App.Provider value={contextValue}>

    <style>{`
      .gesture-cursor{
        outline:3px solid #55e7ff !important;
        outline-offset:4px !important;
        box-shadow:0 0 0 5px #55e7ff35,0 0 22px #55e7ff90 !important;
        position:relative;
        z-index:5;
        transition:outline .12s,box-shadow .12s;
      }

      nav.bottom-nav,
      nav.bottom-nav a,
      nav.bottom-nav a *{
        -webkit-tap-highlight-color:transparent !important;
        -webkit-touch-callout:none;
        tap-highlight-color:transparent;
      }

      nav.bottom-nav>a[aria-current],
      .bottom-nav>a[aria-current]{
        background:transparent !important;
        border-color:transparent !important;
        box-shadow:none !important;
      }
    `}</style>

    <nav
      ref={navRef}
      className="bottom-nav"
      style={{
        position:'fixed',
        zIndex:9999,
        top:'auto',
        bottom:'calc(10px + env(safe-area-inset-bottom))',
        left:12,
        right:12,
        width:'auto',
        height:76,
        display:'flex',
        flexDirection:'row',
        flexWrap:'nowrap',
        justifyContent:'flex-start',
        alignItems:'center',
        gap:8,
        padding:'8px 12px',
        overflowX:'auto',
        overflowY:'hidden',
        whiteSpace:'nowrap',
        touchAction:'pan-x',
        WebkitOverflowScrolling:'touch',
        scrollbarWidth:'none',
        border:'1px solid #75dfff80',
        borderRadius:28,
        background:'linear-gradient(180deg,#102d55ed,#071a38f5)',
        backdropFilter:'blur(18px) saturate(180%)',
        WebkitBackdropFilter:'blur(18px) saturate(180%)',
        boxShadow:'inset 0 1px 2px #ffffff45,0 0 22px #168bff35,0 12px 40px #0006'
      }}
    >

      {bubble&&
        <div
          style={{
            position:'absolute',
            left:0,
            top:0,
            width:bubble.w,
            height:bubble.h,
            transform:`translate3d(${bubble.x}px,${bubble.y}px,0)`,
            borderRadius:'50%',
            pointerEvents:'none',
            zIndex:0,
            background:'radial-gradient(ellipse at 30% 18%,#ffffff80 0%,#ffffff35 22%,#8bdfff38 58%,#ffffff15 100%)',
            border:'1px solid #ffffff80',
            boxShadow:'0 0 20px #55dfff55,inset 0 2px 8px #ffffff85,inset 0 -4px 10px #55bfff30',
            backdropFilter:'blur(10px) saturate(150%)',
            WebkitBackdropFilter:'blur(10px) saturate(150%)',
            transition:'transform .65s cubic-bezier(.22,1,.36,1),width .55s,height .55s',
            willChange:'transform'
          }}
        />
      }

      {nav.map(([k,n,I])=>(
        <a
          key={k}
          href={'#'+k}
          aria-current={k===id?'page':undefined}
          style={{
            position:'relative',
            zIndex:1,
            flex:'0 0 105px',
            minWidth:105,
            maxWidth:105,
            width:105,
            height:62,
            display:'flex',
            flexDirection:'column',
            alignItems:'center',
            justifyContent:'center',
            gap:4,
            margin:0,
            padding:5,
            border:'1px solid transparent',
            borderRadius:17,
            fontSize:10,
            lineHeight:1.2,
            whiteSpace:'nowrap',
            background:'transparent',
            color:k===id?'#69e5ff':'inherit'
          }}
        >
          <I style={{width:22,height:22,flexShrink:0}}/>
          <span>{n}</span>
        </a>
      ))}
    </nav>

    <main className="page-transition">

      <div key={id}>
        {id!=='home'&&<h1>{nav.find(n=>n[0]===id)[1]}</h1>}

        {!online&&<p className="error" role="status">{t('Sin conexión','Offline')}</p>}

        {{
          gestures:'gestures',
          analyzer:'classifier:'+cfg.quality
        }[id]&&
          <Notice id={{
            gestures:'gestures',
            analyzer:'classifier:'+cfg.quality
          }[id]}/>
        }

        {view[id]}

        {id==='gestures'&&
          <section style={{
            margin:'18px 0 110px',
            padding:16,
            borderRadius:20,
            background:'var(--glass)',
            border:'1px solid var(--line)'
          }}>
            <h2 style={{marginTop:0}}>{t('📖 Guía de gestos','📖 Gesture guide')}</h2>

            <p className="muted">
              {t(
                'Realiza los gestos lentamente y mantenlos un instante. Mantén tu mano visible dentro del encuadre, procura tener buena iluminación y evita obstáculos o movimientos bruscos. Se recomienda usar la cámara frontal.',
                'Perform gestures slowly and hold them briefly. Keep your hand visible in the frame, use good lighting, and avoid obstacles or sudden movements. The front camera is recommended.'
              )}
            </p>

            <div style={{
              display:'grid',
              gridTemplateColumns:'repeat(auto-fit,minmax(220px,1fr))',
              gap:10
            }}>
              {[
                ['☝️',t('Dedo índice','Index finger'),t('Siguiente ventana o control.','Next page or control.')],
                ['✌️',t('Dos dedos','Two fingers'),t('Ventana o control anterior.','Previous page or control.')],
                ['🤏',t('Pellizco','Pinch'),t('Alterna entre modo navegación y selección. Al entrar en selección, resalta el primer control.','Switches between navigation and selection. When entering selection, highlights the first control.')],
                ['👍',t('Pulgar arriba','Thumb up'),t('Confirma o activa el control resaltado. En campos de texto, permite comenzar a escribir.','Confirms or activates the highlighted control. In text fields, prepares them for typing.')],
                ['👎',t('Pulgar abajo','Thumb down'),t('Regresa directamente a la pantalla de inicio.','Returns directly to the home screen.')],
                ['✊',t('Puño cerrado','Closed fist'),t('Pausa o reanuda los comandos manos libres sin apagar la cámara ni detener el análisis.','Pauses or resumes hands-free commands without turning off the camera or stopping analysis.')]
              ].map(([emoji,name,desc])=>(
                <div key={name} style={{
                  padding:13,
                  borderRadius:15,
                  background:'var(--glass-strong)',
                  border:'1px solid var(--line)'
                }}>
                  <div style={{fontSize:25,marginBottom:5}}>{emoji}</div>
                  <strong>{name}</strong>
                  <p className="muted" style={{fontSize:13,marginBottom:0}}>
                    {desc}
                  </p>
                </div>
              ))}
            </div>
          </section>
        }
      </div>

      <div style={{display:id==='gestures'?'block':'none'}}>
        <Live kind="gestures"/>
      </div>

    </main>

    {id==='gestures'&&
      <div className="muted" style={{textAlign:'center',padding:'4px 12px'}}>
        {selectMode
          ?t('🤏 Modo selección activo','🤏 Selection mode active')
          :t('🧭 Modo navegación activo','🧭 Navigation mode active')}
      </div>
    }

    {msg&&<div className="toast" role="status">{msg}</div>}

  </App.Provider>
}

createRoot(document.getElementById('root')).render(<Root/>)
