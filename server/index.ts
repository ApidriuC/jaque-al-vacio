import { readdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { isRoomsRequest, serveRooms } from './sockets.ts'

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

const root = fileURLToPath(new URL('../dist/', import.meta.url))
// Todo el juego pesa poco: se carga en memoria una vez y solo se sirve lo que estaba en la carpeta.
const files = new Map(
  readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const path = `${entry.parentPath}/${entry.name}`.replaceAll('\\', '/')
      const body = readFileSync(path), type = TYPES[extname(path)] ?? 'application/octet-stream'
      return [path.slice(root.replaceAll('\\', '/').length - 1).replace(/^\/*/, '/'), { type, body, zipped: type.startsWith('text') ? gzipSync(body) : null }]
    }),
)

const server = createServer((request, response) => {
  const path = request.url?.split('?')[0] ?? '/'
  const file = files.get(path === '/' ? '/index.html' : path)
  if (!file || (request.method !== 'GET' && request.method !== 'HEAD')) {
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('No encontrado')
    return
  }
  const zip = file.zipped && /\bgzip\b/.test(String(request.headers['accept-encoding'])) ? file.zipped : null
  const body = zip ?? file.body
  response.writeHead(200, {
    'content-type': file.type,
    'content-length': body.length,
    'cache-control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    'x-content-type-options': 'nosniff',
    vary: 'accept-encoding',
    ...(zip ? { 'content-encoding': 'gzip' } : {}),
  })
  response.end(request.method === 'HEAD' ? undefined : body)
})

serveRooms(server)
server.on('upgrade', (request, socket) => {
  if (!isRoomsRequest(request)) socket.destroy()
})

const port = Number(process.env.PORT) || 8080
server.listen(port, () => console.log(`Jaque al Vacío en http://localhost:${port}`))
