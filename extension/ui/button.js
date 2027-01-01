const startedDurationMs = 2000
const errorDurationMs = 5000
const states = {
  idle: ['Download', 'M12 3v12m-5-5 5 5 5-5M4 15v4q0 2 2 2h12q2 0 2-2v-4'],
  busy: ['Looking up media', 'M12 3a9 9 0 1 1-9 9'],
  started: ['Download started', 'M4 12l5 5L20 6'],
  error: ['Download unavailable. Click to retry', 'M12 4v10m0 5v.2'],
}

const problems = {
  E01: 'Media unavailable. Click to retry.',
  E02: 'Selection unclear. Reopen the item and retry.',
  E03: 'Media link expired or missing. Reload the page.',
  E04: 'Access denied. Check your access on the site.',
  E05: 'Could not combine video and audio. Click to retry.',
  E06: 'Download not confirmed. Check browser downloads.',
  E07: 'Extension disconnected. Reload the page.',
  E08: 'No supported story file. Open the story directly and retry.',
}

function setButtonState(button, state, code) {
  const [description, path] = states[state]
  const label = code ? `${code}: ${problems[code]}` : description
  button.title = label
  button.dataset.state = state
  button.setAttribute('aria-label', label)
  button.setAttribute('aria-busy', String(state === 'busy'))
  button.querySelector('path').setAttribute('d', path)
}

function saveButton(download) {
  const button = document.createElement('button')
  button.className = 'zen-save'
  button.type = 'button'
  button.setAttribute('aria-live', 'polite')
  const ns = 'http://www.w3.org/2000/svg'
  const icon = document.createElementNS(ns, 'svg')
  icon.setAttribute('viewBox', '0 0 24 24')
  icon.setAttribute('aria-hidden', 'true')
  icon.append(document.createElementNS(ns, 'path'))
  button.append(icon)
  setButtonState(button, 'idle')
  let timer
  for (const name of ['pointerdown', 'mousedown', 'dblclick', 'keydown', 'keyup']) {
    button.addEventListener(name, (event) => event.stopPropagation())
  }
  button.addEventListener('click', async (event) => {
    event.preventDefault()
    event.stopPropagation()
    if (!event.isTrusted || ['busy', 'started'].includes(button.dataset.state)) return
    if (button.dataset.state === 'error' && event.detail > 1) return
    clearTimeout(timer)
    setButtonState(button, 'busy')
    try {
      await download()
      setButtonState(button, 'started')
    } catch (error) {
      setButtonState(button, 'error', Object.hasOwn(problems, error?.code) ? error.code : 'E01')
    }
    timer = setTimeout(
      () => setButtonState(button, 'idle'),
      button.dataset.state === 'started' ? startedDurationMs : errorDurationMs,
    )
  })
  return button
}
