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

function presentFrame() {
  const frame = frameContext.getImageData(0, 0, framebuffer.width, framebuffer.height);
  const pixels = frame.data;
  for (let i = 0; i < pixels.length; i += 4) {
    // Composite onto white before thresholding antialiased edges and masks.
    const luminance = (77 * pixels[i] + 150 * pixels[i + 1] + 29 * pixels[i + 2]) / 256;
    const ink = (255 - luminance) * pixels[i + 3] > 127.5 * 255 ? 0 : 255;
    pixels[i] = pixels[i + 1] = pixels[i + 2] = ink;
    pixels[i + 3] = 255;
  }
  displayContext.putImageData(frame, 0, 0);
}
const images = new Map(), fonts = new Map(), patterns = new Map();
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
  const c = state.target.getContext("2d");
  c.save();
  try {
    c.imageSmoothingEnabled = false;
    if (state.clip) {
      c.beginPath();
      c.rect(...state.clip);
      c.clip();
    }
    c.translate(state.x, state.y);
    c.fillStyle = c.strokeStyle = state.ink;
    c.lineWidth = state.width;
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
    if (mode === "stroke" && state.width % 2 === 1) c.translate(.5, .5);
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
    if (type === "circle") c.arc(a[0], a[1], Math.max(0, a[2]), 0, Math.PI * 2);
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
function textLine(name, text, x, y, draw) {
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
    advance += g.width + f.tracking;
    previous = ch;
  }
  return advance;
}
const colors = ["black", "white", "transparent"];
const graphics = {
  shape,
  pattern,
  inkColor: () => colors.indexOf(state.ink),
  spriteViewport: (x, y, w, h, ignoresOffset) => {
    state.x = Math.floor(x + (ignoresOffset ? 0 : state.x));
    state.y = Math.floor(y + (ignoresOffset ? 0 : state.y));
    const [cx, cy, cw, ch] = state.clip ?? [0, 0, state.target.width, state.target.height];
    const left = Math.max(0, cx, state.x), top = Math.max(0, cy, state.y);
    const right = Math.min(state.target.width, cx + cw, state.x + w);
    const bottom = Math.min(state.target.height, cy + ch, state.y + h);
    state.clip = [left, top, right - left, bottom - top];
    return right > left && bottom > top;
  },
  hasFont: (n) => fonts.has(n),
  fontHeight: (n) => fonts.get(n)?.h || 16,
  text: (f, t, x, y, draw) =>
    Math.max(
      0,
      ...String(t).split("\n").map((line, i) =>
        textLine(f, line, x, y + i * (fonts.get(f)?.h || 16), draw)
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
    state.white = m === 1;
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
    c.clearRect(0, 0, c.canvas.width, c.canvas.height);
    c.fillStyle = colors[color];
    c.fillRect(0, 0, c.canvas.width, c.canvas.height);
  },
  push: (id) => {
    stack.push(state);
    state = { ...state };
    if (id != null) {
      state.target = images.get(id);
      state.x = state.y = 0;
      state.clip = null;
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
  free: (id) => images.delete(id),
  hasImage: (id) => images.has(id),
  width: (id) => images.get(id).width,
  height: (id) => images.get(id).height,
  drawImage: (id, x, y, flip) => paint((c) => {
    const image = images.get(id);
    const flipX = flip & 1, flipY = flip & 2;
    c.translate(Math.floor(x) + (flipX ? image.width : 0), Math.floor(y) + (flipY ? image.height : 0));
    if (flip) c.scale(flipX ? -1 : 1, flipY ? -1 : 1);
    c.drawImage(image, 0, 0);
  }),
  sample: (id, x, y) => {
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
