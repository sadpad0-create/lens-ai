import {useEffect,useRef,useState} from 'react'
import {
  Upload,Copy,Download,Trash2,Eraser,
  ScanText,Sparkles,Camera
} from 'lucide-react'

import {
  useApp,db,thumb,status,onStatus,loadTask,loadOcr,
  inventory,verify,wipeData,clsId,detectLanguage,translateText
} from './lib'

import {
  detectObjects,
  describeImage,
  closeAnalyzer
} from './analyzer'

import {Bars} from './camera'
import {translateLabel} from './labels'

const date=(d,l)=>new Date(d).toLocaleString(l)

export const Names={
  objects:'Vision AI',
  ocr:'Image Scanner',
  gestures:'Gesture AI',
  classifier:'Image Analyzer'
}

export function Home({tools,history}){
  const {t,cfg}=useApp()

  return <>
    <div className="hero">
      <div>
        <h1>LENS AI</h1>
        <p className="creator">hecha con café, código y trasnoche por Erick G..z</p>
        <p>
          {t(
            'Tu laboratorio de visión artificial. Las imágenes se procesan en este dispositivo.',
            'Your computer vision lab. Images are processed on this device.'
          )}
        </p>
        <a className="btn primary" href="#vision">
          <Camera/>
          {t('Abrir cámara','Open camera')}
        </a>
      </div>
      <div className="lens" aria-hidden="true"><i/></div>
    </div>

    <div className="grid">
      {tools.map(([id,name,Icon,desc])=>
        <a key={id} className="card" href={'#'+id}>
          <Icon/>
          <h3>{name}</h3>
          <p>{desc}</p>
        </a>
      )}
    </div>

    <h2>{t('Análisis realizados','Analyses run')}: {history.length}</h2>

    <div className="stats">
      {Object.entries(Names).map(([k,n])=>
        <div key={k}>
          <b>{history.filter(h=>h.type===k).length}</b>
          {n}
        </div>
      )}
    </div>

    <h2>{t('Actividad reciente','Recent activity')}</h2>

    {history.length
      ?history.slice(0,4).map(h=>
        <a className="item" href="#history" key={h.id}>
          <b>{Names[h.type]}</b>
          <small>{date(h.id,cfg.lang)}</small>
        </a>
      )
      :<p className="empty">
        {t(
          'Aún no hay análisis. Elige una herramienta para empezar.',
          'No analyses yet. Pick a tool to start.'
        )}
      </p>
    }
  </>
}

function Picker({url,setFile,imgRef,overlay}){
  const {t,toast}=useApp()

  const pick=f=>{
    if(!f)return

    if(!f.type.startsWith('image/')){
      return toast(t(
        'Elige un archivo de imagen.',
        'Choose an image file.'
      ))
    }

    setFile(f)
  }

  return (
    <label
      className="drop"
      onDragOver={e=>e.preventDefault()}
      onDrop={e=>{
        e.preventDefault()
        pick(e.dataTransfer.files[0])
      }}
    >
      {url
        ?<div style={{
          position:'relative',
          width:'100%',
          aspectRatio:imgRef.current?.naturalWidth&&imgRef.current?.naturalHeight
            ?`${imgRef.current.naturalWidth}/${imgRef.current.naturalHeight}`
            :'auto'
        }}>
          <img
            ref={imgRef}
            src={url}
            alt={t('Vista previa','Preview')}
            style={{
              display:'block',
              width:'100%',
              height:'auto',
              maxHeight:'none',
              objectFit:'contain'
            }}
          />
          {overlay}
        </div>
        :<>
          <Upload/>
          {t(
            'Toca para elegir o arrastra una imagen',
            'Tap to choose or drop an image'
          )}
        </>
      }

      <input
        type="file"
        accept="image/*"
        onChange={e=>{
          pick(e.target.files[0])
          e.target.value=''
        }}
      />
    </label>
  )
}

function useImage(){
  const [file,setFile]=useState(null)
  const [url,setUrl]=useState('')
  const img=useRef()

  useEffect(()=>{
    if(!file){
      setUrl('')
      return
    }

    const u=URL.createObjectURL(file)
    setUrl(u)

    return ()=>URL.revokeObjectURL(u)
  },[file])

  return [url,setFile,img]
}

/* IMAGE SCANNER */

