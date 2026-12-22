// The print under everything: a carved block of seigaiha waves, the sea pattern
// of the woodblock printers. It drifts slowly, like a calm sea. Where the
// pointer passes it presses ink into the block, the way a baren rubs the
// paper, and the impression fades. A click drops a ring that spreads across
// the water. The sea swells a little more while an AI is working.
// It never gets bright enough to fight the words that sit on it.
import { useEffect, useRef } from "react";

const VERT = `#version 300 es
in vec2 p; void main(){ gl_Position=vec4(p,0.,1.); }`;

const TRAIL = 24, DROPS = 4;
const FRAG = `#version 300 es
precision highp float;
uniform vec2 uRes; uniform float uTime,uCell,uNight,uWork,uDpr;
uniform vec4 uTrail[${TRAIL}]; uniform vec4 uDrop[${DROPS}];
out vec4 o;
float h1(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y); }
// the scale under p: the circle on top (the lowest row wins), how far in, and which one
vec3 scale(vec2 p){
  float j0=floor(p.y/.5);
  for(int k=2;k>=-3;k--){ float j=j0+float(k), off=mod(j,2.), cx=floor((p.x-off)/2.+.5)*2.+off; vec2 c=vec2(cx,j*.5); float d=length(p-c); if(d<1.) return vec3(d,c); }
  return vec3(1.,0.,0.);
}
void main(){
  vec2 px=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y);
  // the baren: where the pointer has been, fading
  float press=0.; for(int i=0;i<${TRAIL};i++){ vec4 t=uTrail[i]; if(t.z<=0.) continue; float age=uTime-t.w; vec2 d=px-t.xy; press+=t.z*exp(-dot(d,d)/(uCell*uCell*3.2))*exp(-age*.9); }
  press=1.-exp(-press*1.4);
  // dropped rings
  float ring=0.; for(int i=0;i<${DROPS};i++){ vec4 d=uDrop[i]; if(d.w<=0.) continue; float age=uTime-d.z; float r=age*uCell*9., w=uCell*(1.2+age*.8); float x=length(px-d.xy)-r; ring+=exp(-x*x/(w*w))*exp(-age*1.1); }
  vec2 p=px/uCell; float t=uTime;
  // the sea drifts left and swells in long slow rows
  p.x+=t*.05; p+=vec2(vn(p*.18+t*.04),vn(p*.18+7.+t*.04))*.35-.175;
  vec3 s=scale(p); float d=s.x;
  float swell=sin(t*(.55+.35*uWork)+s.y*.45+s.z*1.3)*(.035+.05*uWork);
  d+=swell+press*.06+ring*.08;
  // four carved lines in each scale, cut with a slightly uneven gouge
  float n=d*4.2, f=abs(fract(n)-.5), aa=fwidth(n)*1.2, gouge=.17+.05*vn(p*3.1+s.yz);
  float line=1.-smoothstep(gouge-aa,gouge+aa,.5-f);
  line*=step(.18,d)*smoothstep(1.,.93,d);
  // the grain of the cherry block and the fibres of the paper
  float grain=vn(vec2(px.x*.004,px.y*.09)/uDpr)*.6+vn(px/uDpr*.35)*.4;
  vec3 dayPaper=vec3(.925,.937,.953), dayLine=vec3(.878,.898,.925), dayInk=vec3(.79,.83,.89);
  vec3 ngtPaper=vec3(.043,.055,.075), ngtLine=vec3(.075,.094,.125), ngtInk=vec3(.105,.165,.26);
  vec3 paper=mix(dayPaper,ngtPaper,uNight), cut=mix(dayLine,ngtLine,uNight), ink=mix(dayInk,ngtInk,uNight);
  paper*=1.+(grain-.5)*mix(.018,.12,uNight);
  float lit=clamp(press+ring*.8,0.,1.);
  vec3 lineCol=mix(cut,ink,lit);
  vec3 col=mix(paper,lineCol,line);
  // the pressed patch takes a little ink between the lines too
  col=mix(col,mix(paper,ink,.35),lit*.35*(1.-line));
  // the light falls off toward the edges of the sheet
  vec2 u=px/uRes; col*=1.-mix(.03,.22,uNight)*smoothstep(.45,1.1,length((u-vec2(.55,.4))*vec2(1.,1.2)));
  col+=(h1(gl_FragCoord.xy+t)-.5)/255.;
  o=vec4(col,1.);
}`;

