import {inventory} from './inventory'
import {setStatus,mem} from './status'

const LANGS=['spa','eng','por','fra']

function countOcrEmoji(value){
  return (String(value||'').match(/\p{Extended_Pictographic}/gu)||[]).length
}

function cleanOcrLine(value){
  return String(value||'')
    .normalize('NFC')
    .replace(/[⚠⛔🚫❗‼⁉☢☣🔞🚷🚯🚱🚳🚭🔺🔻]/gu,' ')
    .replace(/[^\p{L}\p{N}\p{M}\p{P}\p{S}\s\u200D\uFE0F]/gu,' ')
    .replace(/[ \t]{2,}/g,' ')
    .trim()
}

function cleanOcrText(value){
  return String(value||'')
    .normalize('NFC')
    .replace(/\r/g,'')
    .split('\n')
    .map(cleanOcrLine)
    .filter(Boolean)
    .join('\n')
    .trim()
}

function isDateOrTime(value){
  const text=String(value||'').trim()

  return (
    /^\d{1,4}[\/.-]\d{1,2}[\/.-]\d{1,4}$/.test(text)||
    /^\d{1,2}:\d{2}(:\d{2})?$/.test(text)||
    /^\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}\s+\d{1,2}:\d{2}$/.test(text)||
    /^\d{4}$/.test(text)
  )
}

function lineQuality(line){
  const value=cleanOcrLine(line?.text||'')
  if(!value)return false

  const letters=(value.match(/\p{L}/gu)||[]).length
  const digits=(value.match(/\p{N}/gu)||[]).length

  if(!letters&&!digits){
    return /^[.…·•⋯]{1,20}$/.test(value)
  }

  const withoutEmoji=value.replace(/\p{Extended_Pictographic}/gu,'')
  const symbols=(withoutEmoji.match(/[^\p{L}\p{N}\s]/gu)||[]).length

  return symbols<=letters+digits+5
}

function getLineBox(line){
  const box=line?.bbox
  if(!box)return null

  const x0=Number(box.x0)
  const y0=Number(box.y0)
  const x1=Number(box.x1)
  const y1=Number(box.y1)

  if(![x0,y0,x1,y1].every(Number.isFinite))return null

  return {
    x0,y0,x1,y1,
    width:Math.max(0,x1-x0),
    height:Math.max(0,y1-y0),
    centerX:(x0+x1)/2,
    centerY:(y0+y1)/2
  }
}

function getLineConfidence(line){
  const value=Number(line?.confidence)
  return Number.isFinite(value)?value:0
}

function horizontalOverlap(a,b){
  if(!a||!b)return 0

  const left=Math.max(a.x0,b.x0)
  const right=Math.min(a.x1,b.x1)

  return Math.max(0,right-left)/Math.max(1,Math.min(a.width,b.width))
}

function lineDistance(a,b){
  if(!a||!b)return {vertical:Infinity,horizontal:Infinity}

  return {
    vertical:Math.max(0,Math.max(a.y0,b.y0)-Math.min(a.y1,b.y1)),
    horizontal:Math.abs(a.centerX-b.centerX)
  }
}

