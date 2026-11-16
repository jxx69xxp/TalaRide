import { describe, expect, it } from 'vitest'
import { pushSupport, urlBase64ToUint8Array, deviceLabel, safeNotificationUrl } from '@/lib/push/support'
import { profilePatch } from '@/lib/push/prefs'

const IOS17 = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1'
const IOS16_3 = 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.3 Mobile/15E148 Safari/604.1'
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36'
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Safari/605.1.15'

describe('pushSupport', () => {
  it('iOS 17 not installed -> needs_install', () => expect(pushSupport(IOS17, false, false)).toBe('needs_install'))
  it('iOS 17 standalone with PushManager -> supported', () => expect(pushSupport(IOS17, true, true)).toBe('supported'))
  it('iOS 17 standalone without PushManager -> unsupported', () => expect(pushSupport(IOS17, true, false)).toBe('unsupported'))
  it('iOS 16.3 -> ios_too_old', () => expect(pushSupport(IOS16_3, false, false)).toBe('ios_too_old'))
  it('Android Chrome -> supported', () => expect(pushSupport(ANDROID, false, true)).toBe('supported'))
  it('no PushManager, not iOS -> unsupported', () => expect(pushSupport(ANDROID, false, false)).toBe('unsupported'))
  it('iPadOS posing as Mac -> needs_install', () => expect(pushSupport(MAC, false, false, 5)).toBe('needs_install'))
  it('real Mac Safari is not iOS', () => expect(pushSupport(MAC, false, true, 0)).toBe('supported'))
})

describe('urlBase64ToUint8Array', () => {
  it('decodes urlsafe base64 without padding', () => {
    expect(Array.from(urlBase64ToUint8Array('AQID'))).toEqual([1, 2, 3])
    expect(Array.from(urlBase64ToUint8Array('-_8'))).toEqual([251, 255])
  })
})

describe('deviceLabel', () => {
  it('summarises', () => {
    expect(deviceLabel(IOS17)).toBe('iPhone Safari')
    expect(deviceLabel(ANDROID)).toBe('Android Chrome')
    expect(deviceLabel(MAC)).toBe('Mac Safari')
    expect(deviceLabel('weird')).toBe('This device')
  })
})

describe('safeNotificationUrl', () => {
  it('allows same-origin paths only', () => {
    expect(safeNotificationUrl('/schedule?v=1')).toBe('/schedule?v=1')
    expect(safeNotificationUrl('//evil.com')).toBe('/')
    expect(safeNotificationUrl('https://evil.com')).toBe('/')
    expect(safeNotificationUrl('/\\evil.com')).toBe('/')
    expect(safeNotificationUrl(undefined)).toBe('/')
    expect(safeNotificationUrl(42)).toBe('/')
  })
})

describe('profilePatch', () => {
  it('stores distance in km, converting from the chosen unit once', () => {
    expect(profilePatch({ notifyEmail: true, leadDays: 7, leadDistance: 300, defaultUnit: 'mi' }))
      .toEqual({ notifyEmail: true, leadDays: 7, leadDistanceKm: 483, defaultUnit: 'mi' })
  })
  it('rejects bad lead days and negative distance', () => {
    expect(() => profilePatch({ notifyEmail: true, leadDays: 61, leadDistance: 1, defaultUnit: 'km' })).toThrow()
    expect(() => profilePatch({ notifyEmail: true, leadDays: 1.5, leadDistance: 1, defaultUnit: 'km' })).toThrow()
    expect(() => profilePatch({ notifyEmail: true, leadDays: 1, leadDistance: -1, defaultUnit: 'km' })).toThrow()
  })
  it('treats empty fields as errors, not 0', () => {
    expect(() => profilePatch({ notifyEmail: true, leadDays: '', leadDistance: '5', defaultUnit: 'km' })).toThrow()
    expect(() => profilePatch({ notifyEmail: true, leadDays: '5', leadDistance: ' ', defaultUnit: 'km' })).toThrow()
    expect(profilePatch({ notifyEmail: true, leadDays: '5', leadDistance: '10', defaultUnit: 'km' }).leadDays).toBe(5)
  })
})
