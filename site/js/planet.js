// One canvas that shows the planet as a globe or as a flat map, drawn from the simulation's own grid.
// Angles are in degrees outside this file. `zoom` 1 fits the whole planet.

import { heightAt, around, direction, place, SIZE } from './grid.js';
import { PLANET_V, PLANET_F, AIR_V, AIR_F, RIVER_V, RIVER_F } from './shaders.js';

export const RADIUS = 3185.5;
const TAN = .3, RAD = Math.PI / 180, SPACING = .01719;
const add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const clamp = (v, low, high) => Math.max(low, Math.min(high, v));
const turn = a => ((a + 180) % 360 + 360) % 360 - 180;
const still = matchMedia('(prefers-reduced-motion: reduce)');
export const calm = () => still.matches;

export const supported = () => {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return Boolean(gl) && 'DecompressionStream' in globalThis && 'Worker' in globalThis;
  } catch { return false; }
};

export class Planet {
  constructor(canvas, options = {}) {
    Object.assign(this, { canvas, lat: 12, lon: 20, zoom: 1, tilt: 0, heading: 0, flat: false, spin: 0, quality: 1, listeners: [], width: 1, height: 1 });
    this.options = { fit: .9, at: [.5, .5], touch: 'all', hover: false, ...options };
    this.look = { relief: 0, bed: 0, shade: 14, exact: 0, grid: 0, wire: 0, contour: 0, coast: 0, edges: 0, lakes: 0, blend: 0, air: 1, lit: 0, night: .012,
      whole: 1, snow: 0, kind: 0, rivers: 1, ink: [.16, .40, .58], sun: [1, 0, 0], selected: -1, pointed: -1 };
    Object.assign(this, { lat: options.lat ?? 12, lon: options.lon ?? 20, spin: options.spin ?? 0 });
    this.aim = { lat: this.lat, lon: this.lon, zoom: 1, tilt: 0, heading: 0 };
    this.stored = {}; // Everything that has to be sent again when the graphics context is lost.
    this.seen = true;
    this.times = [];
  }

