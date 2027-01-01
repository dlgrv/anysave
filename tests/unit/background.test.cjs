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

function background(muxTracks, fetch = async (url) => new Response(url)) {
  let listener
  const ctx = vm.createContext({
    URL,
    Blob,
    AbortSignal,
    AbortController,
    muxTracks,
    fetch,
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

const xPhoto = {
  url: 'https://pbs.twimg.com/media/Foo_123?format=png&name=orig',
  code: '1234567890123456789',
  index: 1,
}
const send = background()
for (const { matches, js, world } of manifest.content_scripts) {
  if (world === 'MAIN') continue
  const site = ['Instagram', 'Threads', 'TikTok', 'Pinterest', 'X'].find((name) => {
    const slug = name.toLowerCase()
    return js.includes(`sites/${slug}/${slug}.js`)
  })
  for (const match of matches) {
    test(`Background: route ${match} to ${site}`, async () => {
      const pinterest = site === 'Pinterest'
      const url = match.replace('*', pinterest ? 'pin/987654321012345678/' : 'post')
      const tiktok = site === 'TikTok'
      const pin = {
        url: 'https://i.pinimg.com/originals/photo.jpg',
        code: '987654321012345678',
        index: 0,
      }
      const message = { TikTok: clip, Pinterest: pin, X: xPhoto }[site] ?? photo
      const result = await send(message, { ...sender, url })
      assert.equal(result.incognito, false)
      if (site === 'X') {
        assert.equal(result.filename, 'X-1234567890123456789-2.png')
        assert.equal(result.url, xPhoto.url)
      } else if (tiktok) {
        assert.equal(result.filename, 'TikTok-6718335390845095173-2.mp4')
        assert.equal(await result.blob.text(), await clip.blob.text())
      } else if (pinterest) {
        assert.equal(result.filename, 'Pinterest-987654321012345678.jpg')
        assert.equal(result.url, pin.url)
      } else {
        assert.equal(result.filename, `${site}-abc.jpg`)
        assert.equal(result.url, photo.url)
      }
    })
  }
}

test('Background: accept only post images and direct MP4s from X media hosts', async () => {
  const source = { ...sender, url: 'https://x.com/home' }
  const url = 'https://video.twimg.com/ext_tw_video/123/pu/vid/960x540/a.mp4?tag=2'
  const saved = await send({ ...xPhoto, url }, source)
  assert.equal(saved.filename, 'X-1234567890123456789-2.mp4')
  assert.equal(saved.url, url)
  for (const fields of [
    { url: 'https://pbs.twimg.com/profile_images/abc/avatar.jpg' },
    { url: 'https://pbs.twimg.com/media/a?format=html' },
    { url: 'https://pbs.twimg.com.example.org/media/a.jpg' },
    { url: 'https://user@pbs.twimg.com/media/a.jpg' },
    { url: 'http://video.twimg.com/tweet_video/a.mp4' },
    { url: 'https://video.twimg.com:8080/tweet_video/a.mp4' },
    { url: 'https://video.twimg.com/ext_tw_video/123/pl/a.m3u8' },
    { url: 'https://video.twimg.com/profile_video/a.mp4' },
    { url: photo.url },
    { code: 'name' },
    { index: 4 },
    { audio: url },
    { fallback: url },
    { blob: clip.blob },
  ])
    await assert.rejects(send({ ...xPhoto, ...fields }, source), /Invalid X media/)
  await assert.rejects(send(xPhoto, sender), /Invalid media/)
  await assert.rejects(
    send(xPhoto, { ...sender, url: 'https://x.com.example.org' }),
    /Invalid origin/,
  )
})

test('Background: download a direct Pinterest MP4 without invoking the track merger', async () => {
  const url = 'https://v1.pinimg.com/videos/mc/720p/pin.mp4'
  const code = '987654321012345678'
  const result = await send(
    { url, code, index: 0 },
    { ...sender, url: `https://www.pinterest.com/pin/my-pin--${code}/` },
  )
  assert.equal(result.url, url)
  assert.equal(result.filename, 'Pinterest-987654321012345678.mp4')
})

test('Background: keep Pinterest download URLs inside the matching pin and CDN', async () => {
  const code = '987654321012345678'
  const source = { ...sender, url: `https://www.pinterest.com/pin/${code}/` }
  const url = 'https://i.pinimg.com/originals/photo.jpg'
  const pin = { url, code, index: 0 }
  for (const fields of [
    { url: 'https://i.pinimg.com.example.org/photo.jpg' },
    { url: 'https://foo@i.pinimg.com/photo.jpg' },
    { url: 'https://i.pinimg.com:8080/photo.jpg' },
    { url: 'https://i.pinimg.com/photo.mp4' },
    { url: 'https://v1.pinimg.com/photo.jpg' },
    { url: 'https://s.fbcdn.net/photo.jpg' },
    { url: 'https://v1.pinimg.com/playlist.m3u8' },
    { code: '987654321012345679' },
    { index: 1 },
    { audio: 'https://v1.pinimg.com/clip.mp4' },
  ])
    await assert.rejects(send({ ...pin, ...fields }, source), /Invalid Pinterest media/)
  await assert.rejects(
    send(pin, { ...source, url: 'https://www.pinterest.com/' }),
    /Invalid Pinterest media/,
  )
  await assert.rejects(send(pin, sender), /Invalid media/)
})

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

for (const fallback of [undefined, tracks.fallback]) {
  const outcome = fallback ? 'saving the fallback' : 'reporting E04'
  test(`Background: abort streaming video on audio 403 before ${outcome}`, async () => {
    let video
    let aborted = false
    const download = background(undefined, async (url, { signal }) => {
      if (url === tracks.audio) return new Response(null, { status: 403 })
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array([1]))
          signal.addEventListener('abort', () => {
            aborted = true
            controller.error(signal.reason)
          })
        },
      })
      video = new Response(stream)
      return video
    })
    const result = await download({ ...tracks, fallback }, sender)
    if (fallback) assert.equal(result.url, fallback)
    else assert.equal(result.error, 'E04')
    assert.equal(video.bodyUsed, true)
    assert.equal(aborted, true, 'video still streaming after audio failure')
  })
}

test('Background: only fall back to a trusted MP4 on merge failure', async () => {
  const merge = background(() => {
    throw new Error('Merge failed')
  })
  const result = await merge(tracks, sender)
  assert.equal(result.url, tracks.fallback)
  assert.equal(result.filename, 'Instagram-abc.mp4')
  const failed = await merge({ ...tracks, fallback: photo.url }, sender)
  assert.equal(failed.error, 'E05')
})
