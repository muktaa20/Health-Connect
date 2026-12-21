import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ command, mode }) => {
  // Without this, a deployed site would look for its backend on each visitor's own computer.
  if (command === 'build' && !loadEnv(mode, process.cwd()).VITE_API_URL)
    throw new Error('Set VITE_API_URL to your backend address before building, e.g. in .env.production (see .env.example).')
  return {}
})
