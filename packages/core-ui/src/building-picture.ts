/**
 * Draws a company building from its own boxes (GET /api/genvr/company/picture) with plain WebGL 2:
 * every box is one instance, glass comes last, and one shadow map gives the depth. One hidden canvas
 * draws for all pictures, so a page never holds more than one 3D context.
 */
export type BuildingShape = 'round' | 'rectangle' | 'hexagon' | 'pentagon' | 'twins' | 'corner' | 'tower' | 'mix';
export type RoomKind = 'mixed' | 'cool' | 'cute' | 'scary' | 'nature' | 'world';
/** A box: foot x, y, z, turn (4), size (3), colour, material (1 glass, 2 light). A seat: x, y, z, turn (4). */
export type BuildingPicture = {shape: BuildingShape; rooms: RoomKind; floors: number; roomCount: number; agents: number; boxes: number[][]; seats: number[][]};

type Vec = [number, number, number];
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec): Vec => { const n = Math.hypot(...a) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };
/** Column-major, as WebGL reads it. */
function times(a: number[], b: number[]): number[] {
  const out: number[] = [];
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) out.push(a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]);
  return out;
}
function look(eye: Vec, back: Vec): {view: number[]; right: Vec; up: Vec} {
  const right = unit(cross([0, 1, 0], back)), up = cross(back, right);
  return {right, up, view: [right[0], up[0], back[0], 0, right[1], up[1], back[1], 0, right[2], up[2], back[2], 0, -dot(right, eye), -dot(up, eye), -dot(back, eye), 1]};
}
/** Seen from above the entrance (it faces −z). */
const FROM = unit([-.62, .74, -.86]), SUN = unit([-.55, 1.1, -.2]), HALF = Math.tan(15 * Math.PI / 180);

/** Where the camera stands so that all these points fill the picture; `room` is the free edge. */
export function framing(points: ReadonlyArray<Vec>, aspect: number, room = 1.08): {eye: Vec; distance: number} {
  const {right, up} = look([0, 0, 0], FROM);
  let target: Vec = [0, 0, 0], distance = 100;
  if (!points.length) return {eye: FROM.map(n => n * 40) as Vec, distance: 40};
  for (let pass = 0; pass < 12; pass++) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of points) {
      const d = sub(p, target), depth = Math.max(1, distance - dot(d, FROM)), x = dot(d, right) / depth, y = dot(d, up) / depth;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    const mx = (x0 + x1) / 2 * distance, my = (y0 + y1) / 2 * distance;
    target = [0, 1, 2].map(i => target[i] + right[i] * mx + up[i] * my) as Vec;
    distance = Math.max(8, distance * Math.max((x1 - x0) / (2 * HALF * aspect), (y1 - y0) / (2 * HALF)) * room);
  }
  return {eye: [0, 1, 2].map(i => target[i] + FROM[i] * distance) as Vec, distance};
}

const SHIRTS = [0xe8542f, 0xf0a91c, 0x2f9c95, 0xd9337a, 0x3f6fe0, 0x7a4fc9], HAIR = [0x4a2f22, 0xd9b36a, 0x24201f, 0x9a9a9a, 0x7b3b22], SKIN = [0xe8b792, 0xc68a62, 0x8d5a3b, 0xf0cba8];
/** Small box people on their chairs. */
export const people = (seats: number[][]): number[][] => seats.flatMap(([x, y, z, ...turn], n) => [
  [x, y + .5, z, ...turn, .55, .62, .34, SHIRTS[n % 6], 0], [x, y + 1.13, z, ...turn, .42, .36, .42, SKIN[(n * 3) % 4], 0], [x, y + 1.43, z, ...turn, .46, .14, .46, HAIR[(n * 2) % 5], 0]]);

const VERTEX = `#version 300 es
precision highp float;
layout(location=0) in vec3 at; layout(location=1) in vec3 face; layout(location=2) in vec3 foot; layout(location=3) in vec4 turn; layout(location=4) in vec3 size; layout(location=5) in vec4 paint;
uniform mat4 camera, light; out vec3 n; out vec4 shade; out vec4 colour;
vec3 spin(vec3 v){return v+2.*cross(turn.xyz,cross(turn.xyz,v)+turn.w*v);}
void main(){vec3 p=foot+spin(at*size);n=spin(face);colour=paint;shade=light*vec4(p,1.);gl_Position=camera*vec4(p,1.);}`;
const FRAGMENT = `#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 n; in vec4 shade; in vec4 colour; uniform sampler2DShadow map; uniform vec3 sun; uniform int pass; out vec4 pixel;
void main(){
 if(pass==0){pixel=vec4(1.);return;}
 vec3 s=shade.xyz/shade.w*.5+.5;float lit=0.;for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)lit+=texture(map,vec3(s.xy+vec2(x,y)/2048.,s.z-.0012));lit/=9.;
 if(pass==2){float dark=(1.-lit)*.3;pixel=vec4(vec3(.16,.22,.32)*dark,dark);return;}
 vec3 m=normalize(n);float day=max(dot(m,sun),0.)*lit;
 vec3 c=colour.a>1.5?colour.rgb*1.08:colour.rgb*(.6+.1*m.y+.42*day);
 float a=pass==3?.24:1.;pixel=vec4(min(c,1.)*a,a);
}`;

