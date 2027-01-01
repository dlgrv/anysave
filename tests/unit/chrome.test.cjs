const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const manifest = require('../../extension/manifest.json')

const photo = { url: 'https://s.cdninstagram.com/photo.jpg', code: 'abc', index: 0 }
const sender = { id: 'anysave', url: 'https://www.instagram.com/p/abc/', tab: { incognito: true } }
const tiktok = { ...sender, url: 'https://www.tiktok.com/@a/video/12345678901' }
const clip = {
  url: 'https://v16.tiktokcdn.com/clip',
  code: '12345678901',
  index: 0,
  blob: new Blob(['0000ftypisom']),
}

function load(file, context) {
  const src = path.join(__dirname, '../../extension', file)
  vm.runInContext(fs.readFileSync(src, 'utf8'), context, { filename: file })
}

test('Chrome: an unanswered or failed request never signals a started download', async () => {
  const runtime = { sendMessage: async () => 0 }
  const ctx = vm.createContext({ chrome: { runtime } })
  for (const file of manifest.content_scripts[0].js) {
    if (file.startsWith('shared/')) load(file, ctx)
  }
  assert.equal(typeof ctx.requestDownload, 'function')
  await ctx.requestDownload(photo)
  for (const reply of [null, undefined, false, -1]) {
    runtime.sendMessage = async () => reply
    await assert.rejects(ctx.requestDownload(photo))
  }
})

test('Download: distinguish a stale tab from a refused download without resubmitting', async () => {
  for (const [failure, code] of [
    ['Extension context invalidated.', 'E07'],
    ['Could not establish connection. Receiving end does not exist.', 'E07'],
    ['User canceled', 'E06'],
  ]) {
    let attempts = 0
    const ctx = vm.createContext({
      chrome: {
        runtime: {
          sendMessage() {
            attempts++
            throw new Error(failure)
          },
        },
      },
    })
    load('shared/download.js', ctx)
    await assert.rejects(ctx.requestDownload(photo), { code })
    assert.equal(attempts, 1)
  }
})

test('Download: accept only known preparation errors and never expose a server string', async () => {
  for (const [reply, code] of [
    [{ error: 'E05' }, 'E05'],
    [{ error: 'E04' }, 'E04'],
    [{ error: photo.url }, 'E06'],
    [null, 'E06'],
  ]) {
    const ctx = vm.createContext({ browser: { runtime: { sendMessage: async () => reply } } })
    load('shared/download.js', ctx)
    await assert.rejects(ctx.requestDownload(photo), { code })
  }
})

test('Chrome: track access errors without fallback are safe to report before handoff', async () => {
  for (const [status, code] of [
    [403, 'E04'],
    [410, 'E03'],
    [500, 'E05'],
  ]) {
    const { send, downloads } = worker({ fetch: async () => new Response(null, { status }) })
    assert.equal((await send({ ...split, fallback: undefined }, sender)).error, code)
    assert.deepEqual(downloads, [])
  }
})

test('Chrome: a stalled track falls back before the worker fetch deadline', async () => {
  const timers = new Map()
  const { send, downloads } = worker({
    AbortController,
    setTimeout(fn, delay) {
      timers.set(fn, delay)
      return fn
    },
    clearTimeout: (fn) => timers.delete(fn),
    fetch: async (_, { signal }) => {
      for (const [fn, delay] of timers) if (delay < 30000) fn()
      signal.throwIfAborted()
      return new Response('late')
    },
  })
  assert.equal(await send(split, sender), 1)
  assert.equal(downloads[0].url, split.fallback)
  assert.equal(timers.size, 0)
})

function worker(overrides = {}) {
  let listener
  const contexts = []
  const downloads = []
  const chrome = {
    runtime: {
      id: sender.id,
      onMessage: {
        addListener(fn) {
          listener = fn
        },
      },
      getContexts: async () => [...contexts],
      getURL: (file) => `chrome-extension://anysave/${file}`,
      sendMessage: async () => 'blob:chrome-extension://anysave/id',
    },
    offscreen: { createDocument: async (options) => contexts.push(options) },
    downloads: { download: async (options) => downloads.push({ ...options }) },
  }
  const context = vm.createContext({
    chrome,
    URL,
    Blob,
    AbortSignal,
    AbortController,
    setTimeout,
    clearTimeout,
    fetch: async (url) => new Response(url),
    muxTracks: async (v, a) => new Blob([v, a]),
    ...overrides,
    importScripts(...files) {
      for (const file of files) {
        const local = path.posix.join('chrome', file)
        if (local !== 'vendor/mux.js') load(local, context)
      }
    },
  })
  load('chrome/worker.js', context)
  const send = (message, source) =>
    new Promise((resolve) => {
      if (listener(message, source, resolve) !== true) resolve(undefined)
    })
  return { send, contexts, downloads, chrome }
}

test('Chrome: direct downloads omit Firefox options and reject unrelated origins', async () => {
  const { send, contexts, downloads } = worker()
  assert.equal(await send(photo, sender), 1)
  assert.equal(await send(photo, { ...sender, id: 'other' }), null)
  assert.equal(await send(photo, { ...sender, url: 'https://example.com' }), null)
  assert.deepEqual(downloads, [
    { url: photo.url, filename: 'Instagram-abc.jpg', conflictAction: 'uniquify', saveAs: false },
  ])
  assert.equal(contexts.length, 0)
})

