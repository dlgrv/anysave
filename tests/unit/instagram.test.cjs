const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

const cdn = 'https://s.cdninstagram.com/'
const photo = (name) => ({
  media_type: 1,
  image_versions2: {
    candidates: [320, 1080].map((width) => ({
      url: `${cdn}${name}.jpg?${width}`,
      width,
      height: width,
    })),
  },
})
const video = (name) => ({
  ...photo(name),
  media_type: 2,
  video_versions: [{ url: `${cdn}${name}.mp4`, width: 1080, height: 1920 }],
})
const album = { code: 'ABC', media_type: 8, carousel_media: [photo('a'), photo('b'), video('c')] }

async function download({
  src,
  poster,
  slide,
  tile,
  article,
  header,
  records = album,
  fetched,
  path = '/p/ABC/',
  search = '',
  requests = [],
  messages = [],
  reply = 1,
  onWait,
  onFetch,
  status,
}) {
  let elapsed = 0
  const page = (data) => ({
    querySelectorAll: (selector) =>
      selector === 'script[type="application/json"]' ? [{ textContent: JSON.stringify(data) }] : [],
  })
  const ctx = vm.createContext({
    URL,
    URLSearchParams,
    AbortSignal,
    location: new URL(`https://www.instagram.com${path}${search}`),
    innerWidth: 1000,
    document: page(records),
    performance: { now: () => elapsed },
    setTimeout(callback, delay) {
      elapsed += delay
      assert.ok(elapsed <= 5000, 'Story lookup exceeded five seconds')
      onWait({ elapsed, location: ctx.location, media })
      callback()
    },
    fetch: async (url, { credentials }) => {
      requests.push({ url, credentials })
      onFetch?.({ location: ctx.location, media })
      if (fetched instanceof Error) throw fetched
      return { status, ok: Boolean(fetched), text: async () => fetched }
    },
    DOMParser: class {
      parseFromString(data) {
        return page(data)
      }
    },
    DOMMatrix: class {
      constructor(transform) {
        this.m41 = Number(transform.match(/-?\d+/)[0])
      }
    },
    browser: {
      runtime: {
        sendMessage(message) {
          messages.push({ ...message })
          return reply
        },
      },
    },
  })
  for (const file of [
    'shared/download',
    'shared/media',
    'sites/instagram/stories',
    'sites/instagram/instagram',
  ]) {
    vm.runInContext(fs.readFileSync(require.resolve(`../../extension/${file}.js`), 'utf8'), ctx)
  }
  const media = {
    isConnected: true,
    tagName: src.startsWith('blob:') || src.endsWith('.mp4') ? 'VIDEO' : 'IMG',
    currentSrc: src,
    poster,
    naturalWidth: 320,
    naturalHeight: 320,
    videoWidth: 320,
    videoHeight: 540,
    closest: (selector) =>
      ({ li: slide, 'a[href]': tile, article, 'main header': header })[selector],
    getBoundingClientRect: () => ({ left: 340, width: 320, height: 320 }),
  }
  await ctx.downloadMedia(media)
  return messages
}

test('Instagram: a placeholder before the visible photo must not shift its slide number', async () => {
  const slide = { tagName: 'LI', style: {}, querySelector: () => true }
  slide.parentElement = { children: [{ tagName: 'LI', querySelector: () => false }, slide] }
  assert.deepEqual(await download({ src: cdn + 'b.jpg?320', slide }), [
    { code: 'ABC', index: 1, url: cdn + 'b.jpg?1080' },
  ])
})

test('Instagram: without a list, match the legacy slide despite a changed signature', async () => {
  const records = {
    shortcode: 'ABC',
    edge_sidecar_to_children: {
      edges: ['a', 'b'].map((name) => ({
        node: {
          display_resources: [
            { src: `${cdn}${name}.jpg?1080`, config_width: 1080, config_height: 1080 },
          ],
        },
      })),
    },
  }
  assert.deepEqual(await download({ src: cdn + 'b.jpg?new', records }), [
    { code: 'ABC', index: 1, url: cdn + 'b.jpg?1080' },
  ])
})

