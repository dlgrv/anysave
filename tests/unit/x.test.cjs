const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const manifest = require('../../extension/manifest.json')

const code = '1234567890123456789'
const photo = 'https://pbs.twimg.com/media/abc_123?format=jpg&name=small'
const poster = 'https://pbs.twimg.com/ext_tw_video_thumb/123/pu/img/a?format=jpg&name=small'
const video = 'https://video.twimg.com/ext_tw_video/123/pu/vid/1280x720/movie.mp4?tag=12'
const link = `https://x.com/user/status/${code}`

function adapter() {
  const ctx = vm.createContext({ URL })
  const scripts = manifest.content_scripts.find(
    (entry) => entry.matches.includes('https://x.com/*') && entry.world !== 'MAIN',
  )
  assert.ok(scripts, 'No X adapter')
  assert.ok(scripts.matches.includes('https://twitter.com/*'))
  for (const file of scripts.js) {
    if (file === 'ui/overlay.js') break
    vm.runInContext(fs.readFileSync(require.resolve(`../../extension/${file}`), 'utf8'), ctx)
  }
  return ctx
}

test('X: use the photo number in the media link, not the open post', () => {
  const { xTarget } = adapter()
  for (const [url, index] of [
    [`${link}/photo/3?s=20`, 2],
    [`https://twitter.com/i/web/status/${code}/photo/1`, 0],
    [`https://www.x.com/i/status/${code}/photo/2`, 1],
  ]) {
    assert.deepEqual({ ...xTarget(url, 'photo') }, { code, index })
  }
  for (const url of [
    link,
    `${link}/photo/0`,
    `${link}/photo/5`,
    `${link}/video/1`,
    `https://x.com.evil.org/user/status/${code}/photo/1`,
    `${link}/photo/1/extra`,
  ])
    assert.equal(xTarget(url, 'photo'), null)
})

test('X: identify an unlinked video by its article only when the post is unambiguous', () => {
  const { xLink } = adapter()
  const links = [{ href: link }, { href: `${link}?s=20` }]
  const article = {
    querySelector: () => null,
    querySelectorAll: (selector) => (selector.startsWith('a[') ? links : [media]),
  }
  const media = {
    tagName: 'VIDEO',
    closest: (selector) => (selector === 'article' ? article : null),
  }
  assert.deepEqual({ ...xLink(media, article) }, { code, index: 0 })
  links.push({ href: 'https://x.com/other/status/456' })
  assert.equal(xLink(media, article), null)
})

test('X: stale player metadata cannot replace the selected post', async () => {
  const ctx = adapter()
  const media = { tagName: 'VIDEO', poster }
  ctx.frameFor = () => ({})
  ctx.xLink = () => ({ code, index: 0 })
  ctx.xMetadata = () => ({
    permalink: 'https://x.com/other/status/456/video/2',
    progressiveSrc: video,
  })
  const requests = []
  ctx.requestDownload = (request) => requests.push(request)
  await assert.rejects(ctx.downloadMedia(media), { code: 'E02' })
  assert.deepEqual(requests, [])
})

test('X: request original photo size without changing assets or saving a video cover', () => {
  const { xPhoto } = adapter()
  assert.equal(xPhoto(photo), 'https://pbs.twimg.com/media/abc_123?format=jpg&name=orig')
  assert.equal(
    xPhoto('https://pbs.twimg.com/media/a.png:large'),
    'https://pbs.twimg.com/media/a?format=png&name=orig',
  )
  const webp = photo.replace('jpg', 'webp')
  assert.equal(
    xPhoto(webp, 'https://pbs.twimg.com/media/abc_123.png'),
    'https://pbs.twimg.com/media/abc_123?format=png&name=orig',
  )
  assert.equal(xPhoto(webp, 'https://pbs.twimg.com/media/other.png'), webp)
  assert.equal(xPhoto(poster), null)
  assert.equal(xPhoto('https://pbs.twimg.com/profile_images/42/a.jpg'), null)
})

test('X: select a matching progressive video, never HLS or a different player', () => {
  const { xVideo } = adapter()
  const media = { poster, src: 'blob:https://x.com/player' }
  const playlist = video.replace('.mp4', '.m3u8')
  assert.equal(xVideo(media, { progressiveSrc: video }), video)
  assert.equal(xVideo(media, { progressiveSrc: video.replace('/123/', '/456/') }), null)
  assert.equal(xVideo(media, { progressiveSrc: playlist }), null)
  assert.equal(xVideo(media, { progressiveSrc: photo }), null)
  const gif = 'https://video.twimg.com/tweet_video/animated.mp4'
  assert.equal(xVideo({ src: gif }, {}), gif)
  assert.equal(
    xVideo(media, {
      variants: [
        { url: playlist, bitrate: 5000 },
        { url: video.replace('1280x720', '480x270'), bitrate: 300 },
        { url: video, bitrate: 1500 },
      ],
    }),
    video,
  )
})