export function Scanner(){
  const {t,cfg,save,toast}=useApp()

  const [url,setFile,img]=useImage()
  const [target,setTarget]=useState('spa')
  const [text,setText]=useState('')
  const [source,setSource]=useState('')
  const [pct,setPct]=useState(null)
  const [err,setErr]=useState('')
  const [translating,setTranslating]=useState(false)

  const worker=useRef(null)
  const run=useRef(0)

  const kill=()=>{
    run.current++

    const current=worker.current
    worker.current=null

    if(current){
      Promise.resolve(current.close?.()).catch(()=>{})
    }
  }

  useEffect(()=>{
    return ()=>{
      const current=worker.current
      worker.current=null
      Promise.resolve(current?.close?.()).catch(()=>{})
    }
  },[])

  async function scan(){
    kill()
    const id=run.current

    setErr('')
    setText('')
    setSource('')
    setPct(0)
    setTranslating(false)

    let w=null

    try{
      if(!img.current){
        throw new Error('Image not ready')
      }

      const image=cfg.thumbs
        ?await thumb(img.current)
        :null

      if(id!==run.current)return

      w=await loadOcr('spa+eng',value=>{
        if(id===run.current)setPct(value)
      })

      if(id!==run.current){
        await w.close?.()
        return
      }

      worker.current=w

      const original=await w.read(url)

      if(id!==run.current)return

      if(!original?.trim()){
        toast(t('No se encontró texto.','No text found.'))
        return
      }

      const detected=detectLanguage(original)
      const confidence=Number(detected?.confidence)||0

      let sourceLang=detected?.language

      if(
        !['spa','eng'].includes(sourceLang)||
        confidence<0.45
      ){
        sourceLang=target==='spa'?'eng':'spa'

        toast(t(
          'Idioma no identificado con seguridad. Se intentará traducir desde el otro idioma.',
          'Language uncertain. Translation will be attempted from the other language.'
        ))
      }

      setSource(sourceLang)

      let result=original

      if(sourceLang!==target){
        setTranslating(true)
        setPct(0)

        try{
          result=await translateText(
            original,
            sourceLang,
            target,
            value=>{
              if(id===run.current){
                setPct(
                  Number.isFinite(Number(value))
                    ?Math.max(0,Math.min(100,Number(value)))
                    :0
                )
              }
            }
          )

          if(!result?.trim()){
            throw new Error(
              t(
                'El traductor no devolvió ningún texto.',
                'The translator returned no text.'
              )
            )
          }

        }catch(e){
          console.error('LENS translation:',e)
          result=original

          if(id===run.current){
            toast(
              e?.message||
              t(
                'No se pudo completar la traducción. Se conserva el texto original.',
                'Translation failed. Original text preserved.'
              )
            )
          }
        }

        if(id!==run.current)return
      }

      if(id!==run.current)return

      setText(result)
      await save('ocr',result,image)

    }catch(e){
      console.error('LENS scanner:',e)

      if(id===run.current){
        setErr(
          e?.message||
          t(
            'No se pudo leer la imagen. Comprueba que los modelos estén descargados.',
            'Could not read the image. Check that the models are downloaded.'
          )
        )
      }
    }finally{
      if(id===run.current){
        setPct(null)
        setTranslating(false)

        if(worker.current===w){
          worker.current=null
        }

        try{
          await w?.close?.()
        }catch(e){
          console.warn('LENS OCR close:',e)
        }
      }
    }
  }

  const changeImage=f=>{
    kill()
    setPct(null)
    setText('')
    setSource('')
    setErr('')
    setTranslating(false)
    setFile(f)
  }

  const clear=()=>changeImage(null)

  const download=()=>{
    const blob=new Blob([text],{
      type:'text/plain;charset=utf-8'
    })

    const a=document.createElement('a')
    const objectUrl=URL.createObjectURL(blob)

    a.href=objectUrl
    a.download='lens-ai.txt'
    a.click()

    setTimeout(()=>URL.revokeObjectURL(objectUrl),1000)
  }

  const languageName=code=>({
    spa:'Español',
    eng:'Inglés',
    por:'Portugués',
    fra:'Francés'
  }[code]||'No identificado')

  return <>
    <Picker
      url={url}
      imgRef={img}
      setFile={changeImage}
    />

    <Notice id="ocr:spa+eng"/>

    <div className="row">
      <label>
        {t('Traducir resultado a','Translate result to')}

        <select
          value={target}
          onChange={e=>setTarget(e.target.value)}
        >
          <option value="spa">Español</option>
          <option value="eng">English</option>
        </select>
      </label>

      <button
        className="primary"
        disabled={!url||pct!==null}
        onClick={scan}
      >
        <ScanText/>
        {t('Escanear imagen','Scan image')}
      </button>

      <button
        disabled={!url||pct!==null}
        onClick={clear}
      >
        <Eraser/>
        {t('Limpiar','Clear')}
      </button>
    </div>

    {pct!==null&&
      <div>
        <progress max="100" value={pct}/>
        <p className="muted">
          {translating
            ?t(
              'Preparando o traduciendo el texto...',
              'Preparing or translating text...'
            )
            :t(
              'Reconociendo letras y palabras...',
              'Recognizing letters and words...'
            )
          }
        </p>
      </div>
    }

    {source&&
      <p className="muted">
        {t('Idioma de origen:','Source language:')} {languageName(source)}
      </p>
    }

    {err&&<p className="error">{err}</p>}

    {text&&<>
      <textarea
        rows="10"
        value={text}
        onChange={e=>setText(e.target.value)}
        aria-label={t('Texto extraído','Extracted text')}
      />

      <div className="row">
        <button
          onClick={()=>
            navigator.clipboard.writeText(text).then(
              ()=>toast(t('Copiado','Copied')),
              ()=>toast(t('No se pudo copiar','Copy failed'))
            )
          }
        >
          <Copy/>
          {t('Copiar','Copy')}
        </button>

        <button onClick={download}>
          <Download/>
          TXT
        </button>
      </div>
    </>}
  </>
}

