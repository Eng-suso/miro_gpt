import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/conversations": "http://localhost:8000",
      "/history": "http://localhost:8000",
      "/chat": "http://localhost:8000",
      "/upload": "http://localhost:8000",
    },
  },
});
