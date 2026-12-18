// The dot of the logo travels down the page and lights each stop.
// Every .dock is a stop, in page order. Between two stops the dot holds on the first, crosses,
// and holds on the second; a stop is lit while the dot rests on it. The crossing is a route
// planned around every word on the page, so the dot never sits on something you are reading.
(() => {
  const root = document.documentElement
  const traveler = document.querySelector('.traveler')
  const docks = [...document.querySelectorAll('.dock')]
  const still = window.matchMedia('(prefers-reduced-motion: reduce)')
  if (!traveler || docks.length < 2) return

  const mobile = window.matchMedia('(max-width: 860px), (pointer: coarse)')
  const touch = window.matchMedia('(pointer: coarse)')
  const anchors = docks.map(dock => dock.closest('.band-head')?.parentElement || dock.closest('#contact'))
  const marker = () => {
    const stop = document.createElement('span')
    stop.className = 'scroll-stop'
    stop.setAttribute('aria-hidden', 'true')
    return stop
  }
  const markers = docks.map(marker)
  const diameter = parseFloat(getComputedStyle(traveler).width)
  const HOLD = 0.1
  const TRAVEL = 10 // the dot's size on the road, in px: it grows back as it lands
  const CELL = 4 // the grid the routes are planned on, in px
  // How near a word is: beside, around, close, touching. Beside a line of text the dot reads
  // as its bullet, so it keeps that far wherever there is room.
  const KEEP = [TRAVEL / 2 + 44, TRAVEL / 2 + 14, TRAVEL / 2 + 7, TRAVEL / 2 + 2]
  const COST = [1, 1.6, 4, 12, 90] // what a step costs in the open and at each of those distances
  const colors = docks.map((dock) => dock.dataset.color || '#FCFBFB')
  const timeline = typeof ScrollTimeline === 'function' && CSS.supports('animation-range-end: 1px')
    ? new ScrollTimeline({ source: root })
    : null
  const stages = docks.map((dock) => dock.closest('.stage'))
  // A collapsing browser toolbar can resize the viewport without moving any stops.
  const watcher = new ResizeObserver(() => {
    if (document.body.offsetWidth !== width || document.body.offsetHeight !== height) later()
  })
  // A connected house keeps running after the dot moves on, until it is out of sight.
  const asleep = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      // A late "out of sight" must not put out a house the dot has just reached.
      if (!isIntersecting) target.classList.remove('is-awake')
      else if (target.classList.contains('is-lit')) target.classList.add('is-awake')
    }
  })
  const ambience = document.querySelector('.ambience')
  const brandDot = document.querySelector('.brand-dot')
  let glow = colors[0]
  let movement = null
  let width = 0
  let height = 0
  let spots = [] // where each stop is on the page
  let stops = [] // the scroll position at which each stop sits in the middle of the window
  let routes = [] // the way from each stop to the next
  let reading = [] // on a phone, the extra stops where a tall card shows its title first
  let frame = 0
  let lastTime = 0
  let position = 0
  let timer = 0
  let docked = -2

  const smooth = (t) => {
    const k = Math.min(1, Math.max(0, t))
    return k * k * (3 - 2 * k)
  }

  // Everything the dot must not cover, as boxes on the page: each line of text, each logo, each button.
  function words() {
    const boxes = []
    const add = (box) => {
      if (box.width < 1 || box.height < 1) return
      boxes.push([box.left + window.scrollX, box.top + window.scrollY, box.right + window.scrollX, box.bottom + window.scrollY])
    }
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.nodeValue.trim() || node.parentElement.closest('.site-header, .sr-only, script')) continue
      range.selectNodeContents(node)
      for (const box of range.getClientRects()) add(box)
    }
    document.querySelectorAll('main .platforms, main .logo, main img, main .button, main .pill, main .lockup svg, main svg text, main .room')
      .forEach((thing) => add(thing.getBoundingClientRect()))
    return boxes
  }

  // The cheapest way from one stop to the next on a grid where words are expensive (A*),
  // pulled straight wherever a straight line costs no more, with its corners rounded.
  function plan(a, b, boxes) {
    const width = root.clientWidth
    const top = Math.min(a.y, b.y) - 160
    const cols = Math.ceil(width / CELL)
    const rows = Math.ceil((Math.max(a.y, b.y) + 160 - top) / CELL)
    const weight = new Uint8Array(cols * rows)
    const paint = (box, pad, value) => {
      const c0 = Math.max(0, Math.floor((box[0] - pad) / CELL))
      const c1 = Math.min(cols - 1, Math.floor((box[2] + pad) / CELL))
      const r0 = Math.max(0, Math.floor((box[1] - pad - top) / CELL))
      const r1 = Math.min(rows - 1, Math.floor((box[3] + pad - top) / CELL))
      for (let r = r0; r <= r1; r += 1) {
        for (let c = c0; c <= c1; c += 1) if (weight[r * cols + c] < value) weight[r * cols + c] = value
      }
    }
    for (const box of boxes) {
      KEEP.forEach((pad, k) => paint(box, pad, k + 1))
    }
    // The edges of the window count as words, so the dot stays whole and rides the middle of a margin.
    for (const x of [0, width]) KEEP.slice(2).forEach((pad, k) => paint([x, top, x, top + rows * CELL], pad - 2, k + 3))

    const cell = (p) => {
      const c = Math.min(cols - 1, Math.max(0, Math.floor(p.x / CELL)))
      const r = Math.min(rows - 1, Math.max(0, Math.floor((p.y - top) / CELL)))
      return r * cols + c
    }
    const from = cell(a)
    const to = cell(b)
    const toC = to % cols
    const toR = (to - toC) / cols
    const reached = new Float32Array(cols * rows).fill(Infinity)
    const came = new Int32Array(cols * rows).fill(-1)
    const done = new Uint8Array(cols * rows)
    const heap = [] // pairs [estimate, cell], smallest estimate first
    const push = (f, k) => {
      let i = heap.length
      heap.push([f, k])
      while (i > 0) {
        const up = (i - 1) >> 1
        if (heap[up][0] <= heap[i][0]) break
        ;[heap[up], heap[i]] = [heap[i], heap[up]]
        i = up
      }
    }
    const pop = () => {
      const first = heap[0]
      const last = heap.pop()
      if (heap.length) {
        heap[0] = last
        let i = 0
        for (;;) {
          const l = 2 * i + 1
          const r = l + 1
          let low = i
          if (l < heap.length && heap[l][0] < heap[low][0]) low = l
          if (r < heap.length && heap[r][0] < heap[low][0]) low = r
          if (low === i) break
          ;[heap[low], heap[i]] = [heap[i], heap[low]]
          i = low
        }
      }
      return first[1]
    }
    reached[from] = 0
    push(0, from)
    while (heap.length) {
      const k = pop()
      if (k === to) break
      if (done[k]) continue
      done[k] = 1
      const c = k % cols
      const r = (k - c) / cols
      for (let dr = -1; dr <= 1; dr += 1) {
        for (let dc = -1; dc <= 1; dc += 1) {
          const nc = c + dc
          const nr = r + dr
          if ((!dr && !dc) || nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue
          const n = nr * cols + nc
          if (done[n]) continue
          const g = reached[k] + (dr && dc ? Math.SQRT2 : 1) * COST[weight[n]]
          if (g >= reached[n]) continue
          reached[n] = g
          came[n] = k
          const x = Math.abs(nc - toC)
          const y = Math.abs(nr - toR)
          push(g + Math.max(x, y) + (Math.SQRT2 - 1) * Math.min(x, y), n)
        }
      }
    }

    const cells = []
    for (let k = to; k !== -1; k = came[k]) cells.push(k)
    cells.reverse()
    const raw = cells.map((k) => ({ x: ((k % cols) + 0.5) * CELL, y: top + (Math.floor(k / cols) + 0.5) * CELL, g: reached[k] }))
    raw[0] = { x: a.x, y: a.y, g: 0 }
    raw[raw.length - 1] = { x: b.x, y: b.y, g: raw[raw.length - 1].g }

    const at = (x, y) => weight[cell({ x, y })]
    // What a straight line between two points would cost, on the same scale as the search.
    const straight = (p, q) => {
      const length = Math.hypot(q.x - p.x, q.y - p.y)
      const steps = Math.max(1, Math.ceil(length / (CELL / 2)))
      let cost = 0
      for (let s = 1; s <= steps; s += 1) cost += COST[at(p.x + ((q.x - p.x) * s) / steps, p.y + ((q.y - p.y) * s) / steps)]
      return (cost * length) / steps / CELL
    }
    const turns = [raw[0]]
    let anchor = 0
    for (let j = 2; j < raw.length; j += 1) {
      if (straight(raw[anchor], raw[j]) > raw[j].g - raw[anchor].g + 0.5) {
        anchor = j - 1
        turns.push(raw[anchor])
      }
    }
    turns.push(raw[raw.length - 1])

    // Round each turn, as far as it stays off the words.
    const points = [turns[0]]
    for (let i = 1; i < turns.length - 1; i += 1) {
      const [p, v, n] = [turns[i - 1], turns[i], turns[i + 1]]
      const before = Math.hypot(p.x - v.x, p.y - v.y)
      const after = Math.hypot(n.x - v.x, n.y - v.y)
      const limit = Math.max(at(v.x, v.y), 1)
      let bend = []
      for (let reach = Math.min(56, before / 2, after / 2); reach > 6 && !bend.length; reach /= 2) {
        const s = { x: v.x + ((p.x - v.x) * reach) / before, y: v.y + ((p.y - v.y) * reach) / before }
        const e = { x: v.x + ((n.x - v.x) * reach) / after, y: v.y + ((n.y - v.y) * reach) / after }
        for (let t = 0; t <= 1.001; t += 0.125) {
          const u = 1 - t
          bend.push({ x: u * u * s.x + 2 * u * t * v.x + t * t * e.x, y: u * u * s.y + 2 * u * t * v.y + t * t * e.y })
        }
        if (bend.some((q) => at(q.x, q.y) > limit)) bend = []
      }
      points.push(...(bend.length ? bend : [v]))
    }
    points.push(turns[turns.length - 1])

    const along = [0]
    for (let i = 1; i < points.length; i += 1) {
      along.push(along[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y))
    }
    return { points, along }
  }

  // The point a share of the way along a route.
  function place(route, share) {
    const { points, along } = route
    const target = share * along[along.length - 1]
    let i = 1
    while (i < along.length - 1 && along[i] < target) i += 1
    const span = along[i] - along[i - 1] || 1
    const t = Math.min(1, Math.max(0, (target - along[i - 1]) / span))
    return { x: points[i - 1].x + (points[i].x - points[i - 1].x) * t, y: points[i - 1].y + (points[i].y - points[i - 1].y) * t }
  }

  // Where a card's text sits just under the header, for the stops that are inside a card.
  function titleStop(i) {
    const copy = docks[i].closest('.station')?.querySelector('.station-copy')
    return copy ? copy.getBoundingClientRect().top + window.scrollY - 88 : null
  }

  // Touch momentum and the traveling dot share one set of stops.
  function touchStop(spot, i, viewport) {
    if (i === 0) return 0
    const center = spot.y - viewport / 2
    const title = titleStop(i)
    if (title !== null) {
      // The drawing is whole when the dot lights it. A card taller than the window
      // loses its title under the header here; measure() gives that one a stop of its own.
      const whole = stages[i].getBoundingClientRect().bottom + window.scrollY - viewport + 24
      return Math.max(whole, Math.min(center, title))
    }
    if (docks[i].matches('.stop')) return spot.y - Math.max(140, viewport * 0.4)

    const actions = anchors[i]?.querySelector('.actions')?.getBoundingClientRect()
    if (!actions) return center
    return Math.max(center, Math.min(spot.y - 88, actions.bottom + window.scrollY - viewport + 24))
  }

  function measure() {
    width = document.body.offsetWidth
    height = document.body.offsetHeight
    const viewport = window.innerHeight
    const last = Math.max(0, root.scrollHeight - viewport)
    spots = docks.map((dock) => {
      const box = dock.getBoundingClientRect()
      return { x: box.left + box.width / 2 + window.scrollX, y: box.top + box.height / 2 + window.scrollY, size: box.width }
    })
    stops = spots.map((spot, i) => {
      const top = touch.matches ? touchStop(spot, i, viewport) : spot.y - viewport / 2
      return Math.round(Math.min(last, Math.max(0, top)))
    })
    for (let i = 1; i < stops.length; i += 1) stops[i] = Math.max(stops[i], stops[i - 1] + 1)
    if (touch.matches) {
      // Direct navigation should land on the same point as a swipe.
      const offsets = anchors.map((target, i) => target && target.getBoundingClientRect().top + window.scrollY - stops[i])
      markers.forEach((marker, i) => {
        marker.style.top = `${stops[i]}px`
        anchors[i]?.style.setProperty('--stop-offset', `${offsets[i]}px`)
      })
      if (!markers[0].isConnected) document.body.append(...markers)
      // A tall card is read first, then lit: its title stops under the header one swipe earlier.
      reading.forEach((stop) => stop.remove())
      reading = stops.flatMap((stop, i) => {
        const title = titleStop(i)
        if (title === null || stop - title <= 24 || title <= stops[i - 1] + 24) return []
        const extra = marker()
        extra.style.top = `${Math.round(title)}px`
        return [extra]
      })
      document.body.append(...reading)
    } else {
      markers.forEach((stop) => stop.remove())
      reading.forEach((stop) => stop.remove())
      reading = []
    }
    const boxes = words()
    routes = spots.slice(0, -1).map((spot, i) => plan(spot, spots[i + 1], boxes))
    movement?.cancel()
    movement = timeline && mobile.matches ? animateRoute() : null
    position = window.scrollY
    draw(position)
  }

  // Layout settles in bursts (fonts, a note opening, the window being dragged): plan once it is quiet.
  function later() {
    clearTimeout(timer)
    timer = setTimeout(measure, 120)
  }

  // Short ramps at the ends keep most of a phone swipe at a steady speed.
  function glide(t) {
    const ramp = 0.15
    if (t < ramp) return t * t / (2 * ramp * (1 - ramp))
    if (t > 1 - ramp) return 1 - (1 - t) ** 2 / (2 * ramp * (1 - ramp))
    return (t - ramp / 2) / (1 - ramp)
  }

  function transformAt(i, t) {
    const eased = mobile.matches ? glide(t) : smooth(t)
    const at = place(routes[i], eased)
    // Small on the road, the size of the stop as it leaves one and lands on the next.
    const size = eased < 0.5
      ? spots[i].size + (TRAVEL - spots[i].size) * smooth(eased / 0.16)
      : spots[i + 1].size + (TRAVEL - spots[i + 1].size) * smooth((1 - eased) / 0.16)
    return `translate3d(${at.x}px, ${at.y}px, 0) translate(-50%, -50%) scale(${size / diameter})`
  }

  // Give the compositor the path once, in document pixels. A toolbar resize
  // must not stretch the route to a different fraction of the page.
  function animateRoute() {
    const frames = []
    const end = stops[stops.length - 1]
    for (let i = 0; i < routes.length; i += 1) {
      const span = stops[i + 1] - stops[i]
      const travel = span * (1 - 2 * HOLD)
      const steps = Math.ceil(travel / 8)
      for (let step = 0; step <= steps; step += 1) {
        const t = step / steps
        const y = stops[i] + span * HOLD + travel * t
        frames.push({ offset: y / end, transform: transformAt(i, t) })
      }
    }
    frames.unshift({ offset: 0, transform: frames[0].transform })
    frames.push({ offset: 1, transform: frames[frames.length - 1].transform })
    return traveler.animate(frames, { timeline, rangeEnd: `${end}px`, fill: 'both' })
  }

  // Crossfade two static gradients instead of repainting the viewport every frame.
  function setGlow(color) {
    if (color === glow) return
    glow = color
    brandDot.style.fill = color
    const front = ambience.classList.toggle('show-front')
    ambience.style.setProperty(front ? '--front' : '--back', color)
  }

  function draw(y) {
    let i = 0
    while (i < stops.length - 2 && y >= stops[i + 1]) i += 1
    const progress = Math.min(1, Math.max(0, (y - stops[i]) / (stops[i + 1] - stops[i])))
    const hold = mobile.matches ? HOLD : 0.2
    const t = Math.min(1, Math.max(0, (progress - hold) / (1 - 2 * hold)))
    if (!movement) traveler.style.transform = transformAt(i, t)

    const now = t === 0 ? i : t === 1 ? i + 1 : -1
    if (now === docked) return
    docked = now
    // The halo is the light a stop gives; on the name itself the dot only waits.
    traveler.classList.toggle('is-docked', now >= 0 && Boolean(stages[now]))
    stages.forEach((stage, k) => stage && stage.classList.toggle('is-lit', k === now))
    if (stages[now]?.matches('.is-alive')) stages[now].classList.add('is-awake')
    traveler.style.backgroundColor = now >= 0 ? colors[now] : colors[0]
    if (now >= 0) setGlow(colors[now])
  }

  function tick(time) {
    frame = 0
    const target = window.scrollY
    const delta = target - position
    // Ease along the measured path, never across the words inside a bend.
    // Limit the lag on fast flicks and snap to the final position at rest.
    if (mobile.matches && Math.abs(delta) > 0.25) {
      const elapsed = lastTime ? time - lastTime : 16
      const lag = Math.min(Math.abs(delta) * Math.exp(-elapsed / 45), window.innerHeight * 0.16)
      position = target - Math.sign(delta) * lag
      lastTime = time
      request()
    } else {
      position = target
      lastTime = 0
    }
    draw(position)
  }

  function request() {
    if (movement) draw(window.scrollY)
    else if (!frame) frame = requestAnimationFrame(tick)
  }

  function start() {
    root.classList.add('has-traveler')
    measure()
    window.addEventListener('scroll', request, { passive: true })
    mobile.addEventListener('change', later)
    touch.addEventListener('change', later)
    watcher.observe(document.body)
    document.querySelectorAll('.is-alive').forEach((stage) => asleep.observe(stage))
  }

  function stop() {
    root.classList.remove('has-traveler')
    setGlow(colors[0])
    stages.forEach((stage) => stage && stage.classList.remove('is-lit', 'is-awake'))
    asleep.disconnect()
    window.removeEventListener('scroll', request)
    mobile.removeEventListener('change', later)
    touch.removeEventListener('change', later)
    markers.forEach((stop) => stop.remove())
    reading.forEach((stop) => stop.remove())
    reading = []
    movement?.cancel()
    movement = null
    cancelAnimationFrame(frame)
    frame = 0
    lastTime = 0
    watcher.disconnect()
    clearTimeout(timer)
    docked = -2
  }

  // Reduce Motion: no travelling dot. Every stop keeps its own dot and stays lit.
  if (!still.matches) start()
  still.addEventListener('change', () => (still.matches ? stop() : start()))
})()
