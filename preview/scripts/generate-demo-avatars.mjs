import assert from "node:assert/strict"
import { readFileSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { deflateSync } from "node:zlib"

// Original geometric fixtures for this repository. No image or font is read.
// Scoped MIT notice: preview/AVATAR_LICENSE.md.
const output = new URL("../public/avatars/", import.meta.url)
const letters = {
  F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
}

function blend(start, end, amount) {
  return start.map((value, index) => Math.round(value + (end[index] - value) * amount))
}

function roundedRectangle(x, y, left, top, right, bottom, radius) {
  const nearX = Math.max(left + radius, Math.min(x, right - radius))
  const nearY = Math.max(top + radius, Math.min(y, bottom - radius))
  return (x - nearX) ** 2 + (y - nearY) ** 2 <= radius ** 2
}

function monogram(x, y, left, top, scale) {
  const row = Math.floor((y - top) / scale)
  if (row < 0 || row >= 7) return false
  for (const [letter, offset] of [["F", 0], ["D", 6]]) {
    const column = Math.floor((x - left) / scale) - offset
    if (column >= 0 && column < 5 && letters[letter][row][column] === "1") return true
  }
  return false
}

function landscapePixel(x, y) {
  const base = blend([19, 54, 75], [33, 113, 117], (x / 319 + y / 199) / 2)
  if (x + y * 0.7 < 100) return [47, 140, 142]
  if (x - y * 0.55 > 240) return [219, 131, 101]
  if (roundedRectangle(x, y, 76, 43, 244, 157, 20)) {
    return monogram(x, y, 105, 64, 10) ? [27, 64, 75] : [236, 242, 227]
  }
  return base
}

function portraitPixel(x, y) {
  const base = blend([76, 54, 91], [165, 97, 105], (x / 199 + y / 319) / 2)
  if (x + y * 0.42 < 75) return [82, 122, 134]
  if (x - y * 0.32 > 105) return [219, 152, 112]
  if (roundedRectangle(x, y, 28, 94, 172, 226, 18)) {
    return monogram(x, y, 56, 132, 8) ? [84, 62, 93] : [249, 236, 214]
  }
  return base
}

const crcTable = Array.from({ length: 256 }, (_, index) => {
  let value = index
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
  return value >>> 0
})

function chunk(type, data) {
  const name = Buffer.from(type, "ascii")
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  let crc = 0xffffffff
  for (const byte of Buffer.concat([name, data])) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8)
  const checksum = Buffer.alloc(4)
  checksum.writeUInt32BE((crc ^ 0xffffffff) >>> 0)
  return Buffer.concat([length, name, data, checksum])
}

function png(width, height, pixel) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // 8-bit channels
  ihdr[9] = 2 // RGB
  const stride = width * 3 + 1
  const rows = Buffer.alloc(stride * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const rgb = pixel(x, y)
      for (let channel = 0; channel < 3; channel++) rows[y * stride + 1 + x * 3 + channel] = rgb[channel]
    }
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(rows, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ])
}

for (const [name, width, height, pixel] of [
  ["landscape.png", 320, 200, landscapePixel],
  ["portrait.png", 200, 320, portraitPixel],
]) {
  const bytes = png(width, height, pixel)
  const path = fileURLToPath(new URL(name, output))
  if (process.argv.includes("--check")) assert(readFileSync(path).equals(bytes), `${name} differs from the generated fixture`)
  else writeFileSync(path, bytes)
  console.log(`${name}: ${width}x${height}, ${bytes.length} bytes${process.argv.includes("--check") ? " (verified)" : ""}`)
}
