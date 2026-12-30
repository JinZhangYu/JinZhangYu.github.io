/* Section-2 viewer data decoder (format 1). Classic script, no dependencies; defines window.ViewerDecoder.
   Optional: load fflate.min.js before it, as the inflate fallback for browsers without
   DecompressionStream. See FORMAT.txt for the layout and an example.

   const mesh = await ViewerDecoder.loadMesh("viewer", "ex01");
     -> { vertices, faces, index: Uint32Array(3 * faces), rest: Float32Array(3 * vertices) }
   const track = await ViewerDecoder.loadTrack("viewer", "ex01", mesh);
     -> { frames, fps, vertices, positions(frame, out) }   // out: Float32Array(3 * vertices)

   Sources: from file:// the <name>.js scripts (a <script> tag each, base64 payload); from a web server
   <name>.bin by fetch (no base64). ViewerDecoder.source = "script" | "fetch" overrides the default. */
(function () {
  "use strict";

  const B64 = new Uint8Array(128);
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/".split("").forEach((c, i) => { B64[c.charCodeAt(0)] = i; });

  function base64Bytes(text) {
    if (Uint8Array.fromBase64) return Uint8Array.fromBase64(text);
    const pad = text.endsWith("==") ? 2 : text.endsWith("=") ? 1 : 0, out = new Uint8Array((text.length / 4) * 3 - pad);
    for (let i = 0, o = 0; i < text.length; i += 4) {
      const n = (B64[text.charCodeAt(i)] << 18) | (B64[text.charCodeAt(i + 1)] << 12) | (B64[text.charCodeAt(i + 2)] << 6) | B64[text.charCodeAt(i + 3)];
      out[o++] = n >> 16;
      if (o < out.length) out[o++] = (n >> 8) & 255;
      if (o < out.length) out[o++] = n & 255;
    }
    return out;
  }

  async function inflate(bytes) {
    if (typeof DecompressionStream === "undefined") return window.fflate.unzlibSync(bytes);
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const tag = document.createElement("script");
      tag.src = src;
      tag.onload = () => { tag.remove(); resolve(); };
      tag.onerror = () => { tag.remove(); reject(new Error("cannot load " + src)); };
      document.head.appendChild(tag);
    });
  }

  /* <dir>/<name> -> {header, stream (zlib bytes)}. */
  async function record(dir, name) {
    if (window.ViewerDecoder.source === "fetch") {
      const response = await fetch(dir + "/" + name + ".bin");
      if (!response.ok) throw new Error("cannot load " + dir + "/" + name + ".bin (" + response.status + ")");
      const bytes = new Uint8Array(await response.arrayBuffer());
      const length = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true);
      return { header: JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + length))), stream: bytes.subarray(4 + length) };
    }
    await loadScript(dir + "/" + name + ".js");
    const value = window.VIEWER_DATA[name];
    delete window.VIEWER_DATA[name];
    if (!value) throw new Error(dir + "/" + name + ".js did not register " + name);
    return { header: value.header, stream: base64Bytes(value.data) };
  }

  /* -> {header, sections: name -> typed array view of the inflated payload}. */
  async function unpack({ header, stream }) {
    const blob = await inflate(stream), typed = { u1: Uint8Array, u4: Uint32Array, f4: Float32Array }, sections = {};
    for (const [name, [offset, count, dtype]] of Object.entries(header.sections)) {
      sections[name] = new typed[dtype](blob.buffer, blob.byteOffset + offset, count);
    }
    return { header, sections };
  }

  /* Faces: four byte planes of zigzag u32; first corners as differences to the previous face's,
     the other two corners as offsets to the first. */
  function decodeFaces(planes) {
    const n = planes.length >> 2, faces = n / 3, index = new Uint32Array(n);
    const value = (i) => {
      const z = (planes[i] | (planes[n + i] << 8) | (planes[2 * n + i] << 16) | (planes[3 * n + i] << 24)) >>> 0;
      return (z >>> 1) ^ -(z & 1);
    };
    for (let f = 0, first = 0; f < faces; f++) {
      first += value(f);
      index[3 * f] = first;
      index[3 * f + 1] = first + value(faces + f);
      index[3 * f + 2] = first + value(2 * faces + f);
    }
    return index;
  }

  /* Each vertex's mesh neighbours with a smaller index, CSR {starts, neighbours}. */
  function earlierNeighbours(index, vertices) {
    const keys = new Float64Array(index.length);
    let n = 0;
    const pair = (x, y) => { if (x !== y) keys[n++] = x > y ? x * vertices + y : y * vertices + x; };
    for (let t = 0; t < index.length; t += 3) { pair(index[t], index[t + 1]); pair(index[t + 1], index[t + 2]); pair(index[t + 2], index[t]); }
    const sorted = keys.subarray(0, n).sort(), starts = new Uint32Array(vertices + 1), neighbours = new Uint32Array(n);
    let m = 0;
    for (let i = 0; i < n; i++) {
      if (i > 0 && sorted[i] === sorted[i - 1]) continue;
      const high = Math.floor(sorted[i] / vertices);
      neighbours[m++] = sorted[i] - high * vertices;
      starts[high + 1]++;
    }
    for (let v = 0; v < vertices; v++) starts[v + 1] += starts[v];
    return { starts, neighbours: neighbours.subarray(0, m) };
  }

  /* Byte planes -> quantized keyframes Uint16Array [keys * vertices * 3]: un-zigzag, undo the
     rounded-mean neighbour prediction vertex by vertex (header.spatial), then `order` running sums
     along the keys, all modulo 2^16 (Int16Array / Uint16Array stores wrap). */
  function keyframes(header, planes, adjacency) {
    const n = planes.length >> 1, stride = header.vertices * 3, q = new Uint16Array(n), d = new Int16Array(q.buffer);
    for (let i = 0; i < n; i++) {
      const z = planes[i] | (planes[n + i] << 8);
      d[i] = (z >>> 1) ^ -(z & 1);
    }
    if (header.spatial) {
      const { starts, neighbours } = adjacency;
      for (let base = 0; base < n; base += stride) {
        for (let v = 0; v < header.vertices; v++) {
          const first = starts[v], count = starts[v + 1] - first;
          if (count === 0) continue;
          let x = 0, y = 0, z = 0;
          for (let k = first; k < first + count; k++) {
            const u = base + neighbours[k] * 3;
            x += d[u]; y += d[u + 1]; z += d[u + 2];
          }
          const o = base + v * 3;
          d[o] += Math.floor(x / count + 0.5);
          d[o + 1] += Math.floor(y / count + 0.5);
          d[o + 2] += Math.floor(z / count + 0.5);
        }
      }
    }
    for (let pass = 0; pass < header.order; pass++) {
      for (let i = stride; i < n; i++) q[i] += q[i - stride];
    }
    return q;
  }

  /* positions(frame, out): x = origin + step * q, linear between the two keyframes around frame. */
  function positionsOf(header, q) {
    const keys = header.keys, stride = header.vertices * 3, s = header.step, [ox, oy, oz] = header.origin;
    return (frame, out) => {
      let upper = 1;
      while (upper < keys.length - 1 && keys[upper] < frame) upper++;
      const lower = keys.length > 1 ? upper - 1 : 0;
      upper = Math.min(upper, keys.length - 1);
      const span = keys[upper] - keys[lower], alpha = span > 0 ? Math.min(Math.max((frame - keys[lower]) / span, 0), 1) : 0;
      for (let v = 0, a = lower * stride, b = upper * stride; v < stride; v += 3) {
        out[v] = ox + s * (q[a + v] + (q[b + v] - q[a + v]) * alpha);
        out[v + 1] = oy + s * (q[a + v + 1] + (q[b + v + 1] - q[a + v + 1]) * alpha);
        out[v + 2] = oz + s * (q[a + v + 2] + (q[b + v + 2] - q[a + v + 2]) * alpha);
      }
      return out;
    };
  }

  async function loadMesh(dir, example) {
    const { header, sections } = await unpack(await record(dir, example + "_mesh"));
    const index = decodeFaces(sections.index), vertices = header.render_vertices;
    const adjacency = earlierNeighbours(index, vertices);
    const rest = positionsOf(header.rest, keyframes(header.rest, sections.rest, adjacency))(0, new Float32Array(vertices * 3));
    return { vertices, faces: header.faces, index, rest, adjacency };
  }

  async function loadTrack(dir, example, mesh) {
    const { header, sections } = await unpack(await record(dir, example + "_ours"));
    return { frames: header.frames, fps: header.fps, vertices: header.vertices, positions: positionsOf(header, keyframes(header, sections.track, mesh.adjacency)) };
  }

  window.VIEWER_DATA = window.VIEWER_DATA || {};
  window.ViewerDecoder = {
    source: typeof location === "undefined" || location.protocol === "file:" ? "script" : "fetch",
    loadMesh, loadTrack, unpack, decodeFaces, earlierNeighbours, keyframes, positionsOf,
  };
})();
