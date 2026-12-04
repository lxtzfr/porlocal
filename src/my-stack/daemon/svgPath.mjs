// FILE GENERATED - DO NOT EDIT: copied from my-stack (daemon) by `my-stack update`; edit it in the my-stack repo.
// SVG path data (`d`) to absolute moves, lines and cubic Béziers: what GDI+ draws (the tray host) with no SVG parser.
// Quadratic curves and elliptical arcs become cubics; each subpath is one figure.

/**
 * `['M', x, y]`, `['L', x, y]`, `['C', x1, y1, x2, y2, x, y]` or `['Z']`.
 * @typedef {['M', number, number] | ['L', number, number] | ['C', number, number, number, number, number, number] | ['Z']} Segment
 */

/** A circle as path data (Tabler draws dots and rings with `<circle>`). */
export const circle = (/** @type {number} */ cx, /** @type {number} */ cy, /** @type {number} */ r) =>
  `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`

const round = (/** @type {number} */ n) => Math.round(n * 1000) / 1000

/**
 * The figures of path data `d`, every coordinate absolute and rounded to 1/1000.
 * @param {string} d
 * @returns {Segment[][]}
 */
export function pathFigures(d) {
  const tokens = d.match(/[a-zA-Z]|[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g) ?? []
  let i = 0
  /** @type {Segment[][]} */
  const figures = []
  /** @type {Segment[] | null} */
  let figure = null
  let [x, y, startX, startY] = [0, 0, 0, 0]
  // Reflected control points for S and T.
  /** @type {[number, number] | null} */
  let lastCubic = null
  /** @type {[number, number] | null} */
  let lastQuad = null
  let command = ''

  const isNumber = () => i < tokens.length && !/^[a-zA-Z]$/.test(tokens[i] ?? '')
  const num = () => {
    if (!isNumber()) throw new Error(`path "${d}": number expected, got "${tokens[i] ?? 'the end'}"`)
    return Number(tokens[i++])
  }
  // Arc flags may be written without separators (`a1 1 0 011 1`): one digit each.
  const flag = () => {
    const token = tokens[i] ?? ''
    if (token === '0' || token === '1') {
      i++
      return token === '1'
    }
    if (/^[01]/.test(token)) {
      tokens[i] = token.slice(1)
      return token[0] === '1'
    }
    throw new Error(`path "${d}": arc flag expected, got "${token}"`)
  }
  const ensureFigure = () => {
    if (!figure) {
      figure = [['M', round(x), round(y)]]
      figures.push(figure)
      startX = x
      startY = y
    }
    return figure
  }
  const lineTo = (/** @type {number} */ nx, /** @type {number} */ ny) => {
    ensureFigure().push(['L', round(nx), round(ny)])
    ;[x, y] = [nx, ny]
  }
  const cubicTo = (/** @type {number[]} */ [x1, y1, x2, y2, nx, ny]) => {
    ensureFigure().push(['C', round(x1 ?? 0), round(y1 ?? 0), round(x2 ?? 0), round(y2 ?? 0), round(nx ?? 0), round(ny ?? 0)])
    lastCubic = [x2 ?? 0, y2 ?? 0]
    ;[x, y] = [nx ?? 0, ny ?? 0]
  }

  while (i < tokens.length) {
    if (!isNumber()) command = tokens[i++] ?? ''
    else if (!command) throw new Error(`path "${d}": starts without a command`)
    const rel = command === command.toLowerCase()
    const ox = rel ? x : 0
    const oy = rel ? y : 0
    const upper = command.toUpperCase()
    /** @type {[number, number] | null} */
    let cubicCtrl = null
    /** @type {[number, number] | null} */
    let quadCtrl = null
    switch (upper) {
      case 'M': {
        x = ox + num()
        y = oy + num()
        figure = [['M', round(x), round(y)]]
        figures.push(figure)
        ;[startX, startY] = [x, y]
        // Further pairs after a move are lines.
        command = rel ? 'l' : 'L'
        break
      }
      case 'L':
        lineTo(ox + num(), oy + num())
        break
      case 'H':
        lineTo(ox + num(), y)
        break
      case 'V':
        lineTo(x, oy + num())
        break
      case 'C': {
        const p = [ox + num(), oy + num(), ox + num(), oy + num(), ox + num(), oy + num()]
        cubicTo(p)
        cubicCtrl = lastCubic
        break
      }
      case 'S': {
        const [rx, ry] = lastCubic ? [2 * x - lastCubic[0], 2 * y - lastCubic[1]] : [x, y]
        cubicTo([rx, ry, ox + num(), oy + num(), ox + num(), oy + num()])
        cubicCtrl = lastCubic
        break
      }
      case 'Q':
      case 'T': {
        /** @type {[number, number]} */
        const control = upper === 'Q' ? [ox + num(), oy + num()] : lastQuad ? [2 * x - lastQuad[0], 2 * y - lastQuad[1]] : [x, y]
        const [qx, qy] = control
        const [nx, ny] = [ox + num(), oy + num()]
        cubicTo([x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), nx + (2 / 3) * (qx - nx), ny + (2 / 3) * (qy - ny), nx, ny])
        quadCtrl = [qx, qy]
        break
      }
      case 'A': {
        const [rx, ry, angle] = [num(), num(), num()]
        const [large, sweep] = [flag(), flag()]
        const [nx, ny] = [ox + num(), oy + num()]
        const curves = arcToCubics(x, y, rx, ry, angle, large, sweep, nx, ny)
        if (curves === null) lineTo(nx, ny)
        else for (const c of curves) cubicTo(c)
        break
      }
      case 'Z':
        if (figure) {
          figure.push(['Z'])
          figure = null
        }
        ;[x, y] = [startX, startY]
        break
      default:
        throw new Error(`path "${d}": unknown command "${command}"`)
    }
    lastCubic = cubicCtrl
    lastQuad = quadCtrl
  }
  return figures
}

