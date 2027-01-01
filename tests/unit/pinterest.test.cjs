const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const manifest = require('../../extension/manifest.json')

const id = '987654321012345678'
const path = `/pin/${id}/`
const cdn = 'https://i.pinimg.com'
const image = `${cdn}/736x/aa/bb/cc/aabbcc.jpg`
const original = `${cdn}/originals/aa/bb/cc/aabbcc.jpg`
const related = `${cdn}/736x/dd/ee/ff/ddeeff.jpg`
const mp4 = 'https://v1.pinimg.com/videos/mc/720p/aa/bb/cc/aabbcc.mp4'
const hls = 'https://v1.pinimg.com/videos/mc/hls/aa/bb/cc/aabbcc.m3u8'

function pin({
  data = {},
  route = path,
  tag = 'IMG',
  src = image,
  poster = '',
  sources = [],
  openGraph,
} = {}) {
  const body = {}
  const rect = { x: 12, y: 20, width: 300, height: 400 }
  const frame = { parentElement: body, getBoundingClientRect: () => rect }
  const media = {
    tagName: tag,
    currentSrc: src,
    src,
    poster,
    parentElement: frame,
    getBoundingClientRect: () => rect,
    querySelectorAll: () => sources.map((url) => ({ src: url })),
  }
  const requests = []
  const document = {
    body,
    querySelector: (selector) => openGraph?.[selector] || null,
    getElementById: (name) =>
      name === '__PWS_INITIAL_PROPS__'
        ? {
            textContent: JSON.stringify({
              initialReduxState: { pins: { [id]: { id, privacy: 'public', ...data } } },
            }),
          }
        : null,
  }
  const ctx = vm.createContext({
    URL,
    document,
    location: { pathname: route },
    getComputedStyle: () => ({ position: 'relative' }),
    browser: {
      runtime: {
        sendMessage: async (message) => {
          requests.push({ ...message })
          return 1
        },
      },
    },
  })
  const group = manifest.content_scripts.find(({ matches }) =>
    matches.includes('https://www.pinterest.com/*'),
  )
  for (const file of group?.js ?? []) {
    if (file === 'ui/overlay.js') break
    const source = require.resolve(`../../extension/${file}`)
    vm.runInContext(fs.readFileSync(source, 'utf8'), ctx, { filename: file })
  }
  return { ctx, media, frame, requests }
}

const images = { '736x': { url: image }, orig: { url: original } }

test('Pinterest: use matching Open Graph image metadata when state is missing', async () => {
  const { ctx, media, requests } = pin({
    openGraph: {
      'meta[property="og:url"]': { content: `https://www.pinterest.com${path}` },
      'meta[property="og:image"]': { content: original },
    },
  })
  assert.equal(typeof ctx.downloadMedia, 'function')
  await ctx.downloadMedia(media)
  assert.deepEqual(requests, [{ url: original, code: id, index: 0 }])
})

test('Pinterest: skip media from a private or carousel record', () => {
  for (const data of [
    { images, privacy: 'secret' },
    { images, carousel_data: {} },
  ]) {
    const { ctx, media } = pin({ data })
    assert.equal(ctx.frameFor?.(media), null)
  }
})

test('Pinterest: pair the rendered image with its explicit original', async () => {
  const { ctx, media, frame, requests } = pin({ data: { images } })
  assert.equal(ctx.frameFor?.(media), frame)
  await ctx.downloadMedia(media)
  assert.deepEqual(requests, [{ url: original, code: id, index: 0 }])
})

test('Pinterest: save the original from a pin with a non-ASCII title in its URL', async () => {
  const route = new URL(`https://www.pinterest.com/pin/идея-для-дома--${id}/`).pathname
  const { ctx, media, frame, requests } = pin({ route, data: { images } })
  assert.equal(ctx.frameFor(media), frame)
  await ctx.downloadMedia(media)
  assert.deepEqual(requests, [{ url: original, code: id, index: 0 }])
})

test('Pinterest: reject encoded path separators and malformed escapes in pin titles', () => {
  for (const title of ['idea%2Fhome', 'idea%5Chome', 'idea%D0']) {
    const route = `/pin/${title}--${id}/`
    const { ctx, media } = pin({ route, data: { images } })
    assert.equal(ctx.frameFor(media), null)
  }
})

test('Pinterest: refuse an unrelated recommendation on an open pin', async () => {
  const { ctx, media, requests } = pin({ data: { images }, src: related })
  assert.equal(ctx.frameFor?.(media), null)
  await assert.rejects(ctx.downloadMedia(media), { code: 'E01' })
  assert.deepEqual(requests, [])
})

test('Pinterest: keep a known displayed image when the original belongs to another asset', async () => {
  const { ctx, media, requests } = pin({ data: { images: { ...images, orig: { url: related } } } })
  assert.equal(typeof ctx.downloadMedia, 'function')
  await ctx.downloadMedia(media)
  assert.deepEqual(requests, [{ url: image, code: id, index: 0 }])
})

test('Pinterest: use a direct MP4 for a pin whose player uses a blob', async () => {
  const { ctx, media, frame, requests } = pin({
    tag: 'VIDEO',
    src: 'blob:https://www.pinterest.com/player',
    poster: image,
    data: {
      images,
      is_video: true,
      videos: { video_list: { HLSV4: { url: hls }, V_720P: { url: mp4 } } },
    },
  })
  assert.equal(ctx.frameFor?.(media), frame)
  await ctx.downloadMedia(media)
  assert.deepEqual(requests, [{ url: mp4, code: id, index: 0 }])
})

test('Pinterest: never substitute a poster for an HLS-only pin', async () => {
  const data = { images, is_video: true, videos: { video_list: { HLSV4: { url: hls } } } }
  const { ctx, media, requests } = pin({ tag: 'VIDEO', src: hls, poster: image, data })
  assert.equal(ctx.frameFor?.(media), null)
  await assert.rejects(ctx.downloadMedia(media), { code: 'E01' })
  assert.deepEqual(requests, [])
  const thumbnail = pin({ data })
  assert.equal(thumbnail.ctx.frameFor?.(thumbnail.media), null)
})

test('Pinterest: do not associate media on feed or board routes with the open pin', () => {
  const { ctx, media } = pin({ route: '/pinterest/', data: { images } })
  assert.equal(ctx.frameFor?.(media), null)
})
