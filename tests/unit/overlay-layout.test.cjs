const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

const script = fs.readFileSync(require.resolve('../../extension/ui/overlay.js'), 'utf8')

test('moves the button clear of a caption populated and cleared via textContent', () => {
  const bounds = { left: 0, top: 0, right: 320, bottom: 240, width: 320, height: 240 }
  const video = { tagName: 'VIDEO', isConnected: true, getBoundingClientRect: () => bounds }
  const caption = {
    textContent: '',
    closest: () => null,
    contains: () => false,
    matches: (selector) => selector.includes('span'),
    checkVisibility: () => true,
    getBoundingClientRect: () => ({
      left: 8,
      top: 204,
      right: 128,
      bottom: 232,
      width: 120,
      height: 28,
    }),
  }
  const frame = {
    clientLeft: 0,
    clientTop: 0,
    clientHeight: bounds.height,
    getBoundingClientRect: () => bounds,
    querySelectorAll: () => [caption],
    append(button) {
      this.button = button
    },
  }
  class Observer {
    observe() {}
    unobserve() {}
  }
  let mutate
  const queue = []
  const api = {
    document: {
      body: { matches: () => false, querySelectorAll: () => [] },
      querySelectorAll: () => [],
      addEventListener() {},
    },
    window: { addEventListener() {} },
    Node: { ELEMENT_NODE: 1, TEXT_NODE: 3 },
    IntersectionObserver: Observer,
    ResizeObserver: Observer,
    MutationObserver: class extends Observer {
      constructor(callback) {
        super()
        mutate = callback
      }
    },
    requestAnimationFrame: (fn) => queue.push(fn),
    getComputedStyle: () => ({ width: '44px', getPropertyValue: () => '6px' }),
    frameFor: () => frame,
    overlayLayout: () => ({ scope: frame }),
    saveButton: () => ({
      isConnected: true,
      matches: () => false,
      style: { getPropertyValue: () => '' },
    }),
    video,
  }
  vm.runInNewContext(script + '\nvisible.add(video); update()', api)
  assert.equal(frame.button.style.bottom, '6px')
  const text = { nodeType: api.Node.TEXT_NODE }
  caption.textContent = '0:47'
  mutate([{ type: 'childList', target: caption, addedNodes: [text], removedNodes: [] }])
  queue.shift()?.()
  assert.equal(frame.button.style.bottom, '42px')
  caption.textContent = ''
  mutate([{ type: 'childList', target: caption, addedNodes: [], removedNodes: [text] }])
  queue.shift()?.()
  assert.equal(frame.button.style.bottom, '6px')
})
