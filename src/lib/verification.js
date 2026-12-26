
import { setStatus } from './status'
import { loadClassifier } from './classifier'
import { loadOcr } from './ocr'
import { loadTask } from './mediapipe'

export async function verify(id) {
  const c = document.createElement('canvas')
  c.width = 480
  c.height = 200

  const g = c.getContext('2d')
  g.fillStyle = '#fff'
  g.fillRect(0, 0, 480, 200)
  g.fillStyle = '#000'
  g.font = 'bold 90px sans-serif'
  g.fillText('HOLA 123', 30, 130)

  const [kind, v] = id.split(':')

  if (kind === 'analyzer') {
    try {
      setStatus(id, {
        phase: 'loading',
        progress: 0,
        error: false,
        ok: false
      })

      const analyzer = await import('../analyzer')

      await analyzer.preloadAnalyzerModel(
        id,
        info => {
          const event = info?.status

          if (event === 'ready' || event === 'done') {
            setStatus(id, {
              phase: null,
              progress: 100,
              ok: true,
              error: false
            })
            return
          }

          if (event === 'loading' || event === 'generating') {
            setStatus(id, {
              phase: 'loading',
              error: false
            })
            return
          }

          if (event === 'download' || event === 'initiate') {
            setStatus(id, {
              phase: 'downloading',
              error: false
            })
          }

          if (typeof info?.progress === 'number') {
            const progress = Math.max(
              0,
              Math.min(100, Math.round(info.progress))
            )

            setStatus(id, {
              phase: progress >= 100
                ? 'loading'
                : 'downloading',
              progress,
              error: false
            })
          }
        }
      )

      setStatus(id, {
        phase: null,
        progress: 100,
        ok: true,
        error: false
      })

      return true

    } catch (e) {
      setStatus(id, {
        phase: null,
        error: true,
        ok: false
      })

      throw e
    }
  }

  const m = await (
    kind === 'classifier'
      ? loadClassifier(v)
      : kind === 'ocr'
        ? loadOcr(v)
        : loadTask(kind)
  )

  try {
    if (kind === 'classifier') {
      await m.run(c.toDataURL())

    } else if (kind === 'ocr') {
      if (!/HOLA|123/i.test(await m.read(c.toDataURL()))) {
        throw new Error('ocr')
      }

    } else {
      m.task[
        kind === 'objects'
          ? 'detectForVideo'
          : 'recognizeForVideo'
      ](c, performance.now())
    }

    setStatus(id, {
      ok: true,
      error: false
    })

    return true

  } catch (e) {
    setStatus(id, {
      error: true
    })

    throw e

  } finally {
    await m.close()
  }
}
