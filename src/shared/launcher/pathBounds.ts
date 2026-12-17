// The box an SVG path's outline covers, worked out from its path data alone,
// as a browser's getBBox gives it: the geometry only, with no stroke. Lines,
// curves and arcs are bounded exactly, by their ends and by where they turn,
// not by their control points.

/** A box as its two corners: [left, top, right, bottom]. */
export type Bounds = [x0: number, y0: number, x1: number, y1: number];

/** How many numbers each command takes, by its letter in lower case. */
const ARITY: Record<string, number> = {
  m: 2,
  l: 2,
  h: 1,
  v: 1,
  c: 6,
  s: 4,
  q: 4,
  t: 2,
  a: 7,
  z: 0,
};

/** The path's commands, each with its numbers. An arc's two flags may be
 *  written without a space between them or what follows, so they are read
 *  one character each. */
function parse(d: string): [string, number[]][] {
  const out: [string, number[]][] = [];
  const number = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/;
  let at = 0;
  const skip = () => {
    while (at < d.length && /[\s,]/.test(d[at])) at += 1;
  };
  skip();
  while (at < d.length) {
    const letter = d[at];
    const arity = ARITY[letter.toLowerCase()];
    if (arity === undefined) throw new Error(`not path data at ${at}: ${d}`);
    at += 1;
    if (arity === 0) {
      out.push([letter, []]);
      skip();
      continue;
    }
    // A command's numbers can repeat, each set another of the same command
    // (after a move, more lines).
    let first = true;
    for (;;) {
      skip();
      if (at >= d.length || !/[\d.+-]/.test(d[at])) break;
      const values: number[] = [];
      for (let index = 0; index < arity; index += 1) {
        skip();
        if (letter.toLowerCase() === 'a' && (index === 3 || index === 4)) {
          if (d[at] !== '0' && d[at] !== '1') {
            throw new Error(`an arc's flag isn't 0 or 1 at ${at}: ${d}`);
          }
          values.push(Number(d[at]));
          at += 1;
          continue;
        }
        const found = number.exec(d.slice(at));
        if (!found) throw new Error(`a number is missing at ${at}: ${d}`);
        values.push(Number(found[0]));
        at += found[0].length;
      }
      const repeat = first
        ? letter
        : letter === 'M'
          ? 'L'
          : letter === 'm'
            ? 'l'
            : letter;
      out.push([repeat, values]);
      first = false;
    }
  }
  return out;
}

/** Where a curve of one axis, given by its points, turns, between its
 *  ends: the roots of its derivative in (0, 1). */
function cubicTurns(p0: number, p1: number, p2: number, p3: number): number[] {
  const a = -p0 + 3 * p1 - 3 * p2 + p3;
  const b = 2 * (p0 - 2 * p1 + p2);
  const c = p1 - p0;
  const roots: number[] = [];
  if (Math.abs(a) < 1e-12) {
    if (Math.abs(b) > 1e-12) roots.push(-c / b);
  } else {
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const root = Math.sqrt(disc);
      roots.push((-b + root) / (2 * a), (-b - root) / (2 * a));
    }
  }
  return roots.filter((t) => t > 0 && t < 1);
}

const cubicAt = (p0: number, p1: number, p2: number, p3: number, t: number) =>
  (1 - t) ** 3 * p0 +
  3 * (1 - t) ** 2 * t * p1 +
  3 * (1 - t) * t ** 2 * p2 +
  t ** 3 * p3;

