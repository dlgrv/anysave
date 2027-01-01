const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const api = { URL, Blob, AbortSignal, Response }
for (const file of ['../../shared/download.js', 'tiktok-media.js', 'tiktok.js']) {
  const path = require.resolve(`../../extension/sites/tiktok/${file}`)
  vm.runInNewContext(fs.readFileSync(path, 'utf8'), api)
}
const id = '6718335390845095173'
const clip = 'https://v16-webapp-prime.tiktok.com/video/tos/test?clip='
const photo = 'https://p16-sign-va.tiktokcdn.com/tos/image~tplv-photomode.jpeg?x='
const rendition = (width, height, Bitrate, n) => ({
  Bitrate,
  PlayAddr: { Width: width, Height: height, UrlList: [clip + n] },
})
const video = {
  id,
  video: {
    playAddr: clip + '0',
    width: 576,
    height: 1024,
    bitrateInfo: [
      rendition(576, 1024, 2200, 1),
      rendition(720, 1280, 1050, 2),
      rendition(720, 1280, 1200, 3),
    ],
  },
}
const gallery = {
  id,
  imagePost: { images: [1, 2].map((n) => ({ imageURL: { urlList: [photo + n] } })) },
}

test('TikTok video: rank resolution before bitrate, not default playback', () => {
  assert.equal(api.tikOptions(video, 0)[0], clip + '3')
  assert.equal(api.tikOptions({ id, video: { downloadAddr: clip + '4' } }, 0)[0], clip + '4')
})
test('TikTok: preserve long IDs and resolve only the requested record', () => {
  assert.equal(api.tikPath(`/@a.b/video/${id}`).id, id)
  assert.equal(api.tikPath(`/@abc/photo/${id}/`).type, 'photo')
  assert.equal(api.tikPath('/@abc'), null)
  assert.equal(
    api.tikItem(
      {
        __DEFAULT_SCOPE__: {
          'webapp.foryou.video': { itemList: [{ ...gallery, id: 'other' }, video] },
        },
      },
      id,
    ),
    video,
  )
  assert.equal(api.tikItem({ ItemModule: { [id]: video } }, '9999999999999999999'), null)
})
test('TikTok: select current photo only, never a slideshow video or cover', () => {
  assert.equal(api.tikOptions({ ...video, ...gallery }, 1)[0], photo + '2')
  assert.equal(api.tikOptions(gallery, 2).length, 0)
  assert.equal(api.tikOptions({ video: { cover: photo } }, 0).length, 0)
})
function post(item, currentSrc, slide, links = [], page) {
  const isPhoto = Boolean(item.imagePost)
  const article = { querySelector: () => null, querySelectorAll: () => links }
  const other = { id: '7777777777777777777', video: { playAddr: clip + 'other' } }
  const textContent = JSON.stringify({ ItemModule: { [id]: item, [other.id]: other } })
  api.location = new URL(
    page ?? `/@a/${isPhoto ? 'photo' : 'video'}/${id}`,
    'https://www.tiktok.com',
  )
  api.document = { querySelector: () => article, querySelectorAll: () => [{ textContent }] }
  api.DOMParser = class {
    parseFromString(html) {
      return { querySelectorAll: () => [{ textContent: '{' }, { textContent: html }] }
    }
  }
  api.getComputedStyle = () => ({ opacity: '1' })
  const messages = []
  api.browser = { runtime: { sendMessage: (message) => messages.push(message) } }
  api.fetch = async (url) => new Response(url.startsWith(clip) ? '0000ftypisom' : 'RIFFabcdWEBP')
  const media = {
    currentSrc,
    tagName: isPhoto ? 'IMG' : 'VIDEO',
    width: 320,
    height: 320,
    getBoundingClientRect: () => ({ left: 0, right: 320, width: 320, height: 320 }),
    closest(selector) {
      if (selector === 'article') return article
      if (selector === '[data-swiper-slide-index]') return { dataset: { swiperSlideIndex: slide } }
      if (selector.includes('feed-video')) return this
      return null
    },
    querySelectorAll: () => [media],
  }
  return { article, media, messages }
}