export default function PrintGround({ night = true, working = false }: { night?: boolean; working?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null), g = useRef<ReturnType<typeof build> | null>(null);
  useEffect(() => { g.current = ref.current && build(ref.current); g.current?.set(night, working); return () => { g.current?.stop(); g.current = null; }; }, []);
  useEffect(() => { g.current?.set(night, working); }, [night, working]);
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
  let head = 0, drop = 0, raf = 0, last = 0, clock = 0, dead = false, dark = 1, wantDark = 1, work = 0, wantWork = 0, lastX = -1e4, lastY = -1e4, busyUntil = 0;
  const scale = () => Math.min(devicePixelRatio || 1, 1.25);
  const size = () => { const d = scale(), w = Math.max(1, Math.round(canvas.clientWidth * d)), h = Math.max(1, Math.round(canvas.clientHeight * d)); if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; } return d; };
  const draw = () => {
    const d = size(), rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16; gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(u("uRes"), canvas.width, canvas.height); gl.uniform1f(u("uDpr"), d); gl.uniform1f(u("uCell"), rem * 2.6 * d); gl.uniform1f(u("uTime"), clock);
    gl.uniform1f(u("uNight"), dark); gl.uniform1f(u("uWork"), work); gl.uniform4fv(u("uTrail"), trail); gl.uniform4fv(u("uDrop"), drops);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  // The sea moves at a calm 30 frames a second; nothing runs while the window is hidden or motion is turned off.
  const step = (now: number) => {
    raf = 0; if (dead || document.hidden) return;
    if (now - last < 31) { raf = requestAnimationFrame(step); return; }
    const dt = Math.min(0.05, (now - last) / 1000 || 0.033); last = now;
    if (!still.matches) clock += dt;
    dark += (wantDark - dark) * Math.min(1, dt * 5); if (Math.abs(wantDark - dark) < 0.004) dark = wantDark;
    work += (wantWork - work) * Math.min(1, dt * 1.5); if (Math.abs(wantWork - work) < 0.004) work = wantWork;
    draw();
    if (!still.matches || dark !== wantDark || now < busyUntil) raf = requestAnimationFrame(step);
  };
  const wake = () => { if (!raf && !dead && !document.hidden) { last = performance.now() - 40; raf = requestAnimationFrame(step); } };
  const move = (e: PointerEvent) => {
    if (still.matches) return; const d = scale(), x = e.clientX * d, y = e.clientY * d;
    if (Math.hypot(x - lastX, y - lastY) < 7 * d) return; lastX = x; lastY = y;
    trail.set([x, y, 0.55, clock], head * 4); head = (head + 1) % TRAIL; wake();
  };
  const press = (e: PointerEvent) => { if (still.matches) return; const d = scale(); drops.set([e.clientX * d, e.clientY * d, clock, 1], drop * 4); drop = (drop + 1) % DROPS; wake(); };
  window.addEventListener("pointermove", move, { passive: true }); window.addEventListener("pointerdown", press, { passive: true, capture: true });
  document.addEventListener("visibilitychange", wake); still.addEventListener("change", wake);
  const ro = new ResizeObserver(() => { busyUntil = performance.now() + 200; wake(); }); ro.observe(canvas);
  return {
    set(night: boolean, working: boolean) { wantDark = night ? 1 : 0; wantWork = working ? 1 : 0; if (still.matches) { dark = wantDark; work = wantWork; } busyUntil = performance.now() + 400; wake(); },
    stop() { dead = true; cancelAnimationFrame(raf); ro.disconnect(); window.removeEventListener("pointermove", move); window.removeEventListener("pointerdown", press, true); document.removeEventListener("visibilitychange", wake); still.removeEventListener("change", wake); gl.getExtension("WEBGL_lose_context")?.loseContext(); },
  };
}