  /** `world` is the result of `ground()` in cells.js. */
  start(world) {
    this.world = world;
    const gl = this.gl = this.canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL 2 is not available');
    this.setup();
    this.canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; });
    this.canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.setup(); for (const [k, v] of Object.entries(this.stored)) this.send(k, v); this.draw(); });
    new ResizeObserver(() => this.resize()).observe(this.canvas);
    new IntersectionObserver(([e]) => { this.seen = e.isIntersecting; if (this.seen) this.draw(); }).observe(this.canvas);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.draw(); });
    addEventListener('pageshow', () => this.draw());
    this.control();
    this.resize();
  }

  // Graphics objects

  setup() {
    const gl = this.gl, { tris, tiles } = this.world.grid;
    const program = (v, f) => {
      const p = gl.createProgram();
      for (const [type, source] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) {
        const s = gl.createShader(type);
        gl.shaderSource(s, source);
        gl.compileShader(s);
        gl.attachShader(p, s);
      }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost())
        throw new Error(gl.getProgramInfoLog(p) + gl.getAttachedShaders(p).map(s => gl.getShaderInfoLog(s)).join('\n'));
      const at = {};
      for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) { const u = gl.getActiveUniform(p, i); at[u.name] = [gl.getUniformLocation(p, u.name), u.type]; }
      return { p, at };
    };
    const buffer = data => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; };
    this.programs = { planet: program(PLANET_V, PLANET_F), air: program(AIR_V, AIR_F), river: program(RIVER_V, RIVER_F) };
    this.textures = {};
    this.send('cells', [this.world.data, 1280]);
    const blank = new Float32Array(4 * 256 * 192), clear = new Uint8Array(4 * 256 * 192);
    for (const k of ['first', 'second']) if (!this.stored[k]) this.send(k, [blank, 256]);
    for (const k of ['paint', 'rim']) if (!this.stored[k]) this.send(k, [clear, 256]);
    if (!this.stored.scale) this.send('scale', [new Uint8Array(1024), 256]);

    // Each triangle of the grid is drawn as one small patch, split further when relief is seen up close.
    const ids = buffer(tris);
    this.patches = [1, 2, 3, 4, 6, 8].map(k => {
      const corners = [], index = [], at = (i, j) => i * (2 * k + 3 - i) / 2 + j;
      for (let i = 0; i <= k; i++) for (let j = 0; j <= k - i; j++) corners.push(i / k, j / k, (k - i - j) / k);
      for (let i = 0; i < k; i++) for (let j = 0; j < k - i; j++) {
        index.push(at(i, j), at(i + 1, j), at(i, j + 1));
        if (j < k - i - 1) index.push(at(i + 1, j), at(i + 1, j + 1), at(i, j + 1));
      }
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      buffer(new Float32Array(corners));
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(index), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribDivisor(1, 1);
      return { k, vao, count: index.length };
    });
    this.ids = ids;
    this.tiles = Array.from({ length: tiles.length / 6 }, (_, i) => tiles.subarray(6 * i, 6 * i + 6));

    this.quad = gl.createVertexArray();
    gl.bindVertexArray(this.quad);
    buffer(new Float32Array([-1, -1, 3, -1, -1, 3]));
    const corner = gl.getAttribLocation(this.programs.air.p, 'corner');
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);

    this.ribbon = gl.createVertexArray();
    gl.bindVertexArray(this.ribbon);
    buffer(new Float32Array([0, -1, 1, -1, 0, 1, 1, 1]));
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.stream = buffer(new Float32Array(9));
    for (const [i, size, from] of [[1, 4, 0], [2, 4, 16], [3, 1, 32]]) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, 36, from);
      gl.vertexAttribDivisor(i, 1);
    }
    gl.bindVertexArray(null);
  }

  /** Sends one table to the graphics card: `cells`, `paint`, `rim`, `first`, `second`, `scale` or `rivers`. */
  send(name, value) {
    this.stored[name] = value;
    const gl = this.gl;
    if (!gl || this.lost) return;
    if (name === 'rivers') {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.stream);
      gl.bufferData(gl.ARRAY_BUFFER, value, gl.STATIC_DRAW);
      return this.draw();
    }
    const [data, width] = value, float = data instanceof Float32Array, smooth = name === 'scale' ? gl.LINEAR : gl.NEAREST;
    this.textures[name] ??= gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.textures[name]);
    gl.texImage2D(gl.TEXTURE_2D, 0, float ? gl.RGBA32F : gl.RGBA8, width, data.length / 4 / width, 0, gl.RGBA, float ? gl.FLOAT : gl.UNSIGNED_BYTE, data);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, smooth], [gl.TEXTURE_MAG_FILTER, smooth], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    this.draw();
  }

  // Camera

  resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    this.width = w; this.height = h;
    this.options.place?.(this);
    this.paint(); // At once: a resized canvas is empty until it is drawn again.
    this.draw();
  }

  /** Distance from the ground at zoom 1, in planet radii. */
  get far() { return 1 / Math.sin(Math.atan(this.options.fit * Math.min(this.width, this.height) / this.height * TAN)) - 1; }
  get most() { return this.flat ? 40 : this.far / .045; }
  get steepest() { return this.flat ? 0 : 72 * clamp((this.zoom - 1.1) / 2.2, 0, 1); }
  /** Size of one CSS pixel at the centre, in radians along the ground. */
  get step() { return this.flat ? this.sheet.high * 2 / this.height : 2 * this.far / this.zoom * TAN / this.height; }
  get sheet() {
    const high = Math.max(Math.PI / 2, Math.PI * this.height / this.width) / this.zoom;
    return { high: high * 1.02, wide: high * 1.02 * this.width / this.height };
  }

  view() {
    const up = direction(this.lat, this.lon), east = unit([-up[1], up[0], 0]), north = cross(up, east), h = this.heading * RAD, t = Math.min(this.tilt, this.steepest) * RAD;
    const forward = add(north.map(v => v * Math.cos(h)), east, Math.sin(h)), right = cross(forward, up), { relief, bed } = this.look;
    const lift = s => { const g = heightAt(this.world.grid, this.world.data, ...s, this.near ?? 0); this.near = g.cell; return 1 + relief * (bed ? g.height : g.surface) / RADIUS / 1000; };
    const focus = up.map(v => v * (relief ? lift(up) : 1)), far = this.far / this.zoom;
    let eye = add(add(focus, up, far * Math.cos(t)), forward, -far * Math.sin(t));
    if (relief) { // Never below the ground.
      const r = Math.hypot(...eye), least = lift(unit(eye)) + .012;
      if (r < least) eye = eye.map(v => v * least / r);
    }
    const ahead = unit(add(focus, eye, -1)), side = t ? unit(cross(ahead, add(up, forward, 1e-3))) : right, above = cross(side, ahead);
    const [cx, cy] = this.options.at, high = Math.hypot(...eye);
    const n = Math.max(.002, (high - 1) * .35 - (relief ? .05 : 0)), f = high + 1.1;
    return { eye, ahead, right: side, up: above, lens: [this.height / this.width / TAN, 1 / TAN, 2 * cx - 1, 1 - 2 * cy], planes: [(f + n) / (f - n), -2 * f * n / (f - n)], forward };
  }

  /** The point under a pixel, as a direction from the centre, or null. */
  ray(x, y) {
    if (this.flat) {
      const { high, wide } = this.sheet, lat = this.lat * RAD - (y / this.height * 2 - 1) * high, lon = this.lon * RAD + (x / this.width * 2 - 1) * wide;
      return Math.abs(lat) < Math.PI / 2 && Math.abs(lon - this.lon * RAD) <= Math.PI ? direction(lat / RAD, lon / RAD) : null;
    }
    const v = this.now ?? this.view(), u = (x / this.width * 2 - 1 - v.lens[2]) / v.lens[0], w = (1 - y / this.height * 2 - v.lens[3]) / v.lens[1];
    const d = unit(add(add(v.ahead, v.right, u), v.up, w)), b = dot(v.eye, d), cc = dot(v.eye, v.eye), { relief, bed } = this.look;
    const hit = r => { const q = b * b - cc + r * r; return q < 0 ? null : add(v.eye, d, -b - Math.sqrt(q)); };
    if (!relief) { const p = hit(1); return p && unit(p); }
    // March down to the raised ground.
    const top = 1 + relief * 6500 / RADIUS / 1000, start = Math.sqrt(Math.max(0, b * b - cc + top * top));
    let cell = this.near ?? 0, s = Math.max(0, -b - start), end = -b + start, last = s;
    if (b * b - cc + top * top < 0) return null;
    const below = t => { const p = add(v.eye, d, t), r = Math.hypot(...p), n = p.map(c => c / r), g = heightAt(this.world.grid, this.world.data, ...n, cell); cell = g.cell;
      return r < 1 + relief * (bed ? g.height : g.surface) / RADIUS / 1000 ? n : null; };
    for (let i = 0; i < 160 && s < end; i++, s += (end - Math.max(0, -b - start)) / 160) {
      if (!below(s)) { last = s; continue; }
      for (let k = 0; k < 14; k++) { const m = (last + s) / 2; if (below(m)) s = m; else last = m; }
      return below(s);
    }
    return null;
  }
  pick(x, y) {
    const p = this.ray(x, y);
    if (!p) return null;
    const g = heightAt(this.world.grid, this.world.data, ...p, this.near ?? 0), [lat, lon] = place(p);
    this.near = g.cell;
    return { lat, lon, ...g };
  }
  cellAt(lat, lon) { return around(this.world.grid, ...direction(lat, lon), 0)[0]; }

  /** Where a direction lies on the canvas, in CSS pixels. */
  project(p, height = 0) {
    if (this.flat) {
      const [lat, lon] = place(p), { high, wide } = this.sheet, x = turn(lon - this.lon) * RAD / wide, y = (lat - this.lat) * RAD / high;
      return { x: (x + 1) / 2 * this.width, y: (1 - y) / 2 * this.height, front: Math.abs(x) < 1.02 && Math.abs(y) < 1.02, depth: 0 };
    }
    const v = this.now, q = p.map(c => c * (1 + this.look.relief * height / RADIUS / 1000)), d = add(q, v.eye, -1), w = dot(d, v.ahead);
    const x = dot(d, v.right) / w * v.lens[0] + v.lens[2], y = dot(d, v.up) / w * v.lens[1] + v.lens[3];
    return { x: (x + 1) / 2 * this.width, y: (1 - y) / 2 * this.height, front: w > 0 && dot(p, v.eye) > .995 && Math.abs(x) < 1.1 && Math.abs(y) < 1.1, depth: w };
  }

  // Movement

  /** Moves the camera. Anything left out stays as it is. */
  fly(to, seconds = 1.1) {
    const goal = { ...this.aim, ...to }, from = { lat: this.lat, lon: this.lon, zoom: this.zoom, tilt: this.tilt, heading: this.heading };
    goal.zoom = clamp(goal.zoom, this.options.least ?? .7, this.most);
    goal.lat = clamp(goal.lat, -89, 89);
    this.aim = goal;
    this.glide = null;
    if (calm() || !seconds) { Object.assign(this, goal); this.trip = null; this.limit(); return this.draw(); }
    const far = Math.acos(clamp(dot(direction(from.lat, from.lon), direction(goal.lat, goal.lon)), -1, 1));
    this.trip = { from, goal, at: 0, seconds: seconds * (1 + far * .6), dip: far * .35 };
    this.draw();
  }
  limit() {
    this.zoom = clamp(this.zoom, this.options.least ?? .7, this.most);
    this.lat = clamp(this.lat, -89, 89);
    if (this.flat) { const room = Math.max(0, Math.PI / 2 - this.sheet.high) / RAD; this.lat = clamp(this.lat, -room, room); }
    this.lon = turn(this.lon);
    this.tilt = clamp(this.tilt, 0, 72);
    this.heading = turn(this.heading);
  }
  pan(dx, dy) {
    const h = this.heading * RAD, s = this.step / RAD, x = dx * Math.cos(h) + dy * Math.sin(h), y = dy * Math.cos(h) - dx * Math.sin(h);
    this.lat += y * s;
    this.lon -= x * s / Math.max(.15, this.flat ? 1 : Math.cos(this.lat * RAD));
    this.limit();
  }
  /** Zooms while the ground under the pointer stays where it is. */
  closer(by, x = this.width * this.options.at[0], y = this.height * this.options.at[1]) {
    const before = this.zoom;
    this.zoom = clamp(this.zoom * by, this.options.least ?? .7, this.most);
    const part = 1 - before / this.zoom;
    this.now = null;
    this.pan((this.width * this.options.at[0] - x) * part * this.zoom / before * .92, (this.height * this.options.at[1] - y) * part * this.zoom / before * .92);
  }

  control() {
    const c = this.canvas, down = new Map(), { touch, wheel = true } = this.options;
    let moved = 0, speed = [0, 0], last = 0, wide = 0, angle = 0, middle = null;
    const at = e => { const b = c.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    const stop = () => { this.trip = null; this.glide = null; this.held = true; this.aim = {}; };
    c.addEventListener('contextmenu', e => { if (this.options.tilts !== false) e.preventDefault(); });
    c.addEventListener('pointerdown', e => {
      if (e.pointerType === 'touch' && touch === 'side' && e.isPrimary === false) return;
      c.setPointerCapture(e.pointerId);
      down.set(e.pointerId, at(e));
      if (down.size === 1) moved = 0;
      speed = [0, 0]; wide = 0;
      c.classList.add('held');
      stop();
    });
    c.addEventListener('pointermove', e => {
      const [x, y] = at(e), from = down.get(e.pointerId);
      if (!from) { if (e.pointerType !== 'touch') this.options.hover?.(this.pick(x, y), e); return; }
      const [dx, dy] = [x - from[0], y - from[1]];
      down.set(e.pointerId, [x, y]);
      moved += Math.hypot(dx, dy);
      if (down.size === 1) {
        if ((e.buttons === 2 || e.shiftKey || e.ctrlKey) && this.options.tilts !== false && !this.flat) { this.heading = turn(this.heading + dx * .3); this.tilt = clamp(Math.min(this.tilt, this.steepest) - dy * .3, 0, this.steepest); }
        else {
          this.pan(dx, dy);
          const dt = Math.max(8, e.timeStamp - last);
          speed = [speed[0] * .6 + dx / dt * .4 * 16, speed[1] * .6 + dy / dt * .4 * 16];
        }
        last = e.timeStamp;
      } else if (down.size === 2 && !this.options.fixed) {
        const [[ax, ay], [bx, by]] = [...down.values()], gap = Math.hypot(bx - ax, by - ay), a = Math.atan2(by - ay, bx - ax), m = [(ax + bx) / 2, (ay + by) / 2];
        if (wide) {
          this.closer(gap / wide, ...m);
          this.pan(m[0] - middle[0], m[1] - middle[1]);
          if (!this.flat && this.options.tilts !== false) this.heading = turn(this.heading - turn((a - angle) / RAD));
        }
        wide = gap; angle = a; middle = m;
      }
      this.draw();
    });
    const up = e => {
      if (!down.delete(e.pointerId)) return;
      wide = 0;
      if (down.size) return;
      c.classList.remove('held');
      this.held = false;
      if (e.type === 'pointerup' && moved < 6) this.options.click?.(this.pick(...at(e)), e);
      else if (!calm() && Math.hypot(...speed) > .6 && e.timeStamp - last < 60) { this.glide = speed; this.draw(); }
      this.draw();
    };
    for (const t of ['pointerup', 'pointercancel']) c.addEventListener(t, up);
    c.addEventListener('pointerleave', () => this.options.hover?.(null));
    if (wheel) c.addEventListener('wheel', e => {
      e.preventDefault();
      this.trip = null; this.glide = null;
      const by = Math.exp(-clamp(e.deltaY * (e.deltaMode ? 30 : 1), -240, 240) * .0017);
      this.pull = { by: (this.pull?.by ?? 1) * by, at: at(e) };
      this.draw();
    }, { passive: false });
    c.addEventListener('dblclick', e => { if (this.options.fixed) return; const p = this.pick(...at(e)); if (p) this.fly({ ...this.pose(), lat: p.lat, lon: p.lon, zoom: this.zoom * 2 }); });
    c.addEventListener('keydown', e => {
      const go = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }[e.key];
      if (this.options.fixed && !go) return;
      if (go) { this.trip = null; if (e.shiftKey && !this.flat && !this.options.fixed) { this.heading += go[0] / 6; this.tilt = clamp(this.tilt + go[1] / 10, 0, this.steepest); } else this.pan(...go); }
      else if (e.key === '+' || e.key === '=') this.fly({ ...this.pose(), zoom: this.zoom * 1.4 }, .3);
      else if (e.key === '-') this.fly({ ...this.pose(), zoom: this.zoom / 1.4 }, .3);
      else if (e.key === 'Home') this.fly({ ...this.pose(), zoom: 1, tilt: 0, heading: 0 });
      else return;
      e.preventDefault();
      this.draw();
    });
  }
  pose() { return { lat: this.lat, lon: this.lon, zoom: this.zoom, tilt: this.tilt, heading: this.heading }; }

  // Drawing

  draw() {
    if (this.asked || !this.gl) return;
    this.asked = requestAnimationFrame(now => {
      this.asked = 0;
      if (!this.seen || document.hidden) { this.before = 0; return; }
      const gap = this.before ? now - this.before : 16, dt = Math.min(.1, gap / 1000), busy = this.advance(dt);
      this.before = busy ? now : 0;
      if (busy) this.judge(gap);
      this.paint(busy && this.quality < 1 ? this.quality : 1);
      if (busy) this.draw(); else this.times.length = 0;
    });
  }

  /** One step of every movement. Returns whether there is more to come. */
  advance(dt) {
    let busy = false;
    const t = this.trip;
    if (t) {
      t.at = Math.min(1, t.at + dt / t.seconds);
      const s = t.at * t.at * (3 - 2 * t.at), e = t.at < 1, g = t.goal, f = t.from;
      const a = direction(f.lat, f.lon), b = direction(g.lat, g.lon), angle = Math.acos(clamp(dot(a, b), -1, 1));
      [this.lat, this.lon] = angle < 1e-4 ? [g.lat, g.lon] : place(add(a.map(v => v * Math.sin((1 - s) * angle) / Math.sin(angle)), b, Math.sin(s * angle) / Math.sin(angle)));
      this.zoom = Math.exp(Math.log(f.zoom) * (1 - s) + Math.log(g.zoom) * s - t.dip * Math.sin(Math.PI * s));
      this.tilt = f.tilt + (g.tilt - f.tilt) * s;
      this.heading = f.heading + turn(g.heading - f.heading) * s;
      if (!e) this.trip = null;
      this.limit();
      busy = true;
    }
    if (this.pull) {
      const left = Math.log(this.pull.by), part = calm() ? left : left * Math.min(1, dt * 14);
      this.closer(Math.exp(part), ...this.pull.at);
      this.pull = Math.abs(left - part) > .002 ? { by: Math.exp(left - part), at: this.pull.at } : null;
      busy = true;
    }
    if (this.glide) {
      const [x, y] = this.glide, k = dt * 60;
      this.pan(x * k, y * k);
      this.glide = Math.hypot(x, y) > .15 ? [x * .93 ** k, y * .93 ** k] : null;
      busy = true;
    }
    if (this.spin && !this.held && !calm()) { this.lon = turn(this.lon - this.spin * dt); busy = true; }
    for (const f of this.listeners) if (f.step?.(dt)) busy = true;
    return busy;
  }

  /** Fewer pixels while moving when the computer cannot keep up, and all of them again at rest. */
  judge(gap) {
    if (gap > 250) return; // A page in the background, not a slow computer.
    this.times.push(gap);
    if (this.times.length < 24) return;
    const middle = this.times.sort((a, b) => a - b)[12];
    this.times.length = 0;
    this.pace = middle;
    if (middle > 24 && this.quality > .4) this.quality *= .8;
    else if (middle < 13 && this.quality < 1) this.quality = Math.min(1, this.quality * 1.12);
  }

  paint(quality = 1) {
    const gl = this.gl;
    if (!gl || this.lost || gl.isContextLost()) return;
    const dots = Math.min(devicePixelRatio || 1, this.options.dots ?? 2) * quality, w = Math.max(1, Math.round(this.width * dots)), h = Math.max(1, Math.round(this.height * dots));
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    const look = this.look, v = this.now = this.view(), { high, wide } = this.sheet, flat = this.flat;
    let sun = look.sun;
    if (look.follow) sun = direction(this.lat * .4 + look.follow[0], this.lon + look.follow[1]); // The planet turns under a sun that stays put.
    if (!look.lit && !flat) sun = unit(add(add(v.eye.map(c => c / Math.hypot(...v.eye)), v.right, -.62), v.up, .5));
    const all = { ...v, sun, air: look.lit ? look.air : .42, lit: look.lit, flatten: flat ? 1 : 0, turn: 0, sheet: [this.lat * RAD, this.lon * RAD, high, wide], size: [w, h],
      relief: flat ? 0 : look.relief, bed: look.bed, shade: look.relief && !flat ? Math.max(look.relief, 4) : look.shade, exact: look.exact, grid: look.grid, wire: look.wire,
      contour: look.contour, coast: look.coast, lakes: look.lakes, edges: look.edges * Math.min(dots, 2), blend: look.blend, night: look.night, whole: look.whole, snow: look.snow, kind: look.kind,
      marked: [look.selected, look.pointed], cellsize: SPACING / this.step, pearl: [.94, .92, .89], signal: [1, .353, .122], ink: look.ink,
      width: clamp(.35 + .0011 / this.step * 1.35, .5, 7) * dots * look.rivers };
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.DEPTH_TEST);

    if (!flat) {
      this.use('air', all);
      gl.bindVertexArray(this.quad);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.CULL_FACE);
    }
    const copies = flat ? [-1, 0, 1].filter(k => Math.abs(k) * 2 * Math.PI - Math.PI < wide + .05 || !k) : [0];
    const dense = all.relief ? Math.ceil(clamp(all.cellsize / 9, 1, 8)) : flat && all.cellsize < 12 ? 2 : 1, patch = this.patches.find(p => p.k >= dense);
    const planet = this.use('planet', all);
    gl.bindVertexArray(patch.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ids);
    const runs = this.visible(v, all.relief);
    this.drawn = 0;
    for (const k of copies) {
      gl.uniform1f(planet.at.turn[0], k);
      for (const [first, count] of runs) {
        gl.vertexAttribIPointer(1, 4, gl.UNSIGNED_SHORT, 8, first * 8);
        gl.drawElementsInstanced(gl.TRIANGLES, patch.count, gl.UNSIGNED_SHORT, 0, count);
        this.drawn += count * patch.k ** 2;
      }
    }
    gl.disable(gl.CULL_FACE);
    if (look.rivers && this.stored.rivers && !look.bed) {
      const river = this.use('river', all);
      gl.bindVertexArray(this.ribbon);
      for (const k of copies) {
        gl.uniform1f(river.at.turn[0], k);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.stored.rivers.length / 9);
      }
    }
    gl.bindVertexArray(null);
    this.painted = (this.painted ?? 0) + 1;
    for (const f of this.listeners) f(this);
  }

  use(name, values) {
    const gl = this.gl, program = this.programs[name];
    gl.useProgram(program.p);
    let unit_ = 0;
    for (const [k, [at, type]] of Object.entries(program.at)) {
      const v = values[k];
      if (type === gl.SAMPLER_2D) { gl.activeTexture(gl.TEXTURE0 + unit_); gl.bindTexture(gl.TEXTURE_2D, this.textures[k]); gl.uniform1i(at, unit_++); }
      else if (type === gl.FLOAT) gl.uniform1f(at, Number(v));
      else if (type === gl.FLOAT_VEC2) gl.uniform2fv(at, v);
      else if (type === gl.FLOAT_VEC3) gl.uniform3fv(at, v);
      else if (type === gl.FLOAT_VEC4) gl.uniform4fv(at, v);
      else if (type === gl.INT_VEC2) gl.uniform2iv(at, v);
      else gl.uniform1i(at, v);
    }
    return program;
  }

  /** Tiles in sight, as runs of triangles. */
  visible(v, relief) {
    const runs = [], high = Math.hypot(...v.eye), horizon = Math.acos(Math.min(1, 1 / high)) + (relief ? Math.acos(1 / (1 + relief * 6500 / RADIUS / 1000)) : 0);
    const edge = [Math.hypot(1, (1 + Math.abs(v.lens[2])) / v.lens[0]), Math.hypot(1, (1 + Math.abs(v.lens[3])) / v.lens[1])], { high: a, wide: b } = this.sheet;
    for (const [x, y, z, r, first, count] of this.tiles) {
      if (this.flat) {
        const [lat, lon] = place([x, y, z]), room = r / Math.max(.02, Math.cos(Math.min(Math.PI / 2, Math.abs(lat * RAD) + r)));
        if (Math.abs(lat - this.lat) * RAD > a + r || (room < Math.PI && Math.abs(turn(lon - this.lon)) * RAD > b + room && b < Math.PI)) continue;
      } else {
        const c = (x * v.eye[0] + y * v.eye[1] + z * v.eye[2]) / high;
        if (Math.acos(clamp(c, -1, 1)) > horizon + r) continue;
        const d = [x - v.eye[0], y - v.eye[1], z - v.eye[2]], w = dot(d, v.ahead), size = 2 * Math.sin(r / 2) * 1.1 + relief * .0022;
        if (Math.abs(dot(d, v.right)) - w * (1 + Math.abs(v.lens[2])) / v.lens[0] > size * edge[0] || Math.abs(dot(d, v.up)) - w * (1 + Math.abs(v.lens[3])) / v.lens[1] > size * edge[1]) continue;
      }
      const last = runs.at(-1);
      if (last && last[0] + last[1] === first) last[1] += count; else runs.push([first, count]);
    }
    return runs;
  }
}