test('Chrome: concurrent blobs share one offscreen document, including after a worker restart', async () => {
  const { send, contexts, downloads } = worker()
  await Promise.all([send(clip, tiktok), send(clip, tiktok)])
  await send(clip, tiktok)
  assert.equal(downloads.length, 3)
  assert.equal(contexts.length, 1)
  assert.equal(downloads[0].filename, 'TikTok-12345678901.mp4')
  const restarted = worker()
  restarted.contexts.push(...contexts)
  assert.equal(await restarted.send(clip, tiktok), 1)
  assert.equal(restarted.contexts.length, 1)
})

test('Chrome: recover when the last blob expires between getContexts and sendMessage', async () => {
  const { chrome, send, contexts, downloads } = worker()
  assert.equal(await send(clip, tiktok), 1)
  const snapshot = chrome.runtime.getContexts
  chrome.runtime.getContexts = async () => {
    const result = await snapshot()
    contexts.pop()
    chrome.runtime.getContexts = snapshot
    return result
  }
  const deliver = chrome.runtime.sendMessage
  chrome.runtime.sendMessage = async (message) => {
    if (!contexts.length)
      throw new Error('Could not establish connection. Receiving end does not exist.')
    return deliver(message)
  }
  assert.equal(await send(clip, tiktok), 2)
  assert.equal(contexts.length, 1)
  assert.equal(downloads.length, 2)
})

test('Chrome: retry only a missing offscreen receiver and only once', async () => {
  for (const [reason, expected] of [
    ['Could not establish connection. Receiving end does not exist.', 2],
    ['The message port closed before a response was received.', 1],
  ]) {
    const { chrome, send, downloads } = worker()
    let attempts = 0
    chrome.runtime.sendMessage = async () => {
      if (++attempts > expected) return 'blob:chrome-extension://anysave/unexpected'
      throw new Error(reason)
    }
    assert.equal(await send(clip, tiktok), null)
    assert.equal(attempts, expected)
    assert.equal(downloads.length, 0)
  }
})

test('Chrome: offscreen errors fail closed, then permit a retry', async () => {
  const { chrome, send, downloads } = worker()
  const create = chrome.offscreen.createDocument
  chrome.offscreen.createDocument = async () => {
    throw new Error('Unavailable')
  }
  assert.equal(await send(clip, tiktok), null)
  chrome.offscreen.createDocument = create
  const respond = chrome.runtime.sendMessage
  chrome.runtime.sendMessage = async () => 'https://example.org/other.jpg'
  assert.equal(await send(clip, tiktok), null)
  chrome.runtime.sendMessage = respond
  assert.equal(await send(clip, tiktok), 1)
  assert.equal(downloads.length, 1)
})

const split = {
  ...photo,
  url: 'https://s.fbcdn.net/video.mp4',
  audio: 'https://s.fbcdn.net/audio.mp4',
  fallback: 'https://s.fbcdn.net/direct.mp4',
}

test('Chrome: use the direct MP4 only when preparing the local URL fails, never after cancellation', async () => {
  const { chrome, send, downloads } = worker()
  chrome.offscreen.createDocument = async () => {
    throw new Error('No document')
  }
  assert.equal(await send(split, sender), 1)
  assert.equal(downloads[0].url, split.fallback)
  assert.equal((await send({ ...split, fallback: photo.url }, sender)).error, 'E05')
  chrome.offscreen.createDocument = async () => {}
  chrome.downloads.download = async (options) => {
    downloads.push(options)
    throw new Error('Cancelled')
  }
  assert.equal(await send(split, sender), null)
  assert.equal(downloads.length, 2)
})

test('Chrome: release blob handles after handoff, not while the download is pending', async () => {
  const { chrome, send } = worker()
  const timers = new Map()
  const files = new Set()
  let listener
  let closed = false
  const ctx = vm.createContext({
    chrome: {
      runtime: {
        id: sender.id,
        onMessage: {
          addListener(fn) {
            listener = fn
          },
        },
      },
    },
    Blob,
    URL: {
      createObjectURL() {
        const url = 'blob:chrome-extension://anysave/' + files.size
        files.add(url)
        return url
      },
      revokeObjectURL: (url) => files.delete(url),
    },
    setTimeout(fn, delay) {
      timers.set(fn, delay)
      return fn
    },
    clearTimeout: (fn) => timers.delete(fn),
    window: {
      close() {
        closed = true
      },
    },
  })
  function tick(ms) {
    for (const [fn, delay] of [...timers]) {
      if (delay > ms) continue
      timers.delete(fn)
      fn()
    }
  }
  load('chrome/offscreen.js', ctx)
  listener({ target: 'offscreen', blob: clip.blob }, sender, assert.fail)
  assert.equal(files.size, 0)
  chrome.runtime.sendMessage = async (message) => {
    let value
    listener(message, { id: sender.id }, (reply) => {
      value = reply
    })
    return value
  }
  chrome.downloads.download = async ({ url }) => {
    tick(31000)
    assert.ok(files.has(url))
    return 1
  }
  assert.equal(await send(clip, tiktok), 1)
  tick(31000)
  assert.equal(files.size, 0)
  tick(31000)
  assert.equal(closed, true)
})
