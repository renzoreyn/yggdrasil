// Shader sources. The planet is drawn from its own triangles: each corner is the centre of a real cell.

/** Reading cells and blending their patches. The same arithmetic as `fit` and `heightAt` in grid.js. */
const GROUND = `
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D cells;
struct Ground { float h, depth, top; vec3 slope, fall; float bend; }; // depth: positive in water; top: surface of ground or water
vec4 cell(uint id, int k) { return texelFetch(cells, ivec2(int(id & 255u) * 5 + k, int(id >> 8)), 0); }
void axes(vec3 p, out vec3 e, out vec3 f) {
  e = normalize(cross(abs(p.z) < .9 ? vec3(0, 0, 1) : vec3(1, 0, 0), p));
  f = cross(p, e);
}
Ground ground(vec3 p, uvec3 ids, out vec3 share) {
  Ground g = Ground(0., 0., 0., vec3(0), vec3(0), 0.);
  float all = 0., wet = 0.; vec3 pull = vec3(0);
  for (int i = 0; i < 3; i++) {
    vec4 a = cell(ids[i], 0), b = cell(ids[i], 1), c = cell(ids[i], 2), d = cell(ids[i], 3);
    vec3 s = p - a.xyz, e, f;
    float rr = a.w * a.w, q = max(0., 1. - dot(s, s) / rr), w = q * q;
    share[i] = w;
    if (w == 0.) continue;
    axes(a.xyz, e, f);
    float x = dot(s, e), y = dot(s, f);
    vec3 dw = -4. * q / rr * s;
    vec2 water = cell(ids[i], 4).xy;
    g.top += w * water.x; wet += w * water.y;
    float h = b.x + x * b.y + y * b.z + x * x * b.w + x * y * c.x + y * y * c.y;
    float t = c.z + x * c.w + y * d.x + x * x * d.y + x * y * d.z + y * y * d.w;
    g.h += w * h; g.depth += w * t;
    g.slope += w * (e * (b.y + 2. * x * b.w + y * c.x) + f * (b.z + x * c.x + 2. * y * c.y)) + dw * h;
    g.fall += w * (e * (c.w + 2. * x * d.y + y * d.z) + f * (d.x + x * d.z + 2. * y * d.w)) + dw * t;
    g.bend += w * 2. * (b.w + c.y);
    pull += dw; all += w;
  }
  g.h /= all; g.depth /= all;
  g.top = wet > 0. ? g.top / wet : -1e9;
  if (g.depth < 0.) g.top = max(g.h, g.top);
  g.bend /= all; share /= all;
  g.slope = (g.slope - g.h * pull) / all; g.fall = (g.fall - g.depth * pull) / all;
  return g;
}
`;

const CAMERA = `
uniform vec3 eye, right, up, ahead;
uniform vec4 lens;    // 1 / tangent of half the view, horizontal and vertical, and where the centre sits
uniform vec2 planes;  // depth range
uniform vec4 sheet;   // flat map: centre latitude and longitude, half height and half width in radians
uniform float flatten, turn;
const float PI = 3.141592653589793;
vec2 latlon(vec3 p) { return vec2(asin(clamp(p.z, -1., 1.)), atan(p.y, p.x)); }
float wrap(float a) { return a - 2. * PI * floor(a / (2. * PI) + .5); }
vec4 see(vec3 p) {
  vec3 v = p - eye; float w = dot(v, ahead);
  return vec4(dot(v, right) * lens.x + lens.z * w, dot(v, up) * lens.y + lens.w * w, w * planes.x + planes.y, w);
}
vec4 lay(vec2 q) { return vec4((q.y + turn * 2. * PI) / sheet.w, (q.x - sheet.x) / sheet.z, 0., 1.); }
`;

export const PLANET_V = `#version 300 es
${GROUND}${CAMERA}
layout(location = 0) in vec3 corner;
layout(location = 1) in uvec4 cellids;
uniform float relief, bed;
flat out uvec3 ids;
out vec3 toward, at;
out vec2 ll;
void main() {
  ids = cellids.xyz;
  vec3 a = cell(ids.x, 0).xyz, b = cell(ids.y, 0).xyz, c = cell(ids.z, 0).xyz;
  vec3 p = a * corner.x + b * corner.y + c * corner.z;
  toward = p;
  if (flatten > .5) {
    float lon = wrap(latlon(a).y - sheet.y);
    vec2 q = latlon(normalize(p));
    ll = vec2(q.x, lon + wrap(q.y - sheet.y - lon));
    at = p;
    gl_Position = lay(ll);
    ll.y += sheet.y;
    return;
  }
  ll = vec2(0);
  at = p;
  if (relief > 0.) {
    vec3 n = normalize(p), share;
    Ground g = ground(n, ids, share);
    at = n * (1. + relief * mix(g.top, g.h, bed) / 3185500.);
  }
  gl_Position = see(at);
}`;

