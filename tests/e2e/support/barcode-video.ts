/** A still video of an EAN-13 barcode, for Chromium's fake camera. */

const LEFT = [
  "0001101",
  "0011001",
  "0010011",
  "0111101",
  "0100011",
  "0110001",
  "0101111",
  "0111011",
  "0110111",
  "0001011",
];
const PARITY = [
  "LLLLLL",
  "LLGLGG",
  "LLGGLG",
  "LLGGGL",
  "LGLLGG",
  "LGGLLG",
  "LGGGLL",
  "LGLGLG",
  "LGLGGL",
  "LGGLGL",
];

const right = (digit: number) => LEFT[digit].replace(/./g, (bit) => (bit === "0" ? "1" : "0"));
const mirrored = (digit: number) => [...right(digit)].reverse().join("");

/** Twelve digits plus their check digit. */
export function ean13(twelve: string): string {
  const sum = [...twelve].reduce((total, d, i) => total + Number(d) * (i % 2 ? 3 : 1), 0);
  return `${twelve}${(10 - (sum % 10)) % 10}`;
}

/** `1` is a black bar. */
function modules(code: string): string {
  const [first, ...rest] = [...code].map(Number);
  const left = rest
    .slice(0, 6)
    .map((digit, i) => (PARITY[first][i] === "L" ? LEFT[digit] : mirrored(digit)));
  return `101${left.join("")}01010${rest.slice(6).map(right).join("")}101`;
}

const WIDTH = 640;
const HEIGHT = 480;
const MODULE = 4;
const FRAMES = 10;

export function ean13Video(code: string): Buffer {
  const bars = modules(code);
  const start = (WIDTH - bars.length * MODULE) / 2;
  const luma = Buffer.alloc(WIDTH * HEIGHT, 235);
  for (let y = 130; y < 350; y++) {
    for (let at = 0; at < bars.length * MODULE; at++) {
      if (bars[Math.floor(at / MODULE)] === "1") luma[y * WIDTH + start + at] = 16;
    }
  }
  // No colour: both chroma planes are neutral.
  const chroma = Buffer.alloc((WIDTH * HEIGHT) / 2, 128);
  const frame = Buffer.concat([Buffer.from("FRAME\n"), luma, chroma]);
  return Buffer.concat([
    Buffer.from(`YUV4MPEG2 W${WIDTH} H${HEIGHT} F10:1 Ip A1:1 C420jpeg\n`),
    ...Array<Buffer>(FRAMES).fill(frame),
  ]);
}
