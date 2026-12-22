// The print under everything: a woodblock winter night in the manner of Hiroshi
// Yoshida, a small island of old pines in a still mountain lake (and its
// overcast daytime edition). Snow falls through it in three depths and drifts
// with the wind; it swirls away from the pointer and a click sends a gust
// through it. The reflection in the lake shimmers and ripples where the hand
// passes, and the snow thickens while an AI is working. On busy pages the print
// sinks back so the words stay clear.
import { useEffect, useRef } from "react";

const VERT = `#version 300 es
in vec2 p; void main(){ gl_Position=vec4(p,0.,1.); }`;

const TRAIL = 24, DROPS = 4;
const FRAG = `#version 300 es
precision highp float;
uniform vec2 uRes, uImg; uniform float uLeft,uTime,uCell,uNight,uWork,uQuiet,uReady;
uniform sampler2D uDark, uLight;
uniform vec4 uTrail[${TRAIL}]; uniform vec4 uDrop[${DROPS}];
out vec4 o;
float h1(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
// the print, carried on past its edges: mirrored at the sides, and above its top the sky goes on, settling into its own colour
vec3 at(sampler2D tex, vec2 uv){
  vec2 q=vec2(abs(uv.x),uv.y); q.x=q.x>1.?2.-q.x:q.x;
  if(uv.y>=0.) return texture(tex,clamp(q,vec2(.001),vec2(.999))).rgb;
  vec3 m=texture(tex,vec2(clamp(q.x,.001,.999),min(-uv.y,.999))).rgb, b=textureLod(tex,vec2(clamp(q.x,.001,.999),.03),6.).rgb;
  return mix(m,b,smoothstep(0.,.09,-uv.y));
}
// falling snow: three depths of flakes, each in its own grid, carried down and across by the wind
float snow(vec2 px, vec2 push, float t, float dense){
  float acc=0.;
  for(int l=0;l<3;l++){
    float fl=float(l), cell=uCell*(1.55-fl*.38), speed=cell*(.34+fl*.2)*(1.+.45*uWork);
    vec2 q=px-push*(.55+fl*.25);
    q.y-=t*speed; q.x-=t*speed*.22+sin(t*.23+fl*1.7)*cell*.35;
    vec2 id=floor(q/cell), f=fract(q/cell)-.5;
    float r=h1(id+fl*17.31);
    if(r>dense) continue;
    vec2 c=(vec2(h1(id*1.73+3.1+fl),h1(id*2.31+7.7+fl))-.5)*.72;
    c.x+=sin(t*(.5+r*.7)+r*6.283)*.13;
    float rad=.75+fl*.55+r*.5, d=length((f-c)*cell);
    acc+=smoothstep(rad+.9,rad*.2,d)*(.38+fl*.22);
  }
  return acc;
}
void main(){
  vec2 px=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y);
  float t=uTime;
  // the hand and the gusts: flakes are pushed away from where the pointer has been, and from each click
  vec2 push=vec2(0.), ripple=vec2(0.);
  for(int i=0;i<${TRAIL};i++){ vec4 p=uTrail[i]; if(p.z<=0.) continue; float age=t-p.w; vec2 d=px-p.xy; float r=length(d)+1e-3;
    float a=p.z*exp(-age*1.1)*exp(-r*r/(uCell*uCell*6.));
    push+=d/r*a*uCell*1.3; ripple+=d/r*sin(r/(uCell*.3)-age*6.)*a*uCell*.06; }
  for(int i=0;i<${DROPS};i++){ vec4 d=uDrop[i]; if(d.w<=0.) continue; float age=t-d.z; vec2 v=px-d.xy; float r=length(v)+1e-3;
    float x=r-age*uCell*9., w=uCell*(1.4+age*1.2), a=exp(-x*x/(w*w))*exp(-age*.8);
    push+=v/r*a*uCell*2.6; ripple+=v/r*sin(x/w*3.1)*a*uCell*.14; }
  // the print spans the work area beside the sidebar, centred on it, and sits low: the foot of the reflection
  // runs off the bottom so the island stays below the words, and the sky carries on above the sheet
  float span=uRes.x-uLeft, s=max(span/uImg.x,uRes.y*.85/uImg.y); vec2 sz=uImg*s;
  vec2 off=vec2(uLeft+(span-sz.x)*.5,uRes.y-sz.y*.94);
  vec2 uv=(px-off)/sz;
  // the lake below the island: its reflection shimmers row by row, and ripple where the hand passes
  float water=smoothstep(.835,.865,uv.y);
  uv.x+=(sin(uv.y*260.+t*1.3)*.0011+sin(uv.y*97.-t*.8)*.0008)*water;
  uv+=ripple/sz*water;
  vec3 night=at(uDark,uv), day=at(uLight,uv);
  vec3 col=mix(day,night,uNight);
  // busy pages: the print sinks into the paper so the words stay clear
  vec3 paper=mix(vec3(.925,.937,.953),vec3(.035,.047,.075),uNight);
  float warm=clamp((col.r-max(col.g,col.b))*2.5,0.,1.);
  col=mix(col,paper,uQuiet*mix(mix(.8,.76,uNight),.9,warm));
  col=mix(paper,col,uReady);
  // the snow, over everything, thinner on busy pages
  float f=snow(px,push,t,mix(.34,.5,uWork))*mix(1.,.45,uQuiet)*uReady;
  vec3 flake=mix(vec3(.86,.9,.95),vec3(.93,.95,.98),uNight);
  col=mix(col,flake,clamp(f,0.,1.)*mix(.85,.8,uNight));
  col+=(h1(gl_FragCoord.xy+t)-.5)/255.;
  o=vec4(col,1.);
}`;

