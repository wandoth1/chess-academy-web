// Painted once, locally. Keep the two elevations and their stone tracery in
// the same proportions (see glazing() in hall.js).
import * as T from '../vendor/three.module.min.js'

const tau = 2 * Math.PI
function canvas(w, h) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

function paint(sheet, repeat = false) {
  const map = new T.CanvasTexture(sheet)
  map.colorSpace = T.SRGBColorSpace
  if (repeat) map.wrapS = map.wrapT = T.RepeatWrapping
  map.anisotropy = 4
  return map
}

function poly(c, pts, fill, stroke, weight = 1) {
  c.beginPath()
  c.moveTo(...pts[0])
  for (let i = 1; i < pts.length; ++i) c.lineTo(...pts[i])
  c.closePath()
  c.fillStyle = fill
  c.fill()
  if (stroke) {
    c.strokeStyle = stroke
    c.lineWidth = weight
    c.stroke()
  }
}

function disk(c, x, y, r, fill, stroke, weight = 1) {
  c.beginPath()
  c.arc(x, y, r, 0, tau)
  c.fillStyle = fill
  c.fill()
  if (stroke) {
    c.strokeStyle = stroke
    c.lineWidth = weight
    c.stroke()
  }
}

function rosette(c, x, y, radius, count, warm) {
  c.save()
  c.translate(x, y)
  c.scale(radius / 100, radius / 100)
  disk(c, 0, 0, 100, '#10213b', '#110f22', 4)
  disk(c, 0, 0, 93, '#1b3471', '#e7aa56', 2)
  const a = tau / count
  for (let i = 0; i < count; ++i) {
    const w = Math.sin(a * .5) * 67
    const light = (i % 2 === 0) === warm
    const fill = light ? '#ffb444' : '#52ace3'
    const edge = light ? '#fff1aa' : '#a9efff'
    c.beginPath()
    c.moveTo(0, -20)
    c.bezierCurveTo(-w * .7, -39, -w * 2, -74, 0, -89)
    c.bezierCurveTo(w * 2, -74, w * .7, -39, 0, -20)
    c.fillStyle = light ? '#9a3927' : '#1248a5'
    c.fill()
    c.lineWidth = 2.4
    c.strokeStyle = edge
    c.stroke()
    poly(c, [[0, -24], [-w * .75, -64], [0, -82], [w * .75, -64]], fill, '#251e40', 2)
    disk(c, 0, -65, w * .43, edge, '#393453', 1.6)
    c.rotate(a / 2)
    disk(c, 0, -85, w * .46, '#ffb34b', '#201c35', 1.5)
    disk(c, 0, -85, w * .21, '#fff0b5')
    c.rotate(a / 2)
  }
  disk(c, 0, 0, 25, '#9e3422', '#fae4a4', 2)
  poly(c, Array.from({length: 24}, (_, i) => {
    const r = i % 2 ? 11 : 22
    return [r * Math.cos(i * tau / 24), r * Math.sin(i * tau / 24)]
  }), '#fff4af')
  disk(c, 0, 0, 10, '#fffce1', '#ec9b2b', 1.5)
  c.restore()
}

