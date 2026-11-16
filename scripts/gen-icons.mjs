// One-off: node scripts/gen-icons.mjs (uses sharp, bundled with next)
import sharp from 'sharp'

const svg = (pad) => `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
<rect width="512" height="512" fill="#903f00"/>
<g transform="translate(256 256) scale(${1 - pad}) translate(-256 -256)" fill="none" stroke="#fff" stroke-width="32" stroke-linecap="round" stroke-linejoin="round">
<path d="M96 316v-48l40-84h240l40 84v48z"/><path d="M96 316v32M416 316v32"/><circle cx="168" cy="276" r="12" fill="#fff"/><circle cx="344" cy="276" r="12" fill="#fff"/>
</g></svg>`

const out = (name, size, pad) => sharp(Buffer.from(svg(pad))).resize(size).png().toFile(`public/icons/${name}`)
await out('icon-192.png', 192, 0)
await out('icon-512.png', 512, 0)
await out('maskable-512.png', 512, 0.25)