async function download(...args) {
  const { media, messages } = post(...args)
  await api.downloadMedia(media)
  assert.equal(messages.length, 1)
  return messages[0]
}

for (const [type, item, expected] of [
  ['photo', gallery, photo + '1'],
  ['video', video, clip + '3'],
]) {
  test(`TikTok: fetch a ${type} grid post by ID and save the first item, not the cover`, async () => {
    const { media, messages } = post({}, photo + 'cover', '1', [], '/@a')
    const path = `/@a/${type}/${id}`
    media.tagName = 'IMG'
    media.closest = (selector) => (selector === 'a[href]' ? { pathname: path } : null)
    const calls = []
    const file = api.fetch
    api.fetch = async (url, options) => {
      calls.push([url, options.credentials, options.redirect])
      if (url !== api.location.origin + path) return file(url)
      return new Response(
        JSON.stringify({
          __DEFAULT_SCOPE__: { [`webapp.${type}-detail`]: { itemInfo: { itemStruct: item } } },
        }),
      )
    }
    await api.downloadMedia(media)
    assert.deepEqual(calls, [
      [api.location.origin + path, 'same-origin', 'error'],
      [expected, 'include', 'error'],
    ])
    assert.equal(messages.length, 1)
    assert.equal(messages[0].url, expected)
    assert.equal(messages[0].code, id)
    assert.equal(messages[0].index, 0)
    assert.equal(await messages[0].blob.text(), type === 'video' ? '0000ftypisom' : 'RIFFabcdWEBP')
  })
}

test('TikTok: save the visible photo rather than an invisible swiper clone', async () => {
  const { media, messages } = post(gallery, photo + '1', '0')
  const visible = {
    ...media,
    currentSrc: photo + '2',
    closest: () => ({ dataset: { swiperSlideIndex: '1' } }),
  }
  media.querySelectorAll = () => [media, visible]
  api.getComputedStyle = (image) => ({ opacity: image === visible ? '1' : '0' })
  await api.downloadMedia(media)
  assert.equal(messages.length, 1)
  assert.equal(messages[0].url, photo + '2')
  assert.equal(messages[0].index, 1)
})

test('TikTok: skip a visibility-hidden slide overlapping the visible photo', async () => {
  const { media, messages } = post(gallery, photo + '2', '1')
  const hidden = {
    ...media,
    currentSrc: photo + '1',
    closest: () => ({ dataset: { swiperSlideIndex: '0' } }),
  }
  media.querySelectorAll = () => [hidden, media]
  api.getComputedStyle = (image) => ({
    opacity: '1',
    visibility: image === hidden ? 'hidden' : 'visible',
  })
  await api.downloadMedia(media)
  assert.deepEqual(
    messages.map((m) => [m.index, m.url]),
    [[1, photo + '2']],
  )
})

test('TikTok: resolve a feed player by wrapper ID even without a post link', async () => {
  const { article, media, messages } = post(video, 'blob:active', undefined, [], '/foryou')
  article.querySelector = () => ({ id: 'xgwrapper-' + id })
  await api.downloadMedia(media)
  assert.equal(messages.length, 1)
  assert.equal(messages[0].code, id)
  assert.equal(messages[0].url, clip + '3')
})

function story(item, currentSrc, slide) {
  const { media, messages } = post(
    item,
    currentSrc,
    slide,
    [],
    '/following?story_id=7777777777777777777',
  )
  const card = {
    dataset: { playerItemId: id },
    querySelector: (selector) =>
      selector === '[data-e2e="video-author-uniqueid"]'
        ? { closest: (ancestor) => (ancestor === 'a[href]' ? { pathname: '/@a' } : null) }
        : null,
    querySelectorAll: () => [media],
    getBoundingClientRect: media.getBoundingClientRect,
  }
  const player = {}
  const closest = media.closest.bind(media)
  media.closest = (selector) => {
    if (selector === '#stories-player') return player
    if (selector === '[id^="media-card-"][data-player-item-id]') return card
    if (selector === '[data-swiper-slide-index]' && slide === undefined) return null
    return selector === 'article' ? null : closest(selector)
  }
  return { card, media, messages }
}

