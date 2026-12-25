
/* IMAGE ANALYZER — YOLO + DESCRIPCIÓN AUTOMÁTICA */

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

    setBusy(true)
    setObjects([])
    setDescription('')
    setErr('')

    let detections=[]

    try{
      const image=cfg.thumbs
        ?await thumb(imageElement)
        :null

      if(id!==run.current)return

      setPhase(t(
        'Detectando objetos con YOLO...',
        'Detecting objects with YOLO...'
      ))

      try{
        const result=await detectObjects(imageElement)

        if(id!==run.current)return

        detections=removeDuplicates(
          Array.isArray(result)?result:[]
        )

        setObjects(detections)

      }catch(e){
        console.error('LENS YOLO:',e)

        setErr(t(
          'No se pudieron detectar objetos.',
          'Objects could not be detected.'
        ))
      }

      if(id!==run.current)return

      setPhase(t(
        'Creando descripción general...',
        'Creating general description...'
      ))

      try{
        const detail=await describeImage(
          null,
          null,
          detections
        )

        if(id!==run.current)return

        const cleanDetail=String(detail||'').trim()

        if(!cleanDetail){
          throw new Error(
            t(
              'No se pudo crear la descripción.',
              'Could not create the description.'
            )
          )
        }

        setDescription(cleanDetail)

        await save('classifier',cleanDetail,image)

      }catch(e){
        console.error('LENS description:',e)

        setErr(previous=>[
          previous,
          e?.message||t(
            'No se pudo generar la descripción.',
            'Could not generate the description.'
          )
        ].filter(Boolean).join(' '))
      }

    }catch(e){
      console.error('LENS Analyzer:',e)

      if(id===run.current){
        setErr(e?.message||t(
          'No se pudo completar el análisis.',
          'Could not complete the analysis.'
        ))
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
                strokeWidth={Math.max(3,imageWidth/300)}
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