test('Instagram: a direct video match overrides a stale transform, URL and poster', async () => {
  const slide = { style: { transform: 'translateX(0px)' }, offsetWidth: 320 }
  const records = { ...album, carousel_media: [video('a'), video('b')] }
  const src = cdn + 'b.mp4'
  assert.deepEqual(
    await download({ src, slide, records, search: '?img_index=1', poster: cdn + 'a.jpg?320' }),
    [{ code: 'ABC', index: 1, url: src }],
  )
})

test('Instagram: use fetched metadata to identify a blob by its unique poster', async () => {
  assert.deepEqual(
    await download({ src: 'blob:video', poster: cdn + 'c.jpg?320', records: [], fetched: album }),
    [{ code: 'ABC', index: 2, url: cdn + 'c.mp4' }],
  )
})

test('Instagram: do not guess the first video for an unidentified carousel blob', async () => {
  const records = { ...album, carousel_media: [video('a'), video('b')] }
  await assert.rejects(
    download({ src: 'blob:unknown', records }),
    /No matching media|Unknown Instagram slide/,
  )
})

test('Instagram: a shared poster cannot identify one of two videos', async () => {
  const records = {
    ...album,
    carousel_media: [video('a'), { ...video('b'), ...photo('a'), media_type: 2 }],
  }
  await assert.rejects(
    download({ src: 'blob:video', poster: cdn + 'a.jpg?320', records }),
    /No matching media|Unknown Instagram slide/,
  )
})

test('Instagram: a partial list alone cannot identify an unlabelled video', async () => {
  const records = { ...album, carousel_media: [video('a'), video('b')] }
  const slide = { tagName: 'LI', style: {}, parentElement: {} }
  slide.parentElement.children = [slide]
  await assert.rejects(download({ src: 'blob:video', slide, records }), /No matching media/)
  slide.parentElement.children.unshift({ tagName: 'LI' })
  assert.deepEqual(await download({ src: 'blob:video', slide, records }), [
    { code: 'ABC', index: 1, url: cdn + 'b.mp4' },
  ])
})

test('Instagram: prefer the clicked slide in a complete list over a stale permalink', async () => {
  const records = { ...album, carousel_media: [video('a'), video('b')] }
  const slide = { tagName: 'LI', style: {}, parentElement: {} }
  slide.parentElement.children = [{ tagName: 'LI' }, slide]
  assert.deepEqual(await download({ src: 'blob:video', slide, records, search: '?img_index=1' }), [
    { code: 'ABC', index: 1, url: cdn + 'b.mp4' },
  ])
})

test('Instagram: a blob can use a one-based permalink index without a list', async () => {
  assert.deepEqual(await download({ src: 'blob:video', search: '?img_index=3' }), [
    { code: 'ABC', index: 2, url: cdn + 'c.mp4' },
  ])
})

test('Instagram: retain absolute carousel transforms for a blob without a poster', async () => {
  const slide = { style: { transform: 'translateX(-640px)' }, offsetWidth: 320 }
  assert.deepEqual(await download({ src: 'blob:video', slide }), [
    { code: 'ABC', index: 2, url: cdn + 'c.mp4' },
  ])
})

test('Instagram: a grid tile saves the first item even if the preview shows another slide', async () => {
  assert.deepEqual(await download({ src: cdn + 'b.jpg?320', tile: { pathname: '/p/ABC/' } }), [
    { code: 'ABC', index: 0, url: cdn + 'a.jpg?1080' },
  ])
})

test('Instagram: each slide of a shared four-photo post keeps its own full-size URL and index', async () => {
  const records = { ...album, carousel_media: ['one', 'two', 'three', 'four'].map(photo) }
  const requests = []
  const slide = { tagName: 'LI', style: {}, parentElement: {} }
  slide.parentElement.children = [slide]
  for (const [index, name] of [
    [0, 'one'],
    [1, 'two'],
    [2, 'three'],
    [3, 'four'],
    [1, 'two'],
  ]) {
    const result = await download({
      records,
      requests,
      slide,
      src: `${cdn}${name}.jpg?renewed`,
      search: '?utm_source=ig_web_copy_link&img_index=1',
    })
    assert.deepEqual(result, [{ code: 'ABC', index, url: `${cdn}${name}.jpg?1080` }])
  }
  assert.deepEqual(requests, [])
})

