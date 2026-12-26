/* Minimal QR Code generator (byte mode, versions 1-10, ECC L/M/Q/H).
   Self-contained, no dependencies. Exposes window.OgbeQR.encode(text, ecl) -> { size, modules } */
(function (root) {
  "use strict";

  // [eccPerBlock, g1Blocks, g1Data, g2Blocks, g2Data] indexed by [ecl][version]
  var ECC_TABLE = {
    L: [null, [7,1,19,0,0],[10,1,34,0,0],[15,1,55,0,0],[20,1,80,0,0],[26,1,108,0,0],[18,2,68,0,0],[20,2,78,0,0],[24,2,97,0,0],[30,2,116,0,0],[18,2,68,2,69]],
    M: [null, [10,1,16,0,0],[16,1,28,0,0],[26,1,44,0,0],[18,2,32,0,0],[24,2,43,0,0],[16,4,27,0,0],[18,4,31,0,0],[22,2,38,2,39],[22,3,36,2,37],[26,4,43,1,44]],
    Q: [null, [13,1,13,0,0],[22,1,22,0,0],[18,2,17,0,0],[26,2,24,0,0],[18,2,15,2,16],[24,4,19,0,0],[18,2,14,4,15],[22,4,18,2,19],[20,4,16,4,17],[24,6,19,2,20]],
    H: [null, [17,1,9,0,0],[28,1,16,0,0],[22,2,13,0,0],[16,4,9,0,0],[22,2,11,2,12],[28,4,15,0,0],[26,4,13,1,14],[26,4,14,2,15],[24,4,12,4,13],[28,6,15,2,16]]
  };
  var ECL_BITS = { L: 1, M: 0, Q: 3, H: 2 };

  function gfMul(x, y) {
    var z = 0;
    for (var i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11d);
      z ^= ((y >>> i) & 1) * x;
    }
    return z & 0xff;
  }
  function rsDivisor(degree) {
    var result = new Array(degree).fill(0);
    result[degree - 1] = 1;
    var root = 1;
    for (var i = 0; i < degree; i++) {
      for (var j = 0; j < degree; j++) {
        result[j] = gfMul(result[j], root);
        if (j + 1 < degree) result[j] ^= result[j + 1];
      }
      root = gfMul(root, 0x02);
    }
    return result;
  }
  function rsRemainder(data, divisor) {
    var result = new Array(divisor.length).fill(0);
    for (var k = 0; k < data.length; k++) {
      var factor = data[k] ^ result.shift();
      result.push(0);
      for (var i = 0; i < divisor.length; i++) result[i] ^= gfMul(divisor[i], factor);
    }
    return result;
  }

  function rawDataModules(ver) {
    var result = (16 * ver + 128) * ver + 64;
    if (ver >= 2) {
      var numAlign = Math.floor(ver / 7) + 2;
      result -= (25 * numAlign - 10) * numAlign - 55;
      if (ver >= 7) result -= 36;
    }
    return result;
  }
  function alignPositions(ver) {
    if (ver === 1) return [];
    var size = ver * 4 + 17;
    var numAlign = Math.floor(ver / 7) + 2;
    var step = ver === 32 ? 26 : Math.ceil((ver * 4 + 4) / (numAlign * 2 - 2)) * 2;
    var result = [6];
    for (var pos = size - 7; result.length < numAlign; pos -= step) result.splice(1, 0, pos);
    return result;
  }

  function encode(text, ecl) {
    ecl = ecl || "M";
    var bytes = Array.from(new TextEncoder().encode(String(text)));
    var ver = 1;
    for (; ver <= 10; ver++) {
      var t = ECC_TABLE[ecl][ver];
      var dataCw = t[1] * t[2] + t[3] * t[4];
      var need = 4 + (ver < 10 ? 8 : 16) + bytes.length * 8;
      if (need <= dataCw * 8) break;
    }
    if (ver > 10) throw new Error("Text too long for QR encoder");
    var tab = ECC_TABLE[ecl][ver];
    var dataCodewords = tab[1] * tab[2] + tab[3] * tab[4];

    var bits = [];
    function append(val, len) { for (var i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); }
    append(4, 4);
    append(bytes.length, ver < 10 ? 8 : 16);
    bytes.forEach(function (b) { append(b, 8); });
    append(0, Math.min(4, dataCodewords * 8 - bits.length));
    append(0, (8 - (bits.length % 8)) % 8);
    for (var pad = 0xec; bits.length < dataCodewords * 8; pad ^= 0xec ^ 0x11) append(pad, 8);
    var data = [];
    for (var i = 0; i < bits.length; i += 8) {
      var v = 0;
      for (var j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
      data.push(v);
    }

    // Split into blocks, compute ECC, interleave
    var divisor = rsDivisor(tab[0]);
    var blocks = [], eccs = [];
    var idx = 0;
    for (var b = 0; b < tab[1] + tab[3]; b++) {
      var len = tab[2] + (b < tab[1] ? 0 : 1);
      var blk = data.slice(idx, idx + len);
      idx += len;
      blocks.push(blk);
      eccs.push(rsRemainder(blk, divisor));
    }
    var all = [];
    var maxLen = Math.max.apply(null, blocks.map(function (x) { return x.length; }));
    for (i = 0; i < maxLen; i++) blocks.forEach(function (blk) { if (i < blk.length) all.push(blk[i]); });
    for (i = 0; i < tab[0]; i++) eccs.forEach(function (e) { all.push(e[i]); });

    // Build matrix
    var size = ver * 4 + 17;
    var mods = [], func = [];
    for (i = 0; i < size; i++) { mods.push(new Array(size).fill(false)); func.push(new Array(size).fill(false)); }
    function setF(x, y, dark) { if (x < 0 || y < 0 || x >= size || y >= size) return; mods[y][x] = dark; func[y][x] = true; }
    for (i = 0; i < size; i++) { setF(6, i, i % 2 === 0); setF(i, 6, i % 2 === 0); }
    function finder(cx, cy) {
      for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++) {
        var dist = Math.max(Math.abs(dx), Math.abs(dy));
        setF(cx + dx, cy + dy, dist !== 2 && dist !== 4);
      }
    }
    finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
    var ap = alignPositions(ver);
    for (i = 0; i < ap.length; i++) for (j = 0; j < ap.length; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === ap.length - 1) || (i === ap.length - 1 && j === 0)) continue;
      for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++) setF(ap[i] + dx, ap[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
    function drawFormat(mask) {
      var d = (ECL_BITS[ecl] << 3) | mask;
      var rem = d;
      for (i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
      var fbits = ((d << 10) | rem) ^ 0x5412;
      function bit(k) { return ((fbits >>> k) & 1) === 1; }
      for (i = 0; i <= 5; i++) setF(8, i, bit(i));
      setF(8, 7, bit(6)); setF(8, 8, bit(7)); setF(7, 8, bit(8));
      for (i = 9; i < 15; i++) setF(14 - i, 8, bit(i));
      for (i = 0; i < 8; i++) setF(size - 1 - i, 8, bit(i));
      for (i = 8; i < 15; i++) setF(8, size - 15 + i, bit(i));
      setF(8, size - 8, true);
    }
    drawFormat(0);
    if (ver >= 7) {
      var rem = ver;
      for (i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
      var vbits = (ver << 12) | rem;
      for (i = 0; i < 18; i++) {
        var vb = ((vbits >>> i) & 1) === 1;
        var aa = size - 11 + (i % 3), bb = Math.floor(i / 3);
        setF(aa, bb, vb); setF(bb, aa, vb);
      }
    }
    // Place data
    var bi = 0;
    var totalBits = all.length * 8;
    for (var right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (var vert = 0; vert < size; vert++) {
        for (j = 0; j < 2; j++) {
          var x = right - j;
          var upward = ((right + 1) & 2) === 0;
          var y = upward ? size - 1 - vert : vert;
          if (!func[y][x] && bi < totalBits) {
            mods[y][x] = ((all[bi >>> 3] >>> (7 - (bi & 7))) & 1) === 1;
            bi++;
          }
        }
      }
    }
    function maskBit(m, x, y) {
      switch (m) {
        case 0: return (x + y) % 2 === 0;
        case 1: return y % 2 === 0;
        case 2: return x % 3 === 0;
        case 3: return (x + y) % 3 === 0;
        case 4: return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
        case 5: return ((x * y) % 2) + ((x * y) % 3) === 0;
        case 6: return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
        default: return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
      }
    }
    function applyMask(m) {
      for (var y = 0; y < size; y++) for (var x = 0; x < size; x++) if (!func[y][x] && maskBit(m, x, y)) mods[y][x] = !mods[y][x];
    }
    function penalty() {
      var p = 0, x, y, run, color, k;
      // rows & columns runs
      for (y = 0; y < size; y++) {
        run = 1;
        for (x = 1; x < size; x++) {
          if (mods[y][x] === mods[y][x - 1]) { run++; if (run === 5) p += 3; else if (run > 5) p++; }
          else run = 1;
        }
      }
      for (x = 0; x < size; x++) {
        run = 1;
        for (y = 1; y < size; y++) {
          if (mods[y][x] === mods[y - 1][x]) { run++; if (run === 5) p += 3; else if (run > 5) p++; }
          else run = 1;
        }
      }
      for (y = 0; y < size - 1; y++) for (x = 0; x < size - 1; x++) {
        color = mods[y][x];
        if (color === mods[y][x + 1] && color === mods[y + 1][x] && color === mods[y + 1][x + 1]) p += 3;
      }
      var pat1 = [true, false, true, true, true, false, true, false, false, false, false];
      var pat2 = [false, false, false, false, true, false, true, true, true, false, true];
      function match(get, start) {
        var ok1 = true, ok2 = true;
        for (k = 0; k < 11; k++) { var c = get(start + k); if (c !== pat1[k]) ok1 = false; if (c !== pat2[k]) ok2 = false; }
        return (ok1 ? 1 : 0) + (ok2 ? 1 : 0);
      }
      for (y = 0; y < size; y++) for (x = 0; x <= size - 11; x++) p += 40 * match(function (q) { return mods[y][q]; }, x);
      for (x = 0; x < size; x++) for (y = 0; y <= size - 11; y++) p += 40 * match(function (q) { return mods[q][x]; }, y);
      var dark = 0;
      for (y = 0; y < size; y++) for (x = 0; x < size; x++) if (mods[y][x]) dark++;
      var total = size * size;
      var kk = Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1;
      p += kk * 10;
      return p;
    }
    var best = 0, bestP = Infinity;
    for (var m = 0; m < 8; m++) {
      applyMask(m); drawFormat(m);
      var pen = penalty();
      if (pen < bestP) { bestP = pen; best = m; }
      applyMask(m);
    }
    applyMask(best); drawFormat(best);
    return { size: size, modules: mods, version: ver };
  }

  function draw(canvas, text, opts) {
    opts = opts || {};
    var qr = encode(text, opts.ecl || "M");
    var border = opts.border == null ? 4 : opts.border;
    var scale = opts.scale || 6;
    var n = qr.size + border * 2;
    canvas.width = n * scale;
    canvas.height = n * scale;
    var ctx = canvas.getContext("2d");
    ctx.fillStyle = opts.light || "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = opts.dark || "#000000";
    for (var y = 0; y < qr.size; y++) for (var x = 0; x < qr.size; x++) {
      if (qr.modules[y][x]) ctx.fillRect((x + border) * scale, (y + border) * scale, scale, scale);
    }
    return qr;
  }

  root.OgbeQR = { encode: encode, draw: draw };
})(typeof window !== "undefined" ? window : globalThis);
