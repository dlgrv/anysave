const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

const cdn = 'https://scontent.cdninstagram.com/v/'
const cover = cdn + 'story.jpg?size=360'
const video = cdn + 'story.mp4'
const avatar = cdn + 't51.32-19/avatar.jpg'
const id = '4054123456789000123'
const active = {
  id: `POLARIS_${id}`,
  video_versions: [{ url: video }],
  image_versions2: { candidates: [{ url: cover }] },
}
const adjacent = { pk: '4054123456789000124', video_url: cdn + 'other.mp4' }

function viewer(pathname, data = { items: [adjacent, active] }) {
  const scripts = [
    { textContent: '{' },
    { textContent: typeof data === 'string' ? data : JSON.stringify(data) },
  ]
  const api = {
    URL,
    Event,
    location: { pathname },
    innerWidth: 1200,
    document: { querySelectorAll: () => scripts },
  }
  vm.runInNewContext(
    fs.readFileSync(require.resolve('../../extension/sites/instagram/stories.js'), 'utf8'),
    api,
  )
  return api
}

function media(tagName, currentSrc, poster = '', x = 400, width = 400, height = 710) {
  return {
    tagName,
    currentSrc,
    poster,
    closest: (selector) => selector.includes('header') && currentSrc === avatar,
    getBoundingClientRect: () => ({ x, left: x, width, height }),
  }
}

test('resolves a blob story by full ID without rounding or selecting adjacent entries', () => {
  const api = viewer(`/stories/test.user/${id}/`)
  const item = api.extraTarget?.(media('VIDEO', 'blob:opaque'))
  assert.equal(item?.items.length, 1)
  assert.equal(item.kind, 'video')
  assert.equal(item.items[0].video_versions[0].url, video)
  assert.ok(item.code.includes(id))
})

test('preserves unquoted story IDs and distinguishes adjacent unsafe integers', () => {
  const api = viewer(
    `/stories/_test_user_/${id}/`,
    `[{"pk":4054123456789000124,"video_url":"${cdn}other.mp4"},{"pk":${id},"video_url":"${video}"}]`,
  )
  const result = api.extraTarget(media('VIDEO', 'blob:opaque'))
  assert.equal(result.items.length, 1)
  assert.equal(result.items[0].pk, id)
  assert.equal(result.items[0].video_url, video)
})

test('allows exactly one matching cover when ID metadata is missing, without mixing directories', () => {
  const api = viewer(`/stories/test.user/${id}/`, [
    { display_url: cover, video_url: video },
    { display_url: cdn + 'old/story.jpg', video_url: cdn + 'other.mp4' },
  ])
  const result = api.extraTarget(media('VIDEO', 'blob:opaque', cover))
  assert.equal(result.items.length, 1)
  assert.equal(result.items[0].video_url, video)
})

test('reads nested DASH and refuses a conflicting owner or multiple matches in a highlight', () => {
  const target = media('VIDEO', 'blob:opaque', cover)
  const dash = { pk: id, dash_info: { video_dash_manifest: '<MPD/>' } }
  const api = viewer(`/stories/test.user/${id}/`, dash)
  assert.equal(api.extraTarget(target).items.length, 1)
  const other = viewer(`/stories/test.user/${id}/`, { ...active, user: { username: 'other' } })
  assert.equal(other.extraTarget(target).ambiguous, true)
  const highlight = viewer('/stories/highlights/123/', [
    active,
    { ...adjacent, display_url: cover },
  ])
  assert.equal(highlight.extraTarget(target).ambiguous, true)
})

test('accepts only player-bound sources and rejects a player ID that conflicts with the route', () => {
  const target = Object.assign(new EventTarget(), media('VIDEO', 'blob:opaque'))
  const data = { fromPlayer: true, video_url: video, pk: id }
  target.addEventListener('anysave:ig:read', () =>
    target.dispatchEvent(new CustomEvent('anysave:ig:media', { detail: JSON.stringify([data]) })),
  )
  const api = viewer('/stories/test.user/', [])
  assert.equal(api.extraTarget(target).items[0].video_url, video)
  api.location.pathname = `/stories/test.user/${adjacent.pk}/`
  assert.equal(api.extraTarget(target).ambiguous, true)
  delete data.pk
  assert.equal(api.extraTarget(target).items[0].video_url, video)
  assert.equal(
    viewer('/stories/test.user/123/', { ...data, other: '123' }).extraTarget(
      media('VIDEO', 'blob:opaque'),
    ).items.length,
    0,
  )
})

test('rejects a stale highlight poster when the active player reports a different story ID', () => {
  const api = viewer('/stories/highlights/123/')
  const target = Object.assign(new EventTarget(), media('VIDEO', 'blob:opaque', cover))
  let current = { pk: id, video_url: video }
  target.addEventListener('anysave:ig:read', () => {
    const detail = JSON.stringify([{ ...current, fromPlayer: true }])
    target.dispatchEvent(new CustomEvent('anysave:ig:media', { detail }))
  })
  assert.equal(api.extraTarget(target).items[0].id, active.id)

  current = adjacent
  target.currentSrc = 'blob:next'
  const result = api.extraTarget(target)
  assert.deepEqual(Array.from(result.items), [])
  assert.equal(result.ambiguous, true)
})

test('matches the active highlight by poster path, not collection ID or signed query', () => {
  const api = viewer(`/stories/highlights/${adjacent.pk}/`)
  const item = api.extraTarget?.(media('VIDEO', 'blob:opaque', cdn + 'story.jpg?size=1080'))
  assert.equal(item?.items[0]?.id, active.id)
  assert.equal(item.items.length, 1)
  assert.equal(api.extraTarget(media('VIDEO', 'blob:opaque')).items.length, 0)
})

test('keeps direct photos without metadata and ignores side previews, controls and unrelated routes', () => {
  const api = viewer('/stories/test.user/')
  const target = api.extraTarget?.(media('IMG', cdn + 'new.jpg'))
  assert.equal(target?.kind, 'photo')
  assert.equal(target.items.length, 0)
  assert.match(target.code, /^[\w-]+$/)
  assert.equal(api.extraKind(media('IMG', cover, '', 10, 200, 355)), null)
  assert.equal(api.extraKind(media('IMG', avatar, '', 580, 40, 40)), null)
  assert.equal(viewer('/direct/inbox/').extraTarget(media('IMG', cover)), null)
})

test('targets only the matching full profile photo, not a relative or a different username', () => {
  const profile = { username: 'Test.User', hd_profile_pic_url_info: { url: cdn + 'full.jpg' } }
  const api = viewer('/test.user/reels/', {
    users: [{ username: 'someone', profile_pic_url_hd: avatar }, profile],
  })
  const image = media('IMG', avatar, '', 100, 150, 150)
  assert.equal(api.extraKind?.(image), 'avatar')
  const item = api.extraTarget(image)
  assert.equal(item.kind, 'photo')
  assert.equal(item.items.length, 1)
  assert.equal(item.items[0].hd_profile_pic_url_info.url, cdn + 'full.jpg')
  assert.match(item.code, /^[\w-]+$/)
  assert.equal(api.extraKind(media('IMG', avatar, '', 100, 30, 30)), null)
  assert.equal(api.extraKind(media('IMG', cover)), null)
})
