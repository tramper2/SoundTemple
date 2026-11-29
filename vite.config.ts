import { defineConfig } from "vite";

export default defineConfig(({ command }) => ({
  base: command === "build" ? "/SoundTemple/" : "/",
  server: {
    port: 5173,
    proxy: {
      "/ws": {
        target: "ws://localhost:3001",
        ws: true,
        changeOrigin: true,
      },
    },
  },
  build: {
    target: "es2022",
  },
}));
