const buttons = new Map()
const buttonsByMedia = new WeakMap()
const visible = new Set()
let pending = false
const controls =
  'button:not(.zen-save), [role="button"], [role="textbox"], [role="slider"], [role="progressbar"], [contenteditable="true"], input, textarea, a[href], img, svg, span, strong'
const resize = new ResizeObserver(scheduleUpdate)
const watched = new Set()

const minVisibleRatio = 0.15
const mediaHeightRatio = 0.8
const playbackSurfaceTolerance = 5
const storyTapRatio = 0.5

function placement(frame, { media, button, layout }, targets) {
  const style = getComputedStyle(button)
  const size = parseFloat(style.width)
  const gap = parseFloat(style.getPropertyValue('--anysave-gap'))
  const clearance = size + gap
  const {
    scope,
    inset = parseFloat(style.getPropertyValue('--anysave-inset')),
    anchor = media,
    extraControls,
    reserveControls,
    playbackSurface,
    sampleControl,
  } = layout
  const selectors = [controls, extraControls, reserveControls].filter(Boolean).join(', ')
  const rect = frame.getBoundingClientRect()
  const bounds = anchor.getBoundingClientRect()
  const origin = rect.left + frame.clientLeft
  const base = rect.top + frame.clientTop + frame.clientHeight
  const native = sampleControl?.(scope, bounds, size, targets)
  const x = Math.max(origin, bounds.left) + (native?.horizontal ?? inset)
  const left = x - origin
  const obstacles = []
  targets.add(frame)
  targets.add(anchor)
  for (const el of scope.querySelectorAll(selectors)) {
    if (el === media || el.contains(media) || el.closest('.zen-save')) continue
    const box = el.getBoundingClientRect()
    if (
      box.right <= x - gap ||
      box.left >= x + clearance ||
      box.bottom <= rect.top ||
      box.top >= base
    )
      continue
    if (el.matches('img, svg') && box.height >= rect.height * mediaHeightRatio) continue
    if (
      ((el.matches('[role="button"]') && el.childElementCount) ||
        (playbackSurface && el.matches(playbackSurface))) &&
      box.width >= rect.width - playbackSurfaceTolerance &&
      box.height >= rect.height - playbackSurfaceTolerance
    )
      continue
    if (
      layout.story &&
      box.width >= rect.width * storyTapRatio - playbackSurfaceTolerance &&
      box.top <= rect.top + playbackSurfaceTolerance &&
      box.bottom >= rect.bottom - playbackSurfaceTolerance &&
      el.matches('button, [role="button"], a[href]') &&
      !el.childElementCount &&
      !el.textContent.trim()
    )
      continue
    if (el.matches('span, strong') && !el.textContent.trim()) continue
    targets.add(el)
    if (
      !box.width ||
      !box.height ||
      !el.checkVisibility({
        visibilityProperty: true,
        opacityProperty: !(reserveControls && el.matches(reserveControls)),
      })
    )
      continue
    obstacles.push(box)
  }
  let bottom = Math.max(0, base - bounds.bottom) + (native?.vertical ?? inset)
  if (button.matches('button:hover')) {
    const previous = parseFloat(button.style.bottom)
    if (previous > bottom && base - previous - clearance >= Math.max(rect.top, bounds.top))
      bottom = previous
  }
  for (const box of obstacles.sort((a, b) => b.top - a.top)) {
    if (box.bottom > base - bottom - clearance && box.top < base - bottom + gap) {
      bottom = Math.ceil(base - box.top) + gap
    }
  }
  const hidden =
    base - bottom - clearance < Math.max(rect.top, bounds.top) ||
    x + size > Math.min(rect.right, bounds.right)
  return { left, bottom, hidden, native }
}

const storyPathInterval = 250
let storyTimer

function watchStoryPath(active) {
  if (window.navigation) {
    if (active) window.navigation.addEventListener('currententrychange', scheduleUpdate)
    else window.navigation.removeEventListener('currententrychange', scheduleUpdate)
  } else if (active && !storyTimer) {
    let path = location.pathname
    storyTimer = setInterval(() => {
      if (path !== location.pathname) scheduleUpdate()
      path = location.pathname
    }, storyPathInterval)
  } else if (!active && storyTimer) {
    clearInterval(storyTimer)
    storyTimer = null
  }
}

