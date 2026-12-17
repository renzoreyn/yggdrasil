// One canvas that shows the planet as a globe or as a flat map, drawn by a single fragment shader.
// Latitude and longitude are in degrees. `zoom` 1 fits the whole planet.

const VERTEX = `#version 300 es
in vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 size, centre, view;   // pixels, pixels, (lat, lon) in radians
uniform float radius, flat_, mix_, glow, mute;
uniform sampler2D before, after;
out vec4 colour;
const float PI = 3.141592653589793;

vec3 map(vec2 ll) {
  // Two copies of the longitude that jump at different places, so that the seam never picks a blurred mip level.
  float turn = ll.y / (2. * PI) + .5, a = fract(turn), b = fract(turn + .5) - .5;
  float u = fwidth(a) < fwidth(b) + 1e-4 ? a : b;
  vec2 uv = vec2(u, .5 - ll.x / PI);
  return mix(texture(before, uv).rgb, texture(after, uv).rgb, mix_);
}

void main() {
  vec2 at = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y) - centre;
  if (flat_ > .5) {
    vec2 ll = vec2(view.x - at.y / radius, view.y + at.x / radius);
    vec3 c = map(ll);
    colour = abs(ll.x) > PI / 2. ? vec4(0.) : vec4(c * .94, 1.);
    return;
  }
  vec2 q = at / radius;
  float d = dot(q, q);
  float edge = 1.5 / radius;
  float r = sqrt(d);
  float air = glow * exp(-max(r - 1., 0.) * 22.) * .30;
  vec3 sky = vec3(.42, .58, .82) * air;
  if (r > 1. + edge) { colour = vec4(sky, air); return; }
  vec3 n = vec3(q.x, -q.y, sqrt(max(0., 1. - d)));
  float s = sin(view.x), k = cos(view.x);
  vec3 w = vec3(n.x, n.y * k + n.z * s, n.z * k - n.y * s);
  vec3 c = map(vec2(asin(clamp(w.y, -1., 1.)), view.y + atan(w.x, w.z)));
  c = mix(c, vec3(dot(c, vec3(.3, .59, .11))) * vec3(.93, .98, 1.06), mute) * (1. - mute * .35);
  float sun = dot(n, normalize(vec3(-.55, .5, .72)));
  float light = mix(1., .10 + .98 * smoothstep(-.25, .85, sun), glow);
  float rim = pow(1. - n.z, 3.) * .32 * glow * smoothstep(-.3, .6, sun);
  c = c * light + vec3(.42, .58, .82) * rim;
  float cover = 1. - smoothstep(1. - edge, 1. + edge, r);
  colour = vec4(c * cover + sky * (1. - cover), cover + air * (1. - cover));
}`;

