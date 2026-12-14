// Game-owned scenery only. SystemUI positions the image and draws all text and controls.
export const points = [[81, 72], [57, 29], [32, 62]] as const

export function artwork(chart: boolean, route: number[], selected: number, showRoute = true) {
  const paper = document.createElement('canvas')
  paper.width = 1440
  paper.height = 810
  const c = paper.getContext('2d')!
  c.scale(14.4, 8.1)
  let seed = 191
  const noise = () => (seed = seed * 16807 % 2147483647) / 2147483647
  function disc(x: number, y: number, r: number, color: string) {
    c.beginPath()
    c.ellipse(x, y, r * 9 / 16, r, 0, 0, 2 * Math.PI)
    c.fillStyle = color
    c.fill()
  }

  if (!chart) {
    // Keep the headland in frame on a portrait canvas.
    c.save()
    if (innerWidth < innerHeight) c.translate(-11, 0)
    const sky = c.createLinearGradient(0, 0, 0, 100)
    for (const [height, color] of [[0,'#263846'], [.36,'#dfa880'], [.54,'#ffe3a9'], [.56,'#658895'], [1,'#122130']] as const)
      sky.addColorStop(height, color)
    c.fillStyle = sky
    c.fillRect(0, 0, 100, 100)
    for (let i = 26; i > 10; i--) disc(73, 42, i, '#ffde9b0b')
    disc(73, 42, 10, '#fff1cd')
    for (let j = 0; j < 5; j++) {
      c.beginPath()
      c.moveTo(0, 57)
      let h = 0
      for (let x = 0; x <= 100; x += .08) {
        h = h * .95 + noise() - .5
        c.lineTo(x, Math.min(57, 30 + j * 6 + Math.sin(.13 * x + j) * 5 + Math.sin(.31 * x) * 2 + h + 24 * Math.exp(-(((x - 73) / 16) ** 2))))
      }
      c.lineTo(100, 57)
      c.fillStyle = ['#966968','#775861','#614e57','#393c49','#212d39'][j]
      c.fill()
    }
    for (let i = 0; i < 2600; i++) {
      const x = noise() * 100, y = 57 + noise() * 43
      c.fillStyle = Math.abs(x - 73) < noise() * (y - 47) * .28 ? '#ffdc93a0' : '#d1e4e82a'
      c.fillRect(x, y, noise() * (y - 49) * .064, noise() * .22)
    }
    for (let i = 0; i < 4; i++) {
      c.fillStyle = i === 3 ? '#091622' : '#21303f'
      c.beginPath()
      c.moveTo(100, 55 + i * 8)
      for (let x = 100; x >= 58 + 6 * i; x -= .2)
        c.lineTo(x, 56 + 9 * i - (x - 57 - i * 6) * (.3 + .15 * i) - noise() * 2)
      c.lineTo(100, 58 + i * 9)
      c.fill()
    }
    // Flock, pier and lantern. The light returns after the last crossing.
    c.fillStyle = '#15202b'
    c.strokeStyle = '#493c3b'
    c.lineWidth = .18
    for (let i = 0; i < 9; i++) {
      const x = 54 + noise() * 16, y = 26 + Math.abs(60 - x) * .6 + noise() * 5
      c.beginPath()
      c.moveTo(x - .7, y - .35)
      c.quadraticCurveTo(x - .3, y - .45, x, y)
      c.quadraticCurveTo(x + .3, y - .55, x + .7, y - .55)
      c.stroke()
    }
    c.fillRect(80.95, 39, 1.2, 12)
    c.fillRect(80.45, 38.5, 2.2, .6)
    c.fillRect(80.7, 36, 1.7, 2.6)
    c.fillRect(81.5, 33, .12, 3)
    c.fillRect(80.35, 35.75, 2.4, .6)
    c.fillRect(80.65, 35, 1.8, .75)
    c.fillRect(81.05, 34.5, 1, .5)
    c.fillStyle = route.length === 3 ? '#fff9d1' : '#ec9451'
    c.fillRect(81.04, 36.6, 1, 1.6)
    c.restore()
    const haze = c.createLinearGradient(0, 30, innerWidth < innerHeight ? 78 : 64, 30)
    haze.addColorStop(0, '#091929ad')
    haze.addColorStop(.45, '#10203187')
    haze.addColorStop(1, '#13243800')
    c.fillStyle = haze
    c.fillRect(0, 0, 100, 100)
  } else {
    c.fillStyle = '#082427'
    c.fillRect(0, 0, 100, 100)
    c.strokeStyle = '#acf3cf66'
    c.lineWidth = .12
    for (let i = 0; i < 24; i++) {
      c.beginPath()
      for (let x = 0; x <= 100; x += .2) {
        c.lineTo(x, i * 4 - 12 + Math.sin(x * .08 + i * .12) * 12 + Math.cos(x * .31 - i * .28) * 3 + Math.cos(x * .93) * .6)
      }
      c.stroke()
    }
    c.fillStyle = '#86cabb20'
    for (let x = 0; x <= 100; x += 5) {
      c.fillRect(x, 0, .08, 100)
      c.fillRect(0, x * 16 / 9, 100, .14)
    }
    if (!showRoute) return paper
    c.beginPath()
    c.moveTo(46, 88)
    for (const i of route) c.lineTo(points[i][0], points[i][1])
    c.lineWidth = .35
    c.strokeStyle = '#7dffc7'
    c.stroke()
    points.forEach(([x, y], i) => {
      if (i === selected) disc(x, y, 7, '#fff49c36')
      disc(x, y, 2.2, route.includes(i) ? '#7dffc7' : '#ffe39e')
      if (!route.includes(i)) disc(x, y, 1.5, '#123438')
    })
  }
  return paper
}
