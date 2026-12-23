
import {useEffect,useRef,useState} from 'react'
import {Upload,Copy,Download,Trash2,Eraser,ScanText,Sparkles,Camera} from 'lucide-react'
import {useApp,db,thumb,status,onStatus,loadTask,loadOcr,inventory,verify,wipeData,clsId} from './lib'
import {Bars} from './camera'

const date=(d,l)=>new Date(d).toLocaleString(l)
export const Names={objects:'Vision AI',ocr:'Image Scanner',gestures:'Gesture AI',classifier:'Image Analyzer'}

export function Home({tools,history}){
  const {t,cfg}=useApp()
  return <>
    <div className="hero"><div><h1>LENS AI</h1><p>{t('Tu laboratorio de visión artificial. Las imágenes se procesan en este dispositivo.','Your computer vision lab. Images are processed on this device.')}</p>
      <a className="btn primary" href="#vision"><Camera/>{t('Abrir cámara','Open camera')}</a></div><div className="lens" aria-hidden="true"><i/></div></div>
    <div className="grid">{tools.map(([id,name,Icon,desc])=><a key={id} className="card" href={'#'+id}><Icon/><h3>{name}</h3><p>{desc}</p></a>)}</div>
    <h2>{t('Análisis realizados','Analyses run')}: {history.length}</h2>
    <div className="stats">{Object.entries(Names).map(([k,n])=><div key={k}><b>{history.filter(h=>h.type===k).length}</b>{n}</div>)}</div>
    <h2>{t('Actividad reciente','Recent activity')}</h2>
    {history.length?history.slice(0,4).map(h=><a className="item" href="#history" key={h.id}><b>{Names[h.type]}</b><small>{date(h.id,cfg.lang)}</small></a>):<p className="empty">{t('Aún no hay análisis. Elige una herramienta para empezar.','No analyses yet. Pick a tool to start.')}</p>}
  </>
}

function Picker({url,setFile,imgRef}){
  const {t,toast}=useApp()
  const pick=f=>{if(!f)return;if(!f.type.startsWith('image/'))return toast(t('Elige un archivo de imagen.','Choose an image file.'));setFile(f)}
  return <label className="drop" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();pick(e.dataTransfer.files[0])}}>
    {url?<img ref={imgRef} src={url} alt={t('Vista previa','Preview')}/>:<><Upload/>{t('Toca para elegir o arrastra una imagen','Tap to choose or drop an image')}</>}
    <input type="file" accept="image/*" onChange={e=>{pick(e.target.files[0]);e.target.value=''}}/></label>
}
function useImage(){
  const [file,setFile]=useState(null),[url,setUrl]=useState('')
  useEffect(()=>{if(!file)return setUrl('');const u=URL.createObjectURL(file);setUrl(u);return()=>URL.revokeObjectURL(u)},[file])
  return [url,setFile,useRef()]
}

export function Scanner(){
  const {t,cfg,save,toast}=useApp()
  const [url,setFile,img]=useImage(),[lang,setLang]=useState('spa'),[text,setText]=useState(''),[pct,setPct]=useState(null),[err,setErr]=useState('')
  const worker=useRef(),run=useRef(0)
  const kill=()=>{run.current++;worker.current?.close();worker.current=null}
  useEffect(()=>kill,[])
  async function scan(){
    kill();const id=run.current;setErr('');setPct(0)
    try{
      const image=cfg.thumbs?await thumb(img.current):null
      const w=await loadOcr(lang,setPct)
      if(id!==run.current)return w.close()
      worker.current=w
      const out=await w.read(url)
      if(id!==run.current)return
      setText(out)
      if(out)save('ocr',out,image);else toast(t('No se encontró texto.','No text found.'))
    }catch{if(id===run.current)setErr(t('No se pudo leer. Revisa tu conexión y la imagen.','Could not read. Check connection and image.'))}
    finally{if(id===run.current){setPct(null);worker.current?.close();worker.current=null}}
  }
  const download=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type:'text/plain'}));a.download='lens-ai.txt';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}
  return <><Picker url={url} imgRef={img} setFile={f=>{kill();setPct(null);setText('');setFile(f)}}/>
    <Notice id={'ocr:'+lang}/>
    <div className="row"><select value={lang} onChange={e=>setLang(e.target.value)} aria-label="OCR"><option value="spa">Español</option><option value="eng">English</option><option value="por">Português</option><option value="fra">Français</option></select>
      <button className="primary" disabled={!url||pct!==null} onClick={scan}><ScanText/>{t('Extraer texto','Extract text')}</button>
      <button disabled={!url} onClick={()=>{kill();setPct(null);setText('');setFile(null)}}><Eraser/>{t('Limpiar','Clear')}</button></div>
    {pct!==null&&<progress max="100" value={pct}/>}{err&&<p className="error">{err}</p>}
    {text&&<><textarea rows="10" value={text} onChange={e=>setText(e.target.value)}/><div className="row">
      <button onClick={()=>navigator.clipboard.writeText(text).then(()=>toast(t('Copiado','Copied')),()=>toast(t('No se pudo copiar','Copy failed')))}><Copy/>{t('Copiar','Copy')}</button>
      <button onClick={download}><Download/>TXT</button></div></>}
  </>
}