/* IMAGE ANALYZER — YOLO + SMOLVLM */

export function Analyzer(){
  const {t,cfg,save}=useApp()

  const [url,setFile,img]=useImage()
  const [objects,setObjects]=useState([])
  const [description,setDescription]=useState('')
  const [busy,setBusy]=useState(false)
  const [phase,setPhase]=useState('')
  const [err,setErr]=useState('')

  const run=useRef(0)

  const change=f=>{
    run.current++
    setFile(f)
    setObjects([])
    setDescription('')
    setBusy(false)
    setPhase('')
    setErr('')
    closeAnalyzer()
  }

  useEffect(()=>{
    return ()=>{
      run.current++
      closeAnalyzer()
    }
  },[])

  const removeDuplicates=detections=>{
    const sorted=[...detections].sort(
      (a,b)=>(Number(b.score)||0)-(Number(a.score)||0)
    )

    const kept=[]

    for(const item of sorted){
      const x1=Number(item.x1)
      const y1=Number(item.y1)
      const x2=Number(item.x2)
      const y2=Number(item.y2)

      const area=Math.max(0,x2-x1)*Math.max(0,y2-y1)

      if(!area)continue

      const name=String(item.name||'').trim().toLowerCase()

      const duplicate=kept.some(other=>{
        const otherName=String(other.name||'')
          .trim()
          .toLowerCase()

        if(name!==otherName)return false

        const ox1=Number(other.x1)
        const oy1=Number(other.y1)
        const ox2=Number(other.x2)
        const oy2=Number(other.y2)

        const intersectionWidth=Math.max(
          0,
          Math.min(x2,ox2)-Math.max(x1,ox1)
        )

        const intersectionHeight=Math.max(
          0,
          Math.min(y2,oy2)-Math.max(y1,oy1)
        )

        const intersection=
          intersectionWidth*intersectionHeight

        const otherArea=Math.max(0,ox2-ox1)*
          Math.max(0,oy2-oy1)

        const smallerArea=Math.min(area,otherArea)

        return smallerArea>0&&intersection/smallerArea>0.85
      })

      if(!duplicate)kept.push(item)
    }

    return kept
  }

  async function analyze(){
    if(!img.current||busy)return

    const id=++run.current
    const imageElement=img.current
    const imageUrl=url

    setBusy(true)
    setObjects([])
    setDescription('')
    setErr('')

    const errors=[]

    try{
      const image=cfg.thumbs
        ?await thumb(imageElement)
        :null

      if(id!==run.current)return

      /*
       * YOLO
       * Si falla, SmolVLM continuará funcionando.
       */

      setPhase(t(
        'Detectando objetos con YOLO...',
        'Detecting objects with YOLO...'
      ))

      try{
        const detections=await detectObjects(imageElement)

        if(id!==run.current)return

        const detected=Array.isArray(detections)
          ?detections
          :[]

        setObjects(removeDuplicates(detected))

      }catch(e){
        console.error('LENS YOLO:',e)

        errors.push(
          t(
            'YOLO no pudo detectar los objetos.',
            'YOLO could not detect objects.'
          )
        )
      }

      if(id!==run.current)return

      /*
       * SMOLVLM
       * Se ejecuta incluso si YOLO falla.
       */

      setPhase(t(
        'Generando descripción general con SmolVLM...',
        'Generating general description with SmolVLM...'
      ))

      try{
        const detail=await describeImage(imageUrl)

        if(id!==run.current)return

        const cleanDetail=String(detail||'').trim()

        if(!cleanDetail){
          throw new Error(
            t(
              'SmolVLM devolvió una descripción vacía.',
              'SmolVLM returned an empty description.'
            )
          )
        }

        setDescription(cleanDetail)

        await save('classifier',cleanDetail,image)

      }catch(e){
        console.error('LENS SmolVLM:',e)

        errors.push(
          e?.message||
          t(
            'No se pudo generar la descripción general.',
            'Could not generate the general description.'
          )
        )
      }

      if(id!==run.current)return

      if(errors.length){
        setErr(errors.join(' '))
      }

      if(errors.length===2){
        throw new Error(errors.join(' '))
      }

    }catch(e){
      console.error('LENS Analyzer:',e)

      if(id===run.current){
        setErr(
          e?.message||
          t(
            'No se pudo completar el análisis.',
            'Could not complete the analysis.'
          )
        )
      }
    }finally{
      if(id===run.current){
        setBusy(false)
        setPhase('')
      }
    }
  }

  const overlay=img.current?.naturalWidth&&img.current?.naturalHeight
    ?(
      <svg
        viewBox={`0 0 ${img.current.naturalWidth} ${img.current.naturalHeight}`}
        preserveAspectRatio="none"
        aria-label={t('Cuadros de detección','Detection boxes')}
        style={{
          position:'absolute',
          inset:0,
          width:'100%',
          height:'100%',
          pointerEvents:'none',
          overflow:'visible'
        }}
      >
        {objects.map((item,index)=>{
          const imageWidth=img.current.naturalWidth

          const x=Number(item.x1)
          const y=Number(item.y1)
          const width=Number(item.x2)-x
          const height=Number(item.y2)-y

          if(
            !Number.isFinite(x)||
            !Number.isFinite(y)||
            !Number.isFinite(width)||
            !Number.isFinite(height)||
            width<=0||
            height<=0
          )return null

          const name=translateLabel(item.name)

          const confidence=Math.round(
            (Number(item.score)||0)*100
          )

          const label=`${name} ${confidence}%`

          const fontSize=Math.max(
            16,
            Math.min(24,imageWidth/55)
          )

          const labelHeight=fontSize*1.7

          const labelWidth=Math.min(
            imageWidth-x,
            Math.max(
              90,
              label.length*fontSize*0.58+14
            )
          )

          const labelY=Math.max(
            0,
            y-labelHeight
          )

          return (
            <g key={index}>
              <rect
                x={x}
                y={y}
                width={width}
                height={height}
                fill="none"
                stroke="#36d9ff"
                strokeWidth={Math.max(
                  3,
                  imageWidth/300
                )}
              />

              <rect
                x={x}
                y={labelY}
                width={labelWidth}
                height={labelHeight}
                fill="#36d9ff"
                rx="4"
              />

              <text
                x={x+7}
                y={labelY+fontSize*1.25}
                fill="#00303d"
                fontSize={fontSize}
                fontWeight="700"
              >
                {label}
              </text>
            </g>
          )
        })}
      </svg>
    )
    :null

  return <>
    <Picker
      url={url}
      imgRef={img}
      setFile={change}
      overlay={overlay}
    />

    <div className="row">
      <button
        className="primary"
        disabled={!url||busy}
        onClick={analyze}
      >
        <Sparkles/>
        {t('Analizar imagen','Analyze image')}
      </button>

      <button
        disabled={!url||busy}
        onClick={()=>change(null)}
      >
        <Eraser/>
        {t('Limpiar','Clear')}
      </button>
    </div>

    {busy&&
      <p role="status">
        <i className="spin"/>
        {phase}
      </p>
    }

    {err&&
      <p className="error">{err}</p>
    }

    {description&&
      <section className="card">
        <h3>
          {t('Descripción general','General description')}
        </h3>

        <p style={{
          whiteSpace:'pre-wrap',
          lineHeight:1.7
        }}>
          {description}
        </p>
      </section>
    }
  </>
}

