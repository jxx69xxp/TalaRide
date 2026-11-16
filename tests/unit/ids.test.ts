import { describe, expect, it } from 'vitest'
import { stableId } from '@/lib/local/ids'

const U = '0f0e9a6c-1111-4222-8333-444455556666'
describe('stableId', () => {
  it('deterministic, valid v5 uuid, differs by key and owner', async () => {
    const a = await stableId(U, 'tires')
    expect(a).toBe(await stableId(U, 'tires'))
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(a).not.toBe(await stableId(U, 'wipers'))
    expect(a).not.toBe(await stableId('0f0e9a6c-1111-4222-8333-444455557777', 'tires'))
  })
})
