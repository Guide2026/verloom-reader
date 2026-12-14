import { readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version?: string
  releaseNotes?: string
}

const APP_VERSION = pkg.version || '1.1.0'
const APP_NOTES = pkg.releaseNotes || ''
const BUILD_ID = `${APP_VERSION}-${Date.now().toString(36)}`
const BUILT_AT = new Date().toISOString()

function emitVersionManifestPlugin(): Plugin {
  const payload = JSON.stringify(
    {
      version: APP_VERSION,
      buildId: BUILD_ID,
      builtAt: BUILT_AT,
      notes: APP_NOTES
    },
    null,
    2
  )

  return {
    name: 'verloom-version-manifest',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: payload
      })
    },
    configureServer(server) {
      server.middlewares.use('/version.json', (_req, res) => {
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.setHeader('Cache-Control', 'no-store')
        res.end(payload)
      })
    }
  }
}

export default defineConfig({
  base: './',
  plugins: [react(), emitVersionManifestPlugin()],
  define: {
    __APP_VERSION__: JSON.stringify(APP_VERSION),
    __BUILD_ID__: JSON.stringify(BUILD_ID),
    __RELEASE_NOTES__: JSON.stringify(APP_NOTES)
  },
  server: {
    port: 5175
  }
})