export const PLANET_F = `#version 300 es
${GROUND}
uniform sampler2D paint, rim, first, second, scale;
uniform vec3 eye, sun, pearl, signal;
uniform float flatten, shade, bed, exact, cellsize;
uniform float grid, wire, contour, coast, edges;
uniform float blend, night, air, lit, whole, snow, lakes;
uniform int kind;                // 0 natural, 1 numbers, 2 categories, 3 plain
uniform ivec2 marked;            // selected cell, cell under the pointer
flat in uvec3 ids;
in vec3 toward, at;
in vec2 ll;
out vec4 colour;

ivec2 spot(uint id) { return ivec2(int(id & 255u), int(id >> 8)); }
vec3 film(vec3 c) { c *= 1.12; return pow(clamp(c * (2.51 * c + .03) / (c * (2.43 * c + .59) + .14), 0., 1.), vec3(1. / 2.2)); }
vec3 lin(vec3 c) { return pow(c, vec3(2.2)); }
float line(float d, float width) { return 1. - smoothstep(width - .5, width + .5, d); }

/** Blended number of a layer: position on its scale, and how much of it is known here. */
vec2 number(vec3 p, vec3 share, uint here) {
  if (exact > .5) {
    vec4 a = texelFetch(first, spot(here), 0), b = texelFetch(second, spot(here), 0);
    return vec2(mix(a.x, b.x, blend), a.w);
  }
  vec2 sum = vec2(0);
  for (int i = 0; i < 3; i++) {
    vec4 a = mix(texelFetch(first, spot(ids[i]), 0), texelFetch(second, spot(ids[i]), 0), blend);
    vec3 c = cell(ids[i], 0).xyz, e, f;
    axes(c, e, f);
    sum += share[i] * a.w * vec2(a.x + a.y * dot(p - c, e) + a.z * dot(p - c, f), 1.);
  }
  return vec2(clamp(sum.x / max(sum.y, 1e-5), 0., 1.), sum.y);
}

void main() {
  vec3 p = flatten > .5 ? vec3(cos(ll.x) * cos(ll.y), cos(ll.x) * sin(ll.y), sin(ll.x)) : normalize(toward);
  if (flatten > .5 && abs(ll.x) > 1.553) discard;
  vec3 px = dFdx(p), py = dFdy(p), share;
  Ground g = ground(p, ids, share);

  // Straight blending between the three centres, for colours and numbers that carry no slope.
  vec3 flat_ = vec3(0);
  for (int i = 0; i < 3; i++) flat_[i] = max(0., dot(p, cross(cell(ids[(i + 1) % 3], 0).xyz, cell(ids[(i + 2) % 3], 0).xyz)));
  flat_ /= flat_.x + flat_.y + flat_.z;
  flat_ = flat_ * flat_ * (3. - 2. * flat_); flat_ /= flat_.x + flat_.y + flat_.z;

  // The nearest centre owns this point: that is the definition of a cell.
  vec3 c[3] = vec3[3](cell(ids.x, 0).xyz, cell(ids.y, 0).xyz, cell(ids.z, 0).xyz);
  vec3 near = vec3(dot(p, c[0]), dot(p, c[1]), dot(p, c[2]));
  int a = near.x >= near.y ? (near.x >= near.z ? 0 : 2) : (near.y >= near.z ? 1 : 2);
  int s = (a + 1) % 3, t = (a + 2) % 3, other = near[s] > near[t] ? s : t;
  uint here = ids[a], there = ids[other];
  float border = 1e9;
  for (int i = 0; i < 3; i++) if (i != a) {
    vec3 across = c[a] - c[i];
    border = min(border, dot(p, across) / max(length(vec2(dot(px, across), dot(py, across))), 1e-9));
  }

  if (exact > .5) {
    vec4 b = cell(here, 1), d = cell(here, 2); vec3 e, f;
    axes(c[a], e, f);
    g.h = b.x; g.depth = d.z; g.top = d.z > 0. ? cell(here, 4).x : b.x; g.slope = e * b.y + f * b.z; g.bend = 0.;
  }
  float shore = g.depth / max(length(vec2(dot(g.fall, px), dot(g.fall, py))), 1e-6);
  float wet = exact > .5 ? step(0., g.depth) : clamp(shore + .5, 0., 1.);
  float sea = wet * (1. - bed);
  vec3 n = normalize(p - g.slope * shade / 3185500.);
  vec3 view = flatten > .5 ? p : normalize(eye - at);
  float day = lit > .5 ? smoothstep(-.1, .16, dot(p, sun)) : 1.;
  // On the flat map the light comes from the upper left everywhere.
  vec3 light = sun;
  if (flatten > .5 && lit < .5) light = normalize(p * .75 + normalize(cross(vec3(0, 0, 1), p)) * -.45 + cross(p, normalize(cross(vec3(0, 0, 1), p))) * .5);
  float facing = dot(p, light), slant = max(dot(n, light), 0.);
  vec2 v = kind < 2 ? number(p, share, here) : vec2(0);
  vec3 c0;

  if (kind == 0) {
    vec3 land = vec3(0);
    if (exact > .5) land = lin(texelFetch(paint, spot(here), 0).rgb);
    else for (int i = 0; i < 3; i++) land += flat_[i] * lin(texelFetch(paint, spot(ids[i]), 0).rgb);
    float steep = length(g.slope) / 3185500.;
    vec3 rock = vec3(.16, .13, .115);
    land = mix(land, rock, .75 * max(smoothstep(1800., 4600., g.h), smoothstep(.022, .075, steep)));
    land *= 1. - clamp(g.bend * 1.1e-7, -.32, .4);
    float cover = snow * smoothstep(.02, .16, v.x);
    land = mix(land, vec3(.72, .78, .84), cover * .95);
    // Sea floor in natural colours when the water is taken away.
    vec3 floor_ = mix(vec3(.23, .21, .17), vec3(.030, .042, .065), smoothstep(0., 6500., -g.h));
    land = mix(land, floor_, wet * bed);

    float above = max(facing, 0.), deep = max(g.top - g.h, 0.);
    vec3 tau = vec3(.052, .118, .27) * air;
    vec3 sunlight = exp(-tau * .8 / (above + .10)) * smoothstep(-.06, .14, facing);
    vec3 sky = vec3(.050, .085, .150) * smoothstep(-.16, .35, facing) * air + vec3(.10) * (1. - air) + night;
    vec3 ground_ = land * (sunlight * slant * 1.25 + sky);

    vec3 water = mix(mix(vec3(.030, .165, .185), vec3(.010, .062, .112), smoothstep(0., 260., deep)), vec3(.0035, .016, .042), smoothstep(150., 5200., deep));
    water = mix(water, vec3(.62, .70, .78), cover * .9);
    float upright = max(dot(p, view), 0.), mirror = .02 + .98 * pow(1. - upright, 5.);
    vec3 half_ = normalize(view + light);
    float k = .052, nh = max(dot(p, half_), 0.), q = nh * nh * (k - 1.) + 1.;
    float glint = k / (PI_ * q * q) * .022 * (1. - cover);
    vec3 ocean = water * (sunlight * above * 1.6 + sky * 1.3) + sunlight * glint * above + sky * mirror * .55 * (1. - cover);
    c0 = mix(ground_, ocean, sea);

    vec3 haze = 1. - exp(-tau * .62 / (upright + .14));
    c0 = c0 * (1. - haze * .7) + haze * vec3(.42, .66, 1.) * sunlight * (.06 + .34 * above) * air;
    c0 = film(c0);
  } else {
    vec3 neutral = mix(vec3(.205, .20, .195), vec3(.052, .066, .092) + .05 * exp(-max(g.top - g.h, 0.) / 900.), wet);
    vec3 value = neutral;
    if (kind == 1 && v.y > .001) value = texture(scale, vec2((v.x * 255. + .5) / 256., .5)).rgb;
    if (kind == 2) value = texelFetch(paint, spot(here), 0).rgb;
    float known = whole > .5 ? 1. : 1. - wet;
    if (kind == 2) known = max(known, texelFetch(paint, spot(here), 0).a);
    c0 = kind == 3 ? neutral : mix(neutral, value, known);
    if (lakes > 0. && abs(g.top) > 1.) c0 = mix(c0, vec3(.20, .42, .62), sea * .62);
    // Level ground keeps exactly the colour of the legend.
    float relative = clamp(slant / max(facing, .18), .35, 1.45);
    if (lit > .5) relative = facing > 0. ? relative : 1.;
    c0 *= mix(1., relative, 1. - sea) * mix(.34, 1., day);
    if (edges > 0.) {
      vec4 one = texelFetch(rim, spot(here), 0), two = texelFetch(rim, spot(there), 0);
      vec3 across = c[a] - c[other];
      float d = dot(p, across) / max(length(vec2(dot(px, across), dot(py, across))), 1e-9);
      if (one.a != two.a) c0 = mix(c0, one.rgb, line(d, edges));
    }
  }

  if (contour > 0.) {
    float h = g.h / contour, w = length(vec2(dot(g.slope, px), dot(g.slope, py))) / contour;
    float d = abs(h - floor(h + .5)) / max(w, 1e-6), major = mod(floor(h + .5), 5.) == 0. ? 1. : 0.;
    bool level = floor(h + .5) == 0.;
    if (!level && sea < .5) c0 = mix(c0, vec3(.03), line(d, .35 + .45 * major) * (.34 + .3 * major) * clamp(1.6 - w * 4., 0., 1.));
  }
  if (coast > 0. && exact < .5) c0 = mix(c0, vec3(.02, .024, .03), coast * line(abs(shore), .55));

  float seen = smoothstep(3., 9., cellsize);
  if (wire > 0.) {
    float d = 1e9;
    for (int i = 0; i < 3; i++) {
      vec3 m = normalize(cross(c[i], c[(i + 1) % 3]));
      d = min(d, abs(dot(p, m)) / max(length(vec2(dot(px, m), dot(py, m))), 1e-9));
    }
    c0 = mix(c0, vec3(.42, .72, .95), wire * line(d, .35) * mix(.35, 1., seen));
  }
  if (grid > 0.) c0 = mix(c0, pearl, grid * line(border, .25) * mix(.35, 1., seen));
  if (int(here) == marked.y) c0 = mix(c0, pearl, .10 + .7 * line(border, .9));
  if (int(here) == marked.x) c0 = mix(c0, signal, .14 + .86 * line(border, 1.9));
  colour = vec4(c0, 1.);
}`.replace('PI_', '3.14159265');

