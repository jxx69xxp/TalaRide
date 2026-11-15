import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

// Integration tests need `npx supabase start`; excluded from the default `npm test`.
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: { environment: 'node', include: ['tests/integration/**/*.test.ts'], testTimeout: 30000 },
})
