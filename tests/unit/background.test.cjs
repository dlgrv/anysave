const { test } = require('node:test')
const assert = require('node:assert/strict')
const { resolveObjectURL } = require('node:buffer')
const fs = require('node:fs')
const vm = require('node:vm')
const manifest = require('../../extension/manifest.json')

const sender = { id: 'anysave', url: 'https://www.instagram.com/p/abc/' }
const photo = { url: 'https://s.cdninstagram.com/photo.jpg', code: 'abc', index: 0 }
const clip = {
  url: 'https://v16.tiktokcdn.com/clip',
  code: '6718335390845095173',
  index: 1,
  blob: new Blob(['0000ftypisom']),
}
const tracks = {
  ...photo,
  url: 'https://s.fbcdn.net/video.mp4',
  audio: 'https://s.fbcdn.net/audio.mp4',
  fallback: 'https://s.fbcdn.net/direct.mp4',
}

function background(muxTracks) {
  let listener
  const ctx = vm.createContext({
    URL,
    Blob,
    AbortSignal,
    muxTracks,
    fetch: async (url) => new Response(url),
    setTimeout: (callback) => callback(),
    browser: {
      runtime: {
        id: sender.id,
        onMessage: {
          addListener(fn) {
            listener = fn
          },
        },
      },
      downloads: {
        download: (options) => ({ ...options, blob: resolveObjectURL(options.url) }),
      },
    },
  })
  for (const file of manifest.background.scripts) {
    if (file === 'vendor/mux.js') continue
    const path = require.resolve(`../../extension/${file}`)
    vm.runInContext(fs.readFileSync(path, 'utf8'), ctx, { filename: file })
  }
  return listener
}

const send = background()
for (const { matches, js } of manifest.content_scripts) {
  const site = ['Instagram', 'Threads', 'TikTok'].find((name) => {
    const slug = name.toLowerCase()
    return js.includes(`sites/${slug}/${slug}.js`)
  })
  for (const match of matches) {
    test(`Background: route ${match} to ${site}`, async () => {
      const url = match.replace('*', 'post')
      const tiktok = site === 'TikTok'
      const result = await send(tiktok ? clip : photo, { ...sender, url })
      assert.equal(result.incognito, false)
      if (tiktok) {
        assert.equal(result.filename, 'TikTok-6718335390845095173-2.mp4')
        assert.equal(await result.blob.text(), await clip.blob.text())
      } else {
        assert.equal(result.filename, `${site}-abc.jpg`)
        assert.equal(result.url, photo.url)
      }
    })
  }
}

test('Background: preserve private mode and number slides from one on a bare HTTPS origin', async () => {
  const result = await send(
    { ...photo, index: 2 },
    { ...sender, url: 'https://threads.net', tab: { incognito: true } },
  )
  assert.equal(result.filename, 'Threads-abc-3.jpg')
  assert.equal(result.incognito, true)
})

test('Background: keep direct and fallback requests in the source container', async () => {
  const tab = { incognito: false, cookieStoreId: 'firefox-container-2' }
  for (const message of [photo, tracks]) {
    const result = await send({ ...message, cookieStoreId: 'firefox-default' }, { ...sender, tab })
    assert.equal(result.cookieStoreId, tab.cookieStoreId)
    assert.equal(result.url, message.fallback || message.url)
  }
  assert.ok(manifest.permissions.includes('cookies'))
})

test('Background: reject foreign senders and untrusted origins', async () => {
  await assert.rejects(send(photo, { ...sender, id: 'other' }), /Invalid origin/)
  for (const url of [
    undefined,
    'bad url',
    'http://instagram.com/',
    'https://instagram.com:8080/',
    'https://user@instagram.com/',
    'https://instagram.com.example.org/',
    'https://fake.tiktok.com/',
    'https://example.org/',
    'https://constructor/',
  ])
    await assert.rejects(send(photo, { ...sender, url }), /Invalid origin/, url)
})

test('Background: reject unsafe filenames, indices and unrelated media URLs', async () => {
  for (const fields of [
    { code: '../file' },
    { code: 123 },
    { index: -1 },
    { index: 0.5 },
    { url: 'https://example.org/photo.jpg' },
    { url: clip.url },
  ])
    await assert.rejects(send({ ...photo, ...fields }, sender), /Invalid media/)
  await assert.rejects(send({ ...tracks, audio: photo.url }, sender), /Invalid tracks/)
})

test('Background: require TikTok CDN, numeric ID and recognized blob', async () => {
  const source = { ...sender, url: 'https://tiktok.com/' }
  for (const fields of [{ url: photo.url }, { code: 'abc' }, { blob: undefined }])
    await assert.rejects(send({ ...clip, ...fields }, source), /Invalid TikTok media/)
  await assert.rejects(send({ ...clip, blob: new Blob(['html']) }, source), /Unknown file type/)
})

test('Background: save the merged video and audio rather than the fallback', async () => {
  const merge = background((video, audio) => new Blob([video, audio]))
  const result = await merge(tracks, sender)
  assert.equal(result.filename, 'Instagram-abc.mp4')
  assert.equal(await result.blob.text(), tracks.url + tracks.audio)
})

test('Background: only fall back to a trusted MP4 on merge failure', async () => {
  const merge = background(() => {
    throw new Error('Merge failed')
  })
  const result = await merge(tracks, sender)
  assert.equal(result.url, tracks.fallback)
  assert.equal(result.filename, 'Instagram-abc.mp4')
  await assert.rejects(merge({ ...tracks, fallback: photo.url }, sender), /Merge failed/)
})
