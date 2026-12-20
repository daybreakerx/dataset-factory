import { type CoreContext, createCoreContext } from '@dataset-factory/core'
import { serve } from '@hono/node-server'
import { type ServerDeps, createApp } from './app.js'

export { createApiRoutes, createApp, type AppType, type ServerDeps } from './app.js'

export interface StartServerOptions {
  dataDir?: string
  host?: string
  port?: number
  staticDir?: string
  deps?: ServerDeps
}

export interface RunningServer {
  url: string
  port: number
  ctx: CoreContext
  close: () => Promise<void>
}

export function startServer(options: StartServerOptions = {}): Promise<RunningServer> {
  const ctx = createCoreContext(options.dataDir)
  const app = createApp(ctx, { staticDir: options.staticDir, deps: options.deps })
  const host = options.host ?? '127.0.0.1'
  const port = options.port ?? 5731

  return new Promise((resolve) => {
    const server = serve({ fetch: app.fetch, hostname: host, port }, (info) => {
      resolve({
        url: `http://${host}:${info.port}`,
        port: info.port,
        ctx,
        close: () =>
          new Promise<void>((res, rej) => {
            server.close((err) => {
              ctx.close()
              if (err) rej(err)
              else res()
            })
          }),
      })
    })
  })
}