test('TikTok Stories: download the video on the active story card, not the linked story ID', async () => {
  const { card, media, messages } = story({}, 'blob:story')
  assert.equal(api.frameFor(media), card)
  api.fetch = async (url) => {
    if (url === `https://www.tiktok.com/@a/video/${id}`) return metadata({ ...video, story: {} })
    assert.equal(url, clip + '3')
    return new Response('0000ftypisom')
  }
  await api.downloadMedia(media)
  assert.deepEqual(
    messages.map((m) => [m.code, m.url]),
    [[id, clip + '3']],
  )
})

test('TikTok Stories: download the current photo without an xgplayer wrapper or post link', async () => {
  const { card, media, messages } = story(gallery, photo + '2', '1')
  api.document.querySelectorAll = () => []
  api.fetch = async (url) => {
    if (url === `https://www.tiktok.com/@a/photo/${id}`) return new Response(null, { status: 404 })
    assert.equal(url, photo + '2')
    return new Response('RIFFabcdWEBP')
  }
  assert.equal(api.frameFor(media), card)
  await api.downloadMedia(media)
  assert.deepEqual(
    messages.map((m) => [m.code, m.index, m.url]),
    [[id, 1, photo + '2']],
  )
})

test('TikTok Stories: never offer a download for an avatar inside the story card', () => {
  const { media } = story(gallery, photo + 'avatar')
  assert.equal(api.frameFor(media), null)
})

test('TikTok: on a failed post request, use only trusted player media, never grid art', async () => {
  const { media, messages } = post({}, clip + 'playing')
  const file = api.fetch
  const calls = []
  api.fetch = async (url) => {
    calls.push(url)
    if (url === api.location.href) throw new Error('Post unavailable')
    return file(url)
  }
  await api.downloadMedia(media)
  media.currentSrc = photo + 'cover'
  media.tagName = 'IMG'
  media.closest = (selector) => (selector === 'a[href]' ? api.location : null)
  await assert.rejects(api.downloadMedia(media), /Post unavailable/)
  assert.deepEqual(calls, [api.location.href, clip + 'playing', api.location.href])
  assert.equal(messages.length, 1)
  assert.equal(messages[0].url, clip + 'playing')
})

test('TikTok: skip failed, partial and wrong-kind variants before trying the original player URL', async () => {
  const { media, messages } = post(video, clip + 'playing')
  const calls = []
  api.fetch = async (url) => {
    calls.push(url)
    if (url === clip + '3') throw new Error('Timeout')
    if (url === clip + '2') return new Response('0000ftypisom', { status: 206 })
    if (url === clip + '1') return new Response('0000ftypavif')
    if (url === clip + '0') return new Response('<html>Login</html>')
    return new Response('0000ftypmp42')
  }
  await api.downloadMedia(media)
  assert.deepEqual(
    calls,
    ['3', '2', '1', '0', 'playing'].map((s) => clip + s),
  )
  assert.equal(messages.length, 1)
  assert.equal(await messages[0].blob.text(), '0000ftypmp42')
})

for (const [type, header] of [
  ['jpg', [255, 216, 255]],
  ['png', [137, 80, 78, 71, 13, 10, 26, 10]],
  ['avif', Buffer.from('0000ftypavif')],
  ['webp', Buffer.from('RIFFabcdWEBP')],
]) {
  test(`TikTok: preserve ${type} bytes from a direct photo despite missing metadata`, async () => {
    const { media, messages } = post(gallery, photo + 'direct', '1')
    api.document.querySelectorAll = () => []
    const bytes = new Uint8Array(header)
    api.fetch = async (url) =>
      url === api.location.href ? new Response(null, { status: 404 }) : new Response(bytes)
    await api.downloadMedia(media)
    assert.equal(messages.length, 1)
    assert.equal(messages[0].url, photo + 'direct')
    assert.equal(messages[0].index, 1)
    assert.equal(await api.tikType(messages[0].blob), type)
    assert.deepEqual(new Uint8Array(await messages[0].blob.arrayBuffer()), bytes)
  })
}

