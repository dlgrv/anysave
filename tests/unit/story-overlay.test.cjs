const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

const scripts = [
  'shared/media',
  'sites/instagram/stories',
  'sites/instagram/instagram',
  'ui/overlay',
]
  .map((file) => fs.readFileSync(require.resolve(`../../extension/${file}.js`), 'utf8'))
  .join('\n')
const cdn = 'https://scontent.cdninstagram.com/v/'

function viewer(pathname, navigation = new EventTarget()) {
  const rect = { left: 0, top: 0, width: 360, right: 360, height: 640, bottom: 640 }
  const video = {
    isConnected: true,
    tagName: 'VIDEO',
    src: 'blob:shared',
    getBoundingClientRect: () => rect,
  }
  const controls = []
  const frame = {
    clientLeft: 0,
    clientTop: 0,
    clientHeight: rect.height,
    getBoundingClientRect: () => rect,
    querySelectorAll: () => controls,
    matches: () => false,
    closest: () => null,
    append(button) {
      this.button = button
    },
  }
  class Observer {
    observe() {}
    unobserve() {}
  }
  const queue = []
  let poll
  const api = {
    URL,
    location: { pathname },
    innerWidth: 360,
    document: { body: frame, querySelectorAll: () => [], addEventListener() {} },
    window: { navigation, addEventListener() {} },
    IntersectionObserver: Observer,
    MutationObserver: Observer,
    ResizeObserver: Observer,
    requestAnimationFrame: (fn) => queue.push(fn),
    setInterval(fn) {
      poll = fn
      return 1
    },
    clearInterval() {
      poll = null
    },
    getComputedStyle: () => ({ width: '32px', getPropertyValue: () => '8px' }),
    saveButton: () => ({
      dataset: { state: 'idle' },
      isConnected: true,
      matches: () => false,
      style: { getPropertyValue: () => '' },
      remove() {},
    }),
  }
  vm.runInNewContext(scripts, api)
  api.frameFor = () => frame
  api.video = video
  vm.runInNewContext('visible.add(video); update()', api)
  function navigate(path) {
    api.location.pathname = path
    if (navigation) navigation.dispatchEvent(new Event('currententrychange'))
    else poll()
    assert.equal(queue.length, 1)
    queue.shift()()
  }
  return { frame, video, controls, navigate, update: api.update, polling: () => Boolean(poll) }
}

test('keeps the busy button during story resolution but replaces it on a new ID or poster', () => {
  const { frame, video, navigate, update } = viewer('/stories/tester/')
  const busy = frame.button
  busy.dataset.state = 'busy'
  navigate('/stories/tester/123/')
  video.poster = cdn + 'one.jpg'
  update()
  assert.equal(frame.button, busy)
  assert.equal(frame.button.dataset.state, 'busy')
  navigate('/stories/tester/124/')
  const next = frame.button
  assert.notEqual(next, busy)
  assert.equal(next.dataset.state, 'idle')
  next.dataset.state = 'started'
  video.poster += '?signed=1'
  update()
  assert.equal(frame.button, next)
  video.poster = cdn + 'two.jpg'
  update()
  assert.notEqual(frame.button, next)
  const resolved = frame.button
  resolved.dataset.state = 'busy'
  video.src = cdn + 'two.mp4'
  update()
  assert.equal(frame.button, resolved)
})

test('polls for path-only changes without Navigation API only while a story is active', () => {
  const { frame, navigate, polling } = viewer('/stories/tester/123/', null)
  const first = frame.button
  navigate('/stories/other/123/')
  assert.notEqual(frame.button, first)
  navigate('/p/abc/')
  assert.equal(polling(), false)
})

test('ignores an empty half-width story tap zone, not text or non-story controls', () => {
  const { frame, controls, update, navigate } = viewer('/stories/highlights/123/')
  const zone = {
    contains: () => false,
    closest: () => null,
    matches: (selector) => selector.includes('[role="button"]'),
    checkVisibility: () => true,
    textContent: '',
    childElementCount: 0,
    getBoundingClientRect: () => ({ ...frame.getBoundingClientRect(), width: 180, right: 180 }),
  }
  controls.push(zone)
  update()
  assert.equal(frame.button.style.display, 'grid')
  zone.textContent = 'Reply'
  update()
  assert.equal(frame.button.style.display, 'none')
  zone.textContent = ''
  navigate('/p/abc/')
  assert.equal(frame.button.style.display, 'none')
})
