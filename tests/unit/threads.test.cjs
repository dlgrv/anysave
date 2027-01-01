const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ctx = vm.createContext({ URL, AbortSignal })
for (const file of ['shared/download.js', 'shared/media.js', 'sites/threads/threads.js']) {
  const path = require.resolve(`../../extension/${file}`)
  vm.runInContext(fs.readFileSync(path, 'utf8'), ctx)
}
const cdn = 'https://scontent.cdninstagram.com/photos/'
const photo = (name) => ({
  media_type: 1,
  image_versions2: {
    candidates: [
      { url: cdn + name + '.jpg?small', width: 320, height: 400 },
      { url: cdn + name + '.jpg?full', width: 1080, height: 1350 },
    ],
  },
})
const video = {
  ...photo('poster'),
  media_type: 2,
  video_versions: [
    { url: cdn + 'small.mp4', width: 360, height: 640 },
    { url: cdn + 'large.mp4', width: 720, height: 1280 },
  ],
}
const carousel = {
  code: 'ABC-1',
  media_type: 8,
  carousel_media: [photo('one'), photo('two'), video],
}

test('Threads: canonicalize media links, reject unrelated routes', () => {
  assert.equal(ctx.threadPath('/@acct.name/post/ABC-1/media/'), '/@acct.name/post/ABC-1')
  assert.equal(ctx.threadPath('/@acct.name/post/ABC-1'), '/@acct.name/post/ABC-1')
  assert.equal(ctx.threadPath('/@acct.name/'), null)
  assert.equal(ctx.threadPath('/@acct.name/post/ABC-1/other'), null)
})
test('Threads: rank only the clicked carousel photo despite a changed signature', () => {
  const match = ctx.threadMatch([carousel], [cdn + 'two.jpg?signature'])
  assert.equal(match.index, 1)
  assert.equal(ctx.resolveMedia(match.items, 'auto').url, cdn + 'two.jpg?full')
})
test('Threads: video cover identifies the playable slide, never a still', () => {
  const match = ctx.threadMatch([carousel], [cdn + 'poster.jpg'])
  assert.equal(match.index, 2)
  assert.equal(ctx.resolveMedia(match.items, 'auto').url, cdn + 'large.mp4')
  assert.equal(ctx.threadMatch([carousel], ['blob:local', cdn + 'small.mp4']).index, 2)
})
const clips = {
  ...carousel,
  carousel_media: ['first', 'second'].map((id) => ({
    ...video,
    video_versions: [{ url: `${cdn}clip.mp4?${id}`, width: 720, height: 1280 }],
  })),
}

function post(records, currentSrc, tagName = 'IMG') {
  const sent = []
  const requests = []
  ctx.location = new URL('https://www.threads.com/@acct/post/ABC-1')
  ctx.document = { querySelectorAll: () => [{ textContent: JSON.stringify(records) }] }
  ctx.browser = { runtime: { sendMessage: (message) => sent.push({ ...message }) } }
  ctx.fetch = async (url, options) => {
    requests.push([url, options.credentials, options.redirect])
    return new Response(null, { status: 403 })
  }
  const media = {
    tagName,
    currentSrc,
    closest: (selector) => (selector === 'a[href]' ? ctx.location : null),
    getBoundingClientRect: () => ({ width: 360, height: 640 }),
    naturalWidth: 320,
    naturalHeight: 400,
    videoWidth: 720,
    videoHeight: 1280,
  }
  return { media, sent, requests }
}

test('Threads: download the displayed video when slides share a poster and filename', async () => {
  const { media, sent } = post(clips, cdn + 'clip.mp4?second', 'VIDEO')
  media.poster = cdn + 'poster.jpg?small'
  await ctx.downloadMedia(media)
  assert.deepEqual(sent, [{ url: cdn + 'clip.mp4?second', code: 'ABC-1', index: 1 }])
})

