const { test } = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')
const api = { URL }
vm.runInNewContext(fs.readFileSync(require.resolve('../../extension/shared/media.js'), 'utf8'), api)

function lookup(data, code, index, kind) {
  return api.resolveMedia(api.matchingItems(data, code, index), kind)?.url ?? null
}

const photo = 'https://scontent.cdninstagram.com/frame.jpg?token=abc'
const movie = 'https://video.xx.fbcdn.net/clip.mp4?x=1&y=2'
const post = {
  code: 'A_B',
  carousel_media: [
    {
      media_type: 1,
      image_versions2: {
        candidates: [
          { width: 640, url: photo + '1' },
          { width: 1080, url: photo },
        ],
      },
    },
    { media_type: 2, video_versions: [{ url: movie }], display_url: photo },
  ],
}
const data = { payload: [{ code: 'other', video_url: movie + '3' }, post] }

test('Meta: only a valid expired signed URL is skipped, never send it to dimension probes', async () => {
  const old = movie + '&oe=6000FFFF'
  for (const url of [movie, movie + '&oe=FFFFFFFF', movie + '&oe=invalid', movie + '&oe=0123']) {
    const chosen = await api.bestAvailable(
      [
        {
          video_versions: [
            { url: old, width: 1080 },
            { url, width: 480 },
          ],
        },
      ],
      'video',
      async () => assert.fail('unexpected probe'),
    )
    assert.equal(chosen.url, url)
  }
})

test('Meta: expired 1080p DASH video falls back to 720p without a progressive file', async (t) => {
  const audio = 'https://video.xx.fbcdn.net/audio.mp4'
  const old = { url: movie + '&oe=6000FFFF', width: 1920, height: 1080, audio }
  const lower = { url: movie, width: 1280, height: 720, audio }
  t.mock.method(api, 'dashTracks', () => [old, lower])
  const items = [{ video_dash_manifest: '<MPD/>' }]
  const chosen = await api.bestAvailable(items, 'video')
  assert.equal(chosen.url, movie)
  assert.equal(chosen.audio, audio)
  lower.url += '&oe=6000FFFE'
  await assert.rejects(api.bestAvailable(items, 'video'), { code: 'E03' })
})

test('Meta: DASH pairs video with the best unexpired audio rendition', async () => {
  const audio = 'https://video.xx.fbcdn.net/audio.mp4'
  const tracks = [
    { url: movie, mimeType: 'video/mp4', width: 1920, height: 1080, bandwidth: 2500000 },
    { url: `${audio}?low&oe=FFFFFFFF`, mimeType: 'audio/mp4', bandwidth: 64000 },
    { url: `${audio}?high&oe=6000FFFF`, mimeType: 'audio/mp4', bandwidth: 192000 },
    { url: `${audio}?mid&oe=FFFFFFFF`, mimeType: 'audio/mp4', bandwidth: 128000 },
  ]
  const ctx = {
    URL,
    DOMParser: class {
      parseFromString() {
        const reps = tracks.map((track) => ({
          getAttribute: (name) => track[name]?.toString() ?? null,
          parentElement: { getAttribute: () => null },
          querySelector: (selector) => selector === 'BaseURL' && { textContent: track.url },
        }))
        return {
          querySelector: () => null,
          querySelectorAll: (selector) => (selector === 'Representation' ? reps : []),
        }
      }
    },
  }
  vm.runInNewContext(
    fs.readFileSync(require.resolve('../../extension/shared/media.js'), 'utf8'),
    ctx,
  )
  const items = [{ video_dash_manifest: '<MPD/>' }]
  const chosen = await ctx.bestAvailable(items, 'video')
  assert.equal(chosen.url, movie)
  assert.equal(chosen.audio, tracks[3].url)
  for (const track of tracks) track.url = track.url.replace('FFFFFFFF', '6000FFFF')
  await assert.rejects(ctx.bestAvailable(items, 'video'), { code: 'E03' })
})

