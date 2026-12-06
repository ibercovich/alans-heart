/* Scene viewer for Alan's Heart: WebGL2, no libraries.
   Orbit camera, exploded view, section planes with solid cut faces, part
   highlighting, anchored labels and a few part animations. */
'use strict';
(function (global) {
  const DEG = Math.PI / 180;

  // ---------- vectors and column-major 4x4 matrices ----------
  const v3 = {
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    len: a => Math.hypot(a[0], a[1], a[2]),
    norm: a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  };
  function mIdent() { const m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; }
  function mMul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
    return o;
  }
  function mTrans(v) { const m = mIdent(); m[12] = v[0]; m[13] = v[1]; m[14] = v[2]; return m; }
  // rotation about an axis parallel to y through `pivot`; a positive angle turns +z toward +x
  function mRotY(a, pivot) {
    const c = Math.cos(a), s = Math.sin(a), m = mIdent();
    m[0] = c; m[2] = -s; m[8] = s; m[10] = c;
    m[12] = pivot[0] - (c * pivot[0] + s * pivot[2]);
    m[14] = pivot[2] - (-s * pivot[0] + c * pivot[2]);
    return m;
  }
  function mPersp(fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2), m = new Float32Array(16);
    m[0] = f / aspect; m[5] = f; m[10] = (far + near) / (near - far); m[11] = -1;
    m[14] = 2 * far * near / (near - far);
    return m;
  }
  function mLook(eye, target, up) {
    const z = v3.norm(v3.sub(eye, target)), x = v3.norm(v3.cross(up, z)), y = v3.cross(z, x), m = mIdent();
    m[0] = x[0]; m[4] = x[1]; m[8] = x[2];
    m[1] = y[0]; m[5] = y[1]; m[9] = y[2];
    m[2] = z[0]; m[6] = z[1]; m[10] = z[2];
    m[12] = -v3.dot(x, eye); m[13] = -v3.dot(y, eye); m[14] = -v3.dot(z, eye);
    return m;
  }
  function mPoint(m, p) {
    return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
            m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
            m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];
  }

  // ---------- mesh decoding ----------
  function decodeMesh(bytes, e) {
    const nv = e.nv, nf = e.nf, base = bytes.byteOffset + e.off;
    const q = new Uint16Array(bytes.buffer.slice(base, base + nv * 6));
    const ilen = nf * 3 * (e.wide ? 4 : 2);
    const ibuf = bytes.buffer.slice(base + nv * 6, base + nv * 6 + ilen);
    const idx = e.wide ? new Uint32Array(ibuf) : new Uint16Array(ibuf);
    const ao = e.ao ? bytes.subarray(e.off + nv * 6 + ilen, e.off + nv * 6 + ilen + nv) : null;
    const pos = new Float32Array(nv * 3), k = e.size / 65535;
    for (let i = 0; i < nv; i++) {
      pos[3 * i] = e.lo[0] + q[3 * i] * k;
      pos[3 * i + 1] = e.lo[1] + q[3 * i + 1] * k;
      pos[3 * i + 2] = e.lo[2] + q[3 * i + 2] * k;
    }
    return { pos, idx, ao, nv, nf };
  }

  // Unindexed triangles with normals that are smooth except across edges sharper than creaseDeg.
  function buildBuffers(mesh, creaseDeg) {
    const { pos, idx, ao, nv, nf } = mesh;
    const fn = new Float32Array(nf * 3), fu = new Float32Array(nf * 3);
    for (let f = 0; f < nf; f++) {
      const a = idx[3 * f] * 3, b = idx[3 * f + 1] * 3, c = idx[3 * f + 2] * 3;
      const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
      const wx = pos[c] - pos[a], wy = pos[c + 1] - pos[a + 1], wz = pos[c + 2] - pos[a + 2];
      const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      const l = Math.hypot(nx, ny, nz) || 1;
      fn[3 * f] = nx; fn[3 * f + 1] = ny; fn[3 * f + 2] = nz;
      fu[3 * f] = nx / l; fu[3 * f + 1] = ny / l; fu[3 * f + 2] = nz / l;
    }
    const start = new Uint32Array(nv + 1);
    for (let i = 0; i < nf * 3; i++) start[idx[i] + 1]++;
    for (let i = 0; i < nv; i++) start[i + 1] += start[i];
    const fill = start.slice(0, nv), adj = new Uint32Array(nf * 3);
    for (let f = 0; f < nf; f++) for (let k = 0; k < 3; k++) adj[fill[idx[3 * f + k]]++] = f;

    const P = new Float32Array(nf * 9), buf = new ArrayBuffer(nf * 12);
    const N8 = new Int8Array(buf), U8 = new Uint8Array(buf), cosC = Math.cos(creaseDeg * DEG);
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let f = 0; f < nf; f++) {
      const ux = fu[3 * f], uy = fu[3 * f + 1], uz = fu[3 * f + 2];
      for (let k = 0; k < 3; k++) {
        const v = idx[3 * f + k], o = (3 * f + k);
        let nx = 0, ny = 0, nz = 0;
        for (let j = start[v]; j < start[v + 1]; j++) {
          const g = adj[j] * 3;
          if (fu[g] * ux + fu[g + 1] * uy + fu[g + 2] * uz >= cosC) { nx += fn[g]; ny += fn[g + 1]; nz += fn[g + 2]; }
        }
        const l = Math.hypot(nx, ny, nz) || 1;
        for (let d = 0; d < 3; d++) {
          const x = pos[3 * v + d];
          P[3 * o + d] = x;
          if (x < lo[d]) lo[d] = x;
          if (x > hi[d]) hi[d] = x;
        }
        N8[4 * o] = Math.round(nx / l * 127); N8[4 * o + 1] = Math.round(ny / l * 127); N8[4 * o + 2] = Math.round(nz / l * 127);
        U8[4 * o + 3] = ao ? ao[v] : 255;
      }
    }
    return { P, A: U8, count: nf * 3, lo, hi };
  }

  // ---------- shaders ----------
  const NPROF = 56;
  const VS = `#version 300 es
precision highp float;
#define NPROF ${NPROF}
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNrm;
layout(location=2) in float aAo;
uniform mat4 uModel, uViewProj;
uniform vec3 uChA, uChB;
uniform float uSwell, uLift;
uniform vec2 uFade, uShift;
uniform vec3 uCore[NPROF];      // centre (x, y) and radius of the core, in slices along z
uniform vec2 uProf;             // z of the first slice, slice spacing
out vec3 vPos;
out vec3 vNrm;
out float vAo;
vec3 coreAt(float z) {
  float s = (z - uProf.x) / uProf.y;
  if (s <= 0.0) return vec3(uCore[0].xy, 0.0);
  if (s >= float(NPROF - 1)) return uCore[NPROF - 1];
  int i = int(s);
  return mix(uCore[i], uCore[i + 1], s - float(i));
}
void main() {
  vec3 p = aPos;
  if (uLift > 0.0) {              // the core is on its way out: the silicone moves aside and stretches round it
    vec3 was = coreAt(p.z), now = coreAt(p.z - uLift);
    float under = clamp((uProf.x - (p.z - uLift)) / 30.0, 0.0, 1.0);
    vec2 c1 = mix(now.xy, was.xy, under * under * (3.0 - 2.0 * under));
    vec2 gap = c1 - was.xy;
    float e = length(gap);
    vec2 sh = e > 1e-3 ? gap / e * max(e - max(was.z - now.z, 0.0), 0.0) : vec2(0.0);
    float r0 = length(p.xy - was.xy);
    vec2 q = p.xy + sh * exp(-max(r0 - was.z, 0.0) / 35.0);
    vec2 cn = was.xy + sh, d = q - cn;
    float r = max(length(d), 1e-3);
    p.xy = cn + d / r * sqrt(r * r + max(now.z * now.z - was.z * was.z, 0.0));
  }
  if (uSwell != 0.0) {            // the heart wall moves away from the air chamber's axis
    vec3 ab = uChB - uChA;
    float t = clamp(dot(p - uChA, ab) / dot(ab, ab), 0.0, 1.0);
    vec3 d = p - (uChA + t * ab);
    float r = max(length(d), 16.0);
    p += d / r * (uSwell / (r * r)) * (1.0 - smoothstep(uFade.x, uFade.y, p.z));
  }
  vec4 w = uModel * vec4(p, 1.0);
  vPos = w.xyz;
  vNrm = mat3(uModel) * aNrm;
  vAo = aAo;
  gl_Position = uViewProj * w;
  gl_Position.xy += uShift * gl_Position.w;
}`;

  const FS = `#version 300 es
precision highp float;
in vec3 vPos;
in vec3 vNrm;
in float vAo;
uniform vec4 uClip0, uClip1;
uniform int uClipMask, uMode;       // mode 0 solid, 1 cut face, 2 ghost, 3 glass, 4 outline
uniform vec3 uEye, uColor, uCapN, uL1, uL2, uDimTo, uHi;
uniform float uGloss, uDim, uPulse, uHatch, uAlpha;
out vec4 o;
void main() {
  if ((uClipMask & 1) != 0 && dot(uClip0.xyz, vPos) > uClip0.w) discard;
  if ((uClipMask & 2) != 0 && dot(uClip1.xyz, vPos) > uClip1.w) discard;
  if (uMode == 4) { o = vec4(uHi, 1.0); return; }
  vec3 base = pow(uColor, vec3(2.2));
  float luma = dot(base, vec3(0.2126, 0.7152, 0.0722));
  base = mix(base, mix(vec3(luma), uDimTo, 0.55), uDim);
  vec3 hi = pow(uHi, vec3(2.2));
  if (uMode == 1) {
    vec3 c = base * (0.80 + 0.20 * clamp(dot(uCapN, uL1) * 0.5 + 0.5, 0.0, 1.0));
    if (uHatch > 0.0) {
      float s = abs(fract((vPos.x + vPos.y + vPos.z) / uHatch) - 0.5);
      c *= mix(0.78, 1.0, smoothstep(0.18, 0.26, s));
    }
    c += uPulse * (0.20 * base + 0.10 * hi);
    o = vec4(pow(c, vec3(1.0 / 2.2)), 1.0);
    return;
  }
  vec3 N = normalize(vNrm);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(uEye - vPos);
  float ao = mix(0.30, 1.0, vAo);
  float d1 = max((dot(N, uL1) + 0.25) / 1.25, 0.0);
  float d2 = max(dot(N, uL2), 0.0);
  vec3 amb = mix(vec3(0.20, 0.17, 0.17), vec3(0.50, 0.52, 0.56), N.z * 0.5 + 0.5) * ao;
  vec3 c = base * (amb + vec3(1.02, 0.98, 0.93) * d1 * mix(0.55, 1.0, vAo) + vec3(0.20, 0.23, 0.30) * d2);
  float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
  float spec = pow(max(dot(N, normalize(uL1 + V)), 0.0), mix(14.0, 110.0, uGloss));
  c += spec * (0.08 + 0.60 * uGloss) * vAo;
  c += fres * 0.16 * mix(vec3(1.0), base * 2.0, 0.6) * ao;
  c += uPulse * (0.25 * base + 0.16 * hi);
  c = c / (1.0 + 0.18 * c);
  vec3 srgb = pow(c, vec3(1.0 / 2.2));
  if (uMode == 2) o = vec4(srgb, uAlpha * (0.16 + 0.70 * fres));
  else if (uMode == 3) o = vec4(srgb + spec * 0.4, uAlpha * (0.18 + 0.55 * fres) + spec * 0.5);
  else o = vec4(srgb, 1.0);
}`;

  function compile(gl, type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }

  // ---------- the viewer ----------
  class HeartViewer {
    /* canvas: <canvas>; overlay: element laid over it for labels;
       bytes/manifest: packed meshes; defs: {id: {color, gloss, crease, hatch, ex, anim, glass}} */
    constructor(canvas, overlay, bytes, manifest, defs) {
      this.canvas = canvas;
      this.overlay = overlay;
      this.meta = manifest.meta;
      const gl = canvas.getContext('webgl2', { antialias: true, stencil: true, alpha: true, premultipliedAlpha: true });
      if (!gl) throw new Error('WebGL2 is not available');
      this.gl = gl;
      const prog = gl.createProgram();
      gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VS));
      gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FS));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
      gl.useProgram(prog);
      this.u = {};
      for (const n of ['uModel', 'uViewProj', 'uChA', 'uChB', 'uSwell', 'uFade', 'uClip0', 'uClip1', 'uClipMask', 'uMode',
        'uEye', 'uColor', 'uCapN', 'uL1', 'uL2', 'uDimTo', 'uGloss', 'uDim', 'uPulse', 'uHatch', 'uAlpha',
        'uHi', 'uShift', 'uLift', 'uCore', 'uProf'])
        this.u[n] = gl.getUniformLocation(prog, n);

      this.parts = [];
      this.byId = {};
      for (const e of manifest.parts) {
        const d = defs[e.id];
        if (!d) continue;
        const mesh = decodeMesh(bytes, e);
        if (e.id === 'core') this._profile(mesh);
        const b = buildBuffers(mesh, d.crease || 40);
        const vao = gl.createVertexArray();
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, b.P, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, b.A, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(1);
        gl.vertexAttribPointer(1, 3, gl.BYTE, true, 4, 0);
        gl.enableVertexAttribArray(2);
        gl.vertexAttribPointer(2, 1, gl.UNSIGNED_BYTE, true, 4, 3);
        const part = Object.assign({ id: e.id, vao, count: b.count, lo: b.lo, hi: b.hi, gloss: 0.3, hatch: 2.4, ex: [0, 0, 0] }, d,
          { show: false, ghost: false, focus: false, tNow: [0, 0, 0], tGoal: [0, 0, 0], cut: true, model: mIdent() });
        this.parts.push(part);
        this.byId[e.id] = part;
      }
      gl.bindVertexArray(null);

      // one quad, rewritten for every cut face
      this.capVao = gl.createVertexArray();
      gl.bindVertexArray(this.capVao);
      this.capBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.capBuf);
      gl.bufferData(gl.ARRAY_BUFFER, 72, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);

      this.fov = 30 * DEG;
      this.cam = { yaw: 0.5, pitch: 0.2, dist: 600, target: [0, 0, 0] };
      this.goal = { yaw: 0.5, pitch: 0.2, dist: 600, target: [0, 0, 0] };
      this.cutOn = false;
      this.cutN = [0, 1, 0];
      this.cutD = 0; this.cutDGoal = 0;
      this.fill = null;            // z level of the silicone while pouring, or null
      this.beat = 0;               // 0 relaxed .. 1 full stroke
      this.swellScale = 3.0;
      this.lift = 0;               // how far the core has been pulled out of the heart
      this.hi = [0.8, 0.1, 0.2];   // accent colour for the parts a step is about
      this.avoid = [];             // [x0, y0, x1, y1] boxes that labels keep clear of
      this.labels = [];
      this.pulseT = -10;
      this.spin = 0;
      this.dimTo = [0.5, 0.5, 0.5];
      this.insetBottom = 0;        // pixels of the canvas covered by controls
      this.needs = true;
      this.onInteract = null;
      this._bindInput();
      new ResizeObserver(() => { this.needs = true; }).observe(canvas);
    }

    /* Slice the core along z: centre and radius of each slice, for the pull-out animation. */
    _profile(mesh) {
      const gl = this.gl, pos = mesh.pos, idx = mesh.idx, zTop = this.meta.zTop;
      let z0 = Infinity, tip = 0;
      for (let i = 0; i < pos.length; i += 3) if (pos[i + 2] < z0) { z0 = pos[i + 2]; tip = i; }
      const dz = (zTop - z0) / (NPROF - 1), pts = [], out = new Float32Array(NPROF * 3);
      for (let k = 0; k < NPROF; k++) pts.push([]);
      for (let f = 0; f < idx.length; f += 3) for (let e = 0; e < 3; e++) {      // where triangle edges cross each slice
        let a = idx[f + e] * 3, b = idx[f + (e + 1) % 3] * 3;
        if (pos[a + 2] > pos[b + 2]) { const t = a; a = b; b = t; }
        const za = pos[a + 2], zb = pos[b + 2];
        if (zb - za < 1e-6) continue;
        for (let k = Math.max(0, Math.ceil((za - z0) / dz)); k < NPROF && z0 + k * dz <= zb; k++) {
          const t = (z0 + k * dz - za) / (zb - za);
          pts[k].push(pos[a] + (pos[b] - pos[a]) * t, pos[a + 1] + (pos[b + 1] - pos[a + 1]) * t);
        }
      }
      for (let k = 0; k < NPROF; k++) {
        const q = pts[k];
        if (k === 0 || q.length < 6) { out[3 * k] = pos[tip]; out[3 * k + 1] = pos[tip + 1]; out[3 * k + 2] = 0; continue; }
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, r = 0;
        for (let i = 0; i < q.length; i += 2) { x0 = Math.min(x0, q[i]); x1 = Math.max(x1, q[i]); y0 = Math.min(y0, q[i + 1]); y1 = Math.max(y1, q[i + 1]); }
        const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
        for (let i = 0; i < q.length; i += 2) r = Math.max(r, Math.hypot(q[i] - cx, q[i + 1] - cy));
        out[3 * k] = cx; out[3 * k + 1] = cy; out[3 * k + 2] = r;
      }
      gl.uniform3fv(this.u.uCore, out);
      gl.uniform2f(this.u.uProf, z0, dz);
      this.profile = { z0, dz, data: out };
    }

    // ----- scene state -----
    /* Apply a view: {show, ghost, focus, explode: 0..1, off:{id:[x,y,z]}, from:{id:[x,y,z]},
       cut:{n,d,skip}, cam:{yaw,pitch,fit,zoom}, labels}. `off` places a part exactly; other
       parts sit at explode times their own explode direction. `from` is where a part starts. */
    setView(view, instant) {
      const show = new Set(view.show || []), ghost = new Set(view.ghost || []), focus = new Set(view.focus || []);
      const off = view.off || {}, from = view.from || {}, skip = new Set((view.cut && view.cut.skip) || []);
      for (const p of this.parts) {
        const was = p.show;
        p.show = show.has(p.id) || ghost.has(p.id);
        p.ghost = ghost.has(p.id);
        p.focus = focus.has(p.id);
        p.tGoal = off[p.id] ? off[p.id].slice() : v3.mul(p.ex, view.explode || 0);
        p.cut = !skip.has(p.id);
        if (from[p.id]) p.tNow = from[p.id].slice();
        else if (instant || !was) p.tNow = p.tGoal.slice();
      }
      this.hasFocus = focus.size > 0;
      if (view.cut) {
        this.cutOn = true;
        this.cutN = v3.norm(view.cut.n);
        this.cutDGoal = view.cut.d || 0;
        if (instant || !this._hadCut) this.cutD = this.cutDGoal;
      } else this.cutOn = false;
      this._hadCut = this.cutOn;
      this.fill = null;
      this.lift = 0;
      if (view.cam) this.setCam(view.cam, instant);
      this.setLabels(view.labels || []);
      this.pulseT = performance.now() / 1000;
      this.needs = true;
    }

    /* Aim the camera: {yaw, pitch} in degrees, and either fit: [ids] (default: what is shown) or target and dist. */
    setCam(c, instant) {
      const yaw = c.yaw * DEG, pitch = c.pitch * DEG;
      const fit = this.fitOf(c.fit || this.parts.filter(p => p.show).map(p => p.id), yaw, pitch);
      this.goal.target = c.target || fit.target;
      this.goal.dist = (c.dist || fit.dist) / (c.zoom || 1);
      this.goal.pitch = pitch;
      this.goal.yaw = yaw + Math.round((this.cam.yaw - yaw) / (2 * Math.PI)) * 2 * Math.PI;
      if (instant) this.cam = { yaw: this.goal.yaw, pitch, dist: this.goal.dist, target: this.goal.target.slice() };
      this.needs = true;
    }

    setLabels(list) {
      this.overlay.querySelectorAll('.lbl, .lbl-line').forEach(n => n.remove());
      const svg = this.overlay.querySelector('svg');
      this.labels = list.map(l => {
        const el = document.createElement('div');
        el.className = 'lbl';
        el.textContent = l.t;
        this.overlay.appendChild(el);
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('class', 'lbl-line');
        const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        dot.setAttribute('class', 'lbl-line');
        dot.setAttribute('r', '3');
        svg.appendChild(line);
        svg.appendChild(dot);
        return { el, line, dot, p: l.p, part: l.part ? this.byId[l.part] : null, o: l.o || [46, -34] };
      });
    }

    modelOf(p, t, beat) {
      let m = mTrans(t);
      const a = this.meta.air;
      if (p.anim === 'plunger' || p.anim === 'horn' || p.anim === 'pushrod') {
        const th = a.thRest + (a.thFull - a.thRest) * beat;
        const tx = a.xs + a.R * Math.sin(th), tz = a.zs + a.R * Math.cos(th);
        const exr = tx - Math.sqrt(a.L * a.L - (tz - a.zp) * (tz - a.zp));
        if (p.anim === 'plunger') m = mMul(m, mTrans([exr - a.e0, 0, 0]));
        else if (p.anim === 'horn') m = mMul(m, mRotY(th, [a.xs, 0, a.zs]));
        else {
          const ang = Math.atan2(-(tz - a.zp), tx - exr);
          m = mMul(m, mMul(mTrans([exr - a.e0, 0, 0]), mRotY(ang, [a.e0, 0, a.zp])));
        }
      }
      return m;
    }

    fitOf(ids, yaw, pitch) {
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (const id of ids) {
        const p = this.byId[id];
        if (!p) continue;
        const m = this.modelOf(p, p.tGoal, 0);
        for (let i = 0; i < 8; i++) {
          const q = mPoint(m, [i & 1 ? p.hi[0] : p.lo[0], i & 2 ? p.hi[1] : p.lo[1], i & 4 ? p.hi[2] : p.lo[2]]);
          for (let d = 0; d < 3; d++) { if (q[d] < lo[d]) lo[d] = q[d]; if (q[d] > hi[d]) hi[d] = q[d]; }
        }
      }
      if (lo[0] === Infinity) return { target: [0, 0, 0], dist: 600 };
      const mid = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
      // tight fit: project the box corners onto the view's right and up directions and centre that
      const f = [-Math.sin(yaw) * Math.cos(pitch), -Math.cos(yaw) * Math.cos(pitch), -Math.sin(pitch)];
      const r = v3.norm(v3.cross(f, [0, 0, 1])), u = v3.cross(r, f);
      const ext = [Infinity, -Infinity, Infinity, -Infinity];
      let depth = 0;
      for (let i = 0; i < 8; i++) {
        const q = v3.sub([i & 1 ? hi[0] : lo[0], i & 2 ? hi[1] : lo[1], i & 4 ? hi[2] : lo[2]], mid);
        const a = v3.dot(q, r), b = v3.dot(q, u);
        ext[0] = Math.min(ext[0], a); ext[1] = Math.max(ext[1], a); ext[2] = Math.min(ext[2], b); ext[3] = Math.max(ext[3], b);
        depth = Math.max(depth, -v3.dot(q, f));
      }
      const w = (ext[1] - ext[0]) / 2, h = (ext[3] - ext[2]) / 2;
      const target = v3.add(mid, v3.add(v3.mul(r, (ext[0] + ext[1]) / 2), v3.mul(u, (ext[2] + ext[3]) / 2)));
      const cw = Math.max(this.canvas.clientWidth, 120), ch = Math.max(this.canvas.clientHeight, 120);
      const usable = Math.max(0.5, 1 - this.insetBottom / ch);
      const ty = Math.tan(this.fov / 2), tx = ty * cw / ch;
      const dist = Math.max(h / (ty * usable), w / tx) * 1.12 + depth;
      return { target, dist };
    }

    setCut(on, n, d) {
      this.cutOn = on;
      if (n) this.cutN = v3.norm(n);
      if (d !== undefined) { this.cutD = this.cutDGoal = d; }
      this._hadCut = on;
      this.needs = true;
    }

    /* Turn the camera to a direction (degrees), the short way round. */
    lookFrom(yaw, pitch) {
      const y = yaw * DEG;
      this.goal.yaw = y + Math.round((this.cam.yaw - y) / (2 * Math.PI)) * 2 * Math.PI;
      this.goal.pitch = pitch * DEG;
      this.spin = 0;
      this.needs = true;
    }

    setExplode(x) { for (const p of this.parts) p.tGoal = v3.mul(p.ex, x); this.needs = true; }

    /* Put a part at an offset right now (used by the step animations). */
    place(id, t) { const p = this.byId[id]; if (p) { p.tNow = t.slice(); p.tGoal = t.slice(); this.needs = true; } }

    /* Extent of the visible parts along a direction, for the cut slider. */
    extent(n) {
      let lo = Infinity, hi = -Infinity;
      for (const p of this.parts) {
        if (!p.show) continue;
        for (let i = 0; i < 8; i++) {
          const q = v3.add([i & 1 ? p.hi[0] : p.lo[0], i & 2 ? p.hi[1] : p.lo[1], i & 4 ? p.hi[2] : p.lo[2]], p.tGoal);
          const d = v3.dot(q, n);
          if (d < lo) lo = d;
          if (d > hi) hi = d;
        }
      }
      return lo === Infinity ? [-100, 100] : [lo, hi];
    }

    // ----- input -----
    _bindInput() {
      const c = this.canvas, ptr = new Map();
      let lastMid = null, lastGap = 0;
      const touched = () => { this.spin = 0; this.needs = true; if (this.onInteract) this.onInteract(); };
      c.addEventListener('pointerdown', e => {
        c.setPointerCapture(e.pointerId);
        ptr.set(e.pointerId, { x: e.clientX, y: e.clientY, pan: e.button !== 0 || e.shiftKey });
        lastMid = null;
        touched();
      });
      const up = e => { ptr.delete(e.pointerId); lastMid = null; };
      c.addEventListener('pointerup', up);
      c.addEventListener('pointercancel', up);
      c.addEventListener('contextmenu', e => e.preventDefault());
      c.addEventListener('pointermove', e => {
        const p = ptr.get(e.pointerId);
        if (!p) return;
        const dx = e.clientX - p.x, dy = e.clientY - p.y;
        p.x = e.clientX; p.y = e.clientY;
        if (ptr.size === 1) {
          if (p.pan) this._pan(dx, dy);
          else {
            this.cam.yaw -= dx * 0.008;
            this.cam.pitch = Math.max(-1.5, Math.min(1.5, this.cam.pitch + dy * 0.008));
            this.goal.yaw = this.cam.yaw; this.goal.pitch = this.cam.pitch;
          }
        } else if (ptr.size === 2) {
          const [a, b] = [...ptr.values()];
          const mid = [(a.x + b.x) / 2, (a.y + b.y) / 2], gap = Math.hypot(a.x - b.x, a.y - b.y);
          if (lastMid) {
            this._pan(mid[0] - lastMid[0], mid[1] - lastMid[1]);
            if (lastGap > 0) this._zoom(lastGap / gap);
          }
          lastMid = mid; lastGap = gap;
        }
        touched();
      });
      c.addEventListener('wheel', e => {
        e.preventDefault();
        this._zoom(Math.exp((e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY) * (e.ctrlKey ? 0.01 : 0.0015)));
        touched();
      }, { passive: false });
      c.addEventListener('keydown', e => {
        const k = e.key;
        if (k === 'ArrowLeft') this.cam.yaw += 0.12; else if (k === 'ArrowRight') this.cam.yaw -= 0.12;
        else if (k === 'ArrowUp') this.cam.pitch = Math.min(1.5, this.cam.pitch + 0.1);
        else if (k === 'ArrowDown') this.cam.pitch = Math.max(-1.5, this.cam.pitch - 0.1);
        else if (k === '+' || k === '=') this._zoom(0.87); else if (k === '-') this._zoom(1.15);
        else return;
        e.preventDefault();
        this.goal.yaw = this.cam.yaw; this.goal.pitch = this.cam.pitch;
        touched();
      });
    }
    _zoom(f) {
      this.cam.dist = Math.max(40, Math.min(6000, this.cam.dist * f));
      this.goal.dist = this.cam.dist;
    }
    _pan(dx, dy) {
      const b = this._basis(this.cam), k = 2 * this.cam.dist * Math.tan(this.fov / 2) / (this.canvas.clientHeight || 600);
      this.cam.target = v3.add(this.cam.target, v3.add(v3.mul(b.r, -dx * k), v3.mul(b.u, dy * k)));
      this.goal.target = this.cam.target.slice();
    }
    zoomBy(f) { this._zoom(f); this.needs = true; }
    _basis(cam) {
      const back = [Math.sin(cam.yaw) * Math.cos(cam.pitch), Math.cos(cam.yaw) * Math.cos(cam.pitch), Math.sin(cam.pitch)];
      const r = v3.norm(v3.cross([0, 0, 1], back)), u = v3.cross(back, r);
      return { back, r, u };
    }

    // ----- frame -----
    /* Advance tweens by dt seconds and draw. Returns true while something is still moving. */
    frame(dt) {
      const k = 1 - Math.exp(-dt * 5.5), c = this.cam, g = this.goal;
      let moving = false;
      const step = (a, b) => { if (Math.abs(b - a) < 1e-3) return b; moving = true; return a + (b - a) * k; };
      if (this.spin) { c.yaw += this.spin * dt; g.yaw = c.yaw; moving = true; }
      c.yaw = step(c.yaw, g.yaw); c.pitch = step(c.pitch, g.pitch);
      c.dist = step(c.dist, g.dist);
      c.target = [step(c.target[0], g.target[0]), step(c.target[1], g.target[1]), step(c.target[2], g.target[2])];
      this.cutD = step(this.cutD, this.cutDGoal);
      for (const p of this.parts) if (p.show) p.tNow = [step(p.tNow[0], p.tGoal[0]), step(p.tNow[1], p.tGoal[1]), step(p.tNow[2], p.tGoal[2])];
      const pulseAge = performance.now() / 1000 - this.pulseT;
      const pulse = pulseAge < 1.8 ? Math.pow(Math.sin(pulseAge * Math.PI / 0.6), 2) * (1 - pulseAge / 1.8) : 0;
      if (pulseAge < 1.8) moving = true;
      this._draw(pulse);
      this.needs = false;
      return moving;
    }

    _draw(pulse) {
      const gl = this.gl, u = this.u, cv = this.canvas;
      const dpr = Math.min(global.devicePixelRatio || 1, 2);
      const W = Math.max(2, Math.round(cv.clientWidth * dpr)), H = Math.max(2, Math.round(cv.clientHeight * dpr));
      if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
      gl.viewport(0, 0, W, H);
      const c = this.cam, b = this._basis(c);
      const eye = v3.add(c.target, v3.mul(b.back, c.dist));
      const proj = mPersp(this.fov, W / H, Math.max(2, c.dist * 0.04), c.dist * 6 + 3000);
      proj[9] = -(this.insetBottom / (cv.clientHeight || 600));       // keep the scene clear of the controls
      this.viewProj = mMul(proj, mLook(eye, c.target, [0, 0, 1]));
      gl.uniformMatrix4fv(u.uViewProj, false, this.viewProj);
      gl.uniform3fv(u.uEye, eye);
      gl.uniform3fv(u.uL1, v3.norm(v3.add(v3.add(v3.mul(b.r, -0.55), v3.mul(b.u, 0.75)), v3.mul(b.back, 0.62))));
      gl.uniform3fv(u.uL2, v3.norm(v3.add(v3.add(v3.mul(b.r, 0.8), v3.mul(b.u, -0.1)), v3.mul(b.back, 0.35))));
      gl.uniform3fv(u.uDimTo, this.dimTo);
      gl.uniform3fv(u.uHi, this.hi);
      gl.uniform3fv(u.uChA, this.meta.chamberA);
      gl.uniform3fv(u.uChB, this.meta.chamberB);
      gl.uniform2f(u.uFade, this.meta.zTop - 52, this.meta.zTop - 22);
      gl.uniform4f(u.uClip0, this.cutN[0], this.cutN[1], this.cutN[2], this.cutD);
      gl.uniform4f(u.uClip1, 0, 0, 1, this.fill === null ? 1e9 : this.fill);

      gl.clearColor(0, 0, 0, 0);
      gl.clearStencil(0);
      gl.stencilMask(0xff);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.disable(gl.BLEND);
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);

      const swellK = this.beat * this.swellScale * 1333.0;
      const solid = [], soft = [];
      for (const p of this.parts) {
        if (!p.show) continue;
        p.model = this.modelOf(p, p.tNow, this.beat);
        (p.ghost || p.glass ? soft : solid).push(p);
      }
      const mask = p => (this.cutOn && p.cut ? 1 : 0) | (this.fill !== null && p.id === 'heart' ? 2 : 0);
      const setPart = (p, mode) => {
        gl.uniformMatrix4fv(u.uModel, false, p.model);
        gl.uniform3fv(u.uColor, p.color);
        gl.uniform1f(u.uGloss, p.gloss);
        gl.uniform1f(u.uHatch, p.hatch);
        gl.uniform1f(u.uDim, this.hasFocus && !p.focus ? 0.66 : 0);
        gl.uniform1f(u.uPulse, p.focus ? pulse : 0);
        gl.uniform1f(u.uSwell, p.id === 'heart' ? swellK : 0);
        gl.uniform1f(u.uLift, p.id === 'heart' ? this.lift : 0);
        gl.uniform1i(u.uMode, mode);
        gl.uniform1f(u.uAlpha, 1);
      };
      // 1. opaque parts
      for (const p of solid) {
        setPart(p, 0);
        gl.uniform1i(u.uClipMask, mask(p));
        gl.bindVertexArray(p.vao);
        gl.drawArrays(gl.TRIANGLES, 0, p.count);
      }
      // 2. cut faces: count back faces minus front faces in the stencil, then fill where the plane is inside the solid
      for (const p of solid) {
        const m = mask(p);
        if (!m) continue;
        gl.enable(gl.STENCIL_TEST);
        gl.clear(gl.STENCIL_BUFFER_BIT);
        gl.colorMask(false, false, false, false);
        gl.depthMask(false);
        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.CULL_FACE);
        gl.stencilFunc(gl.ALWAYS, 0, 0xff);
        gl.stencilOpSeparate(gl.BACK, gl.KEEP, gl.KEEP, gl.INCR_WRAP);
        gl.stencilOpSeparate(gl.FRONT, gl.KEEP, gl.KEEP, gl.DECR_WRAP);
        setPart(p, 0);
        gl.uniform1i(u.uClipMask, m);
        gl.bindVertexArray(p.vao);
        gl.drawArrays(gl.TRIANGLES, 0, p.count);
        gl.colorMask(true, true, true, true);
        gl.depthMask(true);
        gl.enable(gl.DEPTH_TEST);
        gl.stencilFunc(gl.NOTEQUAL, 0, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
        setPart(p, 1);
        gl.uniformMatrix4fv(u.uModel, false, mIdent());
        gl.uniform1f(u.uSwell, 0);
        gl.uniform1f(u.uLift, 0);
        gl.bindVertexArray(this.capVao);
        gl.vertexAttrib3f(1, 0, 0, 1);
        gl.vertexAttrib1f(2, 1);
        if (m & 1) this._cap(this.cutN, this.cutD, m & 2, c.target);
        if (m & 2) this._cap([0, 0, 1], this.fill, m & 1, c.target);
        gl.disable(gl.STENCIL_TEST);
        gl.enable(gl.CULL_FACE);
      }
      // 3. outline round the parts this view is about: copies shifted in 8 directions, kept outside their own shape
      const marked = this.hasFocus ? solid.filter(p => p.focus) : [];
      if (marked.length) {
        const drawAll = mode => { for (const p of marked) { setPart(p, mode); gl.uniform1i(u.uClipMask, mask(p)); gl.bindVertexArray(p.vao); gl.drawArrays(gl.TRIANGLES, 0, p.count); } };
        gl.enable(gl.STENCIL_TEST);
        gl.clear(gl.STENCIL_BUFFER_BIT);
        gl.stencilFunc(gl.ALWAYS, 1, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
        gl.colorMask(false, false, false, false);
        gl.depthMask(false);
        drawAll(0);
        gl.colorMask(true, true, true, true);
        gl.stencilFunc(gl.NOTEQUAL, 1, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
        const px = 1.6 * dpr * (1 + 0.6 * pulse);
        for (let i = 0; i < 8; i++) {
          gl.uniform2f(u.uShift, Math.cos(i * Math.PI / 4) * px * 2 / W, Math.sin(i * Math.PI / 4) * px * 2 / H);
          drawAll(4);
        }
        gl.uniform2f(u.uShift, 0, 0);
        gl.depthMask(true);
        gl.disable(gl.STENCIL_TEST);
      }
      // 4. see-through parts
      if (soft.length) {
        gl.enable(gl.BLEND);
        gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        for (const p of soft) {
          setPart(p, p.ghost ? 2 : 3);
          gl.uniform1f(u.uAlpha, p.ghost ? 0.9 : 1.0);
          gl.uniform1f(u.uDim, p.ghost ? 0.5 : (this.hasFocus && !p.focus ? 0.5 : 0));
          gl.uniform1i(u.uClipMask, mask(p));
          if (p.glass && !p.ghost) gl.disable(gl.CULL_FACE); else gl.enable(gl.CULL_FACE);
          gl.bindVertexArray(p.vao);
          gl.drawArrays(gl.TRIANGLES, 0, p.count);
        }
        gl.depthMask(true);
        gl.disable(gl.BLEND);
        gl.enable(gl.CULL_FACE);
      }
      gl.bindVertexArray(null);
      this._placeLabels();
    }

    _cap(n, d, otherMask, near) {
      const gl = this.gl, u = this.u;
      const a = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
      const t1 = v3.norm(v3.cross(n, a)), t2 = v3.cross(n, t1), s = 2500;
      const c0 = v3.sub(near, v3.mul(n, v3.dot(n, near) - d));
      const q = (i, j) => v3.add(c0, v3.add(v3.mul(t1, i * s), v3.mul(t2, j * s)));
      const pts = [q(-1, -1), q(1, -1), q(1, 1), q(-1, -1), q(1, 1), q(-1, 1)];
      gl.bindBuffer(gl.ARRAY_BUFFER, this.capBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Float32Array(pts.flat()));
      gl.uniform3fv(u.uCapN, n);
      gl.uniform1i(u.uClipMask, otherMask);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    project(p) {
      const m = this.viewProj;
      const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
      if (w <= 0) return null;
      const x = (m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w, y = (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w;
      return [(x * 0.5 + 0.5) * this.canvas.clientWidth, (1 - (y * 0.5 + 0.5)) * this.canvas.clientHeight];
    }

    _placeLabels() {
      const W = this.canvas.clientWidth, H = this.canvas.clientHeight, small = W < 520 ? 0.62 : 1;
      const taken = this.avoid.map(r => r.slice()), floor = H - 6 - this.insetBottom;
      for (const l of this.labels) {
        const world = l.part ? mPoint(l.part.model, l.p) : l.p;
        const s = this.project(world);
        const ok = s && s[0] > -20 && s[0] < W + 20 && s[1] > -20 && s[1] < H + 20 && (!l.part || l.part.show);
        l.el.style.display = ok ? '' : 'none';
        l.line.style.display = l.dot.style.display = ok ? '' : 'none';
        if (!ok) continue;
        const bw = l.el.offsetWidth, bh = l.el.offsetHeight;
        let lx = s[0] + l.o[0] * small, ly = s[1] + l.o[1] * small;
        let left = l.o[0] >= 0 ? lx : lx - bw, top = ly - bh / 2;
        left = Math.max(6, Math.min(W - bw - 6, left));
        top = Math.max(6, Math.min(floor - bh, top));
        for (let tries = 0; tries < 8; tries++) {
          const hit = taken.find(r => left < r[2] + 5 && left + bw > r[0] - 5 && top < r[3] + 5 && top + bh > r[1] - 5);
          if (!hit) break;
          const down = hit[3] + 6 - top, up = top + bh - (hit[1] - 6);
          if ((down <= up || top - up < 6) && top + down + bh <= floor) top += down; else if (top - up >= 6) top -= up; else break;
        }
        taken.push([left, top, left + bw, top + bh]);
        l.el.style.transform = `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px)`;
        const ax = l.o[0] >= 0 ? left : left + bw, ay = top + bh / 2;
        l.line.setAttribute('x1', s[0].toFixed(1)); l.line.setAttribute('y1', s[1].toFixed(1));
        l.line.setAttribute('x2', ax.toFixed(1)); l.line.setAttribute('y2', ay.toFixed(1));
        l.dot.setAttribute('cx', s[0].toFixed(1)); l.dot.setAttribute('cy', s[1].toFixed(1));
      }
    }
  }

  global.HeartViewer = HeartViewer;
})(window);
