
import {defineConfig} from 'vite'
import react from '@vitejs/plugin-react'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'

const pwa={
  name:'lens-pwa',
  enforce:'post',
  generateBundle(_,bundle){
    const files=[
      './',
      './index.html',
      './manifest.webmanifest',
      './icon-192.png',
      './icon-512.png',
      ...Object.keys(bundle)
        .filter(f=>f!=='index.html')
        .map(f=>'./'+f)
    ]

    const hash=createHash('sha256')
      .update(files.join()+JSON.stringify(
        Object.values(bundle).map(b=>b.code||String(b.source))
      ))
      .digest('hex')
      .slice(0,8)

    this.emitFile({
      type:'asset',
      fileName:'sw.js',
      source:readFileSync('src/sw.js','utf8')
        .replace('__HASH__',hash)
        .replace('__FILES__',JSON.stringify(files))
    })
  }
}

export default defineConfig({
  base:'./',
  plugins:[react(),pwa]
})
