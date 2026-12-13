const screen = document.querySelector("canvas");
function surface(w, h) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, w);
  c.height = Math.max(1, h);
  return c;
}
const framebuffer = surface(screen.width, screen.height);
const frameContext = framebuffer.getContext("2d", { willReadFrequently: true });
const displayContext = screen.getContext("2d", { alpha: false });
displayContext.fillStyle = "white";
displayContext.fillRect(0, 0, screen.width, screen.height);

let frameDamage = [0, 0, screen.width, screen.height];
let externalDrawing = true;
function damageFrame() {
  if (state.target !== framebuffer) return;
  const region = state.spriteClip;
  if (!region) externalDrawing = true;
  const [left,top,w,h] = region ?? [0,0,screen.width,screen.height];
  const x = Math.floor(left), y = Math.floor(top);
  const right = Math.ceil(left+w), bottom = Math.ceil(top+h);
  if (!frameDamage) frameDamage = [x,y,right,bottom];
  else {
    frameDamage[0] = Math.min(frameDamage[0],x);
    frameDamage[1] = Math.min(frameDamage[1],y);
    frameDamage[2] = Math.max(frameDamage[2],right);
    frameDamage[3] = Math.max(frameDamage[3],bottom);
  }
}
let displayScale = 1, inverted = false;
const scaledFrame = surface(screen.width, screen.height);
function presentFrame() {
  if (!frameDamage) return;
  const [x,y,right,bottom] = frameDamage;
  frameDamage = null;
  const frame = frameContext.getImageData(x, y, right-x, bottom-y);
  const pixels = frame.data;
  for (let i = 0; i < pixels.length; i += 4) {
    // Composite onto white before thresholding antialiased edges and masks.
    const luminance = (77 * pixels[i] + 150 * pixels[i + 1] + 29 * pixels[i + 2]) / 256;
    const black = (255 - luminance) * pixels[i + 3] > 127.5 * 255;
    const ink = black !== inverted ? 0 : 255;
    pixels[i] = pixels[i + 1] = pixels[i + 2] = ink;
    pixels[i + 3] = 255;
  }
  if (displayScale === 1) displayContext.putImageData(frame, x, y);
  else {
    scaledFrame.getContext("2d").putImageData(frame, x, y);
    displayContext.imageSmoothingEnabled = false;
    displayContext.drawImage(scaledFrame, 0, 0, screen.width * displayScale, screen.height * displayScale);
  }
}
const images = new Map(), fonts = new Map(), patterns = new Map();
const sheetColumns = new Map();
let nextImage = 0;
async function loadGraphics() {
  await Promise.all(
    Object.entries(game.images).map(async ([name, data]) => {
      const img = new Image();
      img.src = "data:image/png;base64," + data;
      await img.decode();
      images.set(name, img);
    }),
  );
  for (const [name, image] of [...images]) {
    const sheet = /^(.*)-table-(\d+)-(\d+)$/.exec(name);
    if (!sheet || game.fonts[sheet[1]]) continue;
    const w = Number(sheet[2]), h = Number(sheet[3]);
    if (!w || !h) continue;
    sheetColumns.set(sheet[1], Math.floor(image.width/w));
    let index = 0;
    for (let y=0; y+h<=image.height; y+=h) {
      for (let x=0; x+w<=image.width; x+=w) {
        const tile = surface(w,h);
        tile.getContext("2d").drawImage(image,x,y,w,h,0,0,w,h);
        images.set(sheet[1]+"-table-"+(++index),tile);
      }
    }
  }
  for (const [name, data] of Object.entries(game.fonts)) {
    const atlas = [...images.keys()].find((k) =>
      k.startsWith(name + "-table-") && /-\d+-\d+$/.test(k)
    );
    if (!atlas) continue;
    const [w, h] = atlas.split("-").slice(-2).map(Number);
    const glyphs = new Map(), kern = new Map();
    let tracking = 0;
    for (const line of data.split(/\r?\n/)) {
      if (line.startsWith("tracking=")) tracking = Number(line.slice(9));
      const match = /^(.*?)\t+(-?\d+)\s*$/.exec(line);
      if (!match) continue;
      const ch = match[1] === "space" ? " " : match[1];
      if ([...ch].length === 1) {
        glyphs.set(ch, { index: glyphs.size, width: +match[2] });
      } else kern.set(ch, +match[2]);
    }
    const black = images.get(atlas), white = surface(black.width, black.height);
    const c = white.getContext("2d");
    c.drawImage(black, 0, 0);
    c.globalCompositeOperation = "source-in";
    c.fillStyle = "white";
    c.fillRect(0, 0, white.width, white.height);
    fonts.set(name, { black, white, w, h, tracking, glyphs, kern });
  }
}
let state = {
  target: framebuffer,
  ink: "black",
  font: "system",
  white: false,
  width: 1,
  cap: "butt",
  x: 0,
  y: 0,
  clip: null,
};
const stack = [];
function paint(fn) {
  damageFrame();
  const c = state.target.getContext("2d");
  c.save();
  try {
    c.imageSmoothingEnabled = false;
    if (state.spriteClip) {
      c.beginPath();
      c.rect(...state.spriteClip);
      c.clip();
    }
    if (state.clip) {
      c.beginPath();
      c.rect(...state.clip);
      c.clip();
    }
    if (state.stencil) c.clip(state.stencil);
    c.translate(state.x, state.y);
    c.fillStyle = c.strokeStyle = state.ink;
    c.lineWidth = state.width || 1;
    c.lineCap = state.cap;
    fn(c);
  } finally {
    c.restore();
  }
}
function shape(mode, type, ...a) {
  paint((c) => {
    // Playdate clear ink erases the shape from the bitmap's alpha mask.
    if (state.ink === "transparent") {
      c.globalCompositeOperation = "destination-out";
      c.fillStyle = c.strokeStyle = "black";
    }
    c.beginPath();
    if (type === "line" && a.length === 5) c.lineWidth = a.pop() || 1;
    if (mode === "stroke" && c.lineWidth % 2 === 1) c.translate(.5, .5);
    const shift = mode === "stroke" ? (state.stroke || 0)*c.lineWidth/2 : 0;
    if (shift && ["rect","round","ellipse"].includes(type)) {
      a[0]-=shift; a[1]-=shift;
      a[2]=Math.max(0,a[2]+2*shift); a[3]=Math.max(0,a[3]+2*shift);
    }
    if (type === "rect") c.rect(...a);
    if (type === "round") c.roundRect(...a.slice(0, 4), Math.max(0, a[4] || 0));
    if (type === "ellipse") {
      c.ellipse(
        a[0] + a[2] / 2,
        a[1] + a[3] / 2,
        Math.max(0, a[2] / 2),
        Math.max(0, a[3] / 2),
        0,
        0,
        Math.PI * 2,
      );
    }
    if (type === "arc") {
      const radius = Math.max(0, a[2] + shift);
      c.arc(a[0], a[1], radius, (a[3]-90)*Math.PI/180, (a[4]-90)*Math.PI/180, a[5] === false);
    }
    if (type === "circle") c.arc(a[0], a[1], Math.max(0, a[2]+shift), 0, Math.PI * 2);
    if (type === "line" || type === "polygon") {
      c.moveTo(a[0], a[1]);
      for (let i = 2; i < a.length; i += 2) c.lineTo(a[i], a[i + 1]);
      if (type === "polygon") c.closePath();
    }
    c[mode]();
  });
}
function pattern(rows, x = 0, y = 0) {
  const key = [...rows, x % 8, y % 8].join(",");
  if (!patterns.has(key)) {
    const c = surface(8, 8).getContext("2d");
    for (let i = 0; i < 8; i++) {
      for (let j = 0; j < 8; j++) {
        const mask = 128 >> i;
        if (rows.length >= 16 && !(rows[8 + j] & mask)) continue;
        c.fillStyle = rows[j] & mask ? "white" : "black";
        c.fillRect((i + x + 8) % 8, (j + y + 8) % 8, 1, 1);
      }
    }
    patterns.set(key, c.createPattern(c.canvas, "repeat"));
  }
  state.ink = patterns.get(key);
}
function textLine(name, text, x, y, draw, tracking) {
  const f = fonts.get(name), c = state.target.getContext("2d");
  if (!f) {
    const css =
      (name === "bold" ? "bold " : name === "italic" ? "italic " : "") +
      "14px sans-serif";
    c.save();
    c.font = css;
    const width = Math.ceil(c.measureText(text).width);
    c.restore();
    if (draw) {
      paint((ctx) => {
        ctx.font = css;
        ctx.textBaseline = "top";
        ctx.fillStyle = state.white ? "white" : "black";
        ctx.fillText(text, x, y);
      });
    }
    return width;
  }
  let advance = 0, previous = "";
  const atlas = state.white ? f.white : f.black,
    cols = Math.floor(atlas.width / f.w);
  for (const ch of text) {
    const g = f.glyphs.get(ch) ?? f.glyphs.get("\uFFFD");
    if (!g) continue;
    advance += f.kern.get(previous + ch) || 0;
    if (draw) {
      paint((ctx) =>
        ctx.drawImage(
          atlas,
          (g.index % cols) * f.w,
          Math.floor(g.index / cols) * f.h,
          f.w,
          f.h,
          Math.floor(x + advance),
          Math.floor(y),
          f.w,
          f.h,
        )
      );
    }
    advance += g.width + (tracking ?? f.tracking);
    previous = ch;
  }
  return advance;
}
const colors = ["black", "white", "transparent"];
// Interpolate the gradients at the eight corners of a lattice cell.
function noise(x, y, z, period) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  x -= ix; y -= iy; z -= iz;
  const wrap = n => period > 0 ? ((n % period) + period) % period : n;
  function corner(i,j,k) {
    let h = Math.imul(wrap(ix+i),73856093) ^ Math.imul(wrap(iy+j),19349663) ^ Math.imul(wrap(iz+k),83492791);
    h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
    h = (h ^ (h >>> 16)) & 15;
    const a = h < 8 ? x-i : y-j;
    const b = h < 4 ? y-j : h === 12 || h === 14 ? x-i : z-k;
    return (h & 1 ? -a : a) + (h & 2 ? -b : b);
  }
  const fade = t => t*t*t*(t*(t*6-15)+10);
  const mix = (a,b,t) => a+(b-a)*t;
  const u = fade(x), v = fade(y);
  const slice = k => mix(mix(corner(0,0,k),corner(1,0,k),u),mix(corner(0,1,k),corner(1,1,k),u),v);
  return mix(slice(0),slice(1),fade(z));
}
function perlin(x, y=0, z=0, period=0, octaves=1, persistence=.5) {
  let total=0, weight=0, amplitude=1;
  for (let i=0; i<Math.max(1,octaves); i++) {
    total += noise(x,y,z,period)*amplitude;
    weight += amplitude;
    amplitude *= persistence;
    x *= 2; y *= 2; z *= 2;
  }
  return Math.max(0,Math.min(1,.5 + total/(2*weight)));
}
function bitmap(img) {
  if (img.getContext) return img;
  const copy = surface(img.width,img.height);
  copy.getContext("2d").drawImage(img,0,0);
  return copy;
}
function pixelsOf(img) {
  return bitmap(img).getContext("2d").getImageData(0,0,img.width,img.height);
}
const masks = new Map();
function sourceImage(id) {
  const img = images.get(id), mask = images.get(masks.get(id));
  if (!mask && !state.mode) return img;
  const frame = pixelsOf(img), pixels = frame.data;
  const alpha = mask && pixelsOf(mask).data;
  for (let i=0; i<pixels.length; i+=4) {
    if (alpha && (alpha[i]<128 || alpha[i+3]<128)) pixels[i+3] = 0;
    const white = pixels[i] >= 128;
    if ((state.mode === 3 && white) || (state.mode === 4 && !white)) pixels[i+3] = 0;
    if (state.mode === 1 || state.mode === 2 || state.mode === 5 || state.mode === 7) {
      pixels[i] = pixels[i+1] = pixels[i+2] =
        state.mode === 1 ? 255 : state.mode === 2 ? 0 : 255-pixels[i];
    }
  }
  const result = surface(img.width,img.height);
  result.getContext("2d").putImageData(frame,0,0);
  return result;
}
function paintImage(fn) {
  paint(c => {
    if (state.mode === 6 || state.mode === 7) c.globalCompositeOperation = "difference";
    fn(c);
  });
}