test('Instagram: a partial album cannot shift the selected photo within the full album', async () => {
  const partial = { ...album, carousel_media: [photo('b'), photo('c')] }
  const full = { ...album, carousel_media: [photo('a'), photo('b'), photo('c')] }
  full.carousel_media[0].image_versions2.candidates.push({
    url: cdn + 'a.jpg?1500',
    width: 1500,
    height: 1500,
  })
  const slide = { style: { transform: 'translateX(0px)' }, offsetWidth: 320 }
  const result = await download({ src: cdn + 'b.jpg?320', slide, records: [partial, full] })
  assert.deepEqual(result, [{ code: 'ABC', index: 1, url: cdn + 'b.jpg?1080' }])
})

test('Instagram: a renewed full album outranks an exact URL in a partial album', async () => {
  const src = cdn + 'b.jpg?oe=60000000'
  const partial = { ...album, carousel_media: [{ display_url: src }] }
  const result = await download({ src, records: [partial, album] })
  assert.deepEqual(result, [{ code: 'ABC', index: 1, url: cdn + 'b.jpg?1080' }])
})

test('Instagram: a stale longer album must not replace a matching refreshed slide', async () => {
  const current = { ...album, carousel_media: [photo('d'), photo('e')] }
  const slide = { style: { transform: 'translateX(0px)' }, offsetWidth: 320 }
  const result = await download({ src: cdn + 'e.jpg?320', slide, records: [album, current] })
  assert.deepEqual(result, [{ code: 'ABC', index: 1, url: cdn + 'e.jpg?1080' }])
})

test('Instagram: a feed timestamp selects the current post despite a previous SPA route and unrelated links', async () => {
  const requests = []
  const article = {
    querySelector: () => ({ closest: () => ({ pathname: '/user/p/NEXT/' }) }),
    querySelectorAll: () => [{ pathname: '/p/OTHER/' }],
  }
  const result = await download({
    src: 'blob:current',
    requests,
    article,
    records: { code: 'ABC', ...video('stale') },
    fetched: {
      data: [
        { code: 'NEXT', ...video('correct') },
        { code: 'OTHER', ...video('other') },
      ],
    },
  })
  assert.deepEqual(result, [{ code: 'NEXT', index: 0, url: cdn + 'correct.mp4' }])
  assert.deepEqual(requests, [
    { url: 'https://www.instagram.com/user/p/NEXT/', credentials: 'same-origin' },
  ])
})

test('Instagram: a feed article without a timestamp skips profile links and resolves its TV permalink', async () => {
  const article = {
    querySelector: () => null,
    querySelectorAll: () => [{ pathname: '/user/' }, { pathname: '/tv/EP_1/' }],
  }
  const result = await download({
    path: '/',
    article,
    src: 'blob:opaque',
    records: [],
    fetched: { shortcode: 'EP_1', video_resources: [{ src: cdn + 'episode.mp4' }] },
  })
  assert.deepEqual(result, [{ code: 'EP_1', index: 0, url: cdn + 'episode.mp4' }])
})

test('Instagram: a reel grid thumbnail uses the canonical video permalink, never the cover', async () => {
  const requests = []
  const result = await download({
    src: cdn + 'cover.jpg',
    requests,
    tile: { pathname: '/reels/CLIP/' },
    fetched: { code: 'CLIP', ...video('playable') },
  })
  assert.deepEqual(result, [{ code: 'CLIP', index: 0, url: cdn + 'playable.mp4' }])
  assert.deepEqual(requests, [
    { url: 'https://www.instagram.com/reel/CLIP/', credentials: 'same-origin' },
  ])
})

test('Instagram: the second Reel in a feed is not the second slide of a carousel', async () => {
  const slide = { tagName: 'LI', style: {}, parentElement: {} }
  slide.parentElement.children = [{ tagName: 'LI' }, slide]
  const result = await download({
    path: '/reels/CLIP/',
    src: 'blob:current',
    slide,
    records: { code: 'CLIP', ...video('current') },
  })
  assert.deepEqual(result, [{ code: 'CLIP', index: 0, url: cdn + 'current.mp4' }])
})

test('Instagram: a blob in the Reels viewer refreshes stale feed metadata from its own permalink', async () => {
  const requests = []
  const result = await download({
    path: '/reels/ACTIVE/',
    src: 'blob:current',
    records: [
      { code: 'PREVIOUS', ...video('stale') },
      { code: 'ACTIVE', ...photo('cover') },
    ],
    fetched: { shortcode: 'ACTIVE', ...video('current') },
    requests,
  })
  assert.deepEqual(requests, [
    { url: 'https://www.instagram.com/reel/ACTIVE/', credentials: 'same-origin' },
  ])
  assert.deepEqual(result, [{ code: 'ACTIVE', index: 0, url: cdn + 'current.mp4' }])
})