type Painter = {canvas: HTMLCanvasElement; gl: WebGL2RenderingContext; program: WebGLProgram; map: WebGLTexture; depth: WebGLFramebuffer};
let painter: Painter | null | undefined;
function make(): Painter | null {
  const canvas = document.createElement('canvas'), gl = canvas.getContext('webgl2', {antialias: true, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true});
  if (!gl) return null;
  const program = gl.createProgram()!;
  for (const [kind, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) { const s = gl.createShader(kind)!; gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(program, s); }
  gl.linkProgram(program); if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  const map = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, map); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, 2048, 2048);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  const depth = gl.createFramebuffer()!; gl.bindFramebuffer(gl.FRAMEBUFFER, depth); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, map, 0); gl.drawBuffers([gl.NONE]);
  return {canvas, gl, program, map, depth};
}
/** The six sides of a box that stands on its foot: place and direction of each corner. */
const CUBE = (() => {
  const out: number[] = [];
  for (let axis = 0; axis < 3; axis++) for (const side of [-1, 1]) for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
    const p = [0, 0, 0], n = [0, 0, 0]; p[axis] = side / 2; p[(axis + 1) % 3] = u / 2 * side; p[(axis + 2) % 3] = v / 2; p[1] += .5; n[axis] = side; out.push(...p, ...n);
  }
  return new Float32Array(out);
})();

/** Paints the building on this canvas; false when this computer cannot draw it. */
export function paintBuilding(on: HTMLCanvasElement, picture: BuildingPicture, width: number, height: number): boolean {
  if (painter === undefined || painter?.gl.isContextLost()) painter = make();
  const flat = on.getContext('2d'); if (!painter || !flat || width < 1 || height < 1) return false;
  const {canvas, gl, program, map, depth} = painter;
  canvas.width = on.width = width; canvas.height = on.height = height;
  const solid = [...picture.boxes.filter(b => b[11] !== 1), ...people(picture.seats.slice(0, picture.agents))], glass = picture.boxes.filter(b => b[11] === 1);
  const points: Vec[] = []; let low = Infinity;
  for (const b of picture.boxes) { const r = Math.min(3, Math.max(b[7], b[9]) / 2); low = Math.min(low, b[1]); points.push([b[0] - r, b[1], b[2] - r], [b[0] + r, b[1] + b[8], b[2] + r]); }
  const {eye, distance} = framing(points, width / height), near = Math.max(1, distance * .1), far = distance * 3, f = 1 / HALF;
  const camera = times([f * height / width, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0], look(eye, FROM).view);
  let mid: Vec = [0, 0, 0], reach = 1; for (const p of points) mid = [mid[0] + p[0] / points.length, mid[1] + p[1] / points.length, mid[2] + p[2] / points.length];
  for (const p of points) reach = Math.max(reach, Math.hypot(...sub(p, mid)));
  reach *= 1.05; const light = times([1 / reach, 0, 0, 0, 0, 1 / reach, 0, 0, 0, 0, -1 / (reach * 2), 0, 0, 0, 0, 1], look(mid, SUN).view);
  // The ground only catches the shadow, so the picture sits on any background.
  const ground = [mid[0], low - .05, mid[2], 0, 0, 0, 1, reach * 8, .04, reach * 8, 0xffffff, 0], all = [...solid, ground, ...glass], rows = new Float32Array(all.length * 14);
  all.forEach((b, i) => rows.set([...b.slice(0, 10), (b[10] >> 16 & 255) / 255, (b[10] >> 8 & 255) / 255, (b[10] & 255) / 255, b[11]], i * 14));
  gl.useProgram(program); const cube = gl.createBuffer(), boxes = gl.createBuffer(), array = gl.createVertexArray(); gl.bindVertexArray(array);
  gl.bindBuffer(gl.ARRAY_BUFFER, cube); gl.bufferData(gl.ARRAY_BUFFER, CUBE, gl.STATIC_DRAW);
  for (const [at, from] of [[0, 0], [1, 12]]) { gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 3, gl.FLOAT, false, 24, from); }
  gl.bindBuffer(gl.ARRAY_BUFFER, boxes); gl.bufferData(gl.ARRAY_BUFFER, rows, gl.STATIC_DRAW);
  const draw = (pass: number, first: number, count: number) => {
    for (const [at, size, from] of [[2, 3, 0], [3, 4, 3], [4, 3, 7], [5, 4, 10]]) { gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, size, gl.FLOAT, false, 56, first * 56 + from * 4); gl.vertexAttribDivisor(at, 1); }
    gl.uniform1i(gl.getUniformLocation(program, 'pass'), pass); gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, count);
  };
  const matrix = (name: string, m: number[]) => gl.uniformMatrix4fv(gl.getUniformLocation(program, name), false, m);
  gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.depthMask(true); matrix('light', light); gl.uniform3fv(gl.getUniformLocation(program, 'sun'), SUN); gl.uniform1i(gl.getUniformLocation(program, 'map'), 0);
  gl.bindTexture(gl.TEXTURE_2D, null); gl.bindFramebuffer(gl.FRAMEBUFFER, depth); gl.viewport(0, 0, 2048, 2048); gl.clear(gl.DEPTH_BUFFER_BIT); matrix('camera', light); draw(0, 0, solid.length);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindTexture(gl.TEXTURE_2D, map); gl.viewport(0, 0, width, height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); matrix('camera', camera);
  draw(1, 0, solid.length); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); draw(2, solid.length, 1); gl.depthMask(false); if (glass.length) draw(3, solid.length + 1, glass.length); gl.depthMask(true);
  flat.clearRect(0, 0, width, height); flat.drawImage(canvas, 0, 0);
  gl.deleteBuffer(cube); gl.deleteBuffer(boxes); gl.deleteVertexArray(array);
  return true;
}