/* MODEL STATUS */

export function Notice({id}){
  const {t,online}=useApp()
  const [inv,setInv]=useState()

  useEffect(()=>{
    let on=true

    const check=()=>{
      inventory().then(
        x=>on&&setInv(x),
        ()=>{}
      )
    }

    check()
    const off=onStatus(check)

    return ()=>{
      on=false
      off()
    }
  },[id])

  if(!inv||inv.offline[id])return null

  if(!online){
    return <p className="empty" role="status">
      {t(
        'Sin conexión: faltan recursos de esta herramienta. Conéctate y verifícala una vez en AI Lab.',
        'Offline: this tool is missing resources. Connect and verify it once in AI Lab.'
      )}
    </p>
  }

  return <p className="muted">
    {inv.disk[id]
      ?t(
        'Modelo descargado; aún falta preparar el modo sin conexión.',
        'Model downloaded; offline use not ready yet.'
      )
      :t(
        'El primer uso descargará el modelo.',
        'First use downloads the model.'
      )
    }
  </p>
}

/* AI LAB — OCHO MODELOS */

export function Lab(){
  const {t,cfg,toast,online}=useApp()

  const [s,setS]=useState({...status})
  const [inv,setInv]=useState({disk:{},offline:{}})
  const [lang,setLang]=useState(cfg.lang==='en'?'eng':'spa')
  const [busy,setBusy]=useState('')

  const refreshInventory=()=>{
    inventory().then(setInv).catch(()=>{})
  }

  useEffect(()=>{
    refreshInventory()

    return onStatus(x=>{
      setS(x)
    })
  },[])

  const test=async k=>{
    if(busy)return

    setBusy(k)

    try{
      await verify(k)
      toast(t(
        'Modelo verificado correctamente.',
        'Model verified successfully.'
      ))
    }catch(e){
      console.error('LENS AI Lab:',e)

      toast(
        e?.message||
        t(
          'La verificación falló.',
          'Verification failed.'
        )
      )
    }finally{
      setBusy('')
      refreshInventory()
    }
  }

  const list=[
    {
      id:'objects',
      name:'EfficientDet-Lite0',
      description:t(
        'Detecta hasta 80 tipos de objetos.',
        'Detects up to 80 object types.'
      ),
      href:'objects'
    },
    {
      id:'gestures',
      name:'MediaPipe Gesture',
      description:t(
        '21 puntos por mano y 7 gestos.',
        '21 points per hand and 7 gestures.'
      ),
      href:'gestures'
    },
    {
      id:'ocr:'+lang,
      name:'Tesseract.js 5',
      description:t(
        'Reconocimiento de texto en cuatro idiomas.',
        'Text recognition in four languages.'
      ),
      href:'scanner',
      language:true
    },
    {
      id:'classifier:fast',
      name:'MobileViT Small',
      description:t(
        'Clasificación de imágenes rápida.',
        'Fast image classification.'
      ),
      href:'objects'
    },
    {
      id:'classifier:high',
      name:'ViT Base Patch16',
      description:t(
        'Clasificación de imágenes de mayor calidad.',
        'Higher-quality image classification.'
      ),
      href:'objects'
    },
    {
      id:'analyzer:yolo26n',
      name:'YOLO26n',
      description:t(
        'Detección de objetos y cuadros delimitadores.',
        'Object detection and bounding boxes.'
      ),
      href:'analyzer'
    },
    {
      id:'analyzer:smolvlm',
      name:'SmolVLM-256M',
      description:t(
        'Descripción general de imágenes mediante visión y lenguaje.',
        'General image descriptions using vision and language.'
      ),
      href:'analyzer'
    },
    {
      id:'analyzer:mobileclip',
      name:'MobileCLIP S0',
      description:t(
        'Identificación visual de plantas, animales e imágenes.',
        'Visual identification of plants, animals and images.'
      ),
      href:'objects'
    }
  ]

  const label=k=>{
    const x=s[k]||{}
    const d=inv.disk[k]

    if(x.error){
      return t('Error de carga','Loading error')
    }

    if(x.phase==='downloading'){
      return t('Descargando modelo...','Downloading model...')
    }

    if(x.phase==='loading'){
      return t('Preparando modelo...','Preparing model...')
    }

    if(x.mem){
      return t(
        'En memoria, funcionando correctamente',
        'In memory, working correctly'
      )
    }

    if(x.ok){
      return t(
        'Verificado correctamente',
        'Verified successfully'
      )
    }

    return d
      ?t('Descargado','Downloaded')
      :t('No descargado','Not downloaded')
  }

  return <>
    <p className="muted">
      {t(
        'Gestiona y verifica los modelos utilizados por las herramientas de LENS AI.',
        'Manage and verify the models used by LENS AI tools.'
      )}
    </p>

    <div className="grid">
      {list.map(item=>{
        const k=item.id
        const x=s[k]||{}
        const isBusy=busy===k
        const progress=Number(x.progress)
        const showProgress=
          x.phase==='downloading'&&
          Number.isFinite(progress)&&
          progress>0

        return (
          <div className="card" key={k}>
            <h3>{item.name}</h3>

            <p>{item.description}</p>

            <p role="status">
              {isBusy
                ?t('Verificando modelo...','Verifying model...')
                :label(k)
              }
            </p>

            {showProgress&&
              <div>
                <progress
                  max="100"
                  value={Math.max(0,Math.min(100,progress))}
                />
                <small>{Math.round(progress)}%</small>
              </div>
            }

            {item.language&&
              <label>
                {t('Idioma OCR','OCR language')}

                <select
                  value={lang}
                  disabled={!!busy}
                  onChange={e=>setLang(e.target.value)}
                  aria-label="OCR"
                >
                  <option value="spa">Español</option>
                  <option value="eng">English</option>
                  <option value="por">Português</option>
                  <option value="fra">Français</option>
                </select>
              </label>
            }

            {inv.offline[k]&&
              <p className="muted">
                {t(
                  'Disponible sin conexión.',
                  'Available offline.'
                )}
              </p>
            }

            <div className="row">
              <a className="btn" href={'#'+item.href}>
                {t('Probar','Try')}
              </a>

              <button
                disabled={
                  !!busy||
                  (!online&&!inv.disk[k])
                }
                onClick={()=>test(k)}
              >
                {isBusy
                  ?<i className="spin"/>
                  :<Download/>
                }

                {inv.disk[k]
                  ?t('Verificar','Verify')
                  :t('Descargar','Download')
                }
              </button>
            </div>
          </div>
        )
      })}
    </div>
  </>
}

