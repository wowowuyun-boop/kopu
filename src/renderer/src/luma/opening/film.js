// 开场，8 秒左右：桌面变糊、冒星点 → 任务栏后面露出两个眼包 → 盯上一颗星 → 爬上来
// → 舌头一甩把星吃掉 → 咽下去，肚子亮了 → 打个嗝，光球飘出来变成窗口 → 跳进窗口，变成 Bot。
import { Frog } from './frog.js'

export const Film = (() => {
  "use strict";
  // 想改快慢，改这里（秒，从头算）
  const T = { star: .95, peek: .75, blink: 1.45, see: 1.75, hands: 2.10, climb: 2.62, aim: 3.62, open: 3.94, shoot: 4.01, hit: 4.10, back: 4.17, shut: 4.31,
    gulp: 4.46, lit: 4.80, admire: 4.95, swell: 5.52, burp: 5.90, window: 6.52, crouch: 7.02, jump: 7.27, land: 7.83, end: 8.55 };
  // 给声音留的口子：每到一拍叫一次 onBeat(名字)
  const BEATS = [["peek", T.peek+.1], ["climb", T.climb], ["tongue", T.shoot], ["snap", T.shut], ["gulp", T.gulp], ["glow", T.lit], ["burp", T.burp], ["window", T.window], ["jump", T.jump], ["land", T.land]];
  // 画质分五档：先画几张掐表选一档，放的时候还慢就再降一档
  // density 画几成的毛；size 画布放大几倍再缩回来，越大毛越细腻
  const LEVELS = [{ density: 1, size: 1.5 }, { density: 1, size: 1 }, { density: .62, size: 1 }, { density: .36, size: .85 }, { density: .22, size: .62 }];
  const PEEK = -.865, LIFT = .10, TILT = .30, HIDE = -1.62, TALL = 2.72; // TALL：任务栏以上的高度等于几个单位，越大蛙越小
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const ease = (a, b, t) => { t = clamp((t-a)/(b-a), 0, 1); return t*t*(3-2*t); };
  const line = (a, b, t) => clamp((t-a)/(b-a), 0, 1);
  const mix = (a, b, t) => a+(b-a)*t;
  // 弹簧从 0 走到 1：w 快慢，z 小于 1 会多弹几下
  const spring = (t, w, z) => {
    if (t <= 0) return 0;
    const d = w*Math.sqrt(1-z*z);
    return 1-Math.exp(-z*w*t)*(Math.cos(d*t)+z*w/d*Math.sin(d*t));
  };
  // 挨了一下以后抖几下停住
  const kick = (t, w, d) => t <= 0 ? 0 : Math.exp(-d*t)*Math.sin(w*t);
  const bump = (a, b, c, d, t) => ease(a, b, t)*(1-ease(c, d, t));
  // 穿过几个点的平滑路线：[时间, x, y]
  function route(keys, t) {
    let i = 0; while (i < keys.length-2 && t > keys[i+1][0]) i++;
    const a = keys[Math.max(0, i-1)], b = keys[i], c = keys[i+1], d = keys[Math.min(keys.length-1, i+2)], h = c[0]-b[0], u = clamp((t-b[0])/h, 0, 1);
    return [1, 2].map(k => {
      const m0 = i ? (c[k]-a[k])/(c[0]-a[0])*h : 0, m1 = i < keys.length-2 ? (d[k]-b[k])/(d[0]-b[0])*h : 0, u2 = u*u, u3 = u2*u;
      return (2*u3-3*u2+1)*b[k]+(u3-2*u2+u)*m0+(-2*u3+3*u2)*c[k]+(u3-u2)*m1;
    });
  }

  const FULL_VS = `#version 300 es
    uniform float deep; out vec2 uv; void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);uv=p;gl_Position=vec4(p*2.-1.,deep,1.);}`;
  const BG_FS = `#version 300 es
    precision highp float;
    uniform sampler2D desk; uniform vec2 size; // 桌面截图，画布大小
    uniform vec4 mood;  // 模糊, 变暗, 底光, 光圈走了多远
    uniform vec4 frog;  // 蛙的中心 xy 和半径 xy（像素），用来在背后压暗一点
    uniform vec4 ball;  // 光球：中心 xy、半径、亮度，照在糊掉的桌面上
    uniform vec2 from;  // 光圈从哪儿荡开（像素）
    uniform float ring, bar; // 光圈强弱，任务栏高度（占屏高）
    uniform vec4 foot[2];  // 两只前脚的影子：中心 xy、半宽、深浅（像素）
    in vec2 uv; out vec4 o;
    float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
    void main(){
      float wide=size.x/size.y;
      vec2 bd=(gl_FragCoord.xy-ball.xy)/ball.z; float lit=ball.w/(1.+dot(bd,bd)*.55);
      // 任务栏一直清楚、一直在前面，只落上两只脚的影子
      if(gl_FragCoord.y<bar*size.y){
        vec3 b=texture(desk,uv).rgb; float down=bar*size.y-gl_FragCoord.y;
        for(int i=0;i<2;i++){
          vec2 d=(gl_FragCoord.xy-foot[i].xy)/vec2(foot[i].z,foot[i].z*.26);
          b*=1.-foot[i].w*.58*exp(-dot(d,d)*1.3);
        }
        b+=vec3(1.,.95,.82)*mood.z*.20*exp(-down/(size.y*.0016))*exp(-pow(abs(uv.x-.5)/.36,2.6)); // 沿上一丝光
        b+=vec3(1.,.78,.44)*lit*.10*exp(-down/(size.y*.02));
        o=vec4(b,1.); return;
      }
      vec2 p=vec2((uv.x-.5)*wide,uv.y-bar), s0=(gl_FragCoord.xy-from)/size.y+vec2(0.,1e-4);
      float far=length(s0*vec2(1.,1.12));
      // 光荡开的时候，桌面像水面一样被顶一下
      float wave=(far-mood.w)/.085; float push=exp(-wave*wave)*ring;
      vec2 at=uv-normalize(s0)*vec2(1./wide,1.)*push*.022;
      float r=mood.x*size.y*.021; // 糊的半径，像素
      vec3 c;
      float low=bar+.004; // 别把任务栏糊上来
      at.y=max(at.y,bar);
      if(r<.6) c=texture(desk,at).rgb;
      else{
        float lod=max(0.,log2(r*.42)), a0=hash(gl_FragCoord.xy)*.6; c=vec3(0.);
        for(int i=0;i<16;i++){
          float k=float(i)+.5, a=k*2.39996+a0; vec2 d=vec2(cos(a),sin(a))*sqrt(k/16.)*r;
          vec2 q=at+d/size; if(bar>0.)q.y=max(q.y,low+exp2(lod)/size.y); c+=textureLod(desk,q,lod).rgb;
        }
        c/=16.;
      }
      c*=mix(vec3(1.),vec3(.50,.54,.66),mood.y);
      vec2 f=(gl_FragCoord.xy-frog.xy)/max(frog.zw,1.); c*=1.-.34*mood.y*exp(-dot(f,f)*.8);
      // 底光：中间奶白，往外带一点薄荷和金
      float gx=exp(-pow(abs(p.x)/(.62*max(wide,.7)),2.6)), y=p.y;
      float core=exp(-pow(y/.085,1.35))*gx, halo=exp(-pow(y/.23,1.25))*gx;
      vec3 g=vec3(1.,.97,.86)*core*.95+mix(vec3(.55,.92,.72),vec3(1.,.80,.46),.5+.5*sin(p.x*2.2+.6))*halo*.36;
      c+=g*mood.z*(1.-c*.45);
      c+=vec3(1.,.80,.48)*lit*.42*(1.-c*.4);
      // 一圈很淡的彩边跟着光走
      float s=clamp(wave*.42+.5,0.,1.);
      vec3 rim=mix(mix(vec3(.25,.45,1.),vec3(.35,1.,.62),smoothstep(0.,.45,s)),vec3(1.,.72,.30),smoothstep(.45,1.,s));
      c+=(rim*.6+.25)*exp(-wave*wave*2.6)*ring*.15*smoothstep(1.15,.15,far);
      o=vec4(c+(hash(gl_FragCoord.xy+7.)-.5)/255.,1.);
    }`;
  const MOTE_VS = `#version 300 es
    uniform vec3 when; uniform vec2 size; uniform float bar; out vec4 tint; // 秒, 亮度, 倍率
    float h(float n){return fract(sin(n*127.1)*43758.5453);}
    void main(){
      float i=float(gl_VertexID), born=.12+h(i)*h(i)*3.4, life=3.2+h(i+.3)*3.4;
      float t=when.x-born; float u=fract(max(t,0.)/life);
      float up=(1.-pow(1.-u,1.9))*(.22+.60*h(i+.5)*h(i+.9));
      float x=(h(i+.7)*2.-1.); x=x*(.35+.65*abs(x))*.98+.018*sin(t*1.1+i)+.03*u*x;
      gl_Position=vec4(x,-1.+2.*(bar+(up-.01)*(1.-bar)),0.,1.);
      float tw=.62+.38*sin(t*(2.+3.*h(i+.2))+i*4.);
      float a=t<0.?0.:smoothstep(0.,.10,u)*(1.-smoothstep(.55,1.,u))*tw*when.y;
      tint=vec4(mix(vec3(.86,.94,1.),vec3(1.,.90,.58),step(.62,h(i+.4))),a);
      gl_PointSize=max(2.,(2.2+4.4*pow(h(i+.6),3.))*size.y/760.*2.);
    }`;
  const MOTE_FS = `#version 300 es
    precision mediump float; in vec4 tint; out vec4 o;
    void main(){vec2 d=gl_PointCoord*2.-1.;float r=dot(d,d);float a=(exp(-r*9.)+.35*exp(-r*2.6)-.026)*tint.a;o=vec4(tint.rgb*max(a,0.),0.);}`;
  // 那颗星，和吐出来的光球
  const LIGHT_VS = `#version 300 es
    uniform vec4 box; uniform vec2 size, stretch; out vec2 q; // 中心 xy、半径、亮度（像素）
    void main(){vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.; q=c*5.; gl_Position=vec4((box.xy+c*5.*box.z*stretch)/size*2.-1.,0.,1.);}`;
  const LIGHT_FS = `#version 300 es
    precision highp float; uniform vec4 box; uniform vec3 kind; in vec2 q; out vec4 o; // 是球还是星, 秒, 芒的角度
    void main(){
      float r=length(q), edge=fwidth(r)*1.2+.02; vec3 c; float a;
      float fade=smoothstep(5.,3.2,r);
      if(kind.x>.5){
        float d=1.-smoothstep(.90,1.06,r), h=sqrt(max(0.,1.-r*r));
        c=mix(vec3(1.,.86,.56),vec3(1.,.97,.86),smoothstep(0.,.60,h))+vec3(.10)*smoothstep(.55,0.,length(q-vec2(-.34,.38)));
        a=d*.97; c*=a; c+=vec3(1.,.72,.34)*(.62*exp(-(max(r,1.)-1.)*1.9)+.13*exp(-(max(r,1.)-1.)*.75))*(1.-d)*fade;
      }else{
        float k=kind.z; vec2 e=mat2(cos(k),sin(k),-sin(k),cos(k))*q; vec2 s=abs(e);
        float ray=exp(-s.x*7.5)*exp(-s.y*1.15)+exp(-s.y*7.5)*exp(-s.x*1.15);
        ray*=smoothstep(.15,1.15,r); float core=exp(-r*r*1.9); a=core*.95;
        c=vec3(1.,.96,.80)*core*1.15+vec3(1.,.82,.44)*(ray*.62*fade*(.85+.15*sin(kind.y*7.))+.30*exp(-r*1.3)*fade);
      }
      o=vec4(c,a)*box.w;
    }`;
  const NONE_FS = `#version 300 es
    precision mediump float; out vec4 o; void main(){o=vec4(1.);}`;

  function program(gl, vs, fs) {
    const p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); gl.attachShader(p, h);
      if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) console.warn(gl.getShaderInfoLog(h));
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error("着色器没编过："+gl.getProgramInfoLog(p));
    const cache = {};
    return { p, u: n => n in cache ? cache[n] : cache[n] = gl.getUniformLocation(p, n) };
  }

  // back：盖满屏幕、画桌面和星点；front：盖在窗口上面、透明的，只画蛙、舌头、光球。
  // place()：窗口最后放哪、Bot 坐在哪（CSS 像素）：{ win: {x, y, w, h, r}, seat: {x, y}, bot: Bot 画布边长 }
  // onFrame({ shell, bot })：每一帧窗口和 Bot 该在哪，由页面去摆。
  function create(back, front, { strands = 300000, place, onFrame = () => {}, onEnd = () => {}, onLevel = () => {}, onBeat = () => {} }) {
    const bgl = back.getContext("webgl2", { antialias: false, alpha: false });
    const gl = bgl && front.getContext("webgl2", { antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: "high-performance" });
    if (!gl) return null;
    const frog = Frog.create(gl, Frog.build(strands)), light = program(gl, LIGHT_VS, LIGHT_FS), cover = program(gl, FULL_VS, NONE_FS), empty = gl.createVertexArray();
    const bg = program(bgl, FULL_VS, BG_FS), mote = program(bgl, MOTE_VS, MOTE_FS), tex = bgl.createTexture(), none = bgl.createVertexArray();

    let t = 0, last = 0, raf = 0, running = false, cut = -1, from = null, beat = 0;
    let level = 1, density = 1, bar = 0, lean = 0, slow = 0, seen = 0;
    let aim1 = [0, 0], aim2 = [0, 0], turn = [0, 0], sway = [0, 0], swayV = [0, 0], lastY = HIDE;

    // barShare：底下任务栏占屏幕高度的几分之几；任务栏不在底下或会自动藏起来就给 0
    function setDesktop(image, barShare = 0) {
      const g = bgl; bar = barShare;
      g.bindTexture(g.TEXTURE_2D, tex);
      g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, true);
      g.texImage2D(g.TEXTURE_2D, 0, g.RGBA8, g.RGBA, g.UNSIGNED_BYTE, image);
      g.generateMipmap(g.TEXTURE_2D);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
    }
    function setLevel(n) { level = n; density = LEVELS[n].density; seen = 0; slow = 1/60; onLevel(LEVELS[n].size); }
    // 画一张要多久（毫秒）。读一个像素回来，逼显卡真的画完
    function clock() {
      const one = new Uint8Array(4), go = () => { render(0); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, one); bgl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, one); };
      go(); const a = performance.now(); go(); const first = performance.now()-a;
      if (first > 60) return first;
      go(); go(); return (performance.now()-a)/3;
    }

    // ---- 蛙的动作，只由时间决定 --------------------------------------
    function bodyY(t) {
      const crouch = bump(T.climb-.26, T.climb-.04, T.climb-.02, T.climb+.16, t), perk = .055*bump(T.see, T.see+.10, T.see+.22, T.see+.45, t);
      return HIDE+(PEEK-HIDE)*spring(t-T.peek, 7.6, .78)+perk-.10*crouch-PEEK*spring(t-T.climb, 9.2, .58);
    }
    function hand(i, t) {
      const side = i ? 1 : -1, t0 = T.hands+i*.13, wide = side*.60, top = .62;
      const u = clamp((t-t0)/.38, 0, 1), land = t-t0-.38;
      // 从任务栏后面伸上来，过了沿再往前一搭；身体撑上来时再挪到身前
      const go = clamp((t-T.climb-.10-i*.07)/.42, 0, 1), set = t-T.climb-.52-i*.07;
      const up = 1-Math.pow(1-Math.min(u/top, 1), 2), fall = Math.pow(clamp((u-top)/(1-top), 0, 1), 2);
      let y = u < top ? mix(-.62, LIFT, up) : mix(LIFT, -lean, fall);
      y += .14*Math.sin(Math.PI*go);
      let q = 1+.10*Math.sin(Math.PI*u);
      if (land > 0) q -= .24*Math.exp(-11*land)*Math.cos(19*land);
      if (set > 0) q -= .18*Math.exp(-10*set)*Math.cos(18*set);
      return [wide*(1-ease(0, 1, go)), y, q, u >= top];
    }
    function poseAt(t) {
      const s = Frog.still(), R = Frog.REST, y = bodyY(t), v = (bodyY(t+.012)-bodyY(t-.012))/.024;
      // 冲过头的那一下不离地，变成往上抻长一点，肚子底下就不会露缝
      const over = Math.max(0, y); s.y = Math.min(0, y);
      const land = t-T.climb-.42;
      s.squash = 1+over*.85+clamp(v*.035, -.10, .13)*(over ? .5 : 1)-(land > 0 ? .055*Math.exp(-6*land)*Math.cos(13*land) : 0);
      const up = spring(t-T.climb, 6.2, .52);
      s.aside = up; s.roll = mix(.035, R.roll, up); s.yaw = mix(-.05, R.yaw, up);
      s.feet = [hand(0, t), hand(1, t), [0, s.y-.03, 1], [0, s.y-.03, 1]];
      s.front = [s.feet[0][3], s.feet[1][3]]; s.tilt = TILT;
      s.footShade = ease(T.climb+.1, T.climb+.6, t);
      s.breath = ease(1.3, 2.1, t)*(.5-.5*Math.cos((t-1.3)*2*Math.PI/2.9))*1.1;

      // 瞄准：身子往下一沉、往后一仰，憋住
      const wind = ease(T.aim, T.aim+.24, t)*(1-ease(T.shoot-.03, T.shoot+.05, t));
      s.squash *= 1-.085*wind; s.pitch += -.10*wind; s.breath *= 1-wind;
      // 甩出去：整只往前一送；拽回来：脑袋往后一顿，压扁一下
      const out = bump(T.shoot-.02, T.shoot+.05, T.back, T.shut, t);
      s.squash *= 1+.075*out-.13*kick(t-T.shut+.02, 20, 8); s.pitch += .05*out-.07*kick(t-T.shut, 17, 7);
      s.roll += -.05*out;
      // 嘴：啪地张开，舌头回来就合上
      const wide = ease(T.open, T.open+.07, t)*(1-ease(T.shut-.02, T.shut+.05, t));
      s.mouth = [mix(.09, .185, wide), .105*wide];
      // 咽：眼睛使劲闭上，一团东西从喉咙滑到肚子
      const g = line(T.gulp, T.gulp+.36, t);
      s.lump = [mix(.74, .34, g*g*(3-2*g)), .085*Math.sin(Math.PI*g)];
      s.squash *= 1-.045*bump(T.gulp-.06, T.gulp+.05, T.gulp+.12, T.gulp+.30, t)+.05*kick(t-T.lit, 15, 6);
      // 肚子亮起来，低头看一眼，高兴得晃两下
      const lit = spring(t-T.lit, 9, .45)*(1-ease(T.burp-.02, T.burp+.16, t));
      s.glow = Math.max(0, lit)*(1+.10*Math.sin((t-T.lit)*7.5)+.35*ease(T.swell, T.burp, t));
      const admire = bump(T.admire, T.admire+.16, T.swell-.14, T.swell+.02, t);
      s.pitch += .055*admire; s.roll += .045*admire*Math.sin((t-T.admire)*11);
      // 打嗝：越鼓越大，憋不住了，噗
      const full = Math.pow(line(T.swell, T.burp, t), 1.6)*(1-ease(T.burp-.01, T.burp+.07, t));
      s.puff = full+.18*Math.max(0, lit)*(1-full); s.squash *= 1-.05*full+.05*full*Math.sin(t*46)*.25; s.pitch += -.05*full;
      const pop = bump(T.burp-.03, T.burp+.03, T.burp+.17, T.burp+.30, t);
      if (pop > 0) s.mouth = [mix(.05, .085, pop), .072*pop];
      s.squash *= 1+.10*kick(t-T.burp, 19, 6.5); s.pitch += -.09*kick(t-T.burp, 12, 5);
      s.big = 1+.05*bump(T.see, T.see+.08, T.see+.5, T.see+.9, t)+.08*wind+.10*bump(T.burp+.05, T.burp+.16, T.window+.1, T.window+.4, t);
      return s;
    }
    // 起跳到落地：脚先收、身子抻长，一边飞一边变小
    function hop(s, t, P, unit) {
      const c = ease(T.crouch, T.jump-.05, t)*(1-ease(T.jump-.03, T.jump+.06, t));
      s.squash *= 1-.20*c; s.pitch += -.05*c;
      const u = line(T.jump, T.land, t), fly = ease(T.jump-.02, T.jump+.10, t);
      if (t < T.jump-.02) return { u: -1 };
      const e = u*u*(3-2*u);
      s.squash = mix(s.squash, 1+.17*Math.cos(Math.PI*Math.min(1, u*1.15)), fly);
      s.yaw = mix(s.yaw, 0, ease(0, .42, u)); s.roll = mix(s.roll, 0, ease(0, .42, u))+.10*Math.sin(Math.PI*u)*(1-u); s.pitch = mix(s.pitch, 0, ease(0, .4, u));
      s.aside *= 1-e; s.tuck = ease(.02, .34, u); s.front = [false, false]; s.air = true;
      s.feet = s.feet.map((f, i) => [f[0]+(i > 1 ? 0 : i ? -.12 : .12)*ease(0, .3, u), f[1]+.12*ease(0, .3, u)-.10*bump(0, .06, .1, .3, u), 1+.25*fly]);
      s.tint = ease(.05, .46, u); s.breath = 0; s.footShade = 1-ease(0, .3, u);
      // 一路往 Bot 的身材上靠：身子小一圈、眼睛小一点
      const like = ease(.08, .44, u), stretch = s.squash; s.squash *= mix(1, 1.10, like); s.wider = mix(1, .925, like); s.big = mix(s.big, .80, like); s.up = .055*like;
      const k = mix(unit, P.unit, Math.pow(e, .82)), rise = P.y-P.y0;
      return { u, k, x: mix(P.x0, P.x, e), y: P.y0+rise*u+4*u*(1-u)*(unit*.36+Math.max(0, unit*.1)), stretch };
    }
    // 点一下跳过：蛙缩回去，窗口直接出来
    function duck(s, u) {
      const down = Math.pow(clamp((u-.04)/.26, 0, 1), 2);
      Object.assign(s, from, { feet: from.feet.map(f => f.slice()), front: [false, false], tongue: null, mouth: [.1, 0], glow: from.glow*(1-ease(0, .15, u)), puff: 0 });
      s.y = from.y+(HIDE-from.y)*down; s.squash = from.squash+.10*down;
      s.feet = from.feet.map((f, i) => i > 1 ? [f[0], from.y-.03+(HIDE-from.y)*down, 1] : [f[0], f[1]-.9*down, f[2], f[3]]);
      return s;
    }

    const BLINKS = [[T.blink, .27], [T.gulp-.07, .46], [T.swell+.20, .22], [T.admire+.30, .22], [T.window+.18, .24]];
    function openness(t, lag) {
      let o = 1;
      for (const [b, long] of BLINKS) {
        const u = t-b-lag;
        if (u > 0 && u < long) o = Math.min(o, u < .07 ? 1-ease(0, .07, u) : u < long-.15 ? 0 : ease(long-.15, long, u));
      }
      return o;
    }

    // 画面里蛙多大：宽屏看高度，窄屏看宽度
    function frame() {
      const w = front.width, h = front.height, edge = Math.round(bar*h), unit = Math.min((h-edge)/TALL, w/2.62);
      lean = edge ? Math.min(.09, .30*edge/unit)-.105 : 0; // 脚尖搭下来一小截，别盖住图标；.105 是脚往前歪时自己多出来的
      return { w, h, unit, edge, k: w/front.clientWidth || 1 };
    }
    const starKeys = side => [[T.star, side*1.05, .02], [T.see, side*.98, .72], [2.35, side*.34, 1.42], [2.85, -side*.42, 1.90], [3.35, side*.10, 2.06], [T.aim+.05, side*.36, 2.0], [T.hit+.2, side*.34, 1.98]];

    function render(dt, dry) {
      const { w, h, unit, edge, k } = frame(), wide = w/2/unit;
      const u = cut < 0 ? -1 : t-cut;
      let s = u < 0 ? poseAt(t) : duck(Frog.still(), u);
      const L = place(), C = v => v*k; // CSS 像素 → 画布像素
      const seat = { x: C(L.seat.x), y: h-C(L.seat.y), unit: 1.14*C(L.bot)/3.05 };
      const x0 = w/2+(-.02+.13*s.aside)*unit;
      const J = u < 0 ? hop(s, t, { ...seat, x0, y0: edge }, unit) : { u: -1 };
      const flying = J.u >= 0, cx = flying ? J.x : x0, floor = flying ? J.y : edge, size = flying ? J.k : unit;
      const toPx = p => { const f = 1/(1-p[2]*.075); return [cx+p[0]*f*size, floor+p[1]*f*size]; };

      // 那颗星飘到哪了（单位，从蛙脚底中间算）
      let star = null, ball = null, tip = null, on = 0;
      if (u < 0 && t > T.star && t < T.shut) {
        let q = route(starKeys(Math.min(1, (wide-.12)/1.1)), t); q = [q[0]+.02*Math.sin(t*3.1), q[1]+.025*Math.sin(t*4.3), .72];
        on = ease(T.star, T.star+.4, t);
        const m = Frog.onBody(s, Frog.MOUTH);
        if (t > T.shoot) {
          const goal = [q[0], q[1], .75], out = line(T.shoot, T.hit, t), back = Math.pow(line(T.back, T.shut, t), 1.7);
          const far = t < T.hit ? 1-Math.pow(1-out, 2.2) : 1+.045*Math.sin(Math.PI*line(T.hit, T.back, t))-back;
          tip = [0, 1, 2].map(i => mix(m[i], goal[i], far)); tip[2] = Math.max(tip[2], m[2]+.03);
          // 甩出去弯一边，拽回来弯另一边
          const len = Math.hypot(goal[0]-m[0], goal[1]-m[1]) || 1, n = [-(goal[1]-m[1])/len, (goal[0]-m[0])/len];
          const b = .20*Math.sin(Math.PI*Math.min(1, out*1.05))*(1-line(T.hit-.02, T.hit+.03, t))-.26*bump(T.back, T.back+.04, T.shut-.05, T.shut, t)*(1-back*.5);
          s.tongue = { tip, bow: [n[0]*b, n[1]*b, .16] };
          if (t > T.hit) { q = tip.slice(); q[1] += .02; on *= 1-ease(T.shut-.05, T.shut, t); }
        }
        star = q;
      }
      // 光球：从嘴里冒出来，边飘边长大，到窗口那儿就交给页面
      const win = { x: C(L.win.x), y: h-C(L.win.y), w: C(L.win.w), h: C(L.win.h) };
      if (u < 0 && t > T.burp && t < T.window+.4) {
        const f = line(T.burp, T.window, t), m = toPx(Frog.onBody(s, Frog.MOUTH)), e = .30*(1-Math.pow(1-f, 2))+.70*ease(0, 1, f);
        const goal = [mix(w/2, win.x, .75)+.06*unit, Math.max(edge+1.78*unit, win.y)];
        const r = unit*(.055+.155*spring(t-T.burp-.03, 6.4, .55));
        ball = { x: mix(m[0], goal[0], e)+unit*.10*Math.sin(f*5.2)*(1-f), y: mix(m[1]+.01*unit, goal[1], e), r, on: 1-ease(T.window, T.window+.16, t), lamp: ease(T.burp, T.burp+.1, t)*(1-ease(T.window+.1, T.window+.6, t)),
          sx: 1+.10*kick(t-T.burp, 13, 4), sy: 1-.10*kick(t-T.burp, 13, 4) };
      }

      // 眼睛：先盯星，再看肚子，再看光球，最后看窗口里要坐的地方
      let look = [0, 0], gain = [.046, .040];
      const eye = [cx+.05*unit, floor+(1.03+s.y)*size];
      const at = (px, py) => { const dx = px-eye[0], dy = py-eye[1], d = Math.hypot(dx, dy)+unit*.22; return [dx/d, dy/d]; };
      if (u < 0) {
        const peep = bump(1.18, 1.30, 1.40, 1.50, t);
        if (t < T.see) look = [-.7*peep, .2*peep];
        else if (star) { look = at(x0+star[0]*unit, edge+star[1]*unit); gain = [.062, .058]; }
        else if (t > T.admire && t < T.swell) look = [.05, -1.05];
        else if (ball) { look = at(ball.x, ball.y); gain = [.058, .056]; }
        else if (t >= T.window) look = at(seat.x, seat.y);
      }
      const k1 = 1-Math.exp(-dt*22), k2 = 1-Math.exp(-dt*24), k3 = 1-Math.exp(-dt*6);
      for (const i of [0, 1]) { aim1[i] += (look[i]*gain[i]-aim1[i])*k1; aim2[i] += (aim1[i]-aim2[i])*k2; turn[i] += (look[i]-turn[i])*k3; }
      const still = flying ? 1-ease(0, .4, J.u) : 1;
      s.look = [aim2[0]*still, aim2[1]*still]; s.yaw += turn[0]*.12*still; s.pitch += -.055*turn[1]*still; s.roll += -.03*turn[0]*still;

      // 低头仰头的时候，前脚留在沿上不跟着翘
      if (!flying) s.feet = s.feet.map((f, i) => i > 1 ? f : [f[0], f[1]+(s.pitch-Frog.REST.pitch)*.74, ...f.slice(2)]);

      // 毛跟着动作甩一下
      const high = flying ? (floor-edge)/unit : s.y, vy = dt > 0 ? (high-lastY)/dt : 0; lastY = high;
      const pull = [-turn[0]*.12, clamp(-vy*.22, -.75, .75)];
      for (let n = 0; n < 4; n++) for (const i of [0, 1]) {
        swayV[i] += ((pull[i]-sway[i])*170-swayV[i]*15)*dt/4; sway[i] += swayV[i]*dt/4;
      }
      s.sway = sway;
      s.open = [openness(t, 0), openness(t, .018)];
      if (u >= 0) s.open = [1, 1];
      if (ball) { const f = size; s.lamp = [(ball.x-cx)/f, (ball.y-floor)/f, 1.05, .85*ball.lamp]; }
      else if (star) s.lamp = [star[0], star[1], 1.05, .16*on];

      // 桌面：开头变糊，窗口出来时变清楚
      const off = u < 0 ? ease(T.window+.08, T.window+.95, t) : ease(.05, .55, u), here = 1-off;
      const blur = ease(0, .85, t)*here, dim = ease(0, .75, t)*here;
      const glow = (ease(.2, 1.05, t)*1.05-.50*ease(T.climb, T.climb+1.1, t))*here*here;
      s.under = glow*.9;

      // 窗口和 Bot：告诉页面这一刻放哪
      const shell = shellAt(u, L, ball, h, k), bot = botAt(u, J, L, h, k);
      if (dry) return s;
      onFrame({ shell, bot, front: flying ? 1-ease(.53, .64, J.u) : u >= 0 ? 1-ease(.24, .34, u) : 1 });

      bgl.viewport(0, 0, back.width, back.height);
      const z = back.width/w, G = bgl;
      G.disable(G.BLEND); G.bindVertexArray(none); G.useProgram(bg.p); G.bindTexture(G.TEXTURE_2D, tex);
      G.uniform1f(bg.u("deep"), 0); G.uniform2f(bg.u("size"), back.width, back.height);
      const second = t > T.window || u >= 0, rt = u >= 0 ? u : t-T.window;
      G.uniform4f(bg.u("mood"), blur, dim, glow, second ? .10+1.6*ease(0, 1.15, rt) : .02+1.5*ease(.10, 2.0, t));
      G.uniform1f(bg.u("ring"), second ? .8*ease(0, .15, rt)*(1-ease(.45, 1.0, rt)) : ease(.15, .4, t)*(1-ease(.95, 1.8, t)));
      G.uniform2f(bg.u("from"), z*(second ? win.x : w/2), z*(second ? win.y : edge-.12*h));
      G.uniform4f(bg.u("frog"), z*(cx-.05*unit), z*(floor+(.62+s.y)*size), z*1.35*size, z*1.05*size);
      G.uniform4f(bg.u("ball"), ...(ball ? [z*ball.x, z*ball.y, z*ball.r*1.9, ball.lamp] : star ? [z*(x0+star[0]*unit), z*(edge+star[1]*unit), z*.16*unit, .55*on] : [0, 0, 1, 0]));
      G.uniform1f(bg.u("bar"), bar);
      G.uniform4fv(bg.u("foot"), [0, 1].flatMap(i => {
        const near = s.front[i] ? 1-ease(0, .20, s.feet[i][1]+lean-(s.pitch-Frog.REST.pitch)*.74) : 0;
        return [z*(cx+(Frog.footX(s, i)+.02)*unit), z*(edge-(lean+.105)*unit*.85), z*.33*unit, near];
      }));
      G.drawArrays(G.TRIANGLES, 0, 3);
      if (here > 0) {
        G.enable(G.BLEND); G.blendFunc(G.ONE, G.ONE);
        G.useProgram(mote.p); G.uniform3f(mote.u("when"), t, here, 1); G.uniform2f(mote.u("size"), back.width, back.height); G.uniform1f(mote.u("bar"), bar);
        if (edge) { G.enable(G.SCISSOR_TEST); G.scissor(0, Math.round(bar*back.height), back.width, back.height); }
        G.drawArrays(G.POINTS, 0, 320); G.disable(G.SCISSOR_TEST);
      }

      gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const shown = t > T.peek && (flying ? J.u < .66 : s.y > HIDE+.02 || s.feet[0][1] > -.6);
      if (shown) {
        const big = size*(s.wider || 1), view = { ux: 2*big/w, uy: 2*big/h, base: floor/big+(s.up || 0)-(edge ? 0 : .015) };
        gl.viewport(Math.round(cx-w/2), 0, w, h);
        // 站在栏后面：身子和后脚往下沉一点，肚子底下就不露缝
        const sink = .055*(flying ? 1-ease(0, .15, J.u) : edge ? 1 : 0);
        const sunk = sink ? { ...s, y: s.y-sink, feet: s.feet.map((f, i) => i > 1 ? [f[0], f[1]-sink, f[2]] : f) } : s;
        gl.colorMask(true, true, true, false);
        frog.draw(sunk, view, density, edge);
        gl.viewport(0, 0, w, h);
        // 画过蛙的地方才算不透明（按采样点算，边上的软毛照样是软的）
        gl.colorMask(false, false, false, true); gl.enable(gl.DEPTH_TEST); gl.depthMask(false); gl.depthFunc(gl.GREATER);
        gl.useProgram(cover.p); gl.uniform1f(cover.u("deep"), .9995); gl.bindVertexArray(empty); gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.colorMask(true, true, true, true); gl.depthMask(true); gl.depthFunc(gl.LESS); gl.disable(gl.DEPTH_TEST);
      }
      const shine = (x, y, r, a, kind, sx = 1, sy = 1) => {
        gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.bindVertexArray(empty); gl.useProgram(light.p);
        gl.uniform4f(light.u("box"), x, y, r, a); gl.uniform2f(light.u("size"), w, h); gl.uniform2f(light.u("stretch"), sx, sy); gl.uniform3f(light.u("kind"), kind, t, .25+t*.5);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.disable(gl.BLEND);
      };
      if (star && on > 0) { const p = [x0+star[0]*unit/(1-star[2]*.075), edge+star[1]*unit/(1-star[2]*.075)]; shine(p[0], p[1], unit*.074*(1+.10*Math.sin(t*6)), on, 0); }
      if (ball && ball.on > 0) shine(ball.x, ball.y, ball.r, ball.on, 1, ball.sx, ball.sy);
      return s;
    }

    // 窗口：先是一颗光球那么大的圆，一下撑成窗口。w、h 各走各的弹簧，看着才有弹性
    function shellAt(u, L, ball, h, k) {
      const W = L.win;
      if (u >= 0) {
        if (cut > T.window) { const a = shellNow; return { ...W, on: 1, light: a.light*(1-ease(0, .2, u)), text: Math.max(a.text, ease(.1, .35, u)) }; }
        const e = 1-Math.pow(1-line(.06, .42, u), 3); return { x: W.x, y: W.y+14*(1-e), w: W.w*mix(.94, 1, e), h: W.h*mix(.94, 1, e), r: W.r, on: ease(.06, .24, u), light: 0, text: ease(.12, .4, u) };
      }
      if (t < T.window) return { ...W, on: 0, light: 1, text: 0 };
      const v = t-T.window, a = spring(v, 9.4, .74), b = spring(v-.03, 8.6, .70), c = 1-Math.exp(-v*8.5), r0 = ball ? ball.r/k : 60;
      const bx = ball ? ball.x/k : W.x, by = ball ? (h-ball.y)/k : W.y, w = mix(2*r0, W.w, a), hh = mix(2*r0, W.h, b);
      return shellNow = { x: mix(bx, W.x, c), y: mix(by, W.y, c), w, h: hh, r: mix(Math.min(w, hh)/2, W.r, ease(.02, .34, v)), on: 1, light: 1-ease(.10, .55, v), text: ease(.42, .80, v) };
    }
    let shellNow = null;
    // Bot：飞到一半接手，落在里面那条沿上。跳过的时候从沿后面冒出来
    function botAt(u, J, L) {
      const S = L.bot;
      if (u >= 0) { const e = spring(u-.22, 11, .62); return { x: L.seat.x, y: L.seat.y+S*.72*(1-e), scale: 1, sx: 1, sy: 1, on: u > .22 ? 1 : 0, clip: true }; }
      if (J.u < 0) return { x: L.seat.x, y: L.seat.y, scale: 1, sx: 1, sy: 1, on: 0, clip: false };
      const { h, k } = frame();
      if (J.u < 1) { const q = J.stretch; return { x: J.x/k, y: (h-J.y)/k, scale: J.k/(1.14*S*k/3.05), sx: 1/Math.sqrt(q), sy: q, on: ease(.40, .54, J.u), clip: J.u > .8 }; }
      const v = t-T.land, q = 1-.26*Math.exp(-8*v)*Math.cos(17*v)*Math.min(1, v/.03);
      return { x: L.seat.x, y: L.seat.y, scale: 1, sx: 1/Math.sqrt(q), sy: q, on: 1, clip: true };
    }

    function tick(now) {
      raf = 0;
      if (!running) return;
      const gap = last ? (now-last)/1000 : 1/60, dt = Math.min(gap, .1);
      last = now; t += dt;
      // 机器慢就少画点毛、每根粗一点，保证不卡
      if (t > .4) {
        slow = slow*.9+Math.min(gap, .1)*.1;
        if (++seen > 14 && slow > .0225 && level < LEVELS.length-1) setLevel(level+1);
      }
      while (cut < 0 && beat < BEATS.length && t >= BEATS[beat][1]) onBeat(BEATS[beat++][0]);
      const s = render(dt); if (cut < 0) from = s;
      if (cut < 0 ? t > T.end : t-cut > .95) { running = false; onEnd(); return; }
      raf = requestAnimationFrame(tick);
    }
    function reset() {
      cancelAnimationFrame(raf);
      t = 0; last = 0; cut = -1; from = null; beat = 0; shellNow = null;
      aim1 = [0, 0]; aim2 = [0, 0]; turn = [0, 0]; sway = [0, 0]; swayV = [0, 0]; lastY = HIDE; seen = 0; slow = 1/60;
    }
    return {
      setDesktop,
      play() { reset(); running = true; raf = requestAnimationFrame(tick); },
      // 点一下就跳过。都起跳了就让它跳完，也就半秒多
      skip() { if (!running || cut >= 0 || t > T.crouch) return; from = from || poseAt(t); cut = t; onBeat("skip"); },
      stop() { running = false; cancelAnimationFrame(raf); },
      // 先偷偷画几张：着色器编好，顺便挑一档画得动的画质。回答最后那一档画一张要几毫秒
      warm() {
        reset(); t = T.aim; let ms = 0;
        for (let n = 0; n < LEVELS.length; n++) {
          setLevel(n); ms = clock(); if (ms < 11) break;
          if (ms > 60 && n < LEVELS.length-1) n = LEVELS.length-2; // 差太多，直接试最省的那一档
        }
        reset(); render(0); return ms;
      },
      stats: () => ({ t, level, frame: slow }),
      lost: () => gl.isContextLost() || bgl.isContextLost(),
    };
  }
  return { create, T };
})();
