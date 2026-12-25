// The print under everything: an original woodblock in the manner of Hiroshi
// Yoshida and Kawase Hasui, one for each season and holiday (see lib/prints),
// each with a night and a daytime edition. Something drifts through it in
// three depths: snow, cherry or plum petals, fireflies or foxfire, maple
// leaves, or firework sparks. It swirls away from the pointer and a click sends
// a gust through it. The reflection in the lake shimmers and ripples where the
// hand passes, and more falls while an AI is working. When the print changes it
// fades across. On busy pages it sinks back so the words stay clear. Tucked into
// the corner, the pill shows the strip of the print that holds its subject.
import { useEffect, useRef } from "react";
import { PRINT, PRINTS, type Fall, type PrintId } from "../lib/prints";

const VERT = `#version 300 es
in vec2 p; void main(){ gl_Position=vec4(p,0.,1.); }`;

const TRAIL = 24, DROPS = 4;
const FALLS: Record<Fall, number> = { snow: 0, petal: 1, firefly: 2, leaf: 3, spark: 4 };
const FRAG = `#version 300 es
precision highp float;
uniform vec2 uRes, uImg; uniform float uLeft,uTime,uCell,uNight,uWork,uQuiet,uReady,uMix,uWater,uFall,uFallAmt,uDensity,uCalm,uCalmTop,uSoft,uTuck,uSlide;
uniform vec3 uC1, uC2, uPaper;
uniform sampler2D uDarkA, uLightA, uDarkB, uLightB;
uniform vec4 uTrail[${TRAIL}]; uniform vec4 uDrop[${DROPS}];
out vec4 o;
float h1(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
// the print, carried on past its edges: mirrored at the sides, and above its top the sky goes on, settling into its own colour
vec3 at(sampler2D tex, vec2 uv){
  vec2 q=abs(uv); q.x=q.x>1.?2.-q.x:q.x; q=clamp(q,vec2(.001,.008),vec2(.999));
  vec3 m=texture(tex,q).rgb, b=textureLod(tex,vec2(q.x,.03),6.).rgb;
  return mix(m,b,1.-smoothstep(-.05,.06,uv.y));
}
// what drifts through the print, in three depths, each in its own grid. Returns the colour and how much of it.
//   0 snow: falls and sways   1 petal: an oval that turns and tumbles   2 firefly: wanders, rises, glows and fades
//   3 leaf: a broad turning leaf that falls a little faster   4 spark: a small falling spark that twinkles
vec4 drift(vec2 px, vec2 push, float t, float dense){
  float k=uFall, petal=float(k==1.||k==3.), fly=float(k==2.), leaf=float(k==3.), spark=float(k==4.);
  vec3 c=vec3(0.); float acc=0.;
  for(int l=0;l<3;l++){
    float fl=float(l);
    float cell=uCell*(1.55-fl*.38)*(1.+.25*petal+.35*leaf+.3*fly);
    // never scale this by something that changes (uWork): it multiplies the whole clock, so everything would leap
    float speed=cell*(.34+fl*.2)*(1.-.3*petal+.25*leaf-.88*fly-.5*spark);
    vec2 q=px-push*(.55+fl*.25);
    q.y-=t*speed*(1.-2.2*fly); q.x-=t*speed*(.22+.4*petal)+sin(t*.23+fl*1.7)*cell*(.35+.3*petal);
    vec2 id=floor(q/cell), f=fract(q/cell)-.5;
    float r=h1(id+fl*17.31);
    if(r>dense) continue;
    vec2 ctr=(vec2(h1(id*1.73+3.1+fl),h1(id*2.31+7.7+fl))-.5)*.72;
    ctr.x+=sin(t*(.5+r*.7)+r*6.283)*.13;
    ctr+=fly*.22*vec2(sin(t*.31+r*20.),cos(t*.27+r*13.));
    vec2 v=(f-ctr)*cell; float rad=(.75+fl*.55+r*.5)*(1.+.9*petal+.7*leaf-.35*spark), lit=1.;
    if(petal>0.){
      float spin=t*(.6+r*.9)*(1.+.6*leaf)+r*6.283, flip=abs(cos(t*(.8+r*.6)+r*9.));
      v=mat2(cos(spin),-sin(spin),sin(spin),cos(spin))*v;
      v.x*=mix(1.9,1.3,leaf)/max(.3,flip); lit=.6+.4*flip;
    }
    float d=length(v), a=smoothstep(rad+.9,rad*.2,d);
    if(fly>0.){ float pulse=pow(.5+.5*sin(t*(.7+r*.8)+r*31.),2.); a=(a+smoothstep(rad*5.,0.,d)*.45)*(.15+.85*pulse); }
    if(spark>0.){ a*=.35+.65*abs(sin(t*(1.6+r*2.4)+r*40.)); }
    a*=(.38+fl*.22)*lit;
    c+=mix(uC1,uC2,step(.5,h1(id*3.7+fl)))*a; acc+=a;
  }
  return vec4(c,acc);
}
void main(){
  vec2 px=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y);
  float t=uTime;
  // the hand and the gusts: what falls is pushed away from where the pointer has been, and from each click
  vec2 push=vec2(0.), ripple=vec2(0.);
  for(int i=0;i<${TRAIL};i++){ vec4 p=uTrail[i]; if(p.z<=0.) continue; float age=t-p.w; vec2 d=px-p.xy; float r=length(d)+1e-3;
    float a=p.z*exp(-age*1.1)*exp(-r*r/(uCell*uCell*6.));
    push+=d/r*a*uCell*1.3; ripple+=d/r*sin(r/(uCell*.3)-age*6.)*a*uCell*.06; }
  for(int i=0;i<${DROPS};i++){ vec4 d=uDrop[i]; if(d.w<=0.) continue; float age=t-d.z; vec2 v=px-d.xy; float r=length(v)+1e-3;
    float x=r-age*uCell*9., w=uCell*(1.4+age*1.2), a=exp(-x*x/(w*w))*exp(-age*.8);
    push+=v/r*a*uCell*2.6; ripple+=v/r*sin(x/w*3.1)*a*uCell*.14; }
  // the print spans the work area beside the sidebar, centred on it, and stands on the foot of the window;
  // the sky carries on above the sheet
  float span=uRes.x-uLeft, s=max(span/uImg.x,uRes.y*.76/uImg.y); vec2 sz=uImg*s;
  vec2 off=vec2(uLeft+(span-sz.x)*.5,uRes.y-sz.y*.97);
  // tucked: the full width of the sheet, on the strip that holds every print's subject (the tree, the moon, the fireworks)
  if(uTuck>.5){ sz=uImg*max(uRes.x/uImg.x,uRes.y/uImg.y); off=vec2((uRes.x-sz.x)*.5+sz.x*uSlide,clamp(uRes.y*.5-sz.y*.71,uRes.y-sz.y,0.)); }
  vec2 uv=(px-off)/sz;
  // the lake below the subject: its reflection shimmers row by row, and ripples where the hand passes
  float water=smoothstep(uWater,uWater+.03,uv.y);
  uv.x+=(sin(uv.y*260.+t*1.3)*.0011+sin(uv.y*97.-t*.8)*.0008)*water;
  uv+=ripple/sz*water;
  // two prints are held at once so a change can fade across
  vec3 night=at(uDarkA,uv), day=at(uLightA,uv);
  if(uMix>.001){ night=mix(night,at(uDarkB,uv),uMix); day=mix(day,at(uLightB,uv),uMix); }
  vec3 col=mix(day,night,uNight);
  // Home: where the lists come down over the treetops, the art thins into its own sky, like mist, and clears below them
  if(uCalm>0.){ vec2 su=vec2(uv.x,min(uv.y,mix(.34,.14,uNight))); vec3 sky=mix(textureLod(uLightA,su,5.).rgb,textureLod(uDarkA,su,5.).rgb,uNight);
    if(uMix>.001) sky=mix(sky,mix(textureLod(uLightB,su,5.).rgb,textureLod(uDarkB,su,5.).rgb,uNight),uMix);
    col=mix(col,sky,(1.-smoothstep(uCalm-uSoft*.35,uCalm+uSoft,px.y))*mix(.72,.7,uNight)*smoothstep(.1,.4,uv.y)*(1.-uQuiet)); }
  // busy pages: the print sinks into the paper so the words stay clear
  vec3 paper=uPaper;
  float warm=clamp((col.r-max(col.g,col.b))*2.5,0.,1.);
  col=mix(col,paper,uQuiet*mix(mix(.8,.76,uNight),.9,warm));
  col=mix(paper,col,uReady);
  // what falls, over everything, thinner on busy pages
  vec4 f=drift(px,push,t,uDensity*(1.+.45*uWork));
  float a=clamp(f.a,0.,1.)*mix(1.,.45,uQuiet)*uReady*uFallAmt;
  // behind the lists it thins right out, so a flake never reads as a full stop
  if(uCalm>0.) a*=1.-.75*smoothstep(uCalmTop-uSoft*.3,uCalmTop+uSoft*.3,px.y)*(1.-smoothstep(uCalm-uSoft*.6,uCalm,px.y));
  col=mix(col,f.rgb/max(f.a,1e-3),a*mix(.85,.8,uNight));
  col+=(h1(gl_FragCoord.xy+t)-.5)/255.;
  o=vec4(col,1.);
}`;