function selectMainLines(lines){
  const valid=(lines||[])
    .filter(line=>lineQuality(line))
    .map(line=>({
      line,
      box:getLineBox(line),
      confidence:getLineConfidence(line),
      text:cleanOcrLine(line.text||'')
    }))
    .filter(item=>item.text)

  if(!valid.length)return []

  const punctuation=item=>
    /^[.…·•⋯]{1,20}$/.test(item.text)

  const characterCount=item=>
    (item.text.match(/[\p{L}\p{N}]/gu)||[]).length

  const heights=valid
    .map(item=>item.box?.height||0)
    .filter(height=>height>0)
    .sort((a,b)=>a-b)

  const maxHeight=heights.at(-1)||0

  let anchors=valid.filter(item=>{
    const count=characterCount(item)

    if(count<2)return false
    if(!item.box)return item.confidence>=15

    const height=item.box.height

    return (
      height>=maxHeight*.42||
      (height>=maxHeight*.25&&item.confidence>=45)
    )
  })

  if(!anchors.length){
    const fallback=valid
      .filter(item=>!punctuation(item))
      .sort((a,b)=>b.confidence-a.confidence)

    if(!fallback.length){
      return valid
        .filter(punctuation)
        .sort((a,b)=>b.confidence-a.confidence)
        .slice(0,1)
        .map(item=>item.line)
    }

    const best=fallback[0]

    if(characterCount(best)===1&&best.confidence<45){
      return []
    }

    anchors=[best]
  }

  const selected=new Set(anchors)

  for(const item of valid){
    if(selected.has(item))continue

    const box=item.box
    if(!box)continue

    const count=characterCount(item)
    const isPunctuation=punctuation(item)
    const isDate=isDateOrTime(item.text)

    const nearAnchor=anchors.some(anchor=>{
      const other=anchor.box
      if(!other)return false

      const distance=lineDistance(box,other)
      const overlap=horizontalOverlap(box,other)

      if(isPunctuation){
        return (
          distance.vertical<=Math.max(maxHeight*2.5,other.height*3)&&
          distance.horizontal<=Math.max(other.width*.8,maxHeight*2)
        )
      }

      if(count===1){
        return (
          item.confidence>=85&&
          distance.vertical<=Math.max(maxHeight*.45,other.height*.6)&&
          (overlap>=.65||distance.horizontal<=maxHeight*.7)
        )
      }

      return (
        distance.vertical<=Math.max(maxHeight*1.1,other.height*1.3)&&
        (
          overlap>.18||
          distance.horizontal<Math.max(maxHeight*2,other.width*.35)
        )
      )
    })

    if(isDate&&item.confidence>=15){
      selected.add(item)
      continue
    }

    if(isPunctuation&&nearAnchor){
      selected.add(item)
      continue
    }

    if(count===1&&!nearAnchor)continue

    if(count>=2&&item.confidence>=15&&nearAnchor){
      selected.add(item)
    }
  }

  return [...selected]
    .sort((a,b)=>{
      const ay=a.box?.centerY??0
      const by=b.box?.centerY??0

      if(ay!==by)return ay-by

      return (a.box?.x0??0)-(b.box?.x0??0)
    })
    .map(item=>item.line)
}

function extractMainText(data){
  const lines=data?.lines||[]

  if(!lines.length){
    return cleanOcrText(data?.text)
  }

  const selected=selectMainLines(lines)

  const result=selected
    .map(line=>cleanOcrLine(line.text||''))
    .filter(Boolean)

  const rawLines=cleanOcrText(data?.text)
    .split('\n')
    .filter(Boolean)

  const hasPunctuation=result.some(line=>
    /^[.…·•⋯]{1,20}$/.test(line)
  )

  if(!hasPunctuation){
    const rawPunctuation=rawLines.filter(line=>
      /^[.…·•⋯]{1,20}$/.test(line)
    )

    if(rawPunctuation.length){
      result.push(rawPunctuation[0])
    }
  }

  return result.join('\n').trim()
}

function scoreOcr(data){
  const text=extractMainText(data)
  const confidence=Number(data?.confidence)||0
  const length=(text.match(/[\p{L}\p{N}]/gu)||[]).length
  const emojis=countOcrEmoji(text)
  const lines=text.split('\n').filter(Boolean).length

  return confidence+
    Math.min(length,180)*.08+
    emojis*2+
    lines*1.5
}

function loadImage(src){
  return new Promise((resolve,reject)=>{
    const img=new Image()
    img.onload=()=>resolve(img)
    img.onerror=()=>reject(new Error('No se pudo cargar la imagen'))
    img.src=src
  })
}

