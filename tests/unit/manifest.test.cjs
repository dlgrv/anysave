const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const { content_scripts, permissions } = require('../../extension/manifest.json')

test('Manifest: only request browser download and container access', () => {
  assert.deepEqual(permissions, ['downloads', 'cookies'])
})

for (const { matches, js } of content_scripts) {
  test(`Manifest: load the adapter before the overlay for ${matches.join(', ')}`, () => {
    const ctx = vm.createContext({ URL })
    const overlay = js.indexOf('ui/overlay.js')
    assert.ok(overlay > 0)
    for (const file of js.slice(0, overlay)) {
      const path = require.resolve(`../../extension/${file}`)
      vm.runInContext(fs.readFileSync(path, 'utf8'), ctx, { filename: file })
    }
    for (const name of ['frameFor', 'overlayLayout', 'downloadMedia'])
      assert.equal(typeof ctx[name], 'function', name)
  })
}