export function Analyzer(){
  const {t,cfg,save}=useApp()
  const [url,setFile,img]=useImage()
  const [res,setRes]=useState([])
  const [busy,setBusy]=useState(false)
  const [err,setErr]=useState('')
  const model=useRef(null)
  const run=useRef(0)

  const names={
    person:'persona',bicycle:'bicicleta',car:'auto',
    motorcycle:'motocicleta',airplane:'avión',bus:'autobús',
    train:'tren',truck:'camión',boat:'barco',
    traffic_light:'semáforo',fire_hydrant:'hidrante',
    stop_sign:'señal de alto',bench:'banco',
    bird:'pájaro',cat:'gato',dog:'perro',
    horse:'caballo',sheep:'oveja',cow:'vaca',
    elephant:'elefante',bear:'oso',zebra:'cebra',
    giraffe:'jirafa',backpack:'mochila',umbrella:'paraguas',
    handbag:'bolso',tie:'corbata',suitcase:'maleta',
    frisbee:'frisbee',skis:'esquís',snowboard:'tabla de snowboard',
    sports_ball:'pelota',kite:'cometa',baseball_bat:'bate',
    baseball_glove:'guante de béisbol',skateboard:'patineta',
    surfboard:'tabla de surf',tennis_racket:'raqueta',
    bottle:'botella',wine_glass:'copa',cup:'taza',
    fork:'tenedor',knife:'cuchillo',spoon:'cuchara',
    bowl:'tazón',banana:'plátano',apple:'manzana',
    sandwich:'sándwich',orange:'naranja',broccoli:'brócoli',
    carrot:'zanahoria',hot_dog:'hot dog',pizza:'pizza',
    donut:'dona',cake:'pastel',chair:'silla',
    couch:'sofá',potted_plant:'planta en maceta',
    bed:'cama',dining_table:'mesa',toilet:'inodoro',
    tv:'televisor',laptop:'computadora portátil',
    mouse:'ratón',remote:'control remoto',
    keyboard:'teclado',cell_phone:'celular',
    microwave:'microondas',oven:'horno',toaster:'tostadora',
    sink:'lavadero',refrigerator:'refrigeradora',
    book:'libro',clock:'reloj',vase:'jarrón',
    scissors:'tijeras',teddy_bear:'oso de peluche',
    hair_drier:'secador',toothbrush:'cepillo de dientes'
  }

  useEffect(()=>{
    return ()=>{
      run.current++
      const p=model.current
      model.current=null
      p?.then(m=>m.close(),()=>{})
    }
  },[])

  async function analyze(){
    const id=++run.current
    setBusy(true)
    setErr('')
    setRes([])

    try{
      if(!img.current?.complete||!img.current.naturalWidth)
        throw new Error('image')

      model.current ||= loadTask('objects','IMAGE').catch(e=>{
        model.current=null
        throw e
      })

      const detector=await model.current
      if(id!==run.current)return

      const output=detector.task.detect(img.current)

      const items=output.detections.map(d=>{
        const category=d.categories?.[0]
        const box=d.boundingBox
        const x=box?box.originX+box.width/2:0
        const y=box?box.originY+box.height/2:0
        const w=img.current.naturalWidth
        const h=img.current.naturalHeight

        const horizontal=x<w/3?'izquierda':x>w*2/3?'derecha':'centro'
        const vertical=y<h/3?'arriba':y>h*2/3?'abajo':'centro'
        const position=vertical==='centro'
          ?horizontal
          :horizontal==='centro'?vertical:`${vertical} a la ${horizontal}`

        const label=category?.categoryName||'Objeto'
        const key=label.toLowerCase().replaceAll(' ','_')
        const name=names[key]||label

        return {
          name:`${name} · ${position}`,
          score:category?.score||0
        }
      })

      if(id!==run.current)return

      setRes(items)

      if(items.length){
        const text=items.map(i=>
          `${i.name}: ${(i.score*100).toFixed(1)}%`
        ).join('\n')
        const image=cfg.thumbs?await thumb(img.current):null
        if(id===run.current)save('classifier',text,image)
      }
    }catch(e){
      if(id===run.current)
        setErr(t(
          'No se pudo analizar la imagen. Comprueba tu conexión e inténtalo de nuevo.',
          'Could not analyze the image. Check your connection and retry.'
        ))
    }finally{
      if(id===run.current)setBusy(false)
    }
  }

  const change=f=>{
    run.current++
    setRes([])
    setBusy(false)
    setErr('')
    setFile(f)
  }

  return <>
    <Picker url={url} imgRef={img} setFile={change}/>
    <Notice id="objects"/>
    <div className="row">
      <button className="primary" disabled={!url||busy} onClick={analyze}>
        <Sparkles/>{t('Analizar objetos','Analyze objects')}
      </button>
      <button disabled={!url} onClick={()=>change(null)}>
        <Eraser/>{t('Limpiar','Clear')}
      </button>
    </div>
    {busy&&<p><i className="spin"/> {t('Detectando objetos...','Detecting objects...')}</p>}
    {err&&<p className="error">{err}</p>}
    <Bars items={res} empty={t(
      'Aquí aparecerán los objetos detectados y sus posiciones.',
      'Detected objects and their positions will appear here.'
    )}/>
  </>
}