async function prepareOcrImage(src){
  const image=await loadImage(src)

  const originalWidth=image.naturalWidth
  const originalHeight=image.naturalHeight
  const maxSide=Math.max(originalWidth,originalHeight)

  const scale=Math.min(
    2.5,
    2200/maxSide,
    Math.max(1,1400/maxSide)
  )

  const canvas=document.createElement('canvas')
  canvas.width=Math.max(1,Math.round(originalWidth*scale))
  canvas.height=Math.max(1,Math.round(originalHeight*scale))

  const ctx=canvas.getContext('2d',{willReadFrequently:true})

  if(!ctx)throw new Error('No se pudo preparar la imagen.')

  ctx.drawImage(image,0,0,canvas.width,canvas.height)

  const frame=ctx.getImageData(0,0,canvas.width,canvas.height)
  const pixels=frame.data

  for(let i=0;i<pixels.length;i+=4){
    const gray=
      pixels[i]*.299+
      pixels[i+1]*.587+
      pixels[i+2]*.114

    const value=Math.max(0,Math.min(255,(gray-128)*1.22+128))

    pixels[i]=value
    pixels[i+1]=value
    pixels[i+2]=value
  }

  ctx.putImageData(frame,0,0)
  return canvas
}

export async function loadOcr(lang,onPct){
  const id='ocr:'+lang

  try{
    const {disk}=await inventory()

    setStatus(id,{
      phase:disk[id]?'loading':'downloading',
      error:false
    })

    const {createWorker}=await import('tesseract.js')

    const w=await createWorker(lang,1,{
      logger:m=>{
        if(m.status==='recognizing text'){
          onPct?.(Math.round(m.progress*100))
        }
      }
    })

    try{
      await w.setParameters({
        preserve_interword_spaces:'1',
        tessedit_pageseg_mode:'6',
        user_defined_dpi:'300'
      })
    }catch{}

    mem(id,1)
    let closed=false

    async function recognizeBest(src){
      if(closed)throw new Error('OCR worker is closed')

      const enhanced=await prepareOcrImage(src)
      const first=await w.recognize(enhanced)

      if(closed)throw new Error('OCR worker is closed')

      const firstText=extractMainText(first.data)
      const firstConfidence=Number(first.data?.confidence)||0
      const firstLength=(firstText.match(/[\p{L}\p{N}]/gu)||[]).length

      let best=first.data

      if(firstConfidence<70||firstLength<12){
        try{
          await w.setParameters({
            tessedit_pageseg_mode:'11',
            preserve_interword_spaces:'1'
          })

          const second=await w.recognize(src)

          if(scoreOcr(second.data)>scoreOcr(first.data)){
            best=second.data
          }
        }catch{
          // Conserva el primer resultado si falla la segunda lectura.
        }finally{
          try{
            await w.setParameters({
              tessedit_pageseg_mode:'6',
              preserve_interword_spaces:'1'
            })
          }catch{}
        }
      }

      const text=extractMainText(best)

      if(closed)throw new Error('OCR worker is closed')

      return {
        text,
        confidence:Number(best.confidence)||0,
        words:(best.words||[])
          .filter(word=>
            Number(word.confidence)>=25&&
            String(word.text||'').trim().length>0
          )
          .map(word=>({
            text:word.text,
            confidence:word.confidence
          })),
        visualEmojis:[]
      }
    }

    return {
      read:async src=>{
        const result=await recognizeBest(src)
        setStatus(id,{ok:true,error:false})
        return result.text
      },

      readDetailed:async src=>{
        const result=await recognizeBest(src)
        setStatus(id,{ok:true,error:false})
        return result
      },

      close:async()=>{
        if(closed)return
        closed=true

        try{
          await w.terminate()
        }finally{
          mem(id,-1)
        }
      }
    }
  }catch(e){
    setStatus(id,{phase:null,error:true})
    throw e
  }
}