export default function PrintGround({ night = true, working = false, quiet = false, tucked = false, print = "winter" }: { night?: boolean; working?: boolean; quiet?: boolean; tucked?: boolean; print?: PrintId }) {
  const ref = useRef<HTMLCanvasElement>(null), g = useRef<ReturnType<typeof build> | null>(null);
  useEffect(() => { g.current = ref.current && build(ref.current, print); g.current?.set(night, working, quiet, tucked); return () => { g.current?.stop(); g.current = null; }; }, []);
  useEffect(() => { g.current?.set(night, working, quiet, tucked); }, [night, working, quiet, tucked]);
  useEffect(() => { g.current?.show(print); }, [print]);
  return <canvas ref={ref} className="wall print-ground" aria-hidden="true" style={{ background: PRINT[print].ink[night ? "night" : "day"].paper }} />;
}

// each print's paper, as the shader wants it
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const papers = Object.fromEntries(PRINTS.map((p) => [p.id, { night: rgb(p.ink.night.paper), day: rgb(p.ink.day.paper) }])) as Record<PrintId, { night: number[]; day: number[] }>;

function build(canvas: HTMLCanvasElement, first: PrintId) {
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "low-power" });
  if (!gl) return null;
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const make = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error("print", gl.getShaderInfoLog(s)); return s; };
  const prog = gl.createProgram()!; gl.attachShader(prog, make(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, make(gl.FRAGMENT_SHADER, FRAG)); gl.bindAttribLocation(prog, 0, "p"); gl.linkProgram(prog); gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const U = new Map<string, WebGLUniformLocation | null>(); const u = (n: string) => { if (!U.has(n)) U.set(n, gl.getUniformLocation(prog, n)); return U.get(n)!; };
  const trail = new Float32Array(TRAIL * 4), drops = new Float32Array(DROPS * 4);
  let head = 0, drop = 0, raf = 0, last = 0, clock = 0, dead = false, dark = 1, wantDark = 1, work = 0, wantWork = 0, hush = 0, wantHush = 0, tuck = false, ready = 0, lastX = -1e4, lastY = -1e4, busyUntil = 0;
  let img = [1624, 893];
  // Two slots, each holding one print's night and day editions (texture units 0–1 and 2–3). The one on show is
  // `front`; `mix` eases toward it (0 is slot A, 1 is slot B). A new print loads into the hidden slot, and only
  // once both its editions have arrived does it fade across.
  const slots = [0, 1].map((n) => ({ print: "" as PrintId | "", loaded: 0, tex: [n * 2, n * 2 + 1].map((unit) => {
    const tex = gl.createTexture()!; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([11, 14, 19, 255]));
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return { unit, tex };
  }) }));
  let front = 0, mix = 0, want: PrintId = first, everShown = false, pending = false;
  const load = (n: number, id: PrintId) => {
    const slot = slots[n]; slot.print = id; slot.loaded = 0;
    slot.tex.forEach(({ unit, tex }, i) => {
      const im = new Image(); im.decoding = "async";
      im.onload = () => {
        if (dead || slot.print !== id) return;
        gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im); gl.generateMipmap(gl.TEXTURE_2D);
        img = [im.naturalWidth, im.naturalHeight]; slot.loaded++;
        if (slot.loaded === 2 && want === id) { front = n; if (!everShown) { mix = n; everShown = true; } }
        busyUntil = performance.now() + 1800; wake();
      };
      im.src = `/print/${id}-${i ? "day" : "night"}.webp`;
    });
  };
  // Bring the wanted print forward: it may already sit in a slot; otherwise it loads into the hidden one, once that
  // slot has fully faded out of sight.
  const bring = () => {
    pending = false;
    const at = slots.findIndex((s) => s.print === want);
    if (at >= 0) { if (slots[at].loaded === 2) front = at; return; }
    if (Math.abs(mix - front) > 0.001) { pending = true; return; }
    load(1 - front, want);
  };
  load(0, first);
  gl.uniform1i(u("uDarkA"), 0); gl.uniform1i(u("uLightA"), 1); gl.uniform1i(u("uDarkB"), 2); gl.uniform1i(u("uLightB"), 3);
  const scale = () => Math.min(devicePixelRatio || 1, 1.5);
  const size = () => { const d = scale(), w = Math.max(1, Math.round(canvas.clientWidth * d)), h = Math.max(1, Math.round(canvas.clientHeight * d)); if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; } return d; };
  // where the work area starts, so the print centres on it rather than on the whole window
  let left = 0, calm = 0, calmTop = 0; const measure = () => { const b = document.querySelector("[data-calm]"); const box = b?.getBoundingClientRect(); calm = box?.bottom ?? 0; calmTop = box?.top ?? 0; const st = document.querySelector(".stage"); left = st ? Math.max(0, st.getBoundingClientRect().left) : 0; };
  const draw = () => {
    measure();
    const d = size(), rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16; gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(u("uRes"), canvas.width, canvas.height); gl.uniform2f(u("uImg"), img[0], img[1]); gl.uniform1f(u("uCell"), rem * 2.6 * d); gl.uniform1f(u("uTime"), clock); gl.uniform1f(u("uLeft"), left * d);
    gl.uniform1f(u("uNight"), dark); gl.uniform1f(u("uWork"), work); gl.uniform1f(u("uQuiet"), hush); gl.uniform1f(u("uReady"), ready); gl.uniform1f(u("uMix"), mix); gl.uniform1f(u("uTuck"), tuck ? 1 : 0);
    // the water line slides between the two prints; what falls belongs to the nearer one and thins out mid-change
    const a = PRINT[slots[0].print || first], b = PRINT[slots[1].print || first], near = mix < 0.5 ? a : b;
    gl.uniform1f(u("uWater"), a.water + (b.water - a.water) * mix); gl.uniform1f(u("uCalm"), calm * d); gl.uniform1f(u("uCalmTop"), calmTop * d); gl.uniform1f(u("uSoft"), rem * 4 * d); gl.uniform1f(u("uFall"), FALLS[near.fall]); gl.uniform1f(u("uFallAmt"), Math.abs(mix * 2 - 1)); gl.uniform1f(u("uDensity"), near.density); gl.uniform1f(u("uSlide"), near.slide ?? 0);
    const c = (i: 0 | 1) => near.day[i].map((v, k) => v + (near.night[i][k] - v) * dark);
    gl.uniform3fv(u("uC1"), c(0)); gl.uniform3fv(u("uC2"), c(1));
    const [pa, pb] = [papers[a.id], papers[b.id]];
    gl.uniform3fv(u("uPaper"), pa.day.map((_, k) => { const at = (p: typeof pa) => p.day[k] + (p.night[k] - p.day[k]) * dark; return at(pa) + (at(pb) - at(pa)) * mix; }));
    gl.uniform4fv(u("uTrail"), trail); gl.uniform4fv(u("uDrop"), drops);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const ease = (v: number, to: number, k: number) => { const n = v + (to - v) * k; return Math.abs(to - n) < 0.004 ? to : n; };
  // It moves at a calm 30 frames a second; nothing runs while the window is hidden or motion is turned off.
  const step = (now: number) => {
    raf = 0; if (dead || document.hidden) return;
    if (now - last < 31) { raf = requestAnimationFrame(step); return; }
    const dt = Math.min(0.05, (now - last) / 1000 || 0.033); last = now;
    if (!still.matches) clock += dt;
    const k = still.matches ? 1 : Math.min(1, dt * 4);
    dark = ease(dark, wantDark, k); work = ease(work, wantWork, Math.min(1, dt * 1.5)); hush = ease(hush, wantHush, k);
    ready = ease(ready, everShown ? 1 : 0, k); mix = ease(mix, front, still.matches ? 1 : Math.min(1, dt * 1.2));
    if (pending) bring();
    draw();
    if (!still.matches || dark !== wantDark || hush !== wantHush || mix !== front || pending || now < busyUntil) raf = requestAnimationFrame(step);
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
    set(night: boolean, working: boolean, quiet: boolean, tucked: boolean) { wantDark = night ? 1 : 0; wantWork = working ? 1 : 0; wantHush = quiet && !tucked ? 1 : 0; if (tuck !== tucked) { tuck = tucked; hush = wantHush; } if (still.matches) { dark = wantDark; work = wantWork; hush = wantHush; } busyUntil = performance.now() + 600; wake(); },
    show(id: PrintId) { if (id === want) return; want = id; bring(); busyUntil = performance.now() + 600; wake(); },
    stop() { dead = true; cancelAnimationFrame(raf); ro.disconnect(); window.removeEventListener("pointermove", move); window.removeEventListener("pointerdown", press, true); document.removeEventListener("visibilitychange", wake); still.removeEventListener("change", wake); gl.getExtension("WEBGL_lose_context")?.loseContext(); },
  };
}