function glazing(rand, large, low, grain) {
  const w = large ? 560 : 320, h = large ? 920 : 640
  const factor = low ? .75 : 1.5
  const sheet = canvas(w * factor, h * factor), c = sheet.getContext('2d')
  c.scale(factor, factor)
  c.fillStyle = '#172342'
  c.fillRect(0, 0, w, h)
  const cold = ['#3561ac', '#21417b', '#4b98cb', '#193d84', '#2967c1', '#2368a9', '#1d3056']
  const hot = ['#eba84a', '#f9d782', '#c98037', '#ffedb4', '#b95b24', '#ed8132']
  const pick = a => a[Math.floor(rand() * a.length)]
  const lead = '#151d32'
  function diamonds(x0, y0, x1, y1, dx, dy, amber) {
    let row = 0
    for (let y = y0; y <= y1 + dy; y += dy, ++row) {
      for (let x = x0 - dx * (row % 2); x <= x1 + dx; x += 2 * dx) {
        const fill = pick(rand() < amber ? hot : cold)
        poly(c, [[x, y - dy], [x + dx, y], [x, y + dy], [x - dx, y]], fill, lead, 1.8)
      }
    }
  }
  diamonds(0, 0, w, h, 16, 23, .12)
  const n = large ? 3 : 2
  for (let i = 0; i < n; ++i) {
    const x = w * ((i + .5) / n), half = w / (2 * n) - 7
    const y = large ? 558 : 322
    const rise = large ? 110 : 98
    c.save()
    c.beginPath()
    c.moveTo(x - half, h)
    c.lineTo(x - half, y)
    c.quadraticCurveTo(x - half, y - rise * .57, x, y - rise)
    c.quadraticCurveTo(x + half, y - rise * .57, x + half, y)
    c.lineTo(x + half, h)
    c.closePath()
    c.strokeStyle = '#0c1625'
    c.lineWidth = 14
    c.stroke()
    c.clip()
    c.fillStyle = '#dd9445'
    c.fillRect(x - half, y - rise, 2 * half, h)
    diamonds(x - half, y - rise, x + half, h, 12, 21, i === 1 && large ? .68 : .27)
    for (const dir of [-1, 1]) {
      c.save()
      c.translate(x, 0)
      c.scale(dir, 1)
      c.fillStyle = '#221c2f'
      c.fillRect(half - 18, y, 18, h)
      c.fillStyle = '#ffcb5c'
      c.fillRect(half - 18, y, 3, h)
      for (let j = y; j < h; j += 31) {
        poly(c, [[half - 8, j], [half - 2, j + 15], [half - 8, j + 30],
          [half - 14, j + 15]], j % 2 ? '#f6c26c' : '#7fbcd5')
      }
      c.restore()
    }
    for (let j = 0; j < 3; ++j) {
      const cy = y + 9 + j * ((h - y - 70) / 2.4)
      const r = half - 23
      poly(c, [[x, cy - r * 1.2], [x - r, cy], [x, cy + r * 1.2], [x + r, cy]],
        '#1c4983', '#f6d280', 3)
      rosette(c, x, cy, r * .68, 6, (i + j) % 2 === 0)
    }
    c.restore()
  }
  if (large) {
    rosette(c, 280, 336, 184, 12, true)
    rosette(c, 280, 99, 38, 6, false)
    rosette(c, 67, 453, 51, 6, false)
    rosette(c, 493, 453, 51, 6, false)
  } else {
    rosette(c, 160, 176, 79, 8, false)
    rosette(c, 160, 63, 23, 6, true)
  }
  c.save()
  c.globalAlpha = .38
  c.globalCompositeOperation = 'overlay'
  c.drawImage(grain, 0, 0, w, h)
  c.restore()
  return paint(sheet)
}

// A double gold fillet, embroidered quatrefoils and a crowned warhorse.
// The cloth is folded by the mesh, never by stretching the pattern in 2D.
function heraldry(low, grain) {
  const sheet = canvas(low ? 256 : 512, low ? 512 : 1024)
  const c = sheet.getContext('2d')
  c.scale(sheet.width / 400, sheet.height / 800)
  const wine = '#771427', dark = '#510f21', gold = '#ffce67', line = '#d39342'
  c.fillStyle = wine
  c.fillRect(0, 0, 400, 800)
  for (let j = 0; j < 15; ++j) for (let i = 0; i < 7; ++i) {
    const x = 56 * i + (j % 2) * 28, y = 55 * j
    poly(c, [[x, y - 19], [x - 11, y], [x, y + 19], [x + 11, y]], '#841a2d', '#641123', 1.5)
  }
  for (const x of [10, 371]) {
    c.fillStyle = line
    c.fillRect(x, 0, 19, 800)
    c.fillStyle = dark
    c.fillRect(x + 4, 0, 11, 800)
    for (let y = 10; y < 800; y += 25)
      poly(c, [[x+9.5,y-9], [x+4,y], [x+9.5,y+9], [x+15,y]], gold)
  }
  c.fillStyle = line
  for (const y of [26, 34, 758, 769]) c.fillRect(10, y, 380, 4)
  for (const x of [46, 352]) c.fillRect(x, 0, 2, 800)
  for (const x of [92, 200, 308]) {
    for (const y of [99, 695]) {
      c.save()
      c.translate(x, y)
      for (let j = 0; j < 4; ++j) {
        poly(c, [[0,0], [9,-15], [0,-33], [-9,-15]], line)
        c.rotate(Math.PI / 2)
      }
      disk(c, 0, 0, 7, gold)
      c.restore()
    }
  }
  // Banner shield and crown.
  const path = (fill, stroke, width) => {
    c.fillStyle = fill
    c.fill()
    if (stroke) {
      c.strokeStyle = stroke
      c.lineWidth = width
      c.stroke()
    }
  }
  c.beginPath()
  c.moveTo(68, 252)
  c.quadraticCurveTo(195, 234, 200, 221)
  c.quadraticCurveTo(245, 242, 332, 252)
  c.bezierCurveTo(333, 445, 328, 501, 200, 586)
  c.bezierCurveTo(72, 501, 67, 445, 68, 252)
  path(dark, gold, 8)
  poly(c, [[133,150],[175,181],[200,137],[225,181],[267,150],[240,206],[160,206]], gold)
  for (const [x,y] of [[133,150],[200,137],[267,150]]) disk(c, x, y, 8, gold)
  c.beginPath()
  c.moveTo(126, 478)
  c.bezierCurveTo(117, 419, 189, 416, 197, 364)
  c.lineTo(167, 370)
  c.lineTo(141, 397)
  c.lineTo(109, 389)
  c.lineTo(101, 371)
  c.lineTo(163, 303)
  c.lineTo(159, 262)
  c.lineTo(193, 288)
  c.bezierCurveTo(282, 274, 294, 405, 259, 478)
  c.closePath()
  path(gold)
  poly(c, [[164,317],[189,310],[178,325],[159,326]], dark)
  disk(c, 122, 371, 5, dark)
  poly(c, [[140,332],[168,369],[158,374],[134,340]], dark)
  poly(c, [[146,484],[244,484],[253,499],[137,499]], gold)
  poly(c, [[200,512],[215,532],[200,552],[185,532]], line)
  c.beginPath()
  c.moveTo(218, 304)
  c.quadraticCurveTo(281, 366, 238, 477)
  c.strokeStyle = dark
  c.lineWidth = 7
  c.stroke()
  c.globalCompositeOperation = 'multiply'
  c.globalAlpha = .32
  c.drawImage(grain, 0, 0, 400, 800)
  c.globalAlpha = .12
  for (let x = 0; x < 400; x += 3) c.fillRect(x, 0, 1, 800)
  return paint(sheet)
}

