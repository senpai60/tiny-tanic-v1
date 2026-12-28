import fs from 'node:fs'
import path from 'node:path'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import { defineConfig } from 'vite'
import type { Plugin } from 'vite'

/**
 * Lightweight dev-only middleware allowing ?editor=1 to write sculpted
 * terrain, roads, props, and landmarks directly into src/data/forestMapData.json.
 */
function saveForestMapPlugin(): Plugin {
  return {
    name: 'save-forest-map-dev',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__dev/save-forest-map', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405
          res.end(JSON.stringify({ ok: false, error: 'Method not allowed' }))
          return
        }
        const chunks: Buffer[] = []
        req.on('data', (c: Buffer) => chunks.push(c))
        req.on('end', () => {
          try {
            const raw = Buffer.concat(chunks).toString('utf8')
            const parsed = JSON.parse(raw)
            if (!parsed?.terrain?.heights || !Array.isArray(parsed.roads)) {
              res.statusCode = 400
              res.setHeader('Content-Type', 'application/json')
              res.end(JSON.stringify({ ok: false, error: 'Invalid map schema' }))
              return
            }
            const outPath = path.resolve(process.cwd(), 'src/data/forestMapData.json')
            fs.mkdirSync(path.dirname(outPath), { recursive: true })
            fs.writeFileSync(outPath, JSON.stringify(parsed), 'utf8')
            res.statusCode = 200
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ ok: true, path: outPath }))
          } catch (err) {
            res.statusCode = 500
            res.setHeader('Content-Type', 'application/json')
            res.end(
              JSON.stringify({
                ok: false,
                error: err instanceof Error ? err.message : 'Write failed',
              })
            )
          }
        })
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  devtools: {
    apply: 'serve',
  },
  plugins: [
    saveForestMapPlugin(),
    react(),
    babel({ presets: [reactCompilerPreset()] }),
  ],
})