/** Air beyond the edge of the planet, from the light scattered along each line of sight. */
export const AIR_V = `#version 300 es
in vec2 corner; out vec2 at;
void main() { at = corner; gl_Position = vec4(corner, 0., 1.); }`;
export const AIR_F = `#version 300 es
precision highp float;
uniform vec3 eye, right, up, ahead, sun;
uniform vec4 lens;
uniform float air, lit;
in vec2 at;
out vec4 colour;
void main() {
  vec3 ray = normalize(ahead + right * (at.x - lens.z) / lens.x + up * (at.y - lens.w) / lens.y);
  float t = -dot(eye, ray);
  vec3 c = eye + ray * t;
  float b = max(length(c), 1.);
  vec3 tau = vec3(.052, .118, .27);
  float thick = exp(-(b - 1.) / .0085) * 7.5;
  float height = dot(c / length(c), sun);
  vec3 through = exp(-tau / (max(height, 0.) + .09)) * smoothstep(-.22, .10, height);
  float forward = .75 * (1. + pow(dot(ray, sun), 2.));
  vec3 glow = (1. - exp(-tau * thick)) * vec3(.42, .66, 1.) * through * forward * .62 * air;
  if (t < 0.) glow = vec3(0);
  glow *= 1.12;
  glow = pow(clamp(glow * (2.51 * glow + .03) / (glow * (2.43 * glow + .59) + .14), 0., 1.), vec3(1. / 2.2)) * smoothstep(0., .02, max(glow.b, glow.r));
  colour = vec4(glow, max(glow.r, max(glow.g, glow.b)));
}`;