/* HISTORY */

function Thumb({image}){
  const [url,setUrl]=useState(
    typeof image==='string'?image:''
  )

  useEffect(()=>{
    if(typeof image==='string')return

    const u=URL.createObjectURL(image)
    setUrl(u)

    return ()=>URL.revokeObjectURL(u)
  },[image])

  return url
    ?<img src={url} alt="" loading="lazy"/>
    :null
}

export function History({history,refresh}){
  const {t,cfg,toast}=useApp()

  const del=async id=>{
    if(confirm(t(
      '¿Eliminar este registro?',
      'Delete this record?'
    ))){
      try{
        await db.del(id)
        await refresh()
      }catch{
        toast(t('No se pudo eliminar.','Could not delete.'))
      }
    }
  }

  if(!history.length){
    return <p className="empty">
      {t(
        'Tu historial está vacío. Guarda un análisis y aparecerá aquí.',
        'History is empty. Saved analyses appear here.'
      )}
    </p>
  }

  return <>
    <button
      onClick={async()=>{
        if(confirm(t(
          '¿Borrar todo el historial?',
          'Clear all history?'
        ))){
          try{
            await db.clear()
            await refresh()
          }catch{
            toast(t('No se pudo eliminar.','Could not delete.'))
          }
        }
      }}
    >
      <Trash2/>
      {t('Limpiar historial','Clear history')}
    </button>

    {history.map(h=>
      <details className="item" key={h.id}>
        <summary>
          <b>{Names[h.type]}</b>
          <small>{date(h.id,cfg.lang)}</small>
        </summary>

        {h.image&&<Thumb image={h.image}/>}

        <pre>{h.text}</pre>

        <button onClick={()=>del(h.id)}>
          <Trash2/>
          {t('Eliminar','Delete')}
        </button>
      </details>
    )}
  </>
}

