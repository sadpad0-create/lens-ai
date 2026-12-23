
import {useEffect,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {House,ScanEye,ScanText,Hand,Image,FlaskConical,History as Hist,Settings as Cog} from 'lucide-react'
import {App,db} from './lib'
import Live from './camera'
import {Home,Scanner,Analyzer,Lab,History,Settings,Notice} from './pages'
import './styles.css'

const DEF={theme:'dark',lang:'es',quality:'fast',anim:true,thumbs:false}
const read=()=>{try{return {...DEF,...JSON.parse(localStorage.getItem('lens-cfg'))}}catch{return DEF}}

function Root(){
  const [cfg,setCfg]=useState(read)
  const [page,setPage]=useState(location.hash.slice(1)||'home')
  const [history,setHistory]=useState([])
  const [msg,setMsg]=useState('')
  const [online,setOnline]=useState(navigator.onLine)
  const selected=useRef(location.hash.slice(1)||'home')

  const t=(es,en)=>cfg.lang==='en'?en:es
  const toast=setMsg
  const refresh=()=>db.all().then(setHistory).catch(()=>toast(t('No se pudo abrir el almacenamiento.','Storage unavailable.')))

  const save=async(type,text,image)=>{
    try{
      await db.put({id:Date.now(),type,text,image})
      await refresh()
      toast(t('Guardado en historial','Saved to history'))
    }catch{
      toast(t('No se pudo guardar.','Could not save.'))
    }
  }

  const tools=[
    ['vision','Vision AI',ScanEye,t('Detecta objetos en vivo','Live object detection')],
    ['scanner','Image Scanner',ScanText,t('Extrae texto de fotos','Extract text from photos')],
    ['gestures','Gesture AI',Hand,t('Reconoce manos y gestos','Hands and gestures')],
    ['analyzer','Image Analyzer',Image,t('Clasifica imágenes','Classify images')],
    ['lab','AI Lab',FlaskConical,t('Modelos y su estado','Models and status')]
  ]

  const nav=[
    ['home',t('Inicio','Home'),House],
    ...tools,
    ['history',t('Historial','History'),Hist],
    ['settings',t('Ajustes','Settings'),Cog]
  ]

  useEffect(()=>{
    try{localStorage.setItem('lens-cfg',JSON.stringify(cfg))}catch{}
    const d=document.documentElement
    d.dataset.theme=cfg.theme
    d.dataset.anim=cfg.anim
    d.lang=cfg.lang
  },[cfg])

  useEffect(()=>{
    if(!msg)return
    const x=setTimeout(()=>setMsg(''),3000)
    return()=>clearTimeout(x)
  },[msg])

  useEffect(()=>{
    refresh()

    const net=()=>setOnline(navigator.onLine)
    addEventListener('online',net)
    addEventListener('offline',net)

    if(import.meta.env.PROD)
      navigator.serviceWorker?.register('./sw.js').catch(()=>toast(t('No se pudo activar el modo sin conexión.','Offline mode unavailable.')))

    const hash=()=>{
      const id=location.hash.slice(1)||'home'
      setPage(id)
      selected.current=id
      scrollTo(0,0)
    }

    const gesture=e=>{
      const action=e.detail
      const ids=['home','vision','scanner','gestures','analyzer','lab','history','settings']

      let index=ids.indexOf(selected.current)
      if(index<0)index=0

      if(action==='next'){
        index=(index+1)%ids.length
        selected.current=ids[index]
        const name=nav.find(x=>x[0]===ids[index])?.[1]||ids[index]
        toast(t('Seleccionado: ','Selected: ')+name)
      }

      if(action==='previous'){
        index=(index-1+ids.length)%ids.length
        selected.current=ids[index]
        const name=nav.find(x=>x[0]===ids[index])?.[1]||ids[index]
        toast(t('Seleccionado: ','Selected: ')+name)
      }

      if(action==='open'||action==='confirm'){
        location.hash=selected.current
      }

      if(action==='home'){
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
      removeEventListener('online',net)
      removeEventListener('offline',net)
      removeEventListener('hashchange',hash)
      removeEventListener('keydown',key)
      removeEventListener('lens-gesture-action',gesture)
    }
  },[])

  const view={
    home:<Home tools={tools} history={history}/>,
    vision:<Live key="o" kind="objects"/>,
    scanner:<Scanner/>,
    analyzer:<Analyzer/>,
    lab:<Lab/>,
    history:<History history={history} refresh={refresh}/>,
    settings:<Settings setCfg={setCfg} refresh={refresh} history={history}/>
  }

  const id=view[page]||page==='gestures'?'gestures':view[page]?page:'home'

  return <App.Provider value={{t,cfg,toast,save,online}}>

    <nav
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
        backdropFilter:'blur(55px) saturate(240%)',
        WebkitBackdropFilter:'blur(55px) saturate(240%)',
        boxShadow:'inset 0 1px 2px #ffffff45,0 0 22px #168bff35,0 12px 40px #0006'
      }}
    >
      {nav.map(([k,n,I])=>(
        <a
          key={k}
          href={'#'+k}
          aria-current={k===id?'page':undefined}
          style={{
            position:'relative',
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
            background:k===id?'#55dfff25':'transparent',
            color:k===id?'#69e5ff':'inherit'
          }}
        >
          <I style={{width:22,height:22,flexShrink:0}}/>
          <span>{n}</span>
        </a>
      ))}
    </nav>

    <main>
      {id!=='home'&&<h1>{nav.find(n=>n[0]===id)[1]}</h1>}

      {!online&&<p className="error" role="status">{t('Sin conexión','Offline')}</p>}

      {{vision:'objects',gestures:'gestures',analyzer:'classifier:'+cfg.quality}[id]&&
        <Notice id={{vision:'objects',gestures:'gestures',analyzer:'classifier:'+cfg.quality}[id]}/>
      }

      {view[id]}

      <div style={{display:id==='gestures'?'block':'none'}}>
        <Live kind="gestures"/>
      </div>
    </main>

    {msg&&<div className="toast" role="status">{msg}</div>}

  </App.Provider>
}

createRoot(document.getElementById('root')).render(<Root/>)
