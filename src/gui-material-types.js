const imageTypes = new Map([
  [".png", "image/png"], [".jpg", "image/jpeg"], [".jpeg", "image/jpeg"], [".webp", "image/webp"],
]);
const markdownTypes = [".md", ".markdown"];
const textTypes = [
  ".txt", ".json", ".csv", ".tsv", ".xml", ".yaml", ".yml", ".toml", ".ini", ".log",
  ".js", ".mjs", ".cjs", ".ts", ".jsx", ".tsx", ".css", ".html", ".htm", ".svg",
  ".py", ".sh", ".rs", ".go", ".c", ".cc", ".cpp", ".h", ".hpp", ".java", ".rb",
  ".sql", ".tex", ".diff", ".patch",
];
const extension = path => {
  const name = path.split(/[\\/]/).at(-1);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot).toLowerCase() : "";
};

export const materialExtensions = [...imageTypes.keys(), ...markdownTypes, ...textTypes];

export function materialType(path, browserType) {
  const ext = extension(path);
  if (imageTypes.has(ext)) return imageTypes.get(ext);
  if (markdownTypes.includes(ext)) return "text/markdown";
  if (textTypes.includes(ext) || browserType?.startsWith("text/")) return "text/plain";
  if (browserType === undefined) return ext ? null : "text/plain";
  return browserType;
}

const pngMagic = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const jpegSof = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

export function parseImageDimensions(bytes, mediaType, { maxImagePixels, onFormat, onTooLarge }) {
  const checkPixels = (width, height) => {
    if (!width || !height) throw onFormat();
    if (width * height > maxImagePixels) throw onTooLarge();
    return [width, height];
  };
  if (mediaType === "image/png") {
    if (bytes.length < 33 || !bytes.subarray(0, 8).equals(pngMagic) ||
        bytes.readUInt32BE(8) !== 13 || bytes.toString("ascii", 12, 16) !== "IHDR") throw onFormat();
    return checkPixels(bytes.readUInt32BE(16), bytes.readUInt32BE(20));
  }
  if (mediaType === "image/jpeg") {
    if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) throw onFormat();
    let offset = 2;
    while (offset + 3 < bytes.length && bytes[offset++] === 0xff) {
      while (bytes[offset] === 0xff) offset++;
      const marker = bytes[offset++];
      if (marker === 0xda || marker === 0xd9 || offset + 2 > bytes.length) break;
      const size = bytes.readUInt16BE(offset);
      if (size < 2 || offset + size > bytes.length) break;
      if (jpegSof.has(marker) && size >= 8)
        return checkPixels(bytes.readUInt16BE(offset + 5), bytes.readUInt16BE(offset + 3));
      offset += size;
    }
    throw onFormat();
  }
  if (mediaType === "image/webp") {
    if (bytes.length < 20 || bytes.toString("ascii", 0, 4) !== "RIFF" ||
        bytes.toString("ascii", 8, 12) !== "WEBP" || bytes.readUInt32LE(4) !== bytes.length - 8) throw onFormat();
    let canvas, frame;
    for (let offset = 12; offset < bytes.length;) {
      if (offset + 8 > bytes.length) throw onFormat();
      const type = bytes.toString("ascii", offset, offset + 4);
      const size = bytes.readUInt32LE(offset + 4);
      const start = offset + 8;
      const next = start + size + (size % 2);
      if (next > bytes.length) throw onFormat();
      if (type === "VP8X") {
        if (size !== 10 || offset !== 12 || (bytes[start] & 2)) throw onFormat();
        canvas = checkPixels(1 + bytes.readUIntLE(start + 4, 3), 1 + bytes.readUIntLE(start + 7, 3));
      } else if (type === "VP8L") {
        if (frame || size < 5 || bytes[start] !== 0x2f) throw onFormat();
        const bits = bytes.readUInt32LE(start + 1);
        frame = checkPixels(1 + (bits & 0x3fff), 1 + ((bits >>> 14) & 0x3fff));
      } else if (type === "VP8 ") {
        if (frame || size < 10 || (bytes[start] & 1) || !bytes.subarray(start + 3, start + 6).equals(Buffer.from([0x9d, 1, 0x2a]))) throw onFormat();
        frame = checkPixels(bytes.readUInt16LE(start + 6) & 0x3fff, bytes.readUInt16LE(start + 8) & 0x3fff);
      } else if (type === "ANIM" || type === "ANMF") throw onFormat();
      offset = next;
    }
    if (!frame || (canvas && (canvas[0] !== frame[0] || canvas[1] !== frame[1]))) throw onFormat();
    return frame;
  }
  throw onFormat();
}