/** Ribbons along the recorded flow. `straight` joins cell centres; otherwise the bends are rounded off. */
export function ribbons({ grid: g, data }, geo, straight) {
  const out = [], at = c => [g.pos[3 * c], g.pos[3 * c + 1], g.pos[3 * c + 2]], upstream = new Map();
  const lift = p => { const u = unit(p); return [...u, heightAt(g, data, ...u, near).height]; };
  let near = 0;
  for (let c = 0; c < g.n; c++) if (geo.river[c]) { const r = geo.receiver[c]; if (r !== 65535) (upstream.get(r) ?? upstream.set(r, []).get(r)).push(c); }
  const push = (a, b, order) => out.push(...a, ...b, order);
  for (let c = 0; c < g.n; c++) {
    if (!geo.river[c] || geo.receiver[c] === 65535) continue;
    const r = geo.receiver[c], a = at(c), wet = geo.water[r] !== 1, o = geo.river[c];
    near = c;
    // A river ends where the drawn shore is.
    const dc = data[SIZE * c + 10], dr = data[SIZE * r + 10], end = wet ? add(a.map(v => v * (1 - dc / (dc - dr))), at(r), dc / (dc - dr)) : add(a, at(r)).map(v => v / 2);
    if (straight) { push(lift(a), lift(wet ? end : at(r)), o); continue; }
    const sources = upstream.get(c) ?? [];
    if (!sources.length) push(lift(a), lift(end), o);
    for (const u of sources) {
      const from = add(at(u), a).map(v => v / 2), steps = 5;
      let last = lift(from);
      for (let i = 1; i <= steps; i++) {
        const t = i / steps, next = lift(add(add(from.map(v => v * (1 - t) ** 2), a, 2 * t * (1 - t)), end, t * t));
        push(last, next, geo.river[u] + (o - geo.river[u]) * t);
        last = next;
      }
    }
  }
  return new Float32Array(out);
}
