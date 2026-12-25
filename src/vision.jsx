
import {useEffect,useRef,useState} from 'react'
import {
  Camera,ImagePlus,ScanEye,RefreshCw,Trash2
} from 'lucide-react'
import {useApp} from './lib'
import {analyzeVisionImage} from './analyzer'

const UNKNOWN='No reconocido(a)'

const labels={
  category:'Categoría',
  name:'Nombre identificado',
  scientificName:'Nombre científico',
  family:'Familia',
  type:'Tipo',
  brand:'Marca',
  model:'Modelo',
  breed:'Raza',
  originHabitat:'Origen o hábitat',
  material:'Material',
  function:'Función',
  diet:'Alimentación',
  behavior:'Comportamiento',
  characteristics:'Características',
  care:'Cuidados',
  confidence:'Puntuación de identificación',
  description:'Descripción'
}

const getFields=result=>{
  const category=(result.category||'').toLowerCase()
  const name=(result.name||'').toLowerCase()

  const common=[
    'category',
    'name'
  ]

  if(category.includes('persona')){
    return [
      ...common,
      'type',
      'characteristics',
      'description',
      'confidence'
    ]
  }

  if(category.includes('planta')||category.includes('vegetal')){
    return [
      ...common,
      'type',
      'scientificName',
      'family',
      'originHabitat',
      'characteristics',
      'care',
      'description',
      'confidence'
    ]
  }

  if(
    category.includes('animal')||
    category.includes('insect')||
    category.includes('ave')||
    category.includes('reptil')
  ){
    return [
      ...common,
      'type',
      'scientificName',
      'family',
      'breed',
      'originHabitat',
      'diet',
      'behavior',
      'characteristics',
      'description',
      'confidence'
    ]
  }

  return [
    ...common,
    'type',
    'brand',
    'model',
    'material',
    'function',
    'characteristics',
    'description',
    'confidence'
  ]
}

async function compressPhoto(file){
  let bitmap=null

  try{
    bitmap=await createImageBitmap(file)

    const maxSide=1280
    const scale=Math.min(
      1,
      maxSide/Math.max(bitmap.width,bitmap.height)
    )

    const width=Math.max(1,Math.round(bitmap.width*scale))
    const height=Math.max(1,Math.round(bitmap.height*scale))

    const canvas=document.createElement('canvas')
    canvas.width=width
    canvas.height=height

    const context=canvas.getContext('2d')

    if(!context)return file

    context.drawImage(bitmap,0,0,width,height)

    const blob=await new Promise(resolve=>{
      canvas.toBlob(resolve,'image/jpeg',0.78)
    })

    canvas.width=1
    canvas.height=1

    return blob||file

  }catch{
    return file
  }finally{
    bitmap?.close()
  }
}

