import type { Adjustments, Color, ImageSummary, Rect } from '../lib/types';
import { TileCache } from './tileCache';
import { TileLoader, type WantedTile } from './tileLoader';
import { imagePixelAt } from './samplePoint';
import { chooseLevel, tileImageRect, tileKey, visibleTiles, type Size, type View } from './viewport';

export const GPU_BUDGET_BYTES = 384 * 1024 * 1024;

export interface DrawInfo { cpuMs: number; level: number; drawn: number; loaded: number; inflight: number; pending: number; gpuBytes: number }

const VS = `#version 300 es
in vec2 aPos;
uniform vec4 uRect;   // device px: x, y, w, h
uniform vec2 uCanvas; // device px
out vec2 vUv;
void main() {
  vUv = aPos;
  vec2 p = uRect.xy + aPos * uRect.zw;
  gl_Position = vec4(p.x / uCanvas.x * 2.0 - 1.0, 1.0 - p.y / uCanvas.y * 2.0, 0.0, 1.0);
}`;
const FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform bool uAdjOn;
uniform vec4 uAdj;  // x: exposure gain 2^(E/50), y: temperature 0.2*T/100, z: brightness gamma 2^(-B/100), w: contrast 2^(C/50)
uniform float uSat; // 1 + S/100
uniform bool uPaper; // the grown canvas around the picture: the transparency checkerboard only
uniform bool uBare;  // on a backdrop: no checkerboard, the page behind shows through transparent pixels
out vec4 outColor;
vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c)); }
vec3 toSrgb(vec3 l) { return mix(l * 12.92, 1.055 * pow(l, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), l)); }
// Mirrors edit/adjust.ts (docs/p0-completion.md "Adjustments"); input and output are straight-alpha colour.
vec3 adjust(vec3 c) {
  vec3 l = toLinear(c) * uAdj.x;
  l *= vec3(1.0 + uAdj.y, 1.0, 1.0 - uAdj.y);
  c = toSrgb(clamp(l, 0.0, 1.0));
  c = pow(c, vec3(uAdj.z));
  c = clamp((c - 0.5) * uAdj.w + 0.5, 0.0, 1.0);
  float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
  return clamp(y + (c - y) * uSat, 0.0, 1.0);
}
void main() {
  if (uPaper) {
    vec2 pq = floor(gl_FragCoord.xy / 8.0);
    outColor = vec4(vec3(mod(pq.x + pq.y, 2.0) < 1.0 ? 0.80 : 0.62), 1.0);
    return;
  }
  vec4 c = texture(uTex, vUv);               // straight alpha
  if (uAdjOn) c.rgb = adjust(c.rgb);         // before the premultiply and the checkerboard composite
  vec3 pre = c.rgb * c.a;                    // premultiply in shader
  vec2 q = floor(gl_FragCoord.xy / 8.0);
  float chk = mod(q.x + q.y, 2.0) < 1.0 ? 0.80 : 0.62;
  outColor = uBare ? vec4(pre, c.a) : vec4(pre + vec3(chk) * (1.0 - c.a), 1.0);  // composited over checkerboard, no GPU blending
}`;

function compile(gl: WebGL2RenderingContext, type: number, src: string) {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader error');
  return s;
}

export interface RenderStats {
  rendererString: string; frames: number; drawP95Ms: number; tilesLoaded: number; tilesFailed: number;
  idle: boolean;
}
export interface SampleResult { samples: number; nonBackground: number }

export class TileRenderer {
  private frames = 0;
  private uploaded = 0;
  private drawMs: number[] = [];
  private gl!: WebGL2RenderingContext;
  private prog!: WebGLProgram;
  private vao!: WebGLVertexArrayObject;
  private samplers!: { linear: WebGLSampler; nearest: WebGLSampler };
  private uRect!: WebGLUniformLocation; private uCanvas!: WebGLUniformLocation;
  private uPaper!: WebGLUniformLocation; private uBare!: WebGLUniformLocation; private uAdjOn!: WebGLUniformLocation; private uAdj!: WebGLUniformLocation; private uSat!: WebGLUniformLocation;
  private adjust: Adjustments | null = null;
  private cache: TileCache<WebGLTexture>;
  private loader: TileLoader;
  private doc: ImageSummary | null = null;
  private lost = false;
  private disposed = false;
  private res: { prog?: WebGLProgram; vao?: WebGLVertexArrayObject; bufs: WebGLBuffer[]; shaders: WebGLShader[]; samplers: WebGLSampler[] } = { bufs: [], shaders: [], samplers: [] };
  private onLost = (e: Event) => { if (this.disposed) return; e.preventDefault(); this.lost = true; this.loader.cancelAll(); };
  private onRestored = () => { if (this.disposed) return; this.lost = false; this.cache.clear(); this.initGl(); this.onInvalidate(); };
  /** Leave the image out (an animation is shown above the canvas instead). */
  hideImage = false;
  /** The grown canvas (document px, may reach past the picture on any side): the part outside the picture is drawn as paper. */
  extent: Rect | null = null;
  /** The picture sits on a backdrop drawn by the page under the canvas: transparent pixels (and the grown canvas) stay
   * transparent instead of showing the checkerboard, as the export puts the backdrop behind them. */
  bare = false;
  bg: [number, number, number] = [0.576, 0.576, 0.588]; // #939396 (light --canvas); ImageCanvas sets it from the theme
  onInvalidate: () => void = () => {};
  onError: (msg: string) => void = () => {};

  constructor(private canvas: HTMLCanvasElement, fetchTile: (docId: number, l: number, c: number, r: number, s: AbortSignal) => Promise<ArrayBuffer>) {
    this.cache = new TileCache<WebGLTexture>(GPU_BUDGET_BYTES, (_k, tex) => { if (!this.lost && !this.disposed) this.gl.deleteTexture(tex); });
    this.loader = new TileLoader(
      (t, signal) => fetchTile(this.doc!.docId, t.level, t.col, t.row, signal),
      (t, data) => this.upload(t, data),
      (t, e) => this.onError(`Tile ${t.level}/${t.col}/${t.row} failed: ${(e as { message?: string })?.message ?? e}`),
    );
    canvas.addEventListener('webglcontextlost', this.onLost);
    canvas.addEventListener('webglcontextrestored', this.onRestored);
    this.initGl();
  }

  private initGl() {
    const gl = this.canvas.getContext('webgl2', { antialias: false, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    this.res = { bufs: [], shaders: [], samplers: [] };
    const p = gl.createProgram()!;
    const vs = compile(gl, gl.VERTEX_SHADER, VS), fs = compile(gl, gl.FRAGMENT_SHADER, FS);
    this.res.shaders.push(vs, fs); this.res.prog = p;
    gl.attachShader(p, vs); gl.attachShader(p, fs);
    gl.bindAttribLocation(p, 0, 'aPos'); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link error');
    this.prog = p;
    this.uRect = gl.getUniformLocation(p, 'uRect')!; this.uCanvas = gl.getUniformLocation(p, 'uCanvas')!;
    this.uPaper = gl.getUniformLocation(p, 'uPaper')!; this.uBare = gl.getUniformLocation(p, 'uBare')!; this.uAdjOn = gl.getUniformLocation(p, 'uAdjOn')!; this.uAdj = gl.getUniformLocation(p, 'uAdj')!; this.uSat = gl.getUniformLocation(p, 'uSat')!;
    this.vao = gl.createVertexArray()!; gl.bindVertexArray(this.vao); this.res.vao = this.vao;
    const buf = gl.createBuffer()!; this.res.bufs.push(buf); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const mk = (f: number) => {
      const s = gl.createSampler()!;
      gl.samplerParameteri(s, gl.TEXTURE_MIN_FILTER, f); gl.samplerParameteri(s, gl.TEXTURE_MAG_FILTER, f);
      gl.samplerParameteri(s, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.samplerParameteri(s, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.res.samplers.push(s);
      return s;
    };
    this.samplers = { linear: mk(gl.LINEAR), nearest: mk(gl.NEAREST) };
  }

  setDocument(doc: ImageSummary | null) {
    this.loader.cancelAll();
    this.cache.clear();
    this.doc = doc;
    this.onInvalidate();
  }

  /** Live colour-adjustment preview (null = none). Redraws when it changes. */
  setAdjust(adjust: Adjustments | null) {
    const a = adjust && ![adjust.exposure, adjust.temperature, adjust.brightness, adjust.contrast, adjust.saturation].every((v) => v === 0) ? adjust : null;
    const prev = this.adjust;
    if (a === prev || (a && prev && a.exposure === prev.exposure && a.temperature === prev.temperature && a.brightness === prev.brightness
      && a.contrast === prev.contrast && a.saturation === prev.saturation)) return;
    this.adjust = a;
    this.onInvalidate();
  }

  private upload(t: WantedTile, data: ArrayBuffer) {
    if (this.lost || !this.doc) return;
    const lv = this.doc.levels[t.level];
    const w = Math.min(this.doc.tileSize, lv.width - t.col * this.doc.tileSize);
    const h = Math.min(this.doc.tileSize, lv.height - t.row * this.doc.tileSize);
    if (data.byteLength !== w * h * 4) { this.onError(`Tile ${t.level}/${t.col}/${t.row}: expected ${w * h * 4} bytes, got ${data.byteLength}`); return; }
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(data));
    this.cache.set(t.key, tex, w * h * 4);
    this.uploaded++;
    this.onInvalidate();
  }

  /** Draw a frame. `vp` in CSS px. */
  draw(view: View, vp: Size, dpr: number): DrawInfo {
    if (this.disposed) return { cpuMs: 0, level: 0, drawn: 0, loaded: 0, inflight: 0, pending: 0, gpuBytes: 0 };
    const t0 = performance.now();
    const gl = this.gl;
    const doc = this.doc;
    const info: DrawInfo = { cpuMs: 0, level: 0, drawn: 0, loaded: this.cache.size, inflight: this.loader.inflightCount, pending: this.loader.pendingCount, gpuBytes: this.cache.totalBytes };
    if (this.lost) return info;
    const cw = Math.round(vp.width * dpr), ch = Math.round(vp.height * dpr);
    if (this.canvas.width !== cw) this.canvas.width = cw;
    if (this.canvas.height !== ch) this.canvas.height = ch;
    gl.viewport(0, 0, cw, ch);
    // transparent outside the picture: the stage background (and its hint text) shows through; pixels drawn are opaque
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    if (doc && this.extent && !this.bare) this.drawPaper(view, vp, dpr, doc, this.extent, cw, ch);
    // an animation plays in the page above the canvas: draw only the backdrop under it
    if (!doc || this.hideImage) return info;

    this.cache.beginFrame();
    const img = { width: doc.width, height: doc.height };
    const n = doc.levels.length;
    const target = chooseLevel(view.scale, dpr, n);
    info.level = target;
    // wanted: target, one finer-fallback (target+1), coarsest
    const wanted: WantedTile[] = [];
    const levelsWanted = new Set([target, Math.min(target + 1, n - 1), n - 1]);
    for (const l of levelsWanted) {
      for (const t of visibleTiles(view, vp, img, doc.levels, l, doc.tileSize)) {
        const r = tileImageRect(img, doc.levels[l], doc.tileSize, t.col, t.row);
        const dx = r.x + r.width / 2 - view.cx, dy = r.y + r.height / 2 - view.cy;
        wanted.push({ key: tileKey(doc.docId, l, t.col, t.row), level: l, col: t.col, row: t.row, dist: Math.hypot(dx, dy) });
      }
    }

    gl.useProgram(this.prog); gl.bindVertexArray(this.vao);
    gl.uniform2f(this.uCanvas, cw, ch);
    const adj = this.adjust;
    gl.uniform1i(this.uAdjOn, adj ? 1 : 0);
    gl.uniform1i(this.uBare, this.bare ? 1 : 0);
    if (adj) {
      gl.uniform4f(this.uAdj, 2 ** (adj.exposure / 50), (0.2 * adj.temperature) / 100, 2 ** (-adj.brightness / 100), 2 ** (adj.contrast / 50));
      gl.uniform1f(this.uSat, 1 + adj.saturation / 100);
    }
    gl.activeTexture(gl.TEXTURE0);
    // painter's order: coarsest -> target, only visible tiles
    for (let l = n - 1; l >= target; l--) {
      const lv = doc.levels[l];
      const texelDevPx = view.scale * dpr * (doc.width / lv.width);
      const sampler = texelDevPx > 2 ? this.samplers.nearest : this.samplers.linear;
      gl.bindSampler(0, sampler);
      for (const t of visibleTiles(view, vp, img, doc.levels, l, doc.tileSize)) {
        const tex = this.cache.use(tileKey(doc.docId, l, t.col, t.row));
        if (!tex) continue;
        const r = tileImageRect(img, lv, doc.tileSize, t.col, t.row);
        const x = ((r.x - view.cx) * view.scale + vp.width / 2) * dpr;
        const y = ((r.y - view.cy) * view.scale + vp.height / 2) * dpr;
        gl.uniform4f(this.uRect, x, y, r.width * view.scale * dpr, r.height * view.scale * dpr);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        info.drawn++;
      }
    }
    this.loader.setWanted(wanted, (k) => this.cache.has(k));
    info.loaded = this.cache.size; info.inflight = this.loader.inflightCount; info.pending = this.loader.pendingCount;
    info.gpuBytes = this.cache.totalBytes;
    info.cpuMs = performance.now() - t0;
    this.frames++;
    this.drawMs.push(info.cpuMs); if (this.drawMs.length > 500) this.drawMs.shift();
    return info;
  }

  /** The part of `ext` outside the picture, as up to four strips (checkerboard, no tiles). */
  private drawPaper(view: View, vp: Size, dpr: number, doc: ImageSummary, ext: Rect, cw: number, ch: number) {
    const gl = this.gl;
    const x0 = ext.x, y0 = ext.y, x1 = ext.x + ext.width, y1 = ext.y + ext.height;
    const strips: Rect[] = [];
    const add = (x: number, y: number, w: number, h: number) => { if (w > 0 && h > 0) strips.push({ x, y, width: w, height: h }); };
    add(x0, y0, ext.width, Math.min(0, y1) - y0);                                  // above the picture
    add(x0, Math.max(doc.height, y0), ext.width, y1 - Math.max(doc.height, y0));  // below
    const top = Math.max(0, y0), bottom = Math.min(doc.height, y1);
    add(x0, top, Math.min(0, x1) - x0, bottom - top);                              // left
    add(Math.max(doc.width, x0), top, x1 - Math.max(doc.width, x0), bottom - top); // right
    if (!strips.length) return;
    gl.useProgram(this.prog); gl.bindVertexArray(this.vao);
    gl.uniform2f(this.uCanvas, cw, ch);
    gl.uniform1i(this.uPaper, 1);
    for (const r of strips) {
      gl.uniform4f(this.uRect, ((r.x - view.cx) * view.scale + vp.width / 2) * dpr, ((r.y - view.cy) * view.scale + vp.height / 2) * dpr, r.width * view.scale * dpr, r.height * view.scale * dpr);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.uniform1i(this.uPaper, 0);
  }

  /** Minimal stats for the self-test. */
  stats(): RenderStats {
    let rendererString = 'unknown';
    try {
      const ext = this.gl.getExtension('WEBGL_debug_renderer_info');
      rendererString = String(this.gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : this.gl.RENDERER));
    } catch { /* keep default */ }
    const d = [...this.drawMs].sort((a, b) => a - b);
    return {
      rendererString, frames: this.frames,
      drawP95Ms: d.length ? d[Math.min(d.length - 1, Math.floor(d.length * 0.95))] : 0,
      tilesLoaded: this.uploaded, tilesFailed: this.loader.failedCount,
      idle: this.loader.inflightCount === 0 && this.loader.pendingCount === 0,
    };
  }

  /**
   * Draw now, then read an n x n grid of pixels inside `rect` (CSS px, viewport space)
   * in the same task (the drawing buffer is not preserved across tasks).
   */
  drawAndSample(view: View, vp: Size, dpr: number, rect: { x: number; y: number; width: number; height: number }, n: number): SampleResult {
    this.draw(view, vp, dpr);
    const gl = this.gl;
    const ch = this.canvas.height, cw = this.canvas.width;
    const bg = this.bg.map((v) => Math.round(v * 255));
    const px = new Uint8Array(4);
    let nonBackground = 0, samples = 0;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = Math.min(cw - 1, Math.max(0, Math.floor((rect.x + rect.width * (i + 0.5) / n) * dpr)));
        const y = Math.min(ch - 1, Math.max(0, Math.floor((rect.y + rect.height * (j + 0.5) / n) * dpr)));
        gl.readPixels(x, ch - 1 - y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        samples++;
        if (px[3] > 8 && (Math.abs(px[0] - bg[0]) > 2 || Math.abs(px[1] - bg[1]) > 2 || Math.abs(px[2] - bg[2]) > 2)) nonBackground++;
      }
    }
    return { samples, nonBackground };
  }

  /**
   * The colour the picture shows at viewport point (x, y) (CSS px), read right after a draw in the same task, or null
   * when that point is outside the picture (or nothing can be read). Opaque: a see-through pixel shows over the
   * checkerboard. But on a backdrop (`bare`), where the page behind shows through: the pixel then comes as drawn, its
   * colour multiplied by its alpha, with that alpha, and the caller puts it over what lies behind (ImageCanvas).
   */
  samplePixel(view: View, vp: Size, dpr: number, x: number, y: number): Color | null {
    const doc = this.doc;
    if (!doc || this.lost || this.disposed || !imagePixelAt(view, vp, doc, { x, y })) return null;
    this.draw(view, vp, dpr);
    const gl = this.gl;
    const ch = this.canvas.height, cw = this.canvas.width;
    const px = new Uint8Array(4);
    gl.readPixels(Math.min(cw - 1, Math.max(0, Math.floor(x * dpr))), ch - 1 - Math.min(ch - 1, Math.max(0, Math.floor(y * dpr))), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return { r: px[0], g: px[1], b: px[2], a: this.bare ? px[3] : 255 };
  }

  dispose() {
    if (this.disposed) return;
    this.loader.cancelAll(); this.cache.clear();
    this.disposed = true;
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored);
    if (!this.lost && this.gl) {
      const gl = this.gl, r = this.res;
      for (const s of r.samplers) gl.deleteSampler(s);
      for (const b of r.bufs) gl.deleteBuffer(b);
      if (r.vao) gl.deleteVertexArray(r.vao);
      for (const sh of r.shaders) gl.deleteShader(sh);
      if (r.prog) gl.deleteProgram(r.prog);
    }
    this.res = { bufs: [], shaders: [], samplers: [] };
  }
}
