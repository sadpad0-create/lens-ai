
import {useEffect,useRef,useState} from 'react'
import {
  Camera,ImagePlus,ScanEye,RefreshCw,Trash2
} from 'lucide-react'
import {useApp} from './lib'
import {identifyImage} from './analyzer'

const UNKNOWN='No reconocido(a)'

const labels={
  category:'Categoría',
  name:'Nombre identificado',
  scientificName:'Nombre científico',
  family:'Familia',
  type:'Tipo',
  brand:'Marca',
  model:'Modelo',
  originHabitat:'Origen o hábitat',
  material:'Material',
  function:'Función',
  diet:'Alimentación',
  behavior:'Comportamiento',
  characteristics:'Características',
  care:'Cuidados',
  description:'Descripción'
}

const getFields=result=>{
  const category=(result.category||'').toLowerCase()

  const common=['category','name']

  if(category.includes('planta')||category.includes('vegetal')){
    return [...common,'scientificName','family','originHabitat','characteristics','care','description']
  }

  if(
    category.includes('animal')||
    category.includes('insect')||
    category.includes('ave')||
    category.includes('reptil')
  ){
    return [...common,'scientificName','family','originHabitat','diet','behavior','characteristics','description']
  }

  return [...common,'type','brand','model','material','function','characteristics','description']
}

export default function Vision(){
  const {t,toast,save}=useApp()

  const galleryRef=useRef(null)
  const cameraRef=useRef(null)
  const previewRef=useRef('')

  const [file,setFile]=useState(null)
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

  const selectFile=selected=>{
    if(!selected)return

    if(!selected.type.startsWith('image/')){
      setError(t('Selecciona una imagen válida.','Select a valid image.'))
      return
    }

    releasePreview()

    const url=URL.createObjectURL(selected)

    previewRef.current=url
    setFile(selected)
    setPreview(url)
    setResult(null)
    setError('')
    setProgress('')
  }

  const analyze=async()=>{
    if(!preview||loading)return

    setLoading(true)
    setError('')
    setResult(null)
    setProgress(t('Preparando el modelo…','Preparing model…'))

    try{
      const data=await identifyImage(preview,info=>{
        if(info?.status==='progress'){
          const name=info.file||'Modelo'
          const percent=Number.isFinite(info.progress)
            ?` ${Math.round(info.progress)}%`
            :''
          setProgress(`${t('Descargando','Downloading')} ${name}${percent}`)
        }else if(info?.status==='done'){
          setProgress(t('Modelo preparado. Analizando imagen…','Model ready. Analyzing image…'))
        }
      })

      setResult(data)
      setProgress('')
      toast(t('Análisis completado','Analysis completed'))

      const text=getFields(data)
        .map(key=>`${labels[key]||key}: ${data[key]||UNKNOWN}`)
        .join('\n')

      await save('vision',text,null)

    }catch(e){
      setError(e?.message||t('No se pudo analizar la imagen.','Could not analyze image.'))
      setProgress('')
    }finally{
      setLoading(false)
    }
  }

  const clear=()=>{
    if(loading)return

    releasePreview()
    setFile(null)
    setPreview('')
    setResult(null)
    setError('')
    setProgress('')

    if(galleryRef.current)galleryRef.current.value=''
    if(cameraRef.current)cameraRef.current.value=''
  }

  return <section className="vision-tool">

    <p className="muted">
      {t(
        'Identifica plantas, animales, insectos y objetos a partir de una fotografía.',
        'Identify plants, animals, insects and objects from a photograph.'
      )}
    </p>

    <div className="row">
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

    {preview&&<div className="vision-preview">
      <img src={preview} alt="Imagen seleccionada"/>
    </div>}

    {preview&&<div className="row">
      <button
        className="primary"
        onClick={analyze}
        disabled={loading}
      >
        {loading?<RefreshCw className="spin"/>:<ScanEye/>}
        {loading?t('Analizando…','Analyzing…'):t('Analizar imagen','Analyze image')}
      </button>

      <button onClick={clear} disabled={loading}>
        <Trash2/>
        {t('Eliminar imagen','Remove image')}
      </button>
    </div>}

    {loading&&<div className="vision-progress" role="status">
      <span className="spin"/>
      <span>{progress||t('Analizando imagen…','Analyzing image…')}</span>
    </div>}

    {error&&<p className="error" role="alert">{error}</p>}

    {result&&<section className="vision-result">
      <h2>{t('Resultado de identificación','Identification result')}</h2>

      <div className="vision-fields">
        {getFields(result).map(key=>(
          <article className="vision-field" key={key}>
            <span className="muted">{labels[key]||key}</span>
            <p>{result[key]||UNKNOWN}</p>
          </article>
        ))}
      </div>

      <p className="vision-warning">
        <strong>{t('Aviso sobre la identificación','Identification notice')}</strong>
        <br/>
        {t(
          'La información proporcionada es orientativa y puede contener imprecisiones. La identificación no siempre es 100 % segura; verifica los datos importantes con una fuente especializada.',
          'The information provided is for guidance and may contain inaccuracies. Identification is not always 100% reliable; verify important details with a specialized source.'
        )}
      </p>
    </section>}

    {!preview&&<div className="empty">
      <ScanEye size={32}/>
      <p>{t('Selecciona una fotografía para comenzar.','Choose a photo to get started.')}</p>
    </div>}

  </section>
}