// Inverse-project each scanline onto the tilted texture plane.
const textures = new WeakMap();
function drawSampled(id,x,y,w,h,cx,cy,xx,yx,xy,yy,dx,dy,z,tilt,tile) {
  const image = images.get(id);
  const iw = image.width, ih = image.height;
  let src = textures.get(image);
  if (!src) {
    src = new Uint32Array(pixelsOf(image).data.buffer);
    if (!image.getContext) textures.set(image,src);
  }
  const target = surface(w,h), ctx = target.getContext("2d");
  const frame = ctx.createImageData(target.width,target.height);
  const dst = new Uint32Array(frame.data.buffer);
  const angle = tilt*Math.PI/180;
  for (let row=0; row<target.height; row++) {
    const v = row-h*cy;
    const depth = z*Math.cos(angle)+v*Math.sin(angle);
    if (depth <= 0) continue;
    const scale = z/depth;
    for (let col=0; col<target.width; col++) {
      const u = (col-w*cx)*Math.cos(angle);
      let a = Math.floor((xx*u+yx*v)*scale+dx*iw);
      let b = Math.floor((xy*u+yy*v)*scale+dy*ih);
      if (tile) {
        a = ((a%iw)+iw)%iw;
        b = ((b%ih)+ih)%ih;
      }
      if (a>=0 && a<iw && b>=0 && b<ih) dst[row*target.width+col] = src[b*iw+a];
    }
  }
  ctx.putImageData(frame,0,0);
  paint(c => c.drawImage(target,x,y));
}
// Separable running sums keep each blur pass linear in the pixel count.
function blurAxis(src,dst,rows,length,stride,rowStep,radius) {
  for (let row=0; row<rows; row++) {
    const base=row*rowStep;
    let sum=0;
    for (let i=0; i<Math.min(radius,length); i++) sum+=src[base+i*stride];
    for (let i=0; i<length; i++) {
      if (i+radius<length) sum+=src[base+(i+radius)*stride];
      if (i>radius) sum-=src[base+(i-radius-1)*stride];
      const count=Math.min(length,i+radius+1)-Math.max(0,i-radius);
      dst[base+i*stride]=sum/count;
    }
  }
}
function bayer(x,y,bits=3) {
  let threshold=0;
  for (let bit=0; bit<bits; bit++) {
    threshold = threshold*4 + (((x^y)>>bit)&1)*2 + ((y>>bit)&1);
  }
  return (threshold+.5)/(4**bits);
}
function blur(id,out,radius,passes,dither,pad,px,py) {
  const img=images.get(out), w=img.width, h=img.height;
  const ctx=img.getContext("2d");
  ctx.drawImage(images.get(id),pad,pad);
  const frame=pixelsOf(img), pixels=frame.data;
  const ink=new Float32Array(w*h), tmp=new Float32Array(w*h);
  for (let i=0; i<ink.length; i++) ink[i]=(255-pixels[4*i])*pixels[4*i+3]/65025;
  for (let pass=0; pass<passes; pass++) {
    blurAxis(ink,tmp,h,w,1,w,radius);
    blurAxis(tmp,ink,w,h,w,1,radius);
  }
  for (let i=0; i<ink.length; i++) {
    const x=i%w+px, y=Math.floor(i/w)+py;
    let threshold=.5;
    if (dither === 1) threshold=(((x+y)&7)+.5)/8;
    else if (dither === 2) threshold=((x&7)+.5)/8;
    else if (dither === 3) threshold=((y&7)+.5)/8;
    else if (dither) threshold=bayer(x,y,dither===5?1:dither===6?2:3);
    pixels[4*i]=pixels[4*i+1]=pixels[4*i+2]=ink[i]>=threshold?0:255;
    pixels[4*i+3]=255;
  }
  ctx.putImageData(frame,0,0);
}
const graphics = {
  blur,
  duplicate: id => {
    const src=images.get(id), dest=surface(src.width,src.height);
    dest.getContext("2d").drawImage(src,0,0);
    images.set(++nextImage,dest);
    return nextImage;
  },
  drawSampled,
  clipRect: () => state.clip ?? (state.target === framebuffer
    ? [0,0,screen.width/displayScale,screen.height/displayScale]
    : [0,0,state.target.width,state.target.height]),
  mask: (id,mask) => { if (mask == null) masks.delete(id); else masks.set(id,mask); },
  stencil: id => {
    if (id == null) { state.stencil = null; return; }
    const {width,height,data} = pixelsOf(images.get(id));
    const path = new Path2D();
    for (let y=0; y<height; y++) {
      let start = -1;
      for (let x=0; x<=width; x++) {
        const i = (y*width+x)*4;
        if (x<width && data[i]>=128 && data[i+3]>=128) {
          if (start<0) start=x;
        } else if (start>=0) {
          path.rect(start,y,x-start,1);
          start=-1;
        }
      }
    }
    state.stencil = path;
  },
  fade: (id,alpha) => {
    const frame = pixelsOf(images.get(id));
    // Generate the ordered 8x8 Bayer threshold from interleaved coordinate bits.
    for (let y=0; y<frame.height; y++) for (let x=0; x<frame.width; x++) {
      if (bayer(x,y) > alpha) frame.data[(y*frame.width+x)*4+3]=0;
    }
    images.get(id).getContext("2d").putImageData(frame,0,0);
  },
  perlin,
  perlinArray: (count,x,dx,y=0,dy=0,z=0,dz=0,...options) =>
    Array.from({length:count}, (_,i) => perlin(x+i*dx,y+i*dy,z+i*dz,...options)),
  shape,
  pattern,
  flush: presentFrame,
  setInverted: flag => {
    inverted = Boolean(flag);
    frameDamage = [0,0,screen.width,screen.height];
  },
  getInverted: () => inverted,
  snapshot: id => images.get(id).getContext("2d").drawImage(framebuffer,0,0),
  scale: n => {
    displayScale = n;
    frameDamage = [0,0,screen.width,screen.height];
    externalDrawing = true;
  },
  setStrokeLocation: n => state.stroke = n,
  getStrokeLocation: () => state.stroke || 0,
  getLineWidth: () => state.width,
  getImageDrawMode: () => state.mode || 0,
  getColor: () => colors.indexOf(state.ink),
  offsetX: () => state.x,
  offsetY: () => state.y,
  clipLeft: () => state.clip[0]-state.x,
  clipTop: () => state.clip[1]-state.y,
  clipWidth: () => state.clip[2],
  clipHeight: () => state.clip[3],
  takeExternalDrawing: () => {
    const dirty = externalDrawing;
    externalDrawing = false;
    return dirty;
  },
  sceneClip: () => state.clip?.join(",") ?? "",
  onScreen: () => state.target === framebuffer,
  spriteDamage: (x,y,w,h) => {
    const [cx,cy,cw,ch] = state.clip ?? [x,y,w,h];
    const left = Math.max(x,cx), top = Math.max(y,cy);
    state.spriteClip = [left,top,Math.min(x+w,cx+cw)-left,Math.min(y+h,cy+ch)-top];
    state.clip = state.spriteClip;
    return state.clip[2] > 0 && state.clip[3] > 0;
  },
  inkColor: () => colors.indexOf(state.ink),
  spriteViewport: (x, y, w, h, ignoresOffset) => {
    state.x = Math.floor(x + (ignoresOffset ? 0 : state.x));
    state.y = Math.floor(y + (ignoresOffset ? 0 : state.y));
    const [cx, cy, cw, ch] = state.clip ?? [0, 0, state.target.width, state.target.height];
    const left = Math.max(0, cx, state.x), top = Math.max(0, cy, state.y);
    const right = Math.min(state.target.width, cx + cw, state.x + w);
    const bottom = Math.min(state.target.height, cy + ch, state.y + h);
    state.clip = [left, top, right - left, bottom - top];
    if (state.spriteClip) state.spriteClip = state.clip;
    return right > left && bottom > top;
  },
  hasFont: (n) => fonts.has(n),
  fontHeight: (n) => fonts.get(n)?.h || 16,
  fontTracking: n => fonts.get(n)?.tracking ?? 0,
  text: (f, t, x, y, draw, tracking) =>
    Math.max(
      0,
      ...String(t).split("\n").map((line, i) =>
        textLine(f, line, x, y + i * (fonts.get(f)?.h || 16), draw, tracking)
      ),
    ),
  setColor: (n) => {
    state.ink = colors[n] || "black";
  },
  setLineWidth: (w) => {
    state.width = w;
  },
  setLineCapStyle: (cap) => {
    state.cap = cap;
  },
  setImageDrawMode: (m) => {
    if (typeof m === "string") m = ["copy","fillWhite","fillBlack","whiteTransparent","blackTransparent","inverted","XOR","NXOR"].indexOf(m);
    state.mode = m;
    state.white = m === 1 || m === 5;
  },
  setDrawOffset: (x, y) => {
    state.x = x;
    state.y = y;
  },
  setClipRect: (...a) => {
    state.clip = a;
  },
  clearClipRect: () => {
    state.clip = null;
  },
  clear: (color = 1) => {
    const c = state.target.getContext("2d");
    damageFrame();
    const bounds = state.spriteClip ?? [0,0,c.canvas.width,c.canvas.height];
    c.clearRect(...bounds);
    c.fillStyle = colors[color];
    c.fillRect(...bounds);
  },
  push: (id) => {
    stack.push(state);
    state = { ...state };
    if (id != null) {
      state.target = bitmap(images.get(id));
      images.set(id,state.target);
      state.stencil = null;
      state.x = state.y = 0;
      state.clip = null;
      state.spriteClip = null;
    }
  },
  pop: () => {
    if (stack.length) state = stack.pop();
  },
  make: (w, h, color = 2) => {
    const img = surface(w, h);
    const c = img.getContext("2d");
    c.fillStyle = colors[color];
    c.fillRect(0, 0, w, h);
    images.set(++nextImage, img);
    return nextImage;
  },
  free: (id) => { masks.delete(id); images.delete(id); },
  hasImage: (id) => images.has(id),
  sheetColumns: (path) => sheetColumns.get(path),
  width: (id) => images.get(id).width,
  height: (id) => images.get(id).height,
  drawSpriteImage: (id,w,h,angle,sx,sy,flip) => paintImage(c => {
    const image = sourceImage(id);
    c.translate(w/2,h/2);
    c.rotate(angle*Math.PI/180);
    c.scale(sx*(flip & 1 ? -1 : 1),sy*(flip & 2 ? -1 : 1));
    c.drawImage(image,-image.width/2,-image.height/2);
  }),
  drawRotated: (id,x,y,angle,sx,sy) => paintImage(c => {
    const img = sourceImage(id);
    c.translate(x,y);
    c.rotate(angle*Math.PI/180);
    c.scale(sx,sy);
    c.drawImage(img,-img.width/2,-img.height/2);
  }),
  drawTiled: (id,x,y,w,h,flip) => paintImage(c => {
    const img = sourceImage(id);
    c.translate(x,y);
    c.fillStyle = c.createPattern(img,"repeat");
    if (flip) c.scale(flip & 1 ? -1 : 1, flip & 2 ? -1 : 1);
    c.fillRect(0,0,flip & 1 ? -w : w,flip & 2 ? -h : h);
  }),
  drawImage: (id, x, y, flip, sx, sy, w, h) => paintImage((c) => {
    const image = sourceImage(id);
    const flipX = flip & 1, flipY = flip & 2;
    c.translate(Math.floor(x) + (flipX ? w ?? image.width : 0), Math.floor(y) + (flipY ? h ?? image.height : 0));
    if (flip) c.scale(flipX ? -1 : 1, flipY ? -1 : 1);
    if (w != null) c.drawImage(image,sx,sy,w,h,0,0,w,h);
    else c.drawImage(image, 0, 0);
  }),
  sample: (id, x, y) => {
    const mask = images.get(masks.get(id));
    if (mask && mask.getContext("2d").getImageData(x,y,1,1).data[0] < 128) return 2;
    let img = images.get(id);
    if (!img.getContext) {
      const c = surface(img.width, img.height).getContext("2d", {
        willReadFrequently: true,
      });
      c.drawImage(img, 0, 0);
      images.set(id, img = c.canvas);
    }
    const p = img.getContext("2d").getImageData(x, y, 1, 1).data;
    return p[3] < 128 ? 2 : Number(p[0] > 127);
  },
};
