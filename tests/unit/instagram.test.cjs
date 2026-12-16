const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

const cdn = 'https://s.cdninstagram.com/'
const photo = (name) => ({
  media_type: 1,
  image_versions2: {
    candidates: [320, 1080].map((width) => ({
      url: `${cdn}${name}.jpg?${width}`,
      width,
      height: width,
    })),
  },
})
const video = (name) => ({
  ...photo(name),
  media_type: 2,
  video_versions: [{ url: `${cdn}${name}.mp4`, width: 1080, height: 1920 }],
})
const album = { code: 'ABC', media_type: 8, carousel_media: [photo('a'), photo('b'), video('c')] }

async function download({ src, poster, slide, tile, records = album, fetched, search = '' }) {
  const messages = []
  const page = (data) => ({ querySelectorAll: () => [{ textContent: JSON.stringify(data) }] })
  const ctx = vm.createContext({
    URL,
    URLSearchParams,
    AbortSignal,
    location: new URL(`https://www.instagram.com/p/ABC/${search}`),
    document: page(records),
    fetch: async () => ({ ok: Boolean(fetched), text: async () => fetched }),
    DOMParser: class {
      parseFromString(data) {
        return page(data)
      }
    },
    DOMMatrix: class {
      constructor(transform) {
        this.m41 = Number(transform.match(/-?\d+/)[0])
      }
    },
    browser: { runtime: { sendMessage: (message) => messages.push({ ...message }) } },
  })
  for (const file of ['shared/media', 'sites/instagram/stories', 'sites/instagram/instagram']) {
    vm.runInContext(fs.readFileSync(require.resolve(`../../extension/${file}.js`), 'utf8'), ctx)
  }
  await ctx.downloadMedia({
    tagName: src.startsWith('blob:') || src.endsWith('.mp4') ? 'VIDEO' : 'IMG',
    currentSrc: src,
    poster,
    naturalWidth: 320,
    naturalHeight: 320,
    videoWidth: 320,
    videoHeight: 540,
    closest: (selector) => ({ li: slide, 'a[href]': tile })[selector],
  })
  return messages
}

test('Instagram: a placeholder before the visible photo must not shift its slide number', async () => {
  const slide = { tagName: 'LI', style: {}, querySelector: () => true }
  slide.parentElement = { children: [{ tagName: 'LI', querySelector: () => false }, slide] }
  assert.deepEqual(await download({ src: cdn + 'b.jpg?320', slide }), [
    { code: 'ABC', index: 1, url: cdn + 'b.jpg?1080' },
  ])
})

test('Instagram: without a list, match the legacy slide despite a changed signature', async () => {
  const records = {
    shortcode: 'ABC',
    edge_sidecar_to_children: {
      edges: ['a', 'b'].map((name) => ({
        node: {
          display_resources: [
            { src: `${cdn}${name}.jpg?1080`, config_width: 1080, config_height: 1080 },
          ],
        },
      })),
    },
  }
  assert.deepEqual(await download({ src: cdn + 'b.jpg?new', records }), [
    { code: 'ABC', index: 1, url: cdn + 'b.jpg?1080' },
  ])
})

test('Instagram: a direct video match overrides a stale transform, URL and poster', async () => {
  const slide = { style: { transform: 'translateX(0px)' }, offsetWidth: 320 }
  const records = { ...album, carousel_media: [video('a'), video('b')] }
  const src = cdn + 'b.mp4'
  assert.deepEqual(
    await download({ src, slide, records, search: '?img_index=1', poster: cdn + 'a.jpg?320' }),
    [{ code: 'ABC', index: 1, url: src }],
  )
})

test('Instagram: use fetched metadata to identify a blob by its unique poster', async () => {
  assert.deepEqual(
    await download({ src: 'blob:video', poster: cdn + 'c.jpg?320', records: [], fetched: album }),
    [{ code: 'ABC', index: 2, url: cdn + 'c.mp4' }],
  )
})

test('Instagram: do not guess the first video for an unidentified carousel blob', async () => {
  const records = { ...album, carousel_media: [video('a'), video('b')] }
  await assert.rejects(
    download({ src: 'blob:unknown', records }),
    /No matching media|Unknown Instagram slide/,
  )
})

test('Instagram: a shared poster cannot identify one of two videos', async () => {
  const records = {
    ...album,
    carousel_media: [video('a'), { ...video('b'), ...photo('a'), media_type: 2 }],
  }
  await assert.rejects(
    download({ src: 'blob:video', poster: cdn + 'a.jpg?320', records }),
    /No matching media|Unknown Instagram slide/,
  )
})

test('Instagram: a partial list alone cannot identify an unlabelled video', async () => {
  const records = { ...album, carousel_media: [video('a'), video('b')] }
  const slide = { tagName: 'LI', style: {}, parentElement: {} }
  slide.parentElement.children = [slide]
  await assert.rejects(download({ src: 'blob:video', slide, records }), /No matching media/)
  slide.parentElement.children.unshift({ tagName: 'LI' })
  assert.deepEqual(await download({ src: 'blob:video', slide, records }), [
    { code: 'ABC', index: 1, url: cdn + 'b.mp4' },
  ])
})

test('Instagram: prefer the clicked slide in a complete list over a stale permalink', async () => {
  const records = { ...album, carousel_media: [video('a'), video('b')] }
  const slide = { tagName: 'LI', style: {}, parentElement: {} }
  slide.parentElement.children = [{ tagName: 'LI' }, slide]
  assert.deepEqual(await download({ src: 'blob:video', slide, records, search: '?img_index=1' }), [
    { code: 'ABC', index: 1, url: cdn + 'b.mp4' },
  ])
})

test('Instagram: a blob can use a one-based permalink index without a list', async () => {
  assert.deepEqual(await download({ src: 'blob:video', search: '?img_index=3' }), [
    { code: 'ABC', index: 2, url: cdn + 'c.mp4' },
  ])
})

test('Instagram: retain absolute carousel transforms for a blob without a poster', async () => {
  const slide = { style: { transform: 'translateX(-640px)' }, offsetWidth: 320 }
  assert.deepEqual(await download({ src: 'blob:video', slide }), [
    { code: 'ABC', index: 2, url: cdn + 'c.mp4' },
  ])
})

test('Instagram: a grid tile saves the first item even if the preview shows another slide', async () => {
  assert.deepEqual(await download({ src: cdn + 'b.jpg?320', tile: { pathname: '/p/ABC/' } }), [
    { code: 'ABC', index: 0, url: cdn + 'a.jpg?1080' },
  ])
})