test('Instagram: unavailable blob Reels never download a poster or adjacent clip', async () => {
  const messages = []
  await assert.rejects(
    download({
      path: '/reels/ACTIVE/',
      src: 'blob:current',
      poster: cdn + 'cover.jpg',
      records: { code: 'ACTIVE', ...photo('cover') },
      fetched: { code: 'ADJACENT', ...video('other') },
      messages,
    }),
    /No matching media/,
  )
  assert.deepEqual(messages, [])
})

test('Instagram: missing metadata and a failed fetch still allow the displayed photo or video', async () => {
  for (const src of [cdn + 'visible.webp', cdn + 'visible.mp4']) {
    const result = await download({ src, records: [], fetched: new Error('Offline') })
    assert.deepEqual(result, [{ code: 'ABC', index: 0, url: src }])
  }
})

test('Instagram: a gated grid post cannot save its teaser or an unrelated post', async () => {
  const messages = []
  await assert.rejects(
    download({
      src: cdn + 'preview.jpg',
      tile: { pathname: '/p/GATED/' },
      fetched: { code: 'OTHER', ...photo('other') },
      messages,
    }),
    /No matching media/,
  )
  assert.deepEqual(messages, [])
})

test('Instagram: an offline grid request fails without saving the thumbnail', async () => {
  const messages = []
  await assert.rejects(
    download({
      src: cdn + 'poster.jpg',
      tile: { pathname: '/p/MISSING/' },
      fetched: new Error('Offline'),
      messages,
    }),
    /Offline/,
  )
  assert.deepEqual(messages, [])
})

test('Instagram: refresh an expired Reel once instead of saving the poster or stale URL', async () => {
  const requests = []
  const result = await download({
    path: '/reels/ABC/',
    src: 'blob:clip',
    poster: cdn + 'preview.jpg',
    records: { code: 'ABC', video_url: cdn + 'old.mp4?oe=60000000' },
    fetched: { code: 'ABC', ...video('new') },
    requests,
  })
  assert.deepEqual(requests, [
    { url: 'https://www.instagram.com/reel/ABC/', credentials: 'same-origin' },
  ])
  assert.deepEqual(result, [{ code: 'ABC', index: 0, url: cdn + 'new.mp4' }])
})

test('Instagram: expired carousel URLs stay on the selected slide even with a stale permalink', async () => {
  const requests = []
  const src = cdn + 'b.jpg?oe=60000000'
  const records = {
    ...album,
    carousel_media: [
      photo('a'),
      { media_type: 1, image_versions2: { candidates: [{ url: src, width: 4000, height: 4000 }] } },
    ],
  }
  const result = await download({ src, records, requests, search: '?img_index=1', fetched: album })
  assert.equal(requests.length, 1)
  assert.deepEqual(result, [{ code: 'ABC', index: 1, url: cdn + 'b.jpg?1080' }])
})

test('Instagram: an expired link that stays stale never reaches downloads', async () => {
  const requests = [],
    messages = []
  const records = { code: 'ABC', video_url: cdn + 'old.mp4?oe=60000000' }
  await assert.rejects(
    download({ src: 'blob:clip', records, fetched: records, requests, messages }),
    { code: 'E03' },
  )
  assert.equal(requests.length, 1)
  assert.deepEqual(messages, [])
})

test('Instagram: a stale album cannot recover by using a different photo at the same index', async () => {
  const src = cdn + 'original.jpg?oe=6000abcd'
  const messages = []
  await assert.rejects(
    download({
      src,
      records: { ...album, carousel_media: [photo('a'), { display_url: src }] },
      fetched: album,
      messages,
      search: '?img_index=2',
    }),
    { code: 'E03' },
  )
  assert.deepEqual(messages, [])
})

test('Instagram: a rejected download is not retried with another slide', async () => {
  const messages = []
  await assert.rejects(
    download({ src: cdn + 'b.jpg?320', messages, reply: null }),
    /Download unavailable/,
  )
  assert.deepEqual(messages, [{ code: 'ABC', index: 1, url: cdn + 'b.jpg?1080' }])
})

