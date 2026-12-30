// 开场蛙：身体和毛都是现算的，没有模型文件，也没有视频。
// 形状用几个椭球融在一起得到；毛是一根根细三角，根长在表面上。
// 「按编号在显卡里长毛、梳毛」的思路学自 Zan 的 cat.js（MIT，见 LICENSE-zan-cat.txt），
// 形状、眼睛、颜色、动作都是这只蛙自己的。
export const Frog = (() => {
  "use strict";
  const V = {
    sub: (a, b) => [a[0]-b[0], a[1]-b[1], a[2]-b[2]],
    add: (a, b, k = 1) => [a[0]+b[0]*k, a[1]+b[1]*k, a[2]+b[2]*k],
    dot: (a, b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2],
    norm: a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0]/l, a[1]/l, a[2]/l]; },
    cross: (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]],
  };
  const smooth = (a, b, x) => { x = Math.max(0, Math.min(1, (x-a)/(b-a))); return x*x*(3-2*x); };
  const mix = (a, b, t) => a+(b-a)*t;

  // ---- 形状 ----------------------------------------------------------
  // 每个椭球：中心 xyz、半径 xyz。单位：身体半宽约等于 1，地面 y = 0。
  function ellipsoid(x, y, z, e) {
    const a = (x-e[0])/e[3], b = (y-e[1])/e[4], c = (z-e[2])/e[5];
    const k0 = Math.sqrt(a*a+b*b+c*c);
    const p = a/e[3], q = b/e[4], r = c/e[5], k1 = Math.sqrt(p*p+q*q+r*r);
    return k1 < 1e-6 ? -Math.min(e[3], e[4], e[5]) : k0*(k0-1)/k1;
  }
  function smin(a, b, k) {
    const h = Math.max(k-Math.abs(a-b), 0)/k;
    return Math.min(a, b)-h*h*k*.25;
  }
  const BODY = [
    [0, .62, -.06, .92, .545, .75, 0],
    [0, .43, -.02, 1.00, .47, .82, .30],
    [-.51, .985, .10, .375, .39, .38, .10],
    [.51, .985, .10, .375, .39, .38, .10],
    [-.84, .30, -.62, .30, .33, .36, .05],
    [.84, .30, -.62, .30, .33, .36, .05],
  ];
  // 前脚：一个扁圆加三个很浅的脚趾
  const FOOT = [
    [0, .165, 0, .305, .185, .30, 0],
    [-.18, .11, .15, .135, .125, .17, .07],
    [.0, .11, .19, .14, .125, .17, .07],
    [.18, .11, .15, .135, .125, .17, .07],
  ];
  const HIND = [
    [0, .15, 0, .27, .165, .30, 0],
    [-.12, .11, .14, .12, .11, .16, .10],
    [.12, .11, .14, .12, .11, .16, .10],
  ];
  function field(list, x, y, z) {
    let d = ellipsoid(x, y, z, list[0]);
    for (let i = 1; i < list.length; i++) d = smin(d, ellipsoid(x, y, z, list[i]), list[i][6]);
    return d;
  }
  function gradient(list, p) {
    const e = .004, [x, y, z] = p;
    const a = field(list, x+e, y-e, z-e), b = field(list, x-e, y-e, z+e);
    const c = field(list, x-e, y+e, z-e), d = field(list, x+e, y+e, z+e);
    return V.norm([a-b-c+d, -a-b+c+d, -a+b-c+d]);
  }
  const PARTS = [
    { list: BODY, core: [0, .62, 0], at: [0, 0, 0], grid: [200, 140] },
    { list: FOOT, core: [0, .15, 0], at: [-.53, 0, .74], grid: [84, 56] },
    { list: FOOT, core: [0, .15, 0], at: [.49, 0, .74], grid: [84, 56] },
    { list: HIND, core: [0, .14, 0], at: [-.95, 0, -.30], grid: [64, 44] },
    { list: HIND, core: [0, .14, 0], at: [.90, 0, -.45], grid: [64, 44] },
  ];
  const LEN = .0285, WIDE = .00135, TUFT = .0140; // 毛长、毛粗、撮和撮的间距
  const REST = { yaw: .25, roll: .13, pitch: .045 };

  function meshOf(part) {
    const [nu, nv] = part.grid, [cx, cy, cz] = part.core;
    const pos = [], nor = [], idx = [];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const lat = (j/nv-.5)*Math.PI, lon = i/nu*2*Math.PI;
      const d = [Math.cos(lat)*Math.sin(lon), Math.sin(lat), Math.cos(lat)*Math.cos(lon)];
      let r = 2.2;
      for (let s = 0; s < 70; s++) {
        const f = field(part.list, cx+d[0]*r, cy+d[1]*r, cz+d[2]*r);
        if (f < .0004) break;
        r -= f*.8;
      }
      const p = [cx+d[0]*r, cy+d[1]*r, cz+d[2]*r];
      pos.push(p); nor.push(gradient(part.list, p));
      if (i < nu && j < nv) {
        const a = j*(nu+1)+i, b = a+nu+1;
        idx.push(a, a+1, b, b, a+1, b+1);
      }
    }
    return { pos, nor, idx };
  }

  // ---- 眼睛的位置：两颗黑豆贴在眼包正面 ------------------------------
  const EYES = [-1, 1].map(side => {
    let p = [side*.475, 1.035, 1];
    for (let s = 0; s < 60; s++) p[2] -= .8*field(BODY, ...p);
    const n = gradient(BODY, p), lean = .10*side;
    let up = V.norm(V.add([-lean, 1, 0], n, -V.dot([-lean, 1, 0], n)));
    return { p, n, up, right: V.cross(up, n) };
  });

  // 嘴平时没有，张开时才在这里画出来
  const MOUTH = (() => { const p = [0, .79, 1]; for (let s = 0; s < 60; s++) p[2] -= .8*field(BODY, ...p); return p; })();

  // ---- 颜色（线性空间）----------------------------------------------
  const lin = (r, g, b) => [r, g, b].map(v => Math.pow(v/255, 2.2));
  const GREEN = lin(104, 164, 58), LIME = lin(118, 176, 68), DEEP = lin(90, 148, 48);
  const CREAM = lin(232, 214, 184), PINK = lin(255, 134, 146);
  const mix3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
  function noise(x, y, z) {
    return (Math.sin(x*5.1+1.3*Math.sin(z*4.2+y*2.7))+Math.sin(y*6.3-x*3.1+1.7)+Math.sin(z*5.7+y*3.9+x*2.2))/3;
  }
  // 不规则的小颗粒噪声，-1 到 1（正弦会排成行，毛上看得出来）
  const hash = (x, y, z, k) => { let h = Math.imul(x, 374761393)+Math.imul(y, 668265263)+Math.imul(z, 1440662683)+Math.imul(k, 1274126177)|0;
    h = Math.imul(h^h>>>13, 1103515245); return ((h^h>>>16)>>>0)/2147483648-1; };
  function grain(x, y, z, k) {
    const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z); x -= X; y -= Y; z -= Z;
    const f = t => t*t*(3-2*t), a = f(x), b = f(y), c = f(z);
    const h = (i, j, l) => hash(X+i, Y+j, Z+l, k);
    return mix(mix(mix(h(0,0,0), h(1,0,0), a), mix(h(0,1,0), h(1,1,0), a), b),
               mix(mix(h(0,0,1), h(1,0,1), a), mix(h(0,1,1), h(1,1,1), a), b), c);
  }
  // 返回 [颜色, 毛长倍率]
  function paint(part, p, n) {
    const m = noise(...p), f = noise(p[0]*4.3, p[1]*4.3, p[2]*4.3);
    let c = mix3(GREEN, LIME, smooth(-.2, 1, n[1]*.75+m*.35));
    c = mix3(c, DEEP, smooth(.25, 1, -n[1]*.6+f*.45));
    let len = 1;
    if (part === 0 && p[2] > 0) {
      const wob = .018*f;
      const bx = p[0]/.80, by = (p[1]-.24)/(.60+wob);
      const belly = 1-smooth(.955, 1.03, Math.hypot(bx, by));
      c = mix3(c, CREAM, belly); len *= mix(1, .86, belly);
      const x = Math.abs(p[0])-.70, y = p[1]-.70;
      const cheek = 1-smooth(.50, 1.22, Math.hypot(x/.165, (y+.12*x)/.105)+.06*f);
      c = mix3(c, PINK, cheek*.96); len *= mix(1, .82, cheek);
      // 两个小鼻孔
      const nx = (Math.abs(p[0])-.052)/.020, ny = (p[1]-.925+.25*(Math.abs(p[0])-.052))/.011;
      const nose = 1-smooth(.5, 1.5, Math.hypot(nx, ny));
      c = mix3(c, lin(52, 74, 26), nose*.7); len *= 1-.75*nose;
    }
    return [c, len];
  }

  // 身体各处互相挡光；脚挡身体的那份单独存，脚还没上来时不画
  function occlusion(list, p, n, shift) {
    let o = 0, w = 0;
    for (const [h, k] of [[.06, .8], [.15, 1], [.32, 1], [.55, .6]]) {
      const d = field(list, p[0]+n[0]*h-shift[0], p[1]+n[1]*h-shift[1], p[2]+n[2]*h-shift[2]);
      o += k*Math.max(0, Math.min(1, d/h)); w += k;
    }
    return o/w;
  }

  // ---- 生成网格和毛根 ------------------------------------------------
  function build(count) {
    let seed = 20261227;
    const rnd = () => { seed = seed+0x6D2B79F5|0; let t = Math.imul(seed^seed>>>15, 1|seed);
      t = t+Math.imul(t^t>>>7, 61|t)^t; return ((t^t>>>14)>>>0)/4294967296; };
    const byte = v => Math.max(0, Math.min(255, Math.round(v*255)));
    const sbyte = v => Math.max(-127, Math.min(127, Math.round(v*127)));
    const enc = v => byte(Math.sqrt(v)); // 颜色开方存，暗部不断层
    // 离得远的部件挡不到光，不用算
    const near = (w, q, i) => i === 0 ? Math.hypot(w[0]/1.6, (w[1]-.6)/1.4, w[2]/1.45) < 1 : Math.hypot(w[0]-q.at[0], w[1]-.15, w[2]-q.at[2]) < .95;
    const shade = (k, p, n) => {
      const part = PARTS[k], w = V.add(p, part.at);
      const own = occlusion(part.list, p, n, [0, 0, 0]);
      let other = 1;
      PARTS.forEach((q, i) => { if (i !== k && near(w, q, i)) other = Math.min(other, occlusion(q.list, w, n, q.at)); });
      // 贴着地面的地方更暗
      const floor = smooth(-.05, .34, w[1]+.16*n[1]);
      return [own, other, floor];
    };
    const meshes = PARTS.map(meshOf);
    let nv = 0, ni = 0;
    for (const m of meshes) { nv += m.pos.length; ni += m.idx.length; }
    const skin = new ArrayBuffer(nv*28), sf = new Float32Array(skin), sb = new Uint8Array(skin), si = new Int8Array(skin);
    const index = new Uint32Array(ni);
    let v = 0, q = 0;
    const tris = [], faces = [];
    meshes.forEach((m, k) => {
      const base = v; faces.push([q, m.idx.length]);
      m.pos.forEach((p, i) => {
        const n = m.nor[i], [c] = paint(k, p, n), [a, b, f] = shade(k, p, n), o = v*28;
        sf.set(p, v*7);
        si.set(n.map(sbyte), o+12); si[o+15] = k;
        sb.set([enc(c[0]), enc(c[1]), enc(c[2]), byte(a)], o+16);
        sb.set([byte(b), byte(f), 0, 0], o+20);
        v++;
      });
      const c = Math.cos(REST.yaw), s = Math.sin(REST.yaw);
      for (let t = 0; t < m.idx.length; t += 3) {
        const [i0, i1, i2] = [m.idx[t], m.idx[t+1], m.idx[t+2]];
        index[q++] = base+i0; index[q++] = base+i1; index[q++] = base+i2;
        const n = m.nor[i0], face = -s*n[0]+c*n[2];
        if (face < -.42) continue; // 背面永远看不到，不长毛
        const a = m.pos[i0], x = V.cross(V.sub(m.pos[i1], a), V.sub(m.pos[i2], a));
        const area = Math.hypot(...x);
        // 侧着的地方毛叠在一起，少种一点；轮廓上要够密
        if (area > 1e-9) tris.push([k, i0, i1, i2, area*(k ? 1.15 : 1)]);
      }
    });
    // 分三组：身子和后脚、左前脚、右前脚。前脚要单独画在任务栏前面
    const GROUP = [0, 1, 2, 0, 0];
    tris.sort((a, b) => GROUP[a[0]]-GROUP[b[0]]);
    const cdf = new Float64Array(tris.length); let sum = 0;
    tris.forEach((t, i) => cdf[i] = sum += t[4]);

    // 毛是一小撮一小撮长的：先在表面撒撮心，每撮十来根毛从一小圈里长出来，
    // 往同一个方向倒、毛尖收拢，再一起打个卷。远看就是毛圈，不是一根根草。
    const clampCurl = v => Math.max(-1, Math.min(1, v*1.15));
    const share = [0, 0, 0]; tris.forEach(t => share[GROUP[t[0]]] += t[4]);
    const place = g => {
      const start = g === 0 ? 0 : g === 1 ? share[0] : share[0]+share[1];
      const r = start+rnd()*share[g]*.999999; let lo = 0, hi = cdf.length-1;
      while (lo < hi) { const mid = lo+hi>>1; if (cdf[mid] < r) lo = mid+1; else hi = mid; }
      const [k, a, b, c] = tris[lo], m = meshes[k];
      let u = rnd(), w = rnd(); if (u+w > 1) { u = 1-u; w = 1-w; }
      const p = [0, 1, 2].map(j => m.pos[a][j]*(1-u-w)+m.pos[b][j]*u+m.pos[c][j]*w);
      const n = V.norm([0, 1, 2].map(j => m.nor[a][j]*(1-u-w)+m.nor[b][j]*u+m.nor[c][j]*w));
      return { k, p: V.add(p, n, -field(PARTS[k].list, ...p)), n };
    };
    // 每撮离得差不多远：多试几个位置，太挤的不要
    const cell = TUFT*.80, seat = new Map();
    const crowded = (k, p) => { const X = Math.floor(p[0]/cell), Y = Math.floor(p[1]/cell), Z = Math.floor(p[2]/cell);
      for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (let l = -1; l < 2; l++) {
        const q = seat.get(((X+i)*73856093^(Y+j)*19349663^(Z+l)*83492791)+k*7);
        if (q && Math.hypot(q[0]-p[0], q[1]-p[1], q[2]-p[2]) < cell) return true;
      }
      seat.set((X*73856093^Y*19349663^Z*83492791)+k*7, p); return false; };
    const tufts = [0, 1, 2].map(g => {
      const list = [], want = Math.round(share[g]/2/(TUFT*TUFT));
      for (let tries = 0; list.length < want && tries < want*4; tries++) {
        const f = place(g); if (crowded(f.k, f.p)) continue;
        const { k, p, n } = f, [col, len] = paint(k, p, n), occ = shade(k, p, n), w = V.add(p, PARTS[k].at);
        const g1 = grain(w[0]*4.5, w[1]*4.5, w[2]*4.5, 1), g2 = grain(w[0]*4.5, w[1]*4.5, w[2]*4.5, 2), h = grain(w[0]*13, w[1]*13, w[2]*13, 3);
        // 顺毛方向：从脸中间往外、往下，慢慢拐弯；每撮再自己歪一点
        const turn = 1.1*g2+.9*h+(rnd()-.5)*1.5, fx = w[0]*.8+.55*g1, fy = -.62+.35*g2, c = Math.cos(turn), z = Math.sin(turn);
        const flow = [fx*c-fy*z, fx*z+fy*c, .12];
        const tan = V.norm(V.add(flow, n, -V.dot(flow, n))), side = V.cross(n, tan);
        const curl = (rnd() < .5+.4*g1 ? 1 : -1)*(.55+.55*rnd());
        list.push({ k, p, n, col, len, occ, tan, side, curl, tone: rnd(), tall: .85+.3*rnd() });
      }
      return list;
    });
    // 毛根：位置12 法线+部件4 颜色+自遮挡4 遮挡/深浅4 方向+长4 打卷+离撮心多远4 撮的朝向4
    const S = 36, fur = new ArrayBuffer(count*S), ff = new Float32Array(fur), fb = new Uint8Array(fur), fi = new Int8Array(fur);
    const total = tufts.reduce((a, t) => a+t.length, 0), groups = [];
    let i = 0;
    tufts.forEach((list, g) => {
      const n0 = g === 2 ? count-i : Math.round(count*list.length/total);
      groups.push([i, n0]);
      for (const end = i+n0, first = i; i < end; i++) {
        const T = list[(i-first)%list.length], { k, n } = T;
        const fuzz = rnd() < .10; // 少数几根自己乱翘，轮廓就毛茸茸的
        const R = TUFT*.62, rad = Math.sqrt(rnd()), ang = rnd()*6.2832, x = Math.cos(ang)*rad, y = Math.sin(ang)*rad;
        const off = V.add(V.add([0, 0, 0], T.tan, x*R), T.side, y*R);
        let p = V.add(T.p, off); p = V.add(p, n, -field(PARTS[k].list, ...p));
        const lean = fuzz ? .9 : 1.9, L = LEN*T.len*T.tall*(fuzz ? 1.15 : 1-.22*rad*rad);
        const goal = V.add(V.add(V.add(T.p, V.norm(V.add(n, T.tan, lean)), L), off, fuzz ? 1.3 : .42), [(rnd()-.5)*.004, (rnd()-.5)*.004, (rnd()-.5)*.004]);
        const d = V.sub(goal, p), l = Math.hypot(...d), dir = V.norm(d);
        const bend = V.add(V.add([0, 0, 0], T.side, clampCurl(T.curl)), n, .10);
        // 撮的边上法线往外撇，一撮就有了圆鼓鼓的明暗
        const round = V.norm(V.add(n, off, .75/R));
        const at = i*S;
        ff.set(p, i*9);
        fi.set(n.map(sbyte), at+12); fi[at+15] = k;
        fb.set([enc(T.col[0]), enc(T.col[1]), enc(T.col[2]), byte(T.occ[0])], at+16);
        fb.set([byte(T.occ[1]), byte(T.occ[2]), byte(rnd()), byte(T.tone)], at+20);
        fi.set(dir.map(sbyte), at+24); fb[at+27] = byte(l/LEN*.5);
        fi.set(bend.map(sbyte), at+28); fb[at+31] = byte(fuzz ? 1 : rad*.8);
        fi.set(round.map(sbyte), at+32);
      }
    });
    return { skin, index, fur, count, groups, faces, tufts: total };
  }

  // ---- 着色器 --------------------------------------------------------
  const COMMON = `
    precision highp float;
    uniform vec3 ptAt[5];     // 每个部件的位置
    uniform vec3 ptSquash[5]; // 每个部件的压扁
    uniform float tilt;       // 前脚脚尖往下搭多少
    uniform vec4 pose;        // 转头, 歪头, 低头, 呼吸
    uniform vec3 view;        // 每单位的裁剪空间宽高, 底边高度
    uniform vec4 gaze;        // 左右眼共用的偏移 xy, 两眼睁开程度
    uniform vec3 eyeP[2], eyeN[2], eyeU[2], eyeR[2];
    uniform float eyeBig;     // 眼睛放大多少
    uniform vec3 mouth;       // 嘴的中心高、半宽、半高（半高是 0 就没有嘴）
    uniform vec3 lump;        // 往下咽的那一团：高度、鼓多少、肚子鼓多少
    mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c);}
    vec3 bodyPose(vec3 p, int k){
      if(k==0){
        float front=smoothstep(-.2,.7,p.z);
        float belly=front*exp(-3.*(p.x*p.x*.7+(p.y-.42)*(p.y-.42)*2.));
        p.z+=front*lump.y*exp(-(p.x*p.x*.6+(p.y-lump.x)*(p.y-lump.x))/.030);
        p.xz*=1.+lump.z*.085*exp(-(p.y-.46)*(p.y-.46)*5.);
        p*=1.+pose.w*vec3(.013,.011,.02);
        p.z+=pose.w*.035*belly;
      }
      p*=ptSquash[k];
      if(k==0){p.y-=.3;p.xy=rot(pose.y)*p.xy;p.y+=.3;}
      if(k==1||k==2){p.y-=.12;p.yz=rot(tilt)*p.yz;p.y+=.12;}
      p+=ptAt[k];
      p.xz=rot(-pose.x)*p.xz;
      p.yz=rot(pose.z)*p.yz;
      return p;
    }
    vec3 turn(vec3 n,int k){
      n/=ptSquash[k];
      if(k==0)n.xy=rot(pose.y)*n.xy;
      if(k==1||k==2)n.yz=rot(tilt)*n.yz;
      n.xz=rot(-pose.x)*n.xz;
      n.yz=rot(pose.z)*n.yz;
      return normalize(n);
    }
    vec4 project(vec3 p){
      float f=1./(1.-p.z*.075);
      return vec4(p.x*f*view.x,-1.+(p.y*f+view.z)*view.y,-p.z*.3,1.);
    }
    // 眼睛是贴在眼包上的一块黑豆形；闭眼时压成一条往下弯的线
    vec2 eyeUV(vec3 p,int i){
      vec3 d=p-eyeP[i];
      if(dot(d,eyeN[i])<-.22)return vec2(9.);
      vec2 q=vec2(dot(d,eyeR[i]),dot(d,eyeU[i]))-gaze.xy;
      return q;
    }
    float eyeField(vec2 q,float open,float grow){
      q/=eyeBig;
      float u=q.x/(.142*mix(1.10,1.,open)+grow);
      float h=mix(.013,.203,open)+grow;
      float c=(1.-open)*(-.055+.055*u*u);
      return length(vec2(u,(q.y-c)/h));
    }
    // 小于 1 是嘴里面
    float mouthField(vec3 p){
      if(mouth.z<.004||p.z<0.)return 9.;
      vec2 q=vec2(p.x,p.y-mouth.x)/mouth.yz;
      return length(q);
    }`;
  const LIGHT = `
    uniform vec3 fx;          // 脚到位程度, 底光强度, 整体亮度
    uniform float glow;       // 肚子里那颗星有多亮
    uniform vec4 lamp;        // 外面的光球：位置和亮度
    uniform vec4 tint;        // 绿色往 Bot 蛙的绿靠多少
    vec3 dye(vec3 a){ float g=smoothstep(1.15,1.6,a.g/max(a.r,.001))*smoothstep(1.4,2.2,a.g/max(a.b,.001)); return a*mix(vec3(1.),tint.rgb,tint.a*g); }
    // 肚子从里面亮起来：中间最亮，隔着毛往外透；光球在外面时照亮朝着它的一面
    vec3 shine(vec3 alb,vec3 p,int k,vec3 w,vec3 n,float t,float core){
      vec3 c=vec3(0.);
      if(k==0&&glow>0.){
        float f=smoothstep(-.15,.45,p.z); vec2 d=vec2(p.x/.62,(p.y-.36)/.44);
        float in1=exp(-dot(d,d)*2.1), in2=exp(-dot(d,d)*.62);
        float pale=smoothstep(.42,.62,alb.b/max(alb.g,.001));
        // 毛根比毛尖亮，光是从里面来的
        c+=glow*f*(in1*(vec3(.80,.43,.11)+alb*vec3(.75,.50,.22))*mix(.55,1.,pale)*mix(1.30,.72,t)*mix(1.06,.84,core)+in2*alb*vec3(.95,.62,.18)*.8);
      }
      if(lamp.w>0.){
        vec3 L=lamp.xyz-w; float d2=dot(L,L);
        c+=alb*vec3(1.,.84,.56)*lamp.w*max(0.,dot(n,L*inversesqrt(d2))*.72+.28)/(.10+d2);
      }
      return c;
    }
// n：大面上的方向；nt：一撮毛自己的方向；t：离毛根多远；core：离撮心多远
    vec3 lightFur(vec3 alb,vec3 n,vec3 nt,vec3 occ,float t,float core,float tuft,float y){
      float own=occ.x, other=mix(1.,occ.y,fx.x), flo=occ.z;
      float ao=own*mix(.30,1.,other);
      float soft=mix(.36,1.,smoothstep(.15,1.,ao));
      vec3 L=normalize(vec3(-.58,.76,.24));
      float key=smoothstep(-.35,1.05,dot(n,L)); key*=key*.35+.65;
      float up=.5+.5*n.y, face=clamp(n.z,0.,1.);
      vec3 amb=mix(vec3(.32,.30,.30),vec3(.60,.62,.60),up)*(.6+.4*face);
      vec3 c=alb*(amb*soft+vec3(.88,.82,.52)*key*mix(.40,1.,soft));
      float pale=smoothstep(.42,.62,alb.b/max(alb.g,.001));
      c+=alb*vec3(.22,.19,.18)*pale*face*mix(.30,1.,soft);
      // 金光从左后上方透进毛里：左边和眼包顶上最亮，往里慢慢淡掉
      float into=clamp(dot(n,normalize(vec3(-.80,.52,-.30)))*.5+.5,0.,1.);
      into=pow(max(0.,(into-.44)/.56),1.9)*mix(.45,1.,own)*mix(.3,1.,flo);
      c+=(alb*vec3(.9,.2,.1)+vec3(2.75,1.42,.50))*into*(.70+.30*t);
      // 其余边上只泛一点奶黄
      float edge=pow(1.-face,2.)*smoothstep(-.6,.5,n.y);
      c+=(alb*.5+vec3(.82,.64,.42))*edge*(.35+.65*t)*mix(.4,1.,own)*mix(.35,1.,flo);
      // 撮里的明暗：根和撮缝暗，毛尖亮，朝光的一面亮一点
      float calm=1.-.60*pale;
      float depth=mix(.72,1.06,smoothstep(0.,.60,t))*mix(1.04,.87,core*core);
      float round=clamp(dot(nt,L)-dot(n,L),-.8,.8);
      c*=mix(1.,depth,calm)*(1.+round*.30*calm)*(1.+(tuft-.5)*.14*calm);
      c+=alb*vec3(.80,.86,.92)*fx.y*smoothstep(.75,-.05,y)*(.25+.75*max(0.,-n.y))*.55;
      c*=mix(.42,1.,flo);
      return c*fx.z;
    }
    vec3 tone(vec3 c){ c=max(c,0.); c=c*(1.+c*.12)/(1.+c*.42); return pow(c,vec3(1./2.2)); }`;
  const SKIN_VS = `#version 300 es
    layout(location=0)in vec3 p; layout(location=1)in vec4 n; layout(location=2)in vec4 col; layout(location=3)in vec4 ex;
    ${COMMON}
    ${LIGHT}
    out vec3 vn,vp,va,vo,vw; out float vy; flat out int vk;
    void main(){
      int k=int(round(n.w*127.)); vk=k; vp=p;
      vec3 q=p; float sink=.007; // 皮往里缩一点，不挡毛根
      if(k==0)for(int i=0;i<2;i++){
        float o=i==0?gaze.z:gaze.w;
        float d=eyeField(eyeUV(p,i),o,0.);
        sink*=smoothstep(.9,1.25,d);
        q+=eyeN[i]*.020*o*(1.-smoothstep(.55,1.05,d));
      }
      float m=k==0?mouthField(p):9.; if(m<1.2)sink=mix(.05,sink,smoothstep(.55,1.1,m));
      q-=n.xyz*sink;
      vec3 w=bodyPose(q,k); vw=w; vn=turn(n.xyz,k); va=dye(col.rgb*col.rgb); vo=vec3(col.a,ex.xy); vy=w.y;
      gl_Position=project(w);
    }`;
  const SKIN_FS = `#version 300 es
    ${COMMON}
    ${LIGHT}
    in vec3 vn,vp,va,vo,vw; in float vy; flat in int vk; out vec4 o;
    void main(){
      vec3 n=normalize(vn);
      vec3 c=lightFur(va,n,n,vo,.10,.6,.5,vy)+shine(va,vp,vk,vw,n,.1,.6);
      if(vk==0){
        float d=mouthField(vp);
        if(d<1.3){
          vec2 q=vec2(vp.x,vp.y-mouth.x)/mouth.yz;
          vec3 e=mix(vec3(.040,.006,.009),vec3(.15,.022,.026),smoothstep(.45,1.,d));
          e=mix(e,vec3(.62,.13,.15),1.-smoothstep(.82,1.,length((q-vec2(0.,-.62))/vec2(.66,.62)))); // 舌根
          e+=vec3(1.5,.80,.24)*glow*.35*(1.-d*.6);
          float w=fwidth(d); c=mix(c,e*fx.z,1.-smoothstep(1.-w,1.+w*.5,d));
        }
      }
      if(vk==0)for(int i=0;i<2;i++){
        float open=i==0?gaze.z:gaze.w;
        vec2 q=eyeUV(vp,i);
        if(q.x>5.)continue;
        float d=eyeField(q,open,0.);
        float a=1.-smoothstep(1.-fwidth(d)*1.2,1.+fwidth(d)*.4,d);
        if(a<=0.)continue;
        // 黑豆：几乎全黑，上沿一点天光，一个小高光
        vec2 u=q/vec2(.142,.203)/eyeBig;
        vec3 e=vec3(.0065,.006,.008);
        e+=vec3(.012,.013,.018)*smoothstep(.15,1.,u.y+.25*u.x*u.x)*smoothstep(1.02,.7,length(u));
        e+=vec3(.022,.017,.011)*smoothstep(.62,.97,length(u))*smoothstep(.1,-.9,u.y);
        vec2 s=(q+gaze.xy*.55-vec2(-.040,.082))/vec2(.0175,.022);
        float g=length(s);
        e+=vec3(.92,.90,.86)*(1.-smoothstep(.45,1.30,g));
        e+=vec3(.022)*exp(-g*.9);
        e*=fx.z;
        c=mix(c,e,a);
      }
      o=vec4(tone(c),1.);
    }`;
  const FUR_VS = `#version 300 es
    layout(location=0)in vec3 p; layout(location=1)in vec4 n; layout(location=2)in vec4 col; layout(location=3)in vec4 ex; layout(location=4)in vec4 gr; layout(location=5)in vec4 cv; layout(location=6)in vec3 nr;
    ${COMMON}
    ${LIGHT}
    uniform vec3 sway; uniform vec3 strand; // 毛长, 毛粗, 少画时加粗
    out vec3 vc; out float va;
    void main(){
      int k=int(round(n.w*127.));
      float t=gl_VertexID<2?0.:gl_VertexID<4?.55:1.;
      float len=strand.x*(gr.w<0.?(gr.w*127.+256.)/127.5:gr.w*127./127.5);
      float r=ex.z, fuzz=step(.99,cv.w<0.?(cv.w*127.+256.)/255.:cv.w*127./255.), core=fuzz>.5?.3:(cv.w<0.?(cv.w*127.+256.)/255.:cv.w*127./255.)/.8;
      float rimEye=1.;
      if(k==0&&p.z>0.)for(int i=0;i<2;i++){
        float o=i==0?gaze.z:gaze.w;
        vec2 q=eyeUV(p,i);
        float shut=1.-o;
        float d=eyeField(q-vec2(0.,.010*shut),o,-.004+.016*shut);
        if(d<1.){gl_Position=vec4(2.,2.,2.,1.);return;}
        float edge=eyeField(q,o,.035);
        len*=mix(.60,1.,smoothstep(.93,1.15,edge)); rimEye=min(rimEye,mix(1.,smoothstep(.70,1.12,edge),o));
        // 合眼时眼皮鼓一点
        len*=1.+.25*shut*(1.-smoothstep(.5,1.6,length(q/vec2(.142,.2))));
      }
      if(k==0){float m=mouthField(p); if(m<1.02){gl_Position=vec4(2.,2.,2.,1.);return;} len*=mix(.45,1.,smoothstep(1.,1.7,m));}
      vec3 root=bodyPose(p,k);
      vec3 N=turn(n.xyz,k), NT=turn(nr,k), G=turn(gr.xyz,k), C=turn(cv.xyz,k)*length(cv.xyz);
      vec3 bend=sway*(.6+.6*ex.w)+C*(1.-.6*fuzz)-vec3(0.,.08,0.);
      // 先弯过去再收回来，毛尖打卷
      vec3 w=root-N*.004+(G*t+bend*(t-t*t)*1.5+(C*.35-vec3(0.,.05,0.))*t*t)*len;
      vec3 dir=G+bend*(1.-2.*t)*1.5+C*.7*t;
      vec2 a=normalize(vec2(-dir.y,dir.x)+1e-5);
      float width=strand.y*strand.z*(1.-.45*fuzz)*(t<.1?1.:t<.9?.92:0.);
      w.xy+=a*width*(gl_VertexID%2==0?1.:-1.);
      vec3 al=dye(col.rgb*col.rgb);
      vc=lightFur(al,N,NT,vec3(col.a,ex.xy),t,core,ex.w,root.y)*mix(.55,1.,rimEye)*(1.+(r-.5)*.06)+shine(al,p,k,w,N,t,core)*mix(.72,1.12,ex.w);
      // 毛尖半透明，轮廓才软
      va=(1.-smoothstep(.55,1.,t)*.75)*(1.-.45*fuzz);
      gl_Position=project(w);
    }`;
  const FUR_FS = `#version 300 es
    ${COMMON}
    ${LIGHT}
    in vec3 vc; in float va; out vec4 o; void main(){o=vec4(tone(vc),va);}`;

  // 舌头：一根会弯的软管，尖上圆一点。从嘴里到 tip，中间被 bow 拽弯
  const TONGUE_VS = `#version 300 es
    ${COMMON}
    uniform vec3 tip, bow, from; out vec3 vn; out float vu;
    vec3 along(float u,vec3 a,vec3 b,vec3 c){return mix(mix(a,b,u),mix(b,c,u),u);}
    void main(){
      float u=float(gl_VertexID/2)/40., v=float(gl_InstanceID+gl_VertexID%2)/14.*6.28318;
      vec3 a=bodyPose(from,0), c=tip, b=mix(a,c,.45)+bow;
      vec3 p=along(u,a,b,c), d=normalize(along(min(u+.02,1.),a,b,c)-along(max(u-.02,0.),a,b,c)+1e-5);
      vec3 x=normalize(cross(d,vec3(0.,0.,1.))+vec3(1e-4,0.,0.)), y=cross(x,d);
      float reach=length(c-a), r=mix(.050,.030,smoothstep(0.,.55,u))*mix(1.25,.92,smoothstep(.2,1.2,reach));
      float e=(1.-u)*reach; r=mix(r,.066,exp(-e*e/.012)); r*=sqrt(clamp(e/.055,0.,1.)*(2.-clamp(e/.055,0.,1.)));
      vec3 n=x*cos(v)+y*sin(v); vn=n; vu=u;
      gl_Position=project(p+n*r);
    }`;
  const TONGUE_FS = `#version 300 es
    ${COMMON}
    ${LIGHT}
    in vec3 vn; in float vu; out vec4 o;
    void main(){
      vec3 n=normalize(vn), L=normalize(vec3(-.45,.70,.55));
      float w=.5+.5*dot(n,L); vec3 a=vec3(.86,.20,.22);
      vec3 c=a*(.30+.95*w*w)+vec3(.9,.30,.22)*pow(1.-clamp(n.z,0.,1.),2.)*.35;
      c+=vec3(1.)*pow(max(0.,dot(n,normalize(L+vec3(0.,0.,1.)))),42.)*.75;
      c+=vec3(1.,.72,.34)*lamp.w*.35*smoothstep(.5,1.,vu);
      c*=mix(.45,1.,smoothstep(0.,.12,vu));
      o=vec4(tone(c),1.);
    }`;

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

  function create(gl, data) {
    const skinP = program(gl, SKIN_VS, SKIN_FS), furP = program(gl, FUR_VS, FUR_FS), tongueP = program(gl, TONGUE_VS, TONGUE_FS), empty = gl.createVertexArray();
    const buffer = (kind, d) => { const b = gl.createBuffer(); gl.bindBuffer(kind, b); gl.bufferData(kind, d, gl.STATIC_DRAW); return b; };
    const layout = stride => {
      const a = (i, n, t, norm, o) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, t, norm, stride, o); };
      a(0, 3, gl.FLOAT, false, 0); a(1, 4, gl.BYTE, true, 12); a(2, 4, gl.UNSIGNED_BYTE, true, 16); a(3, 4, gl.UNSIGNED_BYTE, true, 20);
    };
    const skin = gl.createVertexArray(); gl.bindVertexArray(skin);
    buffer(gl.ARRAY_BUFFER, data.skin); buffer(gl.ELEMENT_ARRAY_BUFFER, data.index); layout(28);
    buffer(gl.ARRAY_BUFFER, data.fur);
    const layoutFur = offset => { const v = gl.createVertexArray(); gl.bindVertexArray(v);
      const a = (i, n, t, norm, o) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, t, norm, 36, offset+o); gl.vertexAttribDivisor(i, 1); };
      a(0, 3, gl.FLOAT, false, 0); a(1, 4, gl.BYTE, true, 12); a(2, 4, gl.UNSIGNED_BYTE, true, 16); a(3, 4, gl.UNSIGNED_BYTE, true, 20); a(4, 4, gl.BYTE, true, 24); a(5, 4, gl.BYTE, true, 28); a(6, 3, gl.BYTE, true, 32);
      return v; };
    const furs = data.groups.map(([from]) => layoutFur(from*36)), PARTS_OF = [[0, 3, 4], [1], [2]];
    gl.bindVertexArray(null);
    const flat = k => EYES.flatMap(e => e[k]);

    // s: 姿势；view: {ux, uy, base} 每单位占裁剪空间多少
    // edge：任务栏上沿（从画布底往上数的像素）。身子只画在上沿以上，像站在栏后面；
    // s.front 里为真的前脚画在栏前面，搭在沿上。
    function draw(s, view, density, edge = 0) {
      const at = PARTS.map((p, i) => {
        if (i === 0) return [s.x, s.y, 0];
        const f = s.feet[i-1], k = 1-s.tuck; // 起跳时脚收进肚子里
        return [(p.at[0]+f[0])*k, (p.at[1]+f[1])*k+.45*s.tuck, p.at[2]*k];
      }).flat();
      const squash = [s.squash, ...s.feet.map(f => f[2])].flatMap(q => [1/Math.sqrt(q), q, 1/Math.sqrt(q)]).map((v, i) => i > 2 ? v*(1-.999*s.tuck) : v);
      gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
      for (const P of s.tongue ? [skinP, furP, tongueP] : [skinP, furP]) {
        gl.useProgram(P.p);
        gl.uniform1f(P.u("eyeBig"), s.big); gl.uniform3f(P.u("mouth"), MOUTH[1], s.mouth[0], s.mouth[1]); gl.uniform3f(P.u("lump"), s.lump[0], s.lump[1], s.puff);
        gl.uniform1f(P.u("glow"), s.glow); gl.uniform4fv(P.u("lamp"), s.lamp); gl.uniform4f(P.u("tint"), .96, 1.10, .80, s.tint);
        gl.uniform3fv(P.u("ptAt"), at); gl.uniform3fv(P.u("ptSquash"), squash); gl.uniform1f(P.u("tilt"), s.tilt);
        gl.uniform4f(P.u("pose"), s.yaw, s.roll, s.pitch, s.breath);
        gl.uniform3f(P.u("view"), view.ux, view.uy, view.base);
        gl.uniform4f(P.u("gaze"), s.look[0], s.look[1], s.open[0], s.open[1]);
        gl.uniform3fv(P.u("eyeP"), flat("p")); gl.uniform3fv(P.u("eyeN"), flat("n"));
        gl.uniform3fv(P.u("eyeU"), flat("up")); gl.uniform3fv(P.u("eyeR"), flat("right"));
        gl.uniform3f(P.u("fx"), s.footShade, s.under, s.bright);
        if (P === tongueP) {
          gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE); gl.bindVertexArray(empty);
          gl.uniform3fv(P.u("tip"), s.tongue.tip); gl.uniform3fv(P.u("bow"), s.tongue.bow); gl.uniform3f(P.u("from"), MOUTH[0], MOUTH[1]-.015, MOUTH[2]-.05);
          gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 82, 14);
          continue;
        }
        if (P === furP) {
          gl.uniform3f(P.u("sway"), s.sway[0], s.sway[1], 0);
          gl.uniform3f(P.u("strand"), LEN, WIDE, 1/Math.sqrt(density));
        }
        if (P === furP) gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE); else gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
        for (const g of [0, 1, 2]) {
          const behind = edge > 0 && !(g && s.front[g-1]);
          if (behind) { gl.enable(gl.SCISSOR_TEST); gl.scissor(0, edge, gl.canvas.width, gl.canvas.height); }
          if (P === skinP) {
            gl.bindVertexArray(skin);
            for (const k of PARTS_OF[g]) gl.drawElements(gl.TRIANGLES, data.faces[k][1], gl.UNSIGNED_INT, data.faces[k][0]*4);
          } else {
            gl.bindVertexArray(furs[g]);
            gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 5, Math.floor(data.groups[g][1]*density));
          }
          gl.disable(gl.SCISSOR_TEST);
        }
      }
      gl.bindVertexArray(null); gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    }
    return { draw };
  }
  const still = () => ({ x: 0, y: 0, squash: 1, yaw: REST.yaw, roll: REST.roll, pitch: REST.pitch, breath: 0,
    feet: [[0, 0, 1], [0, 0, 1], [0, 0, 1], [0, 0, 1]], look: [0, 0], open: [1, 1], sway: [0, 0], front: [true, true], tilt: 0, footShade: 1, under: 0, bright: 1,
    big: 1, mouth: [.1, 0], lump: [0, 0], puff: 0, glow: 0, lamp: [0, 0, 0, 0], tint: 0, tuck: 0, tongue: null });
  // 身上的一个点，摆好姿势以后在哪（跟着色器里的 bodyPose 一样算）
  function onBody(s, p) {
    const q = 1/Math.sqrt(s.squash), r = (a, b, w) => { const c = Math.cos(w), n = Math.sin(w); return [a*c-b*n, a*n+b*c]; };
    let x = p[0]*q, y = p[1]*s.squash, z = p[2]*q*(1+s.breath*.02);
    [x, y] = r(x, y-.3, s.roll); y += .3; x += s.x; y += s.y;
    [x, z] = r(x, z, -s.yaw); [y, z] = r(y, z, s.pitch);
    return [x, y, z];
  }
  // 前脚中心在画面里的横向位置（单位），画影子用
  const footX = (s, i) => {
    const x = PARTS[i+1].at[0]+s.feet[i][0], z = PARTS[i+1].at[2], c = Math.cos(s.yaw), n = Math.sin(s.yaw);
    return (x*c+z*n)/(1-(z*c-x*n)*.075);
  };
  return { build, create, still, footX, onBody, REST, MOUTH };
})();