export function Notice({id}){
  const {t,online}=useApp()
  const [inv,setInv]=useState()
  useEffect(()=>{let on=true;const check=()=>inventory().then(x=>on&&setInv(x),()=>{});check();const off=onStatus(check);return()=>{on=false;off()}},[id])
  if(!inv||inv.offline[id])return null
  if(!online)return <p className="empty" role="status">{t('Sin conexión: faltan recursos de esta herramienta. Conéctate y verifícala una vez en AI Lab.','Offline: this tool is missing resources. Connect and verify it once in AI Lab.')}</p>
  return <p className="muted">{inv.disk[id]?t('Modelo descargado; aún falta preparar el modo sin conexión.','Model downloaded; offline use not ready yet.'):t('El primer uso descargará el modelo.','First use downloads the model.')}</p>
}

export function Lab(){
  const {t,cfg,toast,online}=useApp()
  const [s,setS]=useState({...status}),[inv,setInv]=useState({disk:{},offline:{}}),[lang,setLang]=useState(cfg.lang==='en'?'eng':'spa'),[busy,setBusy]=useState('')
  useEffect(()=>{const check=()=>inventory().then(setInv,()=>{});check();return onStatus(x=>{setS(x);check()})},[])
  const test=async k=>{setBusy(k);try{await verify(k)}catch{toast(t('La verificación falló.','Verification failed.'))}setBusy('')}
  const list=[['objects','EfficientDet-Lite0',t('Detecta 80 tipos de objetos','Detects 80 object types'),'vision'],['gestures','MediaPipe Gesture',t('21 puntos por mano y 7 gestos','21 points per hand, 7 gestures'),'gestures'],['ocr:'+lang,'Tesseract.js 5',t('Texto en cuatro idiomas','Text in four languages'),'scanner'],['classifier:'+cfg.quality,clsId(cfg.quality).split('/')[1],t('Clasifica imágenes (1000 clases)','Classifies images (1000 classes)'),'analyzer']]
  const label=k=>{const x=s[k]||{},d=inv.disk[k]
    if(x.phase)return x.phase==='downloading'?t('Descargando','Downloading'):t('Cargando','Loading')
    if(x.error)return 'Error'
    if(x.mem)return x.ok?t('En memoria, funcionando correctamente','In memory, working'):t('Cargado en memoria','Loaded in memory')
    return !d?t('No descargado','Not downloaded'):x.ok?t('Descargado, funcionó en esta sesión','Downloaded, worked this session'):t('Descargado','Downloaded')}
  return <div className="grid">{list.map(([k,n,d,href])=><div className="card" key={href}><h3>{n}</h3><p>{d}</p><p role="status">{label(k)}</p>{inv.offline[k]&&<p className="muted">{t('Disponible sin conexión','Available offline')}</p>}
    {href==='scanner'&&<select value={lang} onChange={e=>setLang(e.target.value)} aria-label="OCR"><option value="spa">Español</option><option value="eng">English</option><option value="por">Português</option><option value="fra">Français</option></select>}
    <div className="row"><a className="btn" href={'#'+href}>{t('Probar','Try')}</a><button disabled={!!busy||(!online&&!inv.disk[k])} onClick={()=>test(k)}>{busy===k?<i className="spin"/>:<Download/>}{inv.disk[k]?t('Verificar','Verify'):t('Descargar','Download')}</button></div></div>)}</div>
}

