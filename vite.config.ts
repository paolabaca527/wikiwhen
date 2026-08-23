import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // Relative base so the build works at any path (GitHub Pages serves
  // project sites from /<repo>/)
  base: './',
})