test('Threads: a .net media dialog resolves all slides without fetching another post', async () => {
  const { media, sent, requests } = post(carousel, '')
  ctx.location = new URL('https://threads.net/@acct/post/ABC-1/media/')
  media.closest = (selector) => (selector === '[role="dialog"]' ? {} : null)
  for (const asset of ['one', 'two', 'poster']) {
    media.currentSrc = cdn + asset + '.jpg?small'
    await ctx.downloadMedia(media)
  }
  assert.deepEqual(sent, [
    { url: cdn + 'one.jpg?full', code: 'ABC-1', index: 0 },
    { url: cdn + 'two.jpg?full', code: 'ABC-1', index: 1 },
    { url: cdn + 'large.mp4', code: 'ABC-1', index: 2 },
  ])
  assert.deepEqual(requests, [])
})

test('Threads: fetch the nearest reply rather than a stale post or an external preview', async () => {
  const { media, sent, requests } = post(carousel, 'blob:reply', 'VIDEO')
  media.closest = () => null
  media.parentElement = {
    getBoundingClientRect: () => ({ width: 800, height: 640 }),
    querySelectorAll: () => [
      new URL('https://threads.com.example.org/@ad/post/advert'),
      new URL('https://threads.net/@acct/post/ABC-1/media'),
      new URL('https://threads.net/@reply/post/DEF'),
    ],
  }
  ctx.fetch = async (url, options) => {
    requests.push([url, options.credentials, options.redirect])
    return new Response(JSON.stringify({ code: 'DEF', ...video }))
  }
  ctx.DOMParser = class {
    parseFromString(textContent) {
      return { querySelectorAll: () => [{ textContent }] }
    }
  }
  await ctx.downloadMedia(media)
  assert.deepEqual(requests, [['https://www.threads.com/@reply/post/DEF', 'same-origin', 'error']])
  assert.deepEqual(sent, [{ url: cdn + 'large.mp4', code: 'DEF', index: 0 }])
})

for (const [tag, asset] of [
  ['IMG', 'actual.jpg'],
  ['VIDEO', 'actual.mp4'],
]) {
  test(`Threads: use a displayed ${tag} when metadata is unavailable`, async () => {
    const { media, sent, requests } = post([], cdn + asset, tag)
    media.closest = (selector) =>
      selector === 'picture' ? {} : selector === 'a[href]' ? ctx.location : null
    await ctx.downloadMedia(media)
    assert.deepEqual(sent, [{ url: cdn + asset, code: 'ABC-1', index: 0 }])
    assert.equal(requests.length, 1)
  })
}

test('Threads: never download ambiguous slides, bare previews or unresolved blobs', async () => {
  for (const [records, src, tag, reason] of [
    [clips, cdn + 'clip.mp4?renewed', 'VIDEO', /Unknown Threads slide/],
    [[], cdn + 'preview.jpg', 'IMG', /Unknown Threads slide/],
    [[], 'blob:missing', 'VIDEO', /No matching Threads media/],
  ]) {
    const { media, sent } = post(records, src, tag)
    await assert.rejects(ctx.downloadMedia(media), reason)
    assert.deepEqual(sent, [])
  }
})

test('Threads: a network error keeps a matching poster but cannot resolve a bare blob', async () => {
  const { media, sent } = post(carousel, 'blob:player', 'VIDEO')
  const link = ctx.location
  ctx.location = new URL('https://www.threads.com/')
  media.closest = (selector) => (selector === 'a[href]' ? link : null)
  const calls = []
  ctx.fetch = async (url) => {
    calls.push(url)
    throw new Error('Request timed out')
  }
  await assert.rejects(ctx.downloadMedia(media), /Request timed out/)
  assert.deepEqual(sent, [])
  media.poster = cdn + 'poster.jpg?small'
  await ctx.downloadMedia(media)
  assert.deepEqual(calls, [link.href, link.href])
  assert.deepEqual(sent, [{ url: cdn + 'large.mp4', code: 'ABC-1', index: 2 }])
})

test('Threads: after a rejected download, retry resolves the newly selected slide', async () => {
  const { media, sent } = post(carousel, cdn + 'one.jpg?small')
  ctx.browser.runtime.sendMessage = async (message) => {
    sent.push({ ...message })
    if (sent.length === 1) throw new Error('Download cancelled')
    return 42
  }
  await assert.rejects(ctx.downloadMedia(media), /Download cancelled/)
  assert.deepEqual(sent, [{ url: cdn + 'one.jpg?full', code: 'ABC-1', index: 0 }])
  media.currentSrc = cdn + 'two.jpg?small'
  await ctx.downloadMedia(media)
  assert.equal(sent.length, 2)
  assert.deepEqual(sent[1], { url: cdn + 'two.jpg?full', code: 'ABC-1', index: 1 })
})