// Blend several scales of limestone grain and pitting. Draw small fields into
// a single canvas once so no noise or procedural work runs in a fragment shader.
function limestone(rand, size) {
  const sheet = canvas(size, size), c = sheet.getContext('2d')
  c.fillStyle = '#d9d9d9'
  c.fillRect(0, 0, size, size)
  for (const [n, opacity] of [[8,.16], [27,.16], [92,.18], [size,.24]]) {
    const field = canvas(n, n), ctx = field.getContext('2d')
    const pixels = ctx.createImageData(n, n)
    for (let k = 0; k < pixels.data.length; k += 4) {
      const value = 110 + rand() * 145
      pixels.data[k] = pixels.data[k+1] = pixels.data[k+2] = value
      pixels.data[k+3] = 255
    }
    ctx.putImageData(pixels, 0, 0)
    c.globalAlpha = opacity
    c.drawImage(field, 0, 0, size, size)
  }
  c.globalAlpha = .38
  c.fillStyle = '#605a51'
  for (let i = 0; i < size * 5; ++i)
    c.fillRect(rand() * size, rand() * size, rand() * 2, rand() * 2)
  return sheet
}

function courses(rand, paving, low, grain) {
  const size = low ? 512 : 1024
  const sheet = canvas(size, size), c = sheet.getContext('2d')
  c.scale(size / 1024, size / 1024)
  c.fillStyle = '#575452'
  c.fillRect(0, 0, 1024, 1024)
  const rows = paving ? 6 : 14, columns = paving ? 6 : 7
  const w = 1024 / columns, h = 1024 / rows
  for (let j = 0; j < rows; ++j) {
    const shift = (j % 2) * w / 2
    let x = -shift
    for (let i = 0; i < columns; ++i) {
      const end = (i === columns - 1 ? 1024 : (i + 1 + .26 * (rand() - .5)) * w) - shift
      const value = Math.floor((paving ? 200 : 205) + 49 * rand())
      const face = 'rgb(' + value + ',' + (value - 2) + ',' + (value - 4) + ')'
      const chip = 1 + 6 * rand()
      for (const offset of x < 0 ? [0,1024] : [0]) {
        const a = x + offset + 1.5, b = end + offset - 1, y = j * h + 1, z = (j + 1)*h - 1
        poly(c, [[a+chip,y],[b-2,y],[b,y+3],[b,z-chip],[b-chip,z],[a+3,z],[a,z-3],[a,y+chip]], face)
        poly(c, [[a,y+chip],[a+chip,y],[b-2,y],[b-8,y+3],[a+5,y+4],[a,z-3]], '#ffffff41')
        poly(c, [[b,y+4],[b,z-chip],[b-chip,z],[a+3,z],[a+8,z-3],[b-4,z-4]], '#2623234a')
        if (chip > 5) poly(c, [[a+2,y+2],[a+chip*2,y+2],[a+9,y+6],[a+5,y+12]], '#29262c6a')
      }
      x = end
    }
  }
  c.globalCompositeOperation = 'multiply'
  c.drawImage(grain, 0, 0, 1024, 1024)
  return paint(sheet, true)
}

export function makeArt(low) {
  let seed = 7521
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const grain = limestone(rand, low ? 256 : 512)
  return {
    wall: courses(rand, false, low, grain),
    paving: courses(rand, true, low, grain),
    limestone: paint(grain, true),
    rose: glazing(rand, true, low, grain),
    lancets: glazing(rand, false, low, grain),
    banner: heraldry(low, grain)
  }
}