function Thumb({image}){
  const [url,setUrl]=useState(typeof image==='string'?image:'')
  useEffect(()=>{if(typeof image==='string')return;const u=URL.createObjectURL(image);setUrl(u);return()=>URL.revokeObjectURL(u)},[image])
  return url?<img src={url} alt="" loading="lazy"/>:null
}

export function History({history,refresh}){
  const {t,cfg,toast}=useApp()
  const del=async id=>{if(confirm(t('¿Eliminar este registro?','Delete this record?'))){try{await db.del(id);await refresh()}catch{toast(t('No se pudo eliminar.','Could not delete.'))}}}
  if(!history.length)return <p className="empty">{t('Tu historial está vacío. Guarda un análisis y aparecerá aquí.','History is empty. Saved analyses appear here.')}</p>
  return <><button onClick={async()=>{if(confirm(t('¿Borrar todo el historial?','Clear all history?'))){try{await db.clear();await refresh()}catch{toast(t('No se pudo eliminar.','Could not delete.'))}}}}><Trash2/>{t('Limpiar historial','Clear history')}</button>
    {history.map(h=><details className="item" key={h.id}><summary><b>{Names[h.type]}</b><small>{date(h.id,cfg.lang)}</small></summary>{h.image&&<Thumb image={h.image}/>}<pre>{h.text}</pre><button onClick={()=>del(h.id)}><Trash2/>{t('Eliminar','Delete')}</button></details>)}</>
}

export function Settings({setCfg,refresh,history}){
  const {t,cfg,toast}=useApp()
  const [use,setUse]=useState('')
  const measure=()=>navigator.storage?.estimate().then(e=>setUse((e.usage/1048576).toFixed(1)+' MB'))
  useEffect(()=>{measure()},[])
  const sel=(k,label,opts)=><label className="item">{label}<select value={cfg[k]} onChange={e=>setCfg({...cfg,[k]:e.target.value})}>{opts.map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></label>
  const chk=(k,label)=><label className="item">{label}<input type="checkbox" checked={cfg[k]} onChange={e=>setCfg({...cfg,[k]:e.target.checked})}/></label>
  const wipe=async()=>{if(!confirm(t('¿Borrar el historial y los modelos de LENS AI? Las preferencias se conservan.','Delete LENS AI history and models? Preferences are kept.')))return;try{await wipeData();await refresh();await measure();toast(t('Datos borrados','Data deleted'))}catch{toast(t('No se pudo borrar todo.','Could not delete everything.'))}}
  const strip=async()=>{if(!confirm(t('¿Quitar las miniaturas guardadas? El texto se conserva.','Remove saved thumbnails? Text is kept.')))return;try{for(const h of history)if(h.image)await db.put({...h,image:null});await refresh();await measure()}catch{toast(t('No se pudo completar.','Could not finish.'))}}
  return <>{sel('theme',t('Tema','Theme'),[['dark',t('Oscuro','Dark')],['light',t('Claro','Light')]])}{sel('lang',t('Idioma','Language'),[['es','Español'],['en','English']])}{sel('quality',t('Calidad de análisis','Analysis quality'),[['fast',t('Rápida','Fast')],['high',t('Alta (modelo de unos 90 MB)','High (about 90 MB model)')]])}
    {chk('anim',t('Animaciones','Animations'))}{chk('thumbs',t('Guardar miniaturas en el historial','Save thumbnails in history'))}
    <p>{t('Almacenamiento usado','Storage used')}: {use||'—'}</p><p className="muted">{history.length} {t('registros en el historial','history records')}</p><div className="row">{history.some(h=>h.image)&&<button onClick={strip}><Eraser/>{t('Quitar miniaturas','Remove thumbnails')}</button>}<button onClick={wipe}><Trash2/>{t('Borrar datos locales','Delete local data')}</button></div>
    <h2>{t('Privacidad','Privacy')}</h2><p className="muted">{t('Tus fotos y vídeos no se suben a ningún servidor. La primera vez se descargan modelos y librerías desde jsDelivr, Google Storage y Hugging Face. Las miniaturas solo se guardan si activas la opción. El texto de los resultados se guarda en este navegador.','Your photos and videos are not uploaded. Models and libraries are downloaded from jsDelivr, Google Storage and Hugging Face on first use. Thumbnails are stored only if enabled. Result text is stored in this browser.')}</p>
    <p className="muted">{t('Atajos: 1–8 secciones, espacio pausa, Esc detiene la cámara.','Shortcuts: 1–8 sections, space pauses, Esc stops camera.')}</p></>
}