test('Threads: a partial feed carousel cannot replace the selected photo with another slide', async () => {
  const partial = { ...carousel, carousel_media: [photo('one'), video] }
  const { media, sent, requests } = post(partial, cdn + 'two.jpg?small')
  const link = ctx.location
  ctx.location = new URL('https://www.threads.com/')
  media.closest = (selector) => (selector === 'a[href]' ? link : null)
  ctx.fetch = async (url, options) => {
    requests.push([url, options.cache])
    return new Response(JSON.stringify(carousel))
  }
  ctx.DOMParser = class {
    parseFromString(textContent) {
      return { querySelectorAll: () => [{ textContent }] }
    }
  }
  await ctx.downloadMedia(media)
  assert.deepEqual(requests, [[link.href, 'no-store']])
  assert.deepEqual(sent, [{ url: cdn + 'two.jpg?full', code: 'ABC-1', index: 1 }])
})

test('Threads: refresh a stale photo without downloading the adjacent media or old thumbnail', async () => {
  const old = photo('two')
  old.image_versions2.candidates[1].url = cdn + 'two.jpg?oe=60000000'
  const { media, sent } = post(
    { ...carousel, carousel_media: [photo('one'), old, video] },
    cdn + 'two.jpg?small',
  )
  const requests = []
  ctx.fetch = async (url, opts) => {
    requests.push([url, opts.cache])
    return new Response(JSON.stringify(carousel))
  }
  ctx.DOMParser = class {
    parseFromString(textContent) {
      return { querySelectorAll: () => [{ textContent }] }
    }
  }
  await ctx.downloadMedia(media)
  assert.deepEqual(requests, [[ctx.location.href, 'no-store']])
  assert.deepEqual(sent, [{ url: cdn + 'two.jpg?full', code: 'ABC-1', index: 1 }])
})

test('Threads: reject an external preview before fetching or downloading', async () => {
  const { media, sent, requests } = post(carousel, cdn + 'one.jpg?small')
  media.closest = () => new URL('https://example.org/@acct/post/ABC-1')
  await assert.rejects(ctx.downloadMedia(media), /Missing Threads post/)
  assert.deepEqual(requests, [])
  assert.deepEqual(sent, [])
})
test('Threads: reject shared covers and ambiguous refreshed URLs', () => {
  assert.equal(ctx.threadMatch([clips], ['blob:local', cdn + 'poster.jpg?small']), null)
  assert.equal(ctx.threadMatch([clips], [cdn + 'clip.mp4?refreshed']), null)
})
test('Threads: a refreshed video URL takes precedence over a shared cover', () => {
  const album = { ...clips, carousel_media: [clips.carousel_media[0], video] }
  const match = ctx.threadMatch([album], [cdn + 'small.mp4?refreshed', cdn + 'poster.jpg?small'])
  assert.equal(match.index, 1)
})
test('Threads: no guessing for missing or unrelated carousel assets', () => {
  assert.equal(ctx.threadMatch([carousel], ['blob:local']), null)
  assert.equal(ctx.threadMatch([carousel], ['https://example.org/two.jpg']), null)
  assert.equal(ctx.threadMatch([carousel], [cdn + 'reply.jpg']), null)
})
test('Threads: isolate reply records, ignore broken scripts and earlier posts', () => {
  const doc = {
    querySelectorAll: () => [
      { textContent: '{reply' },
      { textContent: JSON.stringify([carousel, { post: { code: 'reply', ...video } }]) },
    ],
  }
  const records = ctx.threadRecords(doc, 'reply')
  assert.equal(records.length, 1)
  assert.equal(
    ctx.resolveMedia(ctx.threadMatch(records, ['blob:local']).items, 'video').url,
    cdn + 'large.mp4',
  )
})