/** The box `d` covers, or null if it draws nothing. */
export function pathBounds(d: string): Bounds | null {
  let box: Bounds | null = null;
  const add = (x: number, y: number) => {
    box = box
      ? [
          Math.min(box[0], x),
          Math.min(box[1], y),
          Math.max(box[2], x),
          Math.max(box[3], y),
        ]
      : [x, y, x, y];
  };
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  // The last control point, which a smooth curve reflects.
  let controlX = 0;
  let controlY = 0;
  let previous = '';
  // A move is counted only once something is drawn from it.
  let moved = false;
  const from = () => {
    if (moved) {
      add(x, y);
      moved = false;
    }
  };

  const cubic = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    ex: number,
    ey: number,
  ) => {
    from();
    for (const t of cubicTurns(x, x1, x2, ex)) {
      add(cubicAt(x, x1, x2, ex, t), cubicAt(y, y1, y2, ey, t));
    }
    for (const t of cubicTurns(y, y1, y2, ey)) {
      add(cubicAt(x, x1, x2, ex, t), cubicAt(y, y1, y2, ey, t));
    }
    add(ex, ey);
  };

  const quad = (qx: number, qy: number, ex: number, ey: number) =>
    // A quadratic curve is the cubic with its control points two thirds of
    // the way to its own.
    cubic(
      x + (2 / 3) * (qx - x),
      y + (2 / 3) * (qy - y),
      ex + (2 / 3) * (qx - ex),
      ey + (2 / 3) * (qy - ey),
      ex,
      ey,
    );

  const arc = (
    rx: number,
    ry: number,
    turn: number,
    large: number,
    sweep: number,
    ex: number,
    ey: number,
  ) => {
    from();
    rx = Math.abs(rx);
    ry = Math.abs(ry);
    if ((x === ex && y === ey) || rx === 0 || ry === 0) {
      add(ex, ey);
      return;
    }
    // The arc's centre and angles, as the SVG specification works them out
    // from its ends.
    const phi = (turn * Math.PI) / 180;
    const cos = Math.cos(phi);
    const sin = Math.sin(phi);
    const dx = (x - ex) / 2;
    const dy = (y - ey) / 2;
    const x1 = cos * dx + sin * dy;
    const y1 = -sin * dx + cos * dy;
    const grow = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
    if (grow > 1) {
      rx *= Math.sqrt(grow);
      ry *= Math.sqrt(grow);
    }
    const sign = large === sweep ? -1 : 1;
    const top = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
    const under = rx * rx * y1 * y1 + ry * ry * x1 * x1;
    const k = sign * Math.sqrt(Math.max(0, top / under));
    const cx1 = (k * rx * y1) / ry;
    const cy1 = (-k * ry * x1) / rx;
    const cx = cos * cx1 - sin * cy1 + (x + ex) / 2;
    const cy = sin * cx1 + cos * cy1 + (y + ey) / 2;
    const angle = (ux: number, uy: number, vx: number, vy: number) => {
      const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
      return a;
    };
    const start = angle(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry);
    let span = angle(
      (x1 - cx1) / rx,
      (y1 - cy1) / ry,
      (-x1 - cx1) / rx,
      (-y1 - cy1) / ry,
    );
    if (sweep === 0 && span > 0) span -= 2 * Math.PI;
    if (sweep === 1 && span < 0) span += 2 * Math.PI;
    const point = (theta: number) => {
      const px = rx * Math.cos(theta);
      const py = ry * Math.sin(theta);
      add(cos * px - sin * py + cx, sin * px + cos * py + cy);
    };
    // Where the ellipse is furthest out along each axis, and those of
    // them the arc passes.
    const xTurn = Math.atan2(-ry * sin, rx * cos);
    const yTurn = Math.atan2(ry * cos, rx * sin);
    const low = Math.min(start, start + span);
    const high = Math.max(start, start + span);
    for (const base of [xTurn, xTurn + Math.PI, yTurn, yTurn + Math.PI]) {
      for (let lap = -2; lap <= 2; lap += 1) {
        const theta = base + lap * 2 * Math.PI;
        if (theta > low && theta < high) point(theta);
      }
    }
    add(ex, ey);
  };

  for (const [letter, v] of parse(d)) {
    const relative = letter === letter.toLowerCase();
    const ox = relative ? x : 0;
    const oy = relative ? y : 0;
    const kind = letter.toLowerCase();
    let nextControlX = NaN;
    let nextControlY = NaN;
    switch (kind) {
      case 'm':
        x = ox + v[0];
        y = oy + v[1];
        startX = x;
        startY = y;
        moved = true;
        break;
      case 'l':
        from();
        x = ox + v[0];
        y = oy + v[1];
        add(x, y);
        break;
      case 'h':
        from();
        x = ox + v[0];
        add(x, y);
        break;
      case 'v':
        from();
        y = oy + v[0];
        add(x, y);
        break;
      case 'c':
        cubic(ox + v[0], oy + v[1], ox + v[2], oy + v[3], ox + v[4], oy + v[5]);
        nextControlX = ox + v[2];
        nextControlY = oy + v[3];
        x = ox + v[4];
        y = oy + v[5];
        break;
      case 's': {
        const smooth = /[cs]/i.test(previous);
        const x1 = smooth ? 2 * x - controlX : x;
        const y1 = smooth ? 2 * y - controlY : y;
        cubic(x1, y1, ox + v[0], oy + v[1], ox + v[2], oy + v[3]);
        nextControlX = ox + v[0];
        nextControlY = oy + v[1];
        x = ox + v[2];
        y = oy + v[3];
        break;
      }
      case 'q':
        quad(ox + v[0], oy + v[1], ox + v[2], oy + v[3]);
        nextControlX = ox + v[0];
        nextControlY = oy + v[1];
        x = ox + v[2];
        y = oy + v[3];
        break;
      case 't': {
        const smooth = /[qt]/i.test(previous);
        const qx = smooth ? 2 * x - controlX : x;
        const qy = smooth ? 2 * y - controlY : y;
        quad(qx, qy, ox + v[0], oy + v[1]);
        nextControlX = qx;
        nextControlY = qy;
        x = ox + v[0];
        y = oy + v[1];
        break;
      }
      case 'a':
        arc(v[0], v[1], v[2], v[3], v[4], ox + v[5], oy + v[6]);
        x = ox + v[5];
        y = oy + v[6];
        break;
      case 'z':
        x = startX;
        y = startY;
        break;
    }
    controlX = nextControlX;
    controlY = nextControlY;
    previous = letter;
  }
  return box;
}