const stale = { id, video: { playAddr: clip + 'old' } }
const metadata = (item) => new Response(JSON.stringify({ ItemModule: { [item.id]: item } }))

test('TikTok: refresh only after all variants fail and keep the original post across navigation', async () => {
  const { media, messages } = post(stale, clip + 'player')
  const path = api.location.href
  const calls = []
  api.fetch = async (url, options) => {
    calls.push([url, options])
    api.location = new URL('https://www.tiktok.com/@b/video/7777777777777777777')
    media.currentSrc = clip + 'other'
    if (url === path)
      return metadata({ id, video: { playAddr: { urlList: [clip + 'old', clip + 'fresh'] } } })
    if (url === clip + 'fresh') return new Response('0000ftypisom')
    return new Response(null, { status: 410 })
  }
  await api.downloadMedia(media)
  assert.deepEqual(
    calls.map(([url]) => url),
    [clip + 'old', clip + 'player', path, clip + 'fresh'],
  )
  const options = calls[2][1]
  assert.equal(options.cache, 'no-store')
  assert.equal(options.credentials, 'same-origin')
  assert.equal(options.redirect, 'error')
  assert.ok(options.signal instanceof AbortSignal)
  assert.deepEqual(
    messages.map((m) => [m.code, m.index, m.url]),
    [[id, 0, clip + 'fresh']],
  )
})

test('TikTok: refresh a signed photo URL on the originally clicked slide even after swiping', async () => {
  const { media, messages } = post(gallery, photo + '2', '1')
  const calls = []
  api.fetch = async (url) => {
    calls.push(url)
    media.currentSrc = photo + '1'
    media.closest = () => ({ dataset: { swiperSlideIndex: '0' } })
    if (url === api.location.href)
      return metadata({
        id,
        imagePost: { images: [{ imageURL: photo + '1' }, { imageURL: photo + 'renewed' }] },
      })
    if (url === photo + '2') throw new Error('Timeout')
    return new Response('RIFFabcdWEBP')
  }
  await api.downloadMedia(media)
  assert.deepEqual(calls, [photo + '2', api.location.href, photo + 'renewed'])
  assert.deepEqual(
    messages.map((m) => [m.index, m.url]),
    [[1, photo + 'renewed']],
  )
})

for (const [reason, fresh] of [
  ['moved', { id, imagePost: { images: [...gallery.imagePost.images].reverse() } }],
  [
    'replaced',
    {
      id,
      imagePost: {
        images: [gallery.imagePost.images[0], { imageURL: 'https://p16.tiktokcdn.com/other.jpeg' }],
      },
    },
  ],
  ['missing', { id, imagePost: { images: gallery.imagePost.images.slice(0, 1) } }],
  [
    'duplicated neighbor',
    { id, imagePost: { images: Array(2).fill(gallery.imagePost.images[0]) } },
  ],
  ['video instead of a photo', video],
]) {
  test(`TikTok: refuse a ${reason} slide on refresh`, async () => {
    const { media, messages } = post(gallery, photo + '2', '1')
    const calls = []
    api.fetch = async (url) => {
      calls.push(url)
      if (url === api.location.href) return metadata(fresh)
      return url === photo + '2'
        ? new Response(null, { status: 403 })
        : new Response('RIFFabcdWEBP')
    }
    await assert.rejects(api.downloadMedia(media), { code: 'E02' })
    assert.deepEqual(calls, [photo + '2', api.location.href])
    assert.deepEqual(messages, [])
  })
}