test('compares every matching record instead of accepting an early preview', () => {
  const preview = {
    code: 'A_B',
    image_versions2: { candidates: [{ width: 480, url: photo + '2' }] },
  }
  assert.equal(lookup([preview, data], 'A_B', 0, 'photo'), photo)
})
test('compares uncropped versions by area and bitrate, not just width', () => {
  const candidates = [
    { width: 1200, height: 800, url: photo + '1' },
    { width: 1080, height: 1440, url: photo },
  ]
  assert.equal(lookup({ code: 'A', image_versions2: { candidates } }, 'A', 0, 'photo'), photo)
  const video_versions = [
    { width: 1080, height: 1920, bitrate: 800000, url: movie + '2' },
    { width: 1080, height: 1920, bitrate: 2500000, url: movie },
  ]
  assert.equal(lookup({ code: 'A', video_versions }, 'A', 0, 'video'), movie)
})
test('recognizes unscaled Instagram photos even without dimensions', () => {
  const candidates = [
    { url: photo + '&stp=dst-jpg_e35_p720x720_tt6' },
    { url: photo + '&stp=c0.175.1079.1079a_dst-jpg_e35_s1079x1079_tt6' },
    { url: photo + '&stp=dst-jpg_e35_tt6' },
  ]
  assert.equal(
    lookup(
      { code: 'A', original_width: 1079, original_height: 1429, image_versions2: { candidates } },
      'A',
      0,
      'photo',
    ),
    photo + '&stp=dst-jpg_e35_tt6',
  )
})
test('prefers HD profile image over thumbnail and supports legacy video resources', () => {
  assert.equal(
    lookup(
      {
        code: 'A',
        profile_pic_url: photo + '1',
        hd_profile_pic_url_info: { url: photo, width: 1080 },
      },
      'A',
      0,
      'photo',
    ),
    photo,
  )
  assert.equal(
    lookup({ code: 'A', video_resources: [{ src: movie, config_width: 1080 }] }, 'A', 0, 'video'),
    movie,
  )
})
test('video metadata overrides earlier grid posters', () => {
  assert.equal(
    lookup(
      [
        { code: 'A', display_url: photo },
        { code: 'A', video_url: movie },
      ],
      'A',
      0,
      'auto',
    ),
    movie,
  )
})

test('rank responsive images with compact separators and preserve commas in URLs', async () => {
  const large = 'https://scontent.cdninstagram.com/large.jpg?size=1080,1440'
  for (const separator of [',', ', ', ',\n']) {
    const item = api.displayedItem({
      currentSrc: photo,
      naturalWidth: 320,
      naturalHeight: 480,
      srcset: `${photo} 320w${separator}${large} 1080w`,
    })
    const choice = await api.bestAvailable([item], 'photo', async (url) =>
      url === large ? [1080, 1440] : [320, 480],
    )
    assert.equal(choice.url, large)
  }
})

test('measures unique unlabelled candidates before ranking', async () => {
  const calls = []
  const posts = [{ video_versions: [{ url: movie + '1' }, { url: movie }, { url: movie + '1' }] }]
  const selected = await api.bestAvailable(posts, 'video', async (url) => {
    calls.push(url)
    return url === movie ? [1920, 1080] : [640, 360]
  })
  assert.equal(selected.url, movie)
  assert.equal(calls.length, 2)
  const avatar = await api.bestAvailable(
    [{ profile_pic_url_hd: photo, profile_pic_url: photo + '&stp=dst-jpg_s150x150_tt6' }],
    'photo',
    async () => [640, 640],
  )
  assert.equal(avatar.url, photo)
})
test('selects the largest photo on the requested slide', () => {
  assert.equal(lookup(data, 'A_B', 0, 'photo'), photo)
})
test('resolves a blob-backed video by matching post and slide, not the first video', () => {
  assert.equal(lookup(data, 'A_B', 1, 'video'), movie)
})
test('does not use a poster when the video is absent', () => {
  assert.equal(lookup({ code: 'X', media_type: 2, display_url: photo }, 'X', 0, 'auto'), null)
  assert.equal(lookup(data, 'A_B', 0, 'video'), null)
  assert.equal(lookup(data, 'A_B', 11, 'photo'), null)
})
test('continues through a wrapper sharing the media code', () => {
  const wrapped = {
    code: 'Z',
    if_not_gated_logged_out: { code: 'Z', video_versions: [{ url: movie }] },
  }
  assert.equal(lookup(wrapped, 'Z', 0, 'video'), movie)
})
test('supports shortcode records with legacy sidecars', () => {
  const x = {
    shortcode: 'C',
    edge_sidecar_to_children: { edges: [{ node: { video_url: movie } }] },
  }
  assert.equal(lookup(x, 'C', 0, 'auto'), movie)
})
test('recognizes post paths without treating profile tabs as posts', () => {
  assert.equal(api.permalink?.('/alex/reel/A_B-12/'), 'A_B-12')
  assert.equal(api.permalink('/p/Hello/'), 'Hello')
  assert.equal(api.permalink('/reels/abc/'), 'abc')
  assert.equal(api.permalink('/alex/reels/'), null)
})
test('permits only HTTPS media files on known CDNs', () => {
  for (const value of [
    'https://evilcdninstagram.com/a.jpg',
    'https://s.cdninstagram.com.evil.org/a.jpg',
    'http://s.fbcdn.net/a.mp4',
    'blob:fake',
    'https://s.fbcdn.net/a.exe',
    'https://s.fbcdn.net/a.html?x=.jpg',
  ]) {
    assert.equal(api.mediaType?.(value), null)
  }
  assert.equal(api.mediaType(movie), 'mp4')
  assert.equal(api.mediaType(photo), 'jpg')
})