export default function PrintGround({ night = true, working = false, quiet = false }: { night?: boolean; working?: boolean; quiet?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null), g = useRef<ReturnType<typeof build> | null>(null);
  useEffect(() => { g.current = ref.current && build(ref.current); g.current?.set(night, working, quiet); return () => { g.current?.stop(); g.current = null; }; }, []);
  useEffect(() => { g.current?.set(night, working, quiet); }, [night, working, quiet]);
  return <canvas ref={ref} className="wall print-ground" aria-hidden="true" style={{ background: night ? "#0b0e13" : "#eceff3" }} />;
}

function build(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "low-power" });
  if (!gl) return null;
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const make = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error("print", gl.getShaderInfoLog(s)); return s; };
  const prog = gl.createProgram()!; gl.attachShader(prog, make(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, make(gl.FRAGMENT_SHADER, FRAG)); gl.bindAttribLocation(prog, 0, "p"); gl.linkProgram(prog); gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const U = new Map<string, WebGLUniformLocation | null>(); const u = (n: string) => { if (!U.has(n)) U.set(n, gl.getUniformLocation(prog, n)); return U.get(n)!; };
  const trail = new Float32Array(TRAIL * 4), drops = new Float32Array(DROPS * 4);
  let head = 0, drop = 0, raf = 0, last = 0, clock = 0, dead = false, dark = 1, wantDark = 1, work = 0, wantWork = 0, hush = 0, wantHush = 0, ready = 0, loaded = 0, lastX = -1e4, lastY = -1e4, busyUntil = 0;
  let img = [1624, 893];
  // the two editions of the print, night and day
  const texture = (unit: number, src: string) => {
    const tex = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([11, 14, 19, 255]));
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const im = new Image(); im.decoding = "async";
    im.onload = () => { if (dead) return; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im); gl.generateMipmap(gl.TEXTURE_2D); img = [im.naturalWidth, im.naturalHeight]; loaded++; busyUntil = performance.now() + 900; wake(); };
    im.src = src;
  };
  texture(0, "/print/night.webp"); texture(1, "/print/day.webp");
  gl.uniform1i(u("uDark"), 0); gl.uniform1i(u("uLight"), 1);
  const scale = () => Math.min(devicePixelRatio || 1, 1.5);
  const size = () => { const d = scale(), w = Math.max(1, Math.round(canvas.clientWidth * d)), h = Math.max(1, Math.round(canvas.clientHeight * d)); if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; } return d; };
  // where the work area starts, so the print centres on it rather than on the whole window
  let left = 0; const measure = () => { const st = document.querySelector(".stage"); left = st ? Math.max(0, st.getBoundingClientRect().left) : 0; };
  const draw = () => {
    measure();
    const d = size(), rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16; gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(u("uRes"), canvas.width, canvas.height); gl.uniform2f(u("uImg"), img[0], img[1]); gl.uniform1f(u("uCell"), rem * 2.6 * d); gl.uniform1f(u("uTime"), clock); gl.uniform1f(u("uLeft"), left * d);
    gl.uniform1f(u("uNight"), dark); gl.uniform1f(u("uWork"), work); gl.uniform1f(u("uQuiet"), hush); gl.uniform1f(u("uReady"), ready);
    gl.uniform4fv(u("uTrail"), trail); gl.uniform4fv(u("uDrop"), drops);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const ease = (v: number, to: number, k: number) => { const n = v + (to - v) * k; return Math.abs(to - n) < 0.004 ? to : n; };
  // The sea moves at a calm 30 frames a second; nothing runs while the window is hidden or motion is turned off.
  const step = (now: number) => {
    raf = 0; if (dead || document.hidden) return;
    if (now - last < 31) { raf = requestAnimationFrame(step); return; }
    const dt = Math.min(0.05, (now - last) / 1000 || 0.033); last = now;
    if (!still.matches) clock += dt;
    const k = still.matches ? 1 : Math.min(1, dt * 4);
    dark = ease(dark, wantDark, k); work = ease(work, wantWork, Math.min(1, dt * 1.5)); hush = ease(hush, wantHush, k); ready = ease(ready, loaded ? 1 : 0, k);
    draw();
    if (!still.matches || dark !== wantDark || hush !== wantHush || now < busyUntil) raf = requestAnimationFrame(step);
  };
  const wake = () => { if (!raf && !dead && !document.hidden) { last = performance.now() - 40; raf = requestAnimationFrame(step); } };
  const move = (e: PointerEvent) => {
    if (still.matches) return; const d = scale(), x = e.clientX * d, y = e.clientY * d;
    if (Math.hypot(x - lastX, y - lastY) < 9 * d) return; lastX = x; lastY = y;
    trail.set([x, y, 0.6, clock], head * 4); head = (head + 1) % TRAIL; wake();
  };
  const press = (e: PointerEvent) => { if (still.matches) return; const d = scale(); drops.set([e.clientX * d, e.clientY * d, clock, 1], drop * 4); drop = (drop + 1) % DROPS; wake(); };
  window.addEventListener("pointermove", move, { passive: true }); window.addEventListener("pointerdown", press, { passive: true, capture: true });
  document.addEventListener("visibilitychange", wake); still.addEventListener("change", wake);
  const ro = new ResizeObserver(() => { busyUntil = performance.now() + 200; wake(); }); ro.observe(canvas);
  return {
    set(night: boolean, working: boolean, quiet: boolean) { wantDark = night ? 1 : 0; wantWork = working ? 1 : 0; wantHush = quiet ? 1 : 0; if (still.matches) { dark = wantDark; work = wantWork; hush = wantHush; } busyUntil = performance.now() + 600; wake(); },
    stop() { dead = true; cancelAnimationFrame(raf); ro.disconnect(); window.removeEventListener("pointermove", move); window.removeEventListener("pointerdown", press, true); document.removeEventListener("visibilitychange", wake); still.removeEventListener("change", wake); gl.getExtension("WEBGL_lose_context")?.loseContext(); },
  };
}