for (const [status, code] of [
  [401, 'E04'],
  [403, 'E04'],
  [404, 'E03'],
  [410, 'E03'],
  [500, 'E01'],
]) {
  test(`TikTok: preserve the ${status} diagnosis when a refresh returns the same URL`, async () => {
    const { media, messages } = post(stale, clip + 'old')
    const calls = []
    api.fetch = async (url) => {
      calls.push(url)
      if (url === api.location.href) return metadata(stale)
      return new Response(null, { status })
    }
    await assert.rejects(api.downloadMedia(media), { code, message: 'No playable TikTok media' })
    assert.deepEqual(calls, [clip + 'old', api.location.href])
    assert.deepEqual(messages, [])
  })
}

test('TikTok: a failed refresh does not erase the stale media diagnosis', async () => {
  const { media, messages } = post(stale, clip + 'old')
  const calls = []
  api.fetch = async (url) => {
    calls.push(url)
    if (url === api.location.href) throw new TypeError('Offline')
    return new Response(null, { status: 410 })
  }
  await assert.rejects(api.downloadMedia(media), { code: 'E03' })
  assert.deepEqual(calls, [clip + 'old', api.location.href])
  assert.deepEqual(messages, [])
})

test('TikTok: never use another ID from the refreshed document', async () => {
  const { media, messages } = post(stale, clip + 'old')
  const calls = []
  api.fetch = async (url) => {
    calls.push(url)
    return url === api.location.href
      ? metadata({ ...video, id: '7777777777777777777' })
      : new Response(null, { status: 403 })
  }
  await assert.rejects(api.downloadMedia(media), { code: 'E04' })
  assert.deepEqual(calls, [clip + 'old', api.location.href])
  assert.deepEqual(messages, [])
})

test('TikTok: never repeat a metadata lookup for a post without embedded metadata', async () => {
  const { media, messages } = post({}, 'blob:player')
  const calls = []
  api.fetch = async (url) => {
    calls.push(url)
    return url === api.location.href ? metadata(stale) : new Response(null, { status: 404 })
  }
  await assert.rejects(api.downloadMedia(media), { code: 'E03' })
  assert.deepEqual(calls, [api.location.href, clip + 'old'])
  assert.deepEqual(messages, [])
})

test('TikTok: never refresh an ambiguous selection or a rejected handoff', async () => {
  const { media } = post(gallery, photo + '2', '0')
  const calls = []
  api.fetch = async (url) => {
    calls.push(url)
    return new Response('RIFFabcdWEBP')
  }
  await assert.rejects(api.downloadMedia(media), { code: 'E02' })
  assert.deepEqual(calls, [])
  media.currentSrc = photo + '1'
  api.browser.runtime.sendMessage = async () => {
    throw new Error('Cancelled')
  }
  await assert.rejects(api.downloadMedia(media))
  assert.deepEqual(calls, [photo + '1'])
})

test('TikTok: an unanswered download does not try a lower rendition until the user retries', async () => {
  const { media, messages } = post(video, clip + '0')
  const calls = []
  api.fetch = async (url) => {
    calls.push(url)
    if (calls.length === 2) return new Response(null, { status: 403 })
    return new Response('0000ftypisom')
  }
  api.browser.runtime.sendMessage = async (message) => {
    messages.push(message.url)
    return messages.length === 1 ? null : 42
  }
  await assert.rejects(api.downloadMedia(media), /Download unavailable/)
  assert.deepEqual(calls, [clip + '3'])
  await api.downloadMedia(media)
  assert.deepEqual(calls, [clip + '3', clip + '3', clip + '2'])
  assert.deepEqual(messages, [clip + '3', clip + '2'])
})

test('TikTok: no network or download for untrusted player and metadata URLs', async () => {
  const item = { id, video: { playAddr: 'https://v16.tiktokcdn.com.example.org/clip' } }
  const { media, messages } = post(item, 'http://v16.tiktokcdn.com/clip')
  const calls = []
  api.fetch = async (url) => {
    calls.push(url)
    return new Response('0000ftypisom')
  }
  await assert.rejects(api.downloadMedia(media), /No playable TikTok media/)
  assert.deepEqual(calls, [])
  assert.deepEqual(messages, [])
})

