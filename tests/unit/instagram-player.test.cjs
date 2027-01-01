const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

const script = fs.readFileSync(require.resolve('../../extension/sites/instagram/player.js'), 'utf8')
const cdn = 'https://s.cdninstagram.com/v/'
const url = cdn + 'story.mp4?sig=abc'
const cover = cdn + 'poster.jpg'
const id = '4054123456789000123'
const adjacent = { pk: '12', video_url: cdn + 'other.mp4' }
class HTMLVideoElement extends EventTarget {}
class HTMLImageElement extends EventTarget {}

function viewer() {
  const location = { pathname: `/stories/test.user/${id}/` }
  let handle
  const document = {
    addEventListener(type, listener) {
      assert.equal(type, 'anysave:ig:read')
      handle = listener
    },
  }
  vm.runInNewContext(script, {
    URL,
    CustomEvent,
    location,
    document,
    HTMLVideoElement,
    HTMLImageElement,
  })
  return (target, pathname = location.pathname) => {
    location.pathname = pathname
    let result
    target.addEventListener(
      'anysave:ig:media',
      (event) => {
        assert.equal(event.target, target)
        assert.equal(typeof event.detail, 'string')
        result = JSON.parse(event.detail)
      },
      { once: true },
    )
    handle({ target })
    return result
  }
}

test('returns only the selected media fields, not user, feed or variant metadata', () => {
  const read = viewer()
  const video = new HTMLVideoElement()
  const media = {
    pk: id,
    id: `POLARIS_${id}_1234`,
    user: { username: 'test.user', full_name: 'private', pk: '1234' },
    caption: 'private',
    video: { src: adjacent.video_url },
    video_versions: [
      { url, width: 720, height: 1280, bitrate: 12, token: 'private' },
      { url: 'https://s.cdninstagram.com.example/story.mp4' },
    ],
    video_resources: [{ src: url, config_width: 720, config_height: 1280, tracking: {} }],
    image_versions2: { candidates: [{ url: cover, height: { private: true } }], extra: {} },
    dash_info: { video_dash_manifest: '<MPD/>', private: true },
    has_audio: false,
  }
  video.parentElement = {
    __reactFiber$fixture: { return: { memoizedProps: { reelItem: { media }, items: [adjacent] } } },
  }
  assert.deepEqual(read(video), [
    {
      pk: id,
      id,
      user: { username: 'test.user' },
      video_versions: [{ url, width: 720, height: 1280, bitrate: 12 }],
      video_resources: [{ src: url, config_width: 720, config_height: 1280 }],
      image_versions2: { candidates: [{ url: cover }] },
      video_dash_manifest: '<MPD/>',
      has_audio: false,
    },
  ])
})

test('reads the committed player on every click, ignoring adjacent and pending stories', () => {
  const read = viewer()
  const video = new HTMLVideoElement()
  const stateNode = {}
  const root = { stateNode, memoizedProps: { media: adjacent } }
  const alternate = { stateNode, memoizedProps: { media: adjacent } }
  root.alternate = alternate
  const active = { pk: id, video_url: url }
  video.__reactFiber$fixture = {
    return: { memoizedProps: { currentItem: active, nextItem: adjacent }, return: root },
    alternate: { return: { memoizedProps: { media: adjacent }, return: alternate } },
    pendingProps: { media: adjacent },
  }
  stateNode.current = root
  assert.deepEqual(read(video), [{ ...active, fromPlayer: true }])
  stateNode.current = alternate
  assert.deepEqual(read(video, '/stories/test.user/12/'), [{ ...adjacent, fromPlayer: true }])
})

test('keeps full story variants when the video element has the preview src', () => {
  const read = viewer()
  const video = new HTMLVideoElement()
  const preview = cdn + 'preview.mp4'
  const media = {
    pk: id,
    video_versions: [
      { url: preview, width: 360, height: 640 },
      { url, width: 1080, height: 1920 },
    ],
  }
  video.currentSrc = preview
  video.__reactProps$fixture = { src: preview }
  video.__reactFiber$fixture = {
    memoizedProps: video.__reactProps$fixture,
    return: { memoizedProps: { media } },
  }
  assert.deepEqual(read(video), [{ ...media, fromPlayer: true }])
})

test('keeps the displayed video when the parent variants belong to another story', () => {
  const read = viewer()
  const video = new HTMLVideoElement()
  video.currentSrc = url
  video.__reactFiber$fixture = {
    memoizedProps: { src: url },
    return: {
      memoizedProps: { media: { pk: adjacent.pk, video_versions: [{ url: adjacent.video_url }] } },
    },
  }
  assert.deepEqual(read(video), [{ video_url: url, fromPlayer: true }])
  video.__reactFiber$fixture.return = null
  assert.deepEqual(read(video), [{ video_url: url, fromPlayer: true }])
})

test('only direct close player props qualify as anonymous video sources', () => {
  const read = viewer()
  const video = new HTMLVideoElement()
  const props = {
    videoDeliveryResponseResult: {
      dash_manifests: [{ manifest_xml: '<MPD/>' }],
      progressive_urls: [{ progressive_url: url }],
    },
  }
  video.__reactFiber$fixture = {
    memoizedProps: props,
    return: { memoizedProps: { src: adjacent.video_url } },
  }
  assert.deepEqual(read(video), [
    { video_versions: [{ url }], video_dash_manifest: '<MPD/>', fromPlayer: true },
  ])
  video.__reactFiber$fixture.memoizedProps = { src: url }
  assert.deepEqual(read(video), [{ video_url: url, fromPlayer: true }])
  video.__reactFiber$fixture.memoizedProps = { video_url: url, pk: Number(id) }
  assert.deepEqual(read(video), [{ video_url: url }])
  video.__reactFiber$fixture.memoizedProps = { media: { video_url: url, fromPlayer: true } }
  assert.deepEqual(read(video), [{ video_url: url }])
})

test('ignores unrelated routes, non-media, arrays of stories and cyclic props', () => {
  const read = viewer()
  const image = new HTMLImageElement()
  image.__reactProps$fixture = {
    activeItem: { id: 24, display_url: cover, display_resources: [{ src: cover }] },
  }
  assert.equal(read(image, '/direct/inbox/'), undefined)
  assert.equal(read(new EventTarget(), '/stories/highlights/123/'), undefined)
  assert.deepEqual(read(image), [
    { id: '24', display_url: cover, display_resources: [{ src: cover }] },
  ])
  const video = new HTMLVideoElement()
  const props = { items: [adjacent], media: [adjacent], previousItem: adjacent, feed: adjacent }
  props.story = props
  video.__reactFiber$fixture = { memoizedProps: props }
  assert.deepEqual(read(video), [])
})
