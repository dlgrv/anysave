const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

test('a double click does not resubmit an unconfirmed download, but a new click can retry', async () => {
  let attempts = 0
  const runtime = {
    async sendMessage() {
      attempts++
      if (attempts === 1) throw new Error('The message port closed before a response was received.')
      return 42
    },
  }
  const listeners = {}
  const icon = { append() {}, setAttribute() {} }
  const button = {
    ...icon,
    dataset: {},
    querySelector: () => icon,
    addEventListener(name, handler) {
      listeners[name] = handler
    },
  }
  const ctx = vm.createContext({
    chrome: { runtime },
    document: { createElement: () => button, createElementNS: () => icon },
    setTimeout() {},
    clearTimeout() {},
  })
  for (const file of ['shared/download', 'ui/button']) {
    vm.runInContext(fs.readFileSync(require.resolve(`../../extension/${file}.js`), 'utf8'), ctx)
  }
  ctx.saveButton(() => ctx.requestDownload({ url: 'https://s.cdninstagram.com/photo.jpg' }))
  const click = (detail) =>
    listeners.click({ detail, isTrusted: true, preventDefault() {}, stopPropagation() {} })

  await click(1)
  assert.match(button.title, /^E06:/)
  await click(2)
  assert.equal(attempts, 1)
  assert.match(button.title, /^E06:/)

  await click(1)
  assert.equal(attempts, 2)
  assert.equal(button.dataset.state, 'started')
})