test('Instagram: untrusted sources in both the DOM and metadata cannot start downloads', async () => {
  const messages = []
  const src = 'https://cdninstagram.com.example.org/fake.jpg'
  await assert.rejects(
    download({ src, records: { code: 'ABC', display_url: src }, messages }),
    /No matching media/,
  )
  assert.deepEqual(messages, [])
})

test('Instagram: an active story saves the selected video rather than the adjacent item', async () => {
  const id = '4054123456789000123'
  const requests = []
  const result = await download({
    path: `/stories/test.user/${id}/`,
    src: 'blob:story',
    records: [
      { pk: '4054123456789000124', ...video('other') },
      { id: `POLARIS_${id}_123`, ...video('active') },
    ],
    requests,
  })
  assert.deepEqual(result, [{ code: `story-${id}`, index: 0, url: cdn + 'active.mp4' }])
  assert.deepEqual(requests, [])
})

test('Instagram: late story metadata starts one download without fetching the page', async () => {
  const records = [{ pk: '124', ...video('other') }]
  const requests = []
  const result = await download({
    path: '/stories/test.user/123/',
    src: 'blob:story',
    records,
    requests,
    onWait({ elapsed }) {
      if (elapsed >= 4750) records.push({ pk: '123', ...video('active') })
    },
  })
  assert.deepEqual(result, [{ code: 'story-123', index: 0, url: cdn + 'active.mp4' }])
  assert.deepEqual(requests, [])
})

test('Instagram: a late poster identifies a story without an ID on the same video', async () => {
  const result = await download({
    path: '/stories/test.user/',
    src: 'blob:story',
    records: [video('other'), video('active')],
    onWait({ media }) {
      media.poster = cdn + 'active.jpg'
    },
  })
  assert.deepEqual(
    result.map((message) => message.url),
    [cdn + 'active.mp4'],
  )
})

test('Instagram: missing story media reports E01 after five seconds', async () => {
  let waited = 0
  const messages = []
  await assert.rejects(
    download({
      path: '/stories/test.user/123/',
      src: 'blob:story',
      records: [],
      messages,
      onWait({ elapsed }) {
        waited = elapsed
      },
    }),
    { code: 'E01' },
  )
  assert.equal(waited, 5000)
  assert.deepEqual(messages, [])
})

for (const change of ['path', 'source', 'poster', 'detached']) {
  test(`Instagram: stop pending story lookup on ${change} change`, async () => {
    const records = []
    const messages = []
    let waited = 0
    await assert.rejects(
      download({
        path: '/stories/test.user/123/',
        src: 'blob:story',
        poster: cdn + 'active.jpg',
        records,
        messages,
        onWait({ elapsed, location, media }) {
          waited = elapsed
          if (change === 'path') location.pathname = '/stories/test.user/124/'
          if (change === 'source') media.currentSrc = cdn + 'other.mp4'
          if (change === 'poster') media.poster = cdn + 'other.jpg'
          if (change === 'detached') media.isConnected = false
          records.push({ pk: '123', ...video('active') }, { pk: '124', ...video('other') })
        },
      }),
      { code: change === 'source' ? 'E02' : 'E01' },
    )
    assert.ok(waited > 0 && waited < 2000)
    assert.deepEqual(messages, [])
  })
}

test('Instagram: a story can gain its ID and resolve a blob with a stable poster', async () => {
  const result = await download({
    path: '/stories/_test_user_',
    src: 'blob:pending',
    poster: cdn + 'active.jpg',
    records: [],
    onWait({ location, media, elapsed }) {
      if (elapsed === 250) location.pathname = '/stories/_test_user_/123/'
      else media.currentSrc = cdn + 'active.mp4'
    },
  })
  assert.deepEqual(result, [{ code: 'story-123', index: 0, url: cdn + 'active.mp4' }])
})

test('Instagram: stale inline Story URL cannot suppress a fresh displayed MP4', async () => {
  const requests = []
  const result = await download({
    path: '/stories/test.user/123/',
    src: cdn + 'active.mp4',
    records: [{ pk: '123', video_url: cdn + 'active.mp4?oe=00000001' }],
    requests,
  })
  assert.deepEqual(result, [{ code: 'story-123', index: 0, url: cdn + 'active.mp4' }])
  assert.deepEqual(requests, [])
})