/* SETTINGS */

export function Settings({setCfg,refresh,history}){
  const {t,cfg,toast}=useApp()

  const [use,setUse]=useState('')

  const measure=()=>{
    navigator.storage?.estimate().then(e=>
      setUse((e.usage/1048576).toFixed(1)+' MB')
    )
  }

  useEffect(()=>{
    measure()
  },[])

  const sel=(k,label,opts)=>
    <label className="item">
      {label}
      <select
        value={cfg[k]}
        onChange={e=>setCfg({...cfg,[k]:e.target.value})}
      >
        {opts.map(([v,n])=>
          <option key={v} value={v}>{n}</option>
        )}
      </select>
    </label>

  const chk=(k,label)=>
    <label className="item">
      {label}
      <input
        type="checkbox"
        checked={cfg[k]}
        onChange={e=>setCfg({...cfg,[k]:e.target.checked})}
      />
    </label>

  const wipe=async()=>{
    if(!confirm(t(
      '¿Borrar el historial y los modelos de LENS AI? Las preferencias se conservan.',
      'Delete LENS AI history and models? Preferences are kept.'
    )))return

    try{
      await wipeData()
      await refresh()
      await measure()
      toast(t('Datos borrados','Data deleted'))
    }catch{
      toast(t('No se pudo borrar todo.','Could not delete everything.'))
    }
  }

  const strip=async()=>{
    if(!confirm(t(
      '¿Quitar las miniaturas guardadas? El texto se conserva.',
      'Remove saved thumbnails? Text is kept.'
    )))return

    try{
      for(const h of history){
        if(h.image){
          await db.put({...h,image:null})
        }
      }

      await refresh()
      await measure()
    }catch{
      toast(t('No se pudo completar.','Could not finish.'))
    }
  }

  return <>
    {sel(
      'theme',
      t('Tema','Theme'),
      [
        ['dark',t('Oscuro','Dark')],
        ['light',t('Claro','Light')]
      ]
    )}

    {sel(
      'lang',
      t('Idioma','Language'),
      [
        ['es','Español'],
        ['en','English']
      ]
    )}

    {sel(
      'quality',
      t('Calidad de análisis','Analysis quality'),
      [
        ['fast',t('Rápida','Fast')],
        ['high',t('Alta (modelo de unos 90 MB)','High (about 90 MB)')]
      ]
    )}

    {chk('anim',t('Animaciones','Animations'))}

    {chk(
      'thumbs',
      t('Guardar miniaturas en el historial','Save thumbnails in history')
    )}

    <p>
      {t('Almacenamiento usado','Storage used')}: {use||'—'}
    </p>

    <p className="muted">
      {history.length} {t('registros en el historial','history records')}
    </p>

    <div className="row">
      {history.some(h=>h.image)&&
        <button onClick={strip}>
          <Eraser/>
          {t('Quitar miniaturas','Remove thumbnails')}
        </button>
      }

      <button onClick={wipe}>
        <Trash2/>
        {t('Borrar datos locales','Delete local data')}
      </button>
    </div>

    <h2>{t('Privacidad','Privacy')}</h2>

    <p className="muted">
      {t(
        'Tus fotos y vídeos no se suben a ningún servidor. La primera vez se descargan modelos y librerías desde jsDelivr, Google Storage y Hugging Face. Las miniaturas solo se guardan si activas la opción. El texto de los resultados se guarda en este navegador.',
        'Your photos and videos are not uploaded. Models and libraries are downloaded from jsDelivr, Google Storage and Hugging Face on first use. Thumbnails are stored only if enabled. Result text is stored in this browser.'
      )}
    </p>

    <p className="muted">
      {t(
        'Atajos: 1–8 secciones, espacio pausa, Esc detiene la cámara.',
        'Shortcuts: 1–8 sections, space pauses, Esc stops the camera.'
      )}
    </p>
  </>
}
