import fs from 'fs'
import type { IncomingMessage, ServerResponse } from 'http'
import { createServer, defineConfig, loadEnv, type Plugin, type ViteDevServer } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { nodePolyfills } from 'vite-plugin-node-polyfills'


type ApiRequest = IncomingMessage & { query: Record<string, string | string[]>; body?: unknown }
type ApiResponse = ServerResponse & {
  status: (code: number) => ApiResponse
  json: (body: unknown) => void
  send: (body: unknown) => void
}

/**
 * Serves the Vercel-style functions in /api during `vite` and `vite preview`, so the same files that run on
 * Vercel also work locally without the Vercel CLI. Secrets (DEEPSEEK_API_KEY and friends) are read from .env.
 */
function apiDevPlugin(): Plugin {
  const root = process.cwd()
  // .env, .env.local and .env.[mode](.local) feed process.env, the same place Vercel puts its variables.
  // Values this plugin loaded earlier are refreshed on every request, so editing .env needs no restart.
  const loaded = new Set<string>()
  const syncEnv = (mode: string) => {
    for (const [key, value] of Object.entries(loadEnv(mode, root, ''))) {
      if (process.env[key] === undefined || loaded.has(key)) {
        process.env[key] = value
        loaded.add(key)
      }
    }
  }
  const handle = async (
    load: (file: string) => Promise<{ default?: (req: ApiRequest, res: ApiResponse) => unknown }>,
    req: IncomingMessage,
    res: ServerResponse,
    next: () => void,
  ) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    if (!url.pathname.startsWith('/api/')) return next()
    const route = url.pathname.slice(5).replace(/\/+$/, '')
    const file = path.join(root, 'api', `${route}.ts`)
    const inside = file.startsWith(path.join(root, 'api') + path.sep)
    const hidden = route.split('/').some((part) => part.startsWith('_') || part === '..' || part === '')
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    if (!inside || hidden || !fs.existsSync(file)) {
      res.statusCode = 404
      res.end(JSON.stringify({ error: 'not_found', message: `No API route at ${url.pathname}` }))
      return
    }

    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(Buffer.from(chunk as Uint8Array))
    const raw = Buffer.concat(chunks).toString('utf8')
    const request = req as ApiRequest
    request.query = Object.fromEntries([...new Set(url.searchParams.keys())].map((key) => [key, url.searchParams.get(key) ?? '']))
    request.body = raw
    if (raw !== '' && (req.headers['content-type'] ?? '').includes('application/json')) {
      try {
        request.body = JSON.parse(raw)
      } catch {
        request.body = raw
      }
    }
    const response = res as ApiResponse
    response.status = (code) => {
      res.statusCode = code
      return response
    }
    response.json = (body) => {
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.end(JSON.stringify(body))
    }
    response.send = (body) => {
      res.end(typeof body === 'string' || body instanceof Uint8Array ? body : JSON.stringify(body))
    }
    try {
      const mod = await load(file)
      if (typeof mod.default !== 'function') throw new Error('The API file has no default export.')
      await mod.default(request, response)
    } catch (error) {
      console.error('[api]', error)
      if (!res.writableEnded) {
        res.statusCode = 500
        res.end(JSON.stringify({ error: 'internal_error', message: 'The API function failed to run.' }))
      }
    }
  }

  return {
    name: 'qms-api-dev',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        syncEnv(server.config.mode)
        void handle((file) => server.ssrLoadModule(file), req, res, next)
      })
    },
    configurePreviewServer(server) {
      let loader: Promise<ViteDevServer> | undefined
      server.middlewares.use((req, res, next) => {
        syncEnv('production')
        // The functions are TypeScript, so a small middleware-mode Vite server compiles them on demand.
        loader ??= createServer({ server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom', logLevel: 'error' })
        void handle(async (file) => (await loader!).ssrLoadModule(file), req, res, next)
      })
    },
  }
}

export default defineConfig({
  // Accept both Vite-style and Next.js-style public env names
  // (VITE_LAUNCHPAD_ADDRESS or NEXT_PUBLIC_LAUNCHPAD_ADDRESS).
  envPrefix: ['VITE_', 'NEXT_PUBLIC_'],
  plugins: [react(), nodePolyfills(), apiDevPlugin()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
    dedupe: ['react', 'react-dom'],
  },
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'react-dom/client',
      'react/jsx-runtime',
      '@tanstack/react-query',
      'wagmi',
      'wagmi/chains',
      'wagmi/connectors',
      'viem',
      'viem/chains',
      'connectkit',
      'framer-motion',
      'lucide-react',
      'sonner',
      'clsx',
      'tailwind-merge',
      'vite-plugin-node-polyfills/shims/buffer',
      'vite-plugin-node-polyfills/shims/global',
      'vite-plugin-node-polyfills/shims/process',
    ],
  },
  server: {
    allowedHosts: true,
    cors: true,
  },
})