/**
 * An SVG arc (endpoint form) as cubics of at most 90° each (SVG 1.1 F.6.5); null when it is a straight line (a radius
 * of 0), [] when it goes nowhere.
 * @returns {number[][] | null}
 */
function arcToCubics(
  /** @type {number} */ x1,
  /** @type {number} */ y1,
  /** @type {number} */ rx,
  /** @type {number} */ ry,
  /** @type {number} */ angleDeg,
  /** @type {boolean} */ large,
  /** @type {boolean} */ sweep,
  /** @type {number} */ x2,
  /** @type {number} */ y2,
) {
  if (x1 === x2 && y1 === y2) return []
  rx = Math.abs(rx)
  ry = Math.abs(ry)
  if (!rx || !ry) return null
  const phi = (angleDeg * Math.PI) / 180
  const [cos, sin] = [Math.cos(phi), Math.sin(phi)]
  const [dx, dy] = [(x1 - x2) / 2, (y1 - y2) / 2]
  const x1p = cos * dx + sin * dy
  const y1p = -sin * dx + cos * dy
  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry)
  if (lambda > 1) {
    rx *= Math.sqrt(lambda)
    ry *= Math.sqrt(lambda)
  }
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p
  const coef = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / den))
  const cxp = (coef * rx * y1p) / ry
  const cyp = (-coef * ry * x1p) / rx
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2
  const cy = sin * cxp + cos * cyp + (y1 + y2) / 2
  const angle = (/** @type {number} */ ux, /** @type {number} */ uy, /** @type {number} */ vx, /** @type {number} */ vy) =>
    Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)
  const theta = angle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry)
  let delta = angle((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry)
  if (!sweep && delta > 0) delta -= 2 * Math.PI
  if (sweep && delta < 0) delta += 2 * Math.PI
  const n = Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI / 2) - 1e-9))
  const step = delta / n
  const k = (4 / 3) * Math.tan(step / 4)
  const point = (/** @type {number} */ t) => [cx + rx * cos * Math.cos(t) - ry * sin * Math.sin(t), cy + rx * sin * Math.cos(t) + ry * cos * Math.sin(t)]
  const tangent = (/** @type {number} */ t) => [-rx * cos * Math.sin(t) - ry * sin * Math.cos(t), -rx * sin * Math.sin(t) + ry * cos * Math.cos(t)]
  const curves = []
  for (let s = 0; s < n; s++) {
    const [t1, t2] = [theta + s * step, theta + (s + 1) * step]
    const [ax, ay] = point(t1)
    const [bx, by] = point(t2)
    const [tax, tay] = tangent(t1)
    const [tbx, tby] = tangent(t2)
    curves.push([ax + k * tax, ay + k * tay, bx - k * tbx, by - k * tby, bx, by])
  }
  // The last point is the given endpoint exactly, not a float near it.
  const last = curves[curves.length - 1]
  if (last) [last[4], last[5]] = [x2, y2]
  return curves
}