test('Instagram: wait for a late Story ID before refreshing an expired video matched by poster', async () => {
  const requests = []
  const path = '/stories/test.user/123/'
  const poster = cdn + 'active.jpg?320'
  const result = await download({
    path: '/stories/test.user/',
    src: 'blob:story',
    poster,
    records: [{ display_url: poster, video_url: cdn + 'active.mp4?oe=00000001' }],
    onWait({ location }) {
      location.pathname = path
    },
    fetched: { pk: '123', ...video('active') },
    requests,
  })
  assert.deepEqual(requests, [
    { url: 'https://www.instagram.com' + path, credentials: 'same-origin' },
  ])
  assert.deepEqual(result, [{ code: 'story-123', index: 0, url: cdn + 'active.mp4' }])
})

test('Instagram: refresh only the selected Story page once when a blob has no metadata', async () => {
  const requests = []
  const path = '/stories/_test_user_/123/'
  const result = await download({
    path,
    search: '?utm_source=share',
    src: 'blob:pending',
    records: [],
    fetched: [
      { pk: '124', ...video('next') },
      { pk: '123', ...video('active') },
    ],
    requests,
    onWait() {},
  })
  assert.deepEqual(result, [{ code: 'story-123', index: 0, url: cdn + 'active.mp4' }])
  assert.deepEqual(requests, [
    { url: 'https://www.instagram.com' + path, credentials: 'same-origin' },
  ])
})

test('Instagram: never submit a refreshed Story after navigation or a denied lookup', async () => {
  for (const navigate of [true, false]) {
    const messages = []
    const requests = []
    await assert.rejects(
      download({
        path: '/stories/test.user/123/',
        src: 'blob:pending',
        records: [{ pk: '123', video_url: cdn + 'active.mp4?oe=00000001' }],
        messages,
        requests,
        status: navigate ? 200 : 403,
        fetched: navigate ? { pk: '123', ...video('active') } : null,
        onFetch({ location }) {
          if (navigate) location.pathname = '/stories/test.user/124/'
        },
      }),
      { code: navigate ? 'E01' : 'E04' },
    )
    assert.deepEqual(messages, [])
    assert.equal(requests.length, 1)
  }
})

test('Instagram: reject stale Story metadata rather than ranking the previous video first', async () => {
  const messages = []
  await assert.rejects(
    download({
      path: '/stories/test.user/123/',
      src: cdn + 'active.mp4',
      poster: cdn + 'active.jpg',
      records: [
        { pk: '123', ...video('previous') },
        { pk: '124', ...video('active') },
      ],
      messages,
    }),
    { code: 'E02' },
  )
  assert.deepEqual(messages, [])
})

test('Instagram: unsupported Story playlists are distinguished from missing metadata', async () => {
  const requests = []
  await assert.rejects(
    download({
      path: '/stories/test.user/123/',
      src: 'blob:pending',
      records: [{ pk: '123', video_url: cdn + 'stream.m3u8' }],
      requests,
      onWait() {},
    }),
    { code: 'E08' },
  )
  assert.equal(requests.length, 1)
})

test('Instagram: a highlight picks the full photo by asset name, not collection ID', async () => {
  const result = await download({
    path: '/stories/highlights/12345/',
    src: cdn + 'active.jpg?renewed',
    records: [{ pk: '12345', ...photo('other') }, photo('active')],
  })
  assert.equal(result.length, 1)
  assert.match(result[0].code, /^story-\d+$/)
  assert.equal(result[0].index, 0)
  assert.equal(result[0].url, cdn + 'active.jpg?1080')
})

test('Instagram: a profile header saves the owner’s HD avatar under a safe filename', async () => {
  const result = await download({
    path: '/Test.User/tagged/',
    src: cdn + 't51.32-19/preview.jpg',
    header: true,
    records: [
      {
        username: 'other',
        hd_profile_pic_url_info: { url: cdn + 'other.jpg', width: 1800, height: 1800 },
      },
      {
        username: 'test.user',
        hd_profile_pic_url_info: { url: cdn + 'full.jpg', width: 1080, height: 1080 },
      },
    ],
  })
  assert.deepEqual(result, [{ code: 'avatar-test_user', index: 0, url: cdn + 'full.jpg' }])
})