const RAD = Math.PI / 180;
const wrap = lon => ((lon + 540) % 360 + 360) % 360 - 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export class Planet {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.options = { fit: .92, at: [.5, .5], shade: 1, mute: 0, most: 9, wheel: false, ...options };
    this.lat = options.lat ?? 12;
    this.lon = options.lon ?? 20;
    this.zoom = 1;
    this.flat = false;
    this.spin = options.spin ?? 0;
    this.mix = 1;
    this.textures = new Map();
    this.listeners = [];
    const gl = this.gl = canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: true });
    if (gl) this.setUp();
    else { // No WebGL 2: a still, flat map that keeps its layers, places and readout.
      canvas.before(this.still = Object.assign(new Image(), { className: 'still', alt: '' }));
      this.flat = true;
    }
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.after = null; });
    canvas.addEventListener('webglcontextrestored', () => { this.textures.clear(); this.setUp(); if (this.url) this.show(this.url); });
    new ResizeObserver(() => this.resize()).observe(canvas);
    new IntersectionObserver(([e]) => { this.visible = e.isIntersecting; this.draw(); }).observe(canvas);
    this.controls();
    this.resize();
  }

  setUp() {
    const gl = this.gl, program = gl.createProgram();
    for (const [kind, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
      const shader = gl.createShader(kind);
      gl.shaderSource(shader, text);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const corner = gl.getAttribLocation(program, 'p');
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    this.at = Object.fromEntries(['size', 'centre', 'view', 'radius', 'flat_', 'mix_', 'glow', 'mute', 'before', 'after']
      .map(n => [n, gl.getUniformLocation(program, n)]));
    gl.uniform1i(this.at.before, 0);
    gl.uniform1i(this.at.after, 1);
  }

  async texture(url) {
    if (!this.textures.has(url)) this.textures.set(url, (async () => {
      const image = new Image();
      image.src = url;
      await image.decode();
      const gl = this.gl, t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      const sharp = gl.getExtension('EXT_texture_filter_anisotropic');
      if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 8);
      return t;
    })());
    return this.textures.get(url);
  }

  async show(url) {
    const asked = this.asked = {};
    this.url = url;
    if (this.still) { this.still.src = url; this.after = url; this.draw(); return; }
    const next = await this.texture(url);
    if (this.asked !== asked) return;
    this.before = this.after ?? next;
    this.after = next;
    this.mix = this.before === next || calm() ? 1 : 0;
    this.draw();
  }

  resize() {
    const ratio = Math.min(devicePixelRatio || 1, 2), box = this.canvas.getBoundingClientRect();
    this.width = box.width;
    this.height = box.height;
    this.ratio = ratio;
    this.canvas.width = Math.max(1, Math.round(box.width * ratio));
    this.canvas.height = Math.max(1, Math.round(box.height * ratio));
    this.limit();
    if (this.after) { this.paint(); for (const f of this.listeners) f(this); } // Resizing clears the canvas, so paint before the next frame.
    this.draw();
  }

  /** CSS pixels for one radian at the centre of the view. */
  get scale() {
    const fit = this.options.fit;
    return this.zoom * (this.flat
      ? Math.min(this.width / (2 * Math.PI), this.height / Math.PI)
      : Math.min(this.width, this.height) / 2 * fit);
  }

  get middle() { return this.flat ? [this.width / 2, this.height / 2] : [this.width * this.options.at[0], this.height * this.options.at[1]]; }

  limit() {
    if (this.still) { this.flat = true; this.zoom = 1; this.lat = this.lon = 0; return; }
    this.zoom = clamp(this.zoom, 1, this.options.most);
    this.lon = wrap(this.lon);
    const room = this.flat ? Math.max(0, 90 - this.height / 2 / this.scale / RAD) : 85;
    this.lat = clamp(this.lat, -room, room);
  }

  project(lat, lon) {
    const [x, y] = this.middle, r = this.scale, d = wrap(lon - this.lon) * RAD;
    if (this.flat) return { x: x + d * r, y: y - (lat - this.lat) * RAD * r, front: true };
    const f = lat * RAD, c = this.lat * RAD;
    const px = Math.cos(f) * Math.sin(d), up = Math.sin(f), out = Math.cos(f) * Math.cos(d);
    return { x: x + px * r, y: y - (up * Math.cos(c) - out * Math.sin(c)) * r, front: up * Math.sin(c) + out * Math.cos(c) > .06 };
  }

  pick(px, py) {
    const [x, y] = this.middle, r = this.scale, dx = (px - x) / r, dy = (y - py) / r;
    if (this.flat) {
      const lat = this.lat + dy / RAD;
      return Math.abs(lat) > 90 || Math.abs(dx) > Math.PI + 1e-6 ? null : { lat, lon: wrap(this.lon + dx / RAD) };
    }
    const d = dx * dx + dy * dy;
    if (d > 1) return null;
    const z = Math.sqrt(1 - d), s = Math.sin(this.lat * RAD), c = Math.cos(this.lat * RAD);
    return { lat: Math.asin(clamp(dy * c + z * s, -1, 1)) / RAD, lon: wrap(this.lon + Math.atan2(dx, z * c - dy * s) / RAD) };
  }

  controls() {
    const el = this.canvas, held = new Map();
    let pinch = 0;
    const spot = e => { const b = el.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    el.addEventListener('pointerdown', e => {
      if (!this.flat && !this.pick(...spot(e))) return;
      el.setPointerCapture(e.pointerId);
      held.set(e.pointerId, spot(e));
      this.held = true;
      el.classList.add('held');
    });
    el.addEventListener('pointermove', e => {
      const was = held.get(e.pointerId);
      if (!was) return;
      const now = spot(e);
      if (held.size === 1) {
        const turn = 1 / this.scale / RAD;
        this.lon -= (now[0] - was[0]) * turn / (this.flat ? 1 : Math.max(.35, Math.cos(this.lat * RAD)));
        this.lat += (now[1] - was[1]) * turn;
      }
      held.set(e.pointerId, now);
      if (held.size === 2) {
        const [a, b] = [...held.values()], gap = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (pinch) this.zoom *= gap / pinch;
        pinch = gap;
      }
      this.limit();
      this.draw();
    });
    const up = e => {
      held.delete(e.pointerId);
      pinch = 0;
      if (!held.size) { this.held = false; el.classList.remove('held'); this.draw(); }
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('dblclick', e => { const at = this.pick(...spot(e)); if (at) this.fly(at.lat, at.lon, this.zoom * 2); });
    if (this.options.wheel) el.addEventListener('wheel', e => {
      if (!e.ctrlKey && !e.metaKey && document.activeElement !== el) return; // The page keeps scrolling until the map is in use.
      e.preventDefault();
      this.zoom *= Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0015));
      this.limit();
      this.draw();
    }, { passive: false });
    el.addEventListener('keydown', e => {
      const step = 8 / this.zoom, move = { ArrowLeft: [0, -step], ArrowRight: [0, step], ArrowUp: [step, 0], ArrowDown: [-step, 0] }[e.key];
      if (move) { this.lat += move[0]; this.lon += move[1]; }
      else if (e.key === '+' || e.key === '=') this.zoom *= 1.3;
      else if (e.key === '-') this.zoom /= 1.3;
      else return;
      e.preventDefault();
      this.limit();
      this.draw();
    });
  }

  fly(lat, lon, zoom = this.zoom) {
    const from = [this.lat, this.lon, this.zoom], by = [lat - this.lat, wrap(lon - this.lon), clamp(zoom, 1, this.options.most) / this.zoom];
    if (calm()) { [this.lat, this.lon, this.zoom] = [lat, lon, zoom]; this.limit(); this.draw(); return; }
    const began = performance.now();
    this.flight = now => {
      const t = clamp((now - began) / 1100, 0, 1), e = t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
      [this.lat, this.lon, this.zoom] = [from[0] + by[0] * e, from[1] + by[1] * e, from[2] * by[2] ** e];
      this.limit();
      if (t === 1) this.flight = null;
    };
    this.draw();
  }

  draw() {
    if (this.frame || !this.after || this.visible === false) return;
    this.frame = requestAnimationFrame(now => {
      this.frame = 0;
      const gap = Math.min(50, now - (this.last ?? now));
      this.last = now;
      const turning = this.spin && !this.still && !this.held && !this.flight && !calm();
      if (turning) this.lon = wrap(this.lon + this.spin * gap / 1000);
      if (this.flight && !this.held) this.flight(now); else this.flight = null;
      if (this.mix < 1) this.mix = Math.min(1, this.mix + gap / 350);
      this.paint();
      for (const f of this.listeners) f(this);
      if (turning || this.flight || this.mix < 1) this.draw(); else this.last = undefined;
    });
  }

  paint() {
    if (this.still) return;
    const gl = this.gl, u = this.at, k = this.ratio, [x, y] = this.middle;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.before);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.after);
    gl.uniform2f(u.size, this.canvas.width, this.canvas.height);
    gl.uniform2f(u.centre, x * k, y * k);
    gl.uniform2f(u.view, this.lat * RAD, this.lon * RAD);
    gl.uniform1f(u.radius, this.scale * k);
    gl.uniform1f(u.flat_, this.flat ? 1 : 0);
    gl.uniform1f(u.mix_, this.mix);
    gl.uniform1f(u.glow, this.options.shade);
    gl.uniform1f(u.mute, this.options.mute);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