/** Rivers: ribbons along the recorded flow from cell to cell. */
export const RIVER_V = `#version 300 es
precision highp float;
${CAMERA}
layout(location = 0) in vec2 corner;
layout(location = 1) in vec4 from;
layout(location = 2) in vec4 to;
layout(location = 3) in float order;
uniform vec2 size;
uniform float relief, width;
out float across, wide;
out vec3 where;
void main() {
  vec4 a, b;
  if (flatten > .5) {
    vec2 q = latlon(from.xyz), r = latlon(to.xyz);
    q.y = wrap(q.y - sheet.y); r.y = q.y + wrap(r.y - sheet.y - q.y);
    a = lay(q); b = lay(r);
  } else {
    a = see(from.xyz * (1. + relief * from.w / 3185500.)); b = see(to.xyz * (1. + relief * to.w / 3185500.));
    a.z -= .0016 * a.w; b.z -= .0016 * b.w;
  }
  vec2 d = (b.xy / b.w - a.xy / a.w) * size;
  d /= max(length(d), 1e-6);
  wide = width * (.45 + .3 * order);
  vec4 here = mix(a, b, corner.x);
  float reach = max(wide, 1.) * .5 + 1.;
  vec2 step_ = vec2(-d.y, d.x) * corner.y * reach + d * (corner.x * 2. - 1.) * wide * .3;
  across = corner.y * reach;
  here.xy += step_ * 2. / size * here.w;
  where = mix(from.xyz, to.xyz, corner.x);
  gl_Position = here;
}`;
export const RIVER_F = `#version 300 es
precision highp float;
uniform vec3 sun, eye, ink;
uniform float lit, flatten;
in float across, wide;
in vec3 where;
out vec4 colour;
void main() {
  vec3 p = normalize(where);
  if (flatten < .5 && dot(p, eye) < .985) discard;
  float day = lit > .5 ? smoothstep(-.1, .2, dot(p, sun)) : 1.;
  float a = clamp(max(wide, 1.) * .5 + .5 - abs(across), 0., 1.) * min(1., wide);
  colour = vec4(ink * mix(.22, 1., day) * a, a);
}`;