function update() {
  pending = false
  const frames = new Map()
  for (const media of visible) {
    if (!media.isConnected) {
      visible.delete(media)
      continue
    }
    const frame = frameFor(media)
    if (frame && (!frames.has(frame) || media.tagName === 'VIDEO')) frames.set(frame, media)
  }
  for (const [frame, entry] of buttons) {
    if (frames.get(frame) !== entry.media || !entry.button.isConnected) {
      entry.button.remove()
      buttons.delete(frame)
    }
  }
  let hasStory = false
  for (const [frame, media] of frames) {
    const layout = overlayLayout(frame, media)
    if (layout.story) hasStory = true
    const source = media.src || media.currentSrc || media.poster || ''
    let entry = buttonsByMedia.get(media)
    const previous = entry?.layout.story
    const same =
      previous && layout.story
        ? layout.sameStory(previous, layout.story)
        : previous === layout.story && entry?.source === source
    if (!same) {
      entry?.button.remove()
      entry = { media, button: saveButton(() => downloadMedia(media)) }
      buttonsByMedia.set(media, entry)
    }
    entry.source = source
    entry.layout = layout
    if (buttons.get(frame) === entry) continue
    frame.append(entry.button)
    buttons.set(frame, entry)
  }
  watchStoryPath(hasStory)
  const targets = new Set()
  const positions = new Map()
  for (const [frame, entry] of buttons) {
    positions.set(entry.button, placement(frame, entry, targets))
  }
  for (const el of watched) {
    if (!targets.has(el)) {
      resize.unobserve(el)
      watched.delete(el)
    }
  }
  for (const el of targets) {
    if (!watched.has(el)) {
      resize.observe(el)
      watched.add(el)
    }
  }
  for (const [button, { left, bottom, hidden, native }] of positions) {
    if (native || button.style.getPropertyValue('--anysave-disc')) {
      button.style.setProperty('--anysave-disc', native ? `${native.disc}px` : '')
      button.style.setProperty('--anysave-icon', native ? `${native.icon}px` : '')
      button.style.setProperty('--anysave-surface', native?.color ?? '')
    }
    button.style.left = `${left}px`
    button.style.bottom = `${bottom}px`
    button.style.display = hidden ? 'none' : 'grid'
  }
}

function scheduleUpdate() {
  if (!pending) requestAnimationFrame(update)
  pending = true
}

const observer = new IntersectionObserver(
  (entries) => {
    for (const { target, intersectionRatio } of entries) {
      if (intersectionRatio >= minVisibleRatio) visible.add(target)
      else visible.delete(target)
    }
    scheduleUpdate()
  },
  { threshold: minVisibleRatio },
)

function observe(node) {
  if (node.matches('video,img')) observer.observe(node)
  for (const media of node.querySelectorAll('video,img')) observer.observe(media)
}

for (const stale of document.querySelectorAll('button.zen-save[data-state][aria-live="polite"]')) {
  stale.remove()
}
observe(document.body)
new MutationObserver((records) => {
  for (const record of records) {
    if (record.target.closest?.('.zen-save')) continue
    if (record.type === 'attributes') {
      if (watched.has(record.target) || record.target.matches(controls)) scheduleUpdate()
      continue
    }
    if (
      buttons.size &&
      [...record.addedNodes, ...record.removedNodes].some(
        (node) =>
          (node.nodeType === Node.ELEMENT_NODE && !node.matches('.zen-save')) ||
          (node.nodeType === Node.TEXT_NODE && record.target.matches('span, strong')),
      )
    )
      scheduleUpdate()
    for (const node of record.addedNodes) {
      if (node.nodeType === Node.ELEMENT_NODE && !node.matches('button.zen-save')) observe(node)
    }
    for (const node of record.removedNodes) {
      if (node.nodeType !== Node.ELEMENT_NODE) continue
      if (node.matches('button.zen-save') || [...visible].some((media) => node.contains(media)))
        scheduleUpdate()
    }
  }
}).observe(document.body, {
  childList: true,
  subtree: true,
  attributeFilter: ['class', 'style', 'hidden', 'aria-expanded', 'src', 'poster'],
})
for (const type of ['pointerenter', 'pointerleave']) {
  document.addEventListener(
    type,
    (event) => {
      if (buttons.has(event.target) || event.target.matches?.('button.zen-save')) scheduleUpdate()
    },
    true,
  )
}
document.addEventListener('transitionend', scheduleUpdate, true)
window.addEventListener('resize', scheduleUpdate)