test('TikTok: a photo request must not save an MP4 or retry more than 16 variants', async () => {
  const urls = Array.from({ length: 17 }, (_, n) => photo + n)
  const item = {
    id,
    imagePost: {
      images: [{ originalImageURL: { urlList: urls }, displayImage: photo + 'display' }],
    },
  }
  const { media, messages } = post(item, urls[0], '0')
  const calls = []
  api.fetch = async (url) => {
    calls.push(url)
    return new Response('0000ftypmp42')
  }
  await assert.rejects(api.downloadMedia(media), /No playable TikTok media/)
  assert.deepEqual(calls, urls.slice(0, 16))
  assert.deepEqual(messages, [])
})

for (const [description, src, slide] of [
  ['exact URL on a shared path', photo + '2', undefined],
  ['swiper index on a shared path with a new signature', photo + 'renewed', '1'],
  ['swiper index without a visible URL', '', '1'],
]) {
  test(`TikTok: download the second image by ${description}`, async () => {
    const message = await download(gallery, src, slide)
    assert.equal(message.url, photo + '2')
    assert.equal(message.index, 1)
    assert.equal(message.code, id)
  })
}

test('TikTok: never guess the first photo on an ambiguous path', async () => {
  await assert.rejects(download(gallery, photo + 'renewed'), /slide/i)
})

test('TikTok: reject conflicting image and swiper matches', async () => {
  await assert.rejects(download(gallery, photo + '2', '0'), /slide/i)
})

test('TikTok: a caption link cannot replace the current video', async () => {
  const message = await download(video, clip + '0', undefined, [
    { pathname: '/@b/video/7777777777777777777' },
  ])
  assert.equal(message.code, id)
  assert.equal(message.url, clip + '3')
})

test('TikTok: a linked video matching the player takes precedence over a stale permalink', async () => {
  const message = await download(video, clip + 'other', undefined, [
    { pathname: '/@b/video/7777777777777777777' },
  ])
  assert.equal(message.code, '7777777777777777777')
  assert.equal(message.url, clip + 'other')
})

test('TikTok: reject an unresolved conflict between permalink and article', async () => {
  await assert.rejects(
    download(video, 'blob:video', undefined, [{ pathname: '/@b/video/7777777777777777777' }]),
    /ambiguous/i,
  )
})

test('TikTok: use a unique post link in the feed, never the first of two posts', async () => {
  const links = [{ pathname: `/@a/video/${id}` }]
  const message = await download(video, clip + '0', undefined, links, '/foryou')
  assert.equal(message.code, id)
  links.push({ pathname: '/@b/video/7777777777777777777' })
  await assert.rejects(download(video, clip + '0', undefined, links, '/foryou'), /post/i)
})

test('TikTok: reject unrelated, insecure and lookalike addresses', () => {
  for (const address of [
    'https://www.tiktok.com/login',
    'https://p.tiktokcdn.com.evil.org/x',
    'https://v16-webapp.tiktok.com.evil.org/video/',
    'http://v16.tiktokcdn.com/clip.mp4',
    'https://x@v16.tiktokcdn.com/video/',
    'https://x.cdninstagram.com/frame.jpg',
    'blob:local',
  ])
    assert.equal(api.tikCDN(address), false, address)
  for (const address of [clip, photo, 'https://v16-webapp.tiktokcdn-eu.com/a/b/clip'])
    assert.equal(api.tikCDN(address), true)
})
test('TikTok: skip HTML, verify MP4 bytes, preserve real image type', async () => {
  const mp4 = new Blob(['\x00\x00\x00\x18ftypisom'])
  const calls = []
  api.fetch = async (url) => {
    calls.push(url)
    return new Response(url === clip + '2' ? mp4 : '<html>login</html>')
  }
  const result = await api.tikFile([clip + '3', clip + '2'], 'video')
  assert.equal(result.url, clip + '2')
  assert.equal(calls.length, 2)
  assert.equal(await api.tikType(new Blob(['RIFFabcdWEBP'])), 'webp')
  await assert.rejects(api.tikFile([clip + '3'], 'video'))
})
