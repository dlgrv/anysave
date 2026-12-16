const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const api = { URL, Blob, AbortSignal, Response }
for (const file of ['tiktok-media.js', 'tiktok.js']) {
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
async function download(item, currentSrc, slide, links = [], page) {
  const isPhoto = Boolean(item.imagePost)
  const article = { querySelector: () => null, querySelectorAll: () => links }
  const other = { id: '7777777777777777777', video: { playAddr: clip + 'other' } }
  const textContent = JSON.stringify({ ItemModule: { [id]: item, [other.id]: other } })
  api.location = { pathname: page ?? `/@a/${isPhoto ? 'photo' : 'video'}/${id}` }
  api.document = { querySelector: () => article, querySelectorAll: () => [{ textContent }] }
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
  await api.downloadMedia(media)
  assert.equal(messages.length, 1)
  return messages[0]
}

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