export default function Vision(){
  const {t,toast,save}=useApp()

  const galleryRef=useRef(null)
  const cameraRef=useRef(null)
  const previewRef=useRef('')

  const [preview,setPreview]=useState('')
  const [result,setResult]=useState(null)
  const [loading,setLoading]=useState(false)
  const [progress,setProgress]=useState('')
  const [error,setError]=useState('')

  const releasePreview=()=>{
    if(previewRef.current){
      URL.revokeObjectURL(previewRef.current)
      previewRef.current=''
    }
  }

  useEffect(()=>{
    return()=>releasePreview()
  },[])

  const selectFile=async selected=>{
    if(!selected)return
    if(loading)return

    if(!selected.type.startsWith('image/')){
      setError(t(
        'Selecciona una imagen válida.',
        'Select a valid image.'
      ))
      return
    }

    setLoading(true)
    setError('')
    setResult(null)
    setProgress(t(
      'Preparando fotografía…',
      'Preparing photo…'
    ))

    try{
      const compressed=await compressPhoto(selected)

      releasePreview()

      const url=URL.createObjectURL(compressed)
      previewRef.current=url

      setPreview(url)
      setProgress('')

    }catch{
      setError(t(
        'No se pudo preparar la fotografía.',
        'Could not prepare the photo.'
      ))
      setProgress('')

    }finally{
      setLoading(false)
    }
  }

  const analyze=async()=>{
    if(!preview||loading)return

    setLoading(true)
    setError('')
    setResult(null)
    setProgress(t(
      'Preparando los modelos…',
      'Preparing models…'
    ))

    try{
      const data=await analyzeVisionImage(preview,info=>{
        if(!info)return

        if(info.status==='progress'){
          const name=info.file||'Modelo'
          const percent=Number.isFinite(info.progress)
            ?` ${Math.round(info.progress)}%`
            :''
          setProgress(`${t('Descargando','Downloading')} ${name}${percent}`)

        }else if(info.status==='download'){
          const percent=Number.isFinite(info.progress)
            ?` ${Math.round(info.progress)}%`
            :''
          setProgress(
            `${t('Descargando YOLO26n','Downloading YOLO26n')}${percent}`
          )

        }else if(info.status==='loading'){
          setProgress(t(
            'Cargando modelo YOLO26n…',
            'Loading YOLO26n model…'
          ))

        }else if(info.status==='generating'){
          setProgress(t(
            'Analizando elementos de la fotografía…',
            'Analyzing image elements…'
          ))

        }else if(info.status==='done'){
          setProgress(t(
            'Procesamiento completado…',
            'Processing completed…'
          ))
        }
      })

      setResult(data)
      setProgress('')

      const text=getFields(data)
        .map(key=>{
          let value=data[key]||UNKNOWN

          if(key==='confidence'){
            value=`${value}% (puntuación relativa, no certeza comprobada)`
          }

          return `${labels[key]||key}: ${value}`
        })
        .join('\n')

      await save('vision',text,null)

      toast(t(
        'Análisis completado',
        'Analysis completed'
      ))

    }catch(e){
      setError(
        e?.message||
        t(
          'No se pudo analizar la imagen.',
          'Could not analyze image.'
        )
      )
      setProgress('')

    }finally{
      setLoading(false)
    }
  }

  const clear=()=>{
    if(loading)return

    releasePreview()
    setPreview('')
    setResult(null)
    setError('')
    setProgress('')

    if(galleryRef.current)galleryRef.current.value=''
    if(cameraRef.current)cameraRef.current.value=''
  }

  return (
    <section className="vision-tool">

      <p className="muted">
        {t(
          'Identifica plantas, animales, insectos y objetos mediante inteligencia artificial.',
          'Identify plants, animals, insects and objects using artificial intelligence.'
        )}
      </p>

      <div className="row vision-actions">
        <button
          className="primary"
          onClick={()=>galleryRef.current?.click()}
          disabled={loading}
        >
          <ImagePlus/>
          {t('Elegir fotografía','Choose photo')}
        </button>

        <button
          onClick={()=>cameraRef.current?.click()}
          disabled={loading}
        >
          <Camera/>
          {t('Tomar fotografía','Take photo')}
        </button>

        <input
          ref={galleryRef}
          type="file"
          accept="image/*"
          hidden
          onChange={e=>selectFile(e.target.files?.[0])}
        />

        <input
          ref={cameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={e=>selectFile(e.target.files?.[0])}
        />
      </div>

      {preview&&(
        <div className="vision-preview">
          <img
            src={preview}
            alt="Imagen seleccionada"
          />
        </div>
      )}

      {preview&&(
        <div className="row vision-actions">
          <button
            className="primary"
            onClick={analyze}
            disabled={loading}
          >
            {loading
              ?<RefreshCw className="spin"/>
              :<ScanEye/>
            }

            {loading
              ?t('Analizando…','Analyzing…')
              :t('Analizar imagen','Analyze image')
            }
          </button>

          <button
            onClick={clear}
            disabled={loading}
          >
            <Trash2/>
            {t('Eliminar imagen','Remove image')}
          </button>
        </div>
      )}

      {loading&&(
        <div className="vision-progress" role="status">
          <span className="spin"/>
          <span>
            {progress||t(
              'Analizando imagen…',
              'Analyzing image…'
            )}
          </span>
        </div>
      )}

      {error&&(
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {result&&(
        <section className="vision-result">

          <h2>
            {t(
              'Resultado de identificación',
              'Identification result'
            )}
          </h2>

          <div className="vision-fields">
            {getFields(result).map(key=>(
              <article
                className="vision-field"
                key={key}
              >
                <span className="muted">
                  {labels[key]||key}
                </span>

                <p>
                  {key==='confidence'
                    ?`${result[key]??0}%`
                    :result[key]||UNKNOWN
                  }
                </p>

                {key==='confidence'&&Number(result[key])<2&&(
                  <span className="muted">
                    {t(
                      'Puntuación inferior al 2 %. Identificación muy poco fiable.',
                      'Score below 2%. Very unreliable identification.'
                    )}
                  </span>
                )}
              </article>
            ))}
          </div>

          <p className="vision-warning">
            <strong>
              {t(
                'Aviso sobre la identificación',
                'Identification notice'
              )}
            </strong>
            <br/>
            {t(
              'La puntuación es relativa y no representa una certeza científica. YOLO reconoce clases de objetos conocidas, pero puede omitir elementos o confundirlos. Las marcas, modelos, materiales y razas no siempre pueden determinarse.',
              'The score is relative and does not represent scientific certainty. YOLO recognizes known object classes but may miss or confuse elements. Brands, models, materials and breeds cannot always be determined.'
            )}
          </p>

        </section>
      )}

      {!preview&&!loading&&(
        <div className="empty">
          <ScanEye size={32}/>
          <p>
            {t(
              'Selecciona una fotografía para comenzar.',
              'Choose a photo to get started.'
            )}
          </p>
        </div>
      )}

    </section>
  )
}
