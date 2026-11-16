import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

// Integration tests need `npx supabase start`; excluded from the default `npm test`.
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)), 'server-only': fileURLToPath(new URL('./tests/server-only-stub.ts', import.meta.url)) } },
  test: { environment: 'node', include: ['tests/integration/**/*.test.ts'], testTimeout: 30000 },
})
