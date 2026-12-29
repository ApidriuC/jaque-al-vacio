import { defineConfig } from 'vite'
import { serveRooms } from './server/sockets.ts'

export default defineConfig({
  base: './',
  plugins: [{
    name: 'salas',
    configureServer: ({ httpServer }) => {
      if (httpServer) serveRooms(httpServer)
    },
  }],
})
