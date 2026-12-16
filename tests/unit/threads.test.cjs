const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ctx = vm.createContext({ URL })
for (const file of ['shared/media.js', 'sites/threads/threads.js']) {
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

test('Threads: download the displayed video when slides share a poster and filename', async () => {
  const sent = []
  ctx.location = new URL('https://www.threads.com/@acct/post/ABC-1')
  ctx.document = { querySelectorAll: () => [{ textContent: JSON.stringify(clips) }] }
  ctx.browser = { runtime: { sendMessage: (message) => sent.push({ ...message }) } }
  await ctx.downloadMedia({
    tagName: 'VIDEO',
    currentSrc: cdn + 'clip.mp4?second',
    poster: cdn + 'poster.jpg?small',
    closest: (selector) => (selector === 'a[href]' ? ctx.location : null),
    getBoundingClientRect: () => ({ width: 360, height: 640 }),
    videoWidth: 720,
    videoHeight: 1280,
  })
  assert.deepEqual(sent, [{ url: cdn + 'clip.mp4?second', code: 'ABC-1', index: 1 }])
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
