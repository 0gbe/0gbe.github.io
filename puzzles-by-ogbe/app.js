/* Puzzles by Ogbe — Created by Ogbe
   Static jigsaw puzzle studio: upload art, cut real interlocking pieces, play, and export print-ready files. */
(function () {
  "use strict";

  var WALLET = "0x1cFf3DE104404e8533BaAdE4dCE6Fd7b87110B61";
  var PRICE_USD = 5;
  var TOLERANCE = 0.05; // allow 5% price movement
  var RPCS = ["https://ethereum-rpc.publicnode.com", "https://eth.llamarpc.com", "https://1rpc.io/eth"];
  var MAX_PIECES = 1000;
  var MIN_DIM = 200, MAX_DIM = 10000;
  var MAX_EXPORT_PIXELS = 64e6;

  var $ = function (id) { return document.getElementById(id); };
  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };

  /* ---------------- storage helpers (safe in private mode) ---------------- */
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  };

  /* ---------------- toast ---------------- */
  var toastTimer = null;
  function toast(msg) {
    var t = $("toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 2200);
  }

  /* ---------------- seeded RNG ---------------- */
  function hashString(str) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* =====================================================================
     AUDIO — subtle synthesized tactile sounds
     ===================================================================== */
  var Sound = {
    ctx: null,
    muted: store.get("pbo_muted") === "1",
    unlock: function () {
      if (!this.ctx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        try { this.ctx = new AC(); } catch (e) { return; }
      }
      if (this.ctx.state === "suspended") this.ctx.resume().catch(function () {});
    },
    tone: function (freq, t0, dur, type, gain) {
      var ctx = this.ctx;
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type || "sine";
      o.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(gain || 0.15, t0 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g).connect(ctx.destination);
      o.start(t0); o.stop(t0 + dur + 0.05);
    },
    snap: function () {
      if (this.muted || !this.ctx) return;
      var t = this.ctx.currentTime;
      this.tone(880, t, 0.07, "triangle", 0.12);
      this.tone(1320, t + 0.025, 0.09, "sine", 0.08);
    },
    pick: function () {
      if (this.muted || !this.ctx) return;
      this.tone(420, this.ctx.currentTime, 0.04, "sine", 0.05);
    },
    complete: function () {
      if (this.muted || !this.ctx) return;
      var t = this.ctx.currentTime, self = this;
      [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) { self.tone(f, t + i * 0.13, 0.9, "sine", 0.12); });
      [261.63, 329.63].forEach(function (f) { self.tone(f, t + 0.5, 1.4, "triangle", 0.06); });
    }
  };

  /* =====================================================================
     SAMPLE ARTWORKS — procedural gallery pieces
     ===================================================================== */
  function drawEegunMask(ctx, S, rng) {
    // Obsidian ground with woven cloth
    var g = ctx.createRadialGradient(S * 0.5, S * 0.42, S * 0.05, S * 0.5, S * 0.5, S * 0.75);
    g.addColorStop(0, "#2a1a12"); g.addColorStop(0.55, "#140d0a"); g.addColorStop(1, "#070505");
    ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
    ctx.save();
    ctx.globalAlpha = 0.16;
    for (var i = -S; i < S * 2; i += S * 0.035) {
      ctx.strokeStyle = i % 3 === 0 ? "#d4af37" : "#a3162b";
      ctx.lineWidth = S * 0.006;
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + S, S); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(i, S); ctx.lineTo(i + S, 0); ctx.stroke();
    }
    ctx.restore();
    // Sacred geometry rings
    ctx.save();
    ctx.translate(S / 2, S / 2);
    ctx.strokeStyle = "rgba(212,175,55,0.35)";
    for (var r = 0.3; r <= 0.48; r += 0.045) {
      ctx.lineWidth = S * 0.003;
      ctx.beginPath(); ctx.arc(0, 0, S * r, 0, Math.PI * 2); ctx.stroke();
    }
    for (var k = 0; k < 24; k++) {
      ctx.save(); ctx.rotate((k / 24) * Math.PI * 2);
      ctx.strokeStyle = k % 2 ? "rgba(224,138,44,0.45)" : "rgba(163,22,43,0.55)";
      ctx.lineWidth = S * 0.004;
      ctx.beginPath(); ctx.moveTo(0, -S * 0.31); ctx.lineTo(S * 0.025, -S * 0.36); ctx.lineTo(0, -S * 0.41); ctx.lineTo(-S * 0.025, -S * 0.36); ctx.closePath(); ctx.stroke();
      ctx.restore();
    }
    ctx.restore();

    // Raffia fringe / cloth strips at the bottom
    for (var f = 0; f < 40; f++) {
      var x = (f + 0.5) * S / 40;
      ctx.strokeStyle = f % 3 === 0 ? "#d4af37" : f % 3 === 1 ? "#8e1424" : "#c9742a";
      ctx.lineWidth = S * 0.014;
      ctx.beginPath(); ctx.moveTo(x, S * 0.8);
      ctx.quadraticCurveTo(x + Math.sin(f) * S * 0.02, S * 0.9, x + Math.cos(f * 1.7) * S * 0.015, S);
      ctx.stroke();
    }

    // Headdress crown
    ctx.fillStyle = "#d4af37";
    for (var c = 0; c < 9; c++) {
      var cx = S * (0.26 + c * 0.06);
      var h = S * (0.1 + (c % 2) * 0.05 + (c === 4 ? 0.06 : 0));
      ctx.beginPath();
      ctx.moveTo(cx - S * 0.022, S * 0.25);
      ctx.lineTo(cx, S * 0.25 - h);
      ctx.lineTo(cx + S * 0.022, S * 0.25);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = c % 2 ? "#a3162b" : "#d4af37";
    }
    ctx.fillStyle = "#b8892a";
    ctx.fillRect(S * 0.24, S * 0.24, S * 0.52, S * 0.035);

    // Mask face
    var face = ctx.createLinearGradient(S * 0.3, S * 0.25, S * 0.7, S * 0.82);
    face.addColorStop(0, "#f1d27a"); face.addColorStop(0.45, "#c89a34"); face.addColorStop(1, "#7a5514");
    ctx.beginPath();
    ctx.moveTo(S * 0.27, S * 0.28);
    ctx.bezierCurveTo(S * 0.27, S * 0.62, S * 0.34, S * 0.84, S * 0.5, S * 0.86);
    ctx.bezierCurveTo(S * 0.66, S * 0.84, S * 0.73, S * 0.62, S * 0.73, S * 0.28);
    ctx.closePath();
    ctx.fillStyle = face; ctx.fill();
    ctx.lineWidth = S * 0.008; ctx.strokeStyle = "#3a2608"; ctx.stroke();

    // Cheek scarification lines
    ctx.strokeStyle = "rgba(90,20,20,0.75)"; ctx.lineWidth = S * 0.006;
    for (var s = 0; s < 4; s++) {
      var yy = S * (0.52 + s * 0.045);
      ctx.beginPath(); ctx.moveTo(S * 0.31, yy); ctx.lineTo(S * 0.39, yy + S * 0.012); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(S * 0.69, yy); ctx.lineTo(S * 0.61, yy + S * 0.012); ctx.stroke();
    }
    // Forehead marks
    ctx.fillStyle = "#a3162b";
    for (var m = -2; m <= 2; m++) {
      ctx.beginPath(); ctx.arc(S * 0.5 + m * S * 0.045, S * 0.35 + Math.abs(m) * S * 0.008, S * 0.011, 0, Math.PI * 2); ctx.fill();
    }
    // Eyes — almond slits
    [[0.4, 1], [0.6, -1]].forEach(function (e) {
      ctx.save();
      ctx.translate(S * e[0], S * 0.46);
      ctx.beginPath();
      ctx.moveTo(-S * 0.065, 0);
      ctx.quadraticCurveTo(0, -S * 0.045, S * 0.065, 0);
      ctx.quadraticCurveTo(0, S * 0.035, -S * 0.065, 0);
      ctx.fillStyle = "#0c0806"; ctx.fill();
      ctx.strokeStyle = "#f6e3a1"; ctx.lineWidth = S * 0.005; ctx.stroke();
      ctx.beginPath(); ctx.arc(0, -S * 0.002, S * 0.014, 0, Math.PI * 2); ctx.fillStyle = "#e08a2c"; ctx.fill();
      ctx.restore();
    });
    // Nose
    ctx.beginPath();
    ctx.moveTo(S * 0.5, S * 0.47);
    ctx.lineTo(S * 0.465, S * 0.62);
    ctx.quadraticCurveTo(S * 0.5, S * 0.65, S * 0.535, S * 0.62);
    ctx.closePath();
    ctx.fillStyle = "rgba(90,55,10,0.55)"; ctx.fill();
    // Mouth with gold tooth grin
    ctx.beginPath();
    ctx.moveTo(S * 0.39, S * 0.71);
    ctx.quadraticCurveTo(S * 0.5, S * 0.79, S * 0.61, S * 0.71);
    ctx.quadraticCurveTo(S * 0.5, S * 0.745, S * 0.39, S * 0.71);
    ctx.fillStyle = "#3b0a10"; ctx.fill();
    ctx.fillStyle = "#ffe9a3";
    for (var t = 0; t < 5; t++) ctx.fillRect(S * (0.425 + t * 0.032), S * 0.718, S * 0.02, S * 0.02);
    // Cowrie border around face edge
    ctx.fillStyle = "#f4ead2";
    for (var q = 0; q <= 14; q++) {
      var a = Math.PI * (0.08 + 0.84 * q / 14);
      var px = S * 0.5 + Math.cos(a) * S * 0.245;
      var py = S * 0.55 + Math.sin(a) * S * 0.33;
      if (py < S * 0.3) continue;
      ctx.save(); ctx.translate(px, py); ctx.rotate(a);
      ctx.beginPath(); ctx.ellipse(0, 0, S * 0.012, S * 0.02, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }

  function drawEmiSpirit(ctx, S, rng) {
    // Acid-lime field with black hand-drawn line — the Emi day ground
    ctx.fillStyle = "#ccff01"; ctx.fillRect(0, 0, S, S);
    // subtle aura rings in indigo/teal
    ctx.save();
    ctx.globalAlpha = 0.18;
    for (var r = 1; r <= 7; r++) {
      ctx.strokeStyle = r % 2 ? "#1b1464" : "#008c7a";
      ctx.lineWidth = S * 0.012;
      ctx.beginPath(); ctx.ellipse(S * 0.5, S * 0.5, S * (0.12 + r * 0.055), S * (0.16 + r * 0.055), 0.2, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
    // hand-drawn wobble helper
    function wob(v) { return v + (rng() - 0.5) * S * 0.006; }
    ctx.strokeStyle = "#070707"; ctx.fillStyle = "#070707";
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    // halo
    ctx.lineWidth = S * 0.012;
    ctx.beginPath();
    for (var a = 0; a <= 64; a++) {
      var th = (a / 64) * Math.PI * 2;
      var x = S * 0.5 + Math.cos(th) * S * 0.2, y = S * 0.2 + Math.sin(th) * S * 0.055;
      if (a === 0) ctx.moveTo(wob(x), wob(y)); else ctx.lineTo(wob(x), wob(y));
    }
    ctx.stroke();
    // skull-like head, surprised eyes
    ctx.lineWidth = S * 0.016;
    ctx.beginPath();
    ctx.moveTo(wob(S * 0.36), wob(S * 0.36));
    ctx.bezierCurveTo(S * 0.36, S * 0.24, S * 0.64, S * 0.24, wob(S * 0.64), wob(S * 0.36));
    ctx.bezierCurveTo(S * 0.66, S * 0.47, S * 0.58, S * 0.52, S * 0.56, S * 0.54);
    ctx.lineTo(S * 0.44, S * 0.54);
    ctx.bezierCurveTo(S * 0.42, S * 0.52, S * 0.34, S * 0.47, S * 0.36, S * 0.36);
    ctx.stroke();
    [[0.44], [0.56]].forEach(function (e) {
      ctx.beginPath(); ctx.arc(S * e[0], S * 0.38, S * 0.038, 0, Math.PI * 2); ctx.lineWidth = S * 0.012; ctx.stroke();
      ctx.beginPath(); ctx.arc(S * e[0] + S * 0.006, S * 0.385, S * 0.014, 0, Math.PI * 2); ctx.fill();
    });
    // nose triangle
    ctx.beginPath(); ctx.moveTo(S * 0.5, S * 0.43); ctx.lineTo(S * 0.485, S * 0.465); ctx.lineTo(S * 0.515, S * 0.465); ctx.closePath(); ctx.fill();
    // teeth grin
    ctx.lineWidth = S * 0.008;
    ctx.beginPath(); ctx.moveTo(S * 0.45, S * 0.5); ctx.lineTo(S * 0.55, S * 0.5); ctx.stroke();
    for (var t = 0; t < 5; t++) { ctx.beginPath(); ctx.moveTo(S * (0.46 + t * 0.02), S * 0.49); ctx.lineTo(S * (0.46 + t * 0.02), S * 0.515); ctx.stroke(); }
    // long white throat
    ctx.fillStyle = "#fbfbf2"; ctx.strokeStyle = "#070707"; ctx.lineWidth = S * 0.012;
    ctx.beginPath();
    ctx.moveTo(S * 0.455, S * 0.54);
    ctx.bezierCurveTo(S * 0.44, S * 0.64, S * 0.43, S * 0.7, S * 0.42, S * 0.76);
    ctx.lineTo(S * 0.58, S * 0.76);
    ctx.bezierCurveTo(S * 0.57, S * 0.7, S * 0.56, S * 0.64, S * 0.545, S * 0.54);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    // banner-like body wrapped in wind
    ctx.fillStyle = "#0a0a0a";
    ctx.beginPath();
    ctx.moveTo(S * 0.4, S * 0.76);
    ctx.bezierCurveTo(S * 0.2, S * 0.8, S * 0.3, S * 0.95, S * 0.18, S * 1.0);
    ctx.lineTo(S * 0.82, S * 1.0);
    ctx.bezierCurveTo(S * 0.7, S * 0.93, S * 0.8, S * 0.82, S * 0.6, S * 0.76);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = "#ccff01"; ctx.lineWidth = S * 0.008;
    for (var w = 0; w < 4; w++) {
      ctx.beginPath();
      ctx.moveTo(S * (0.3 + w * 0.02), S * (0.82 + w * 0.045));
      ctx.bezierCurveTo(S * 0.45, S * (0.8 + w * 0.045), S * 0.55, S * (0.86 + w * 0.045), S * (0.7 - w * 0.02), S * (0.82 + w * 0.045));
      ctx.stroke();
    }
    // lightning shard
    ctx.fillStyle = "#070707";
    ctx.beginPath();
    ctx.moveTo(S * 0.8, S * 0.08); ctx.lineTo(S * 0.7, S * 0.3); ctx.lineTo(S * 0.77, S * 0.29); ctx.lineTo(S * 0.68, S * 0.5);
    ctx.lineTo(S * 0.86, S * 0.25); ctx.lineTo(S * 0.79, S * 0.26); ctx.lineTo(S * 0.9, S * 0.08); ctx.closePath(); ctx.fill();
    // single staring circle
    ctx.lineWidth = S * 0.012; ctx.strokeStyle = "#070707";
    ctx.beginPath(); ctx.arc(S * 0.16, S * 0.2, S * 0.06, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(S * 0.16, S * 0.2, S * 0.022, 0, Math.PI * 2); ctx.fill();
  }

  function drawCosmicBreath(ctx, S, rng) {
    var g = ctx.createLinearGradient(0, 0, S, S);
    g.addColorStop(0, "#0a0626"); g.addColorStop(0.5, "#14104a"); g.addColorStop(1, "#031a22");
    ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
    // stars
    for (var i = 0; i < 260; i++) {
      var x = rng() * S, y = rng() * S, r = rng() * S * 0.0025 + S * 0.0006;
      ctx.fillStyle = rng() > 0.8 ? "rgba(204,255,1,0.9)" : "rgba(230,240,255," + (0.3 + rng() * 0.7) + ")";
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    // iridescent aura
    var a = ctx.createRadialGradient(S * 0.5, S * 0.52, S * 0.05, S * 0.5, S * 0.52, S * 0.45);
    a.addColorStop(0, "rgba(204,255,1,0.55)");
    a.addColorStop(0.35, "rgba(62,240,208,0.35)");
    a.addColorStop(0.7, "rgba(123,108,255,0.28)");
    a.addColorStop(1, "rgba(10,6,38,0)");
    ctx.fillStyle = a; ctx.fillRect(0, 0, S, S);
    // flowing breath ribbons
    for (var b = 0; b < 9; b++) {
      ctx.beginPath();
      var y0 = S * (0.15 + b * 0.085);
      ctx.moveTo(-S * 0.05, y0);
      for (var x2 = 0; x2 <= S * 1.05; x2 += S * 0.05) {
        ctx.lineTo(x2, y0 + Math.sin(x2 / S * Math.PI * 2 + b * 0.7) * S * 0.06);
      }
      var hue = b % 3;
      ctx.strokeStyle = hue === 0 ? "rgba(62,240,208,0.55)" : hue === 1 ? "rgba(180,160,255,0.5)" : "rgba(204,255,1,0.45)";
      ctx.lineWidth = S * (0.004 + (b % 3) * 0.003);
      ctx.stroke();
    }
    // spirit orb with crescent
    ctx.save();
    ctx.shadowColor = "#ccff01"; ctx.shadowBlur = S * 0.06;
    var orb = ctx.createRadialGradient(S * 0.45, S * 0.45, S * 0.02, S * 0.5, S * 0.5, S * 0.2);
    orb.addColorStop(0, "#f6ffd0"); orb.addColorStop(0.5, "#ccff01"); orb.addColorStop(1, "#2aa38f");
    ctx.fillStyle = orb;
    ctx.beginPath(); ctx.arc(S * 0.5, S * 0.5, S * 0.19, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.globalCompositeOperation = "destination-out";
    ctx.beginPath(); ctx.arc(S * 0.57, S * 0.45, S * 0.16, 0, Math.PI * 2); ctx.fill();
    ctx.globalCompositeOperation = "source-over";
    // eye in the crescent
    ctx.fillStyle = "#070914";
    ctx.beginPath(); ctx.ellipse(S * 0.43, S * 0.52, S * 0.035, S * 0.02, -0.3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#ccff01";
    ctx.beginPath(); ctx.arc(S * 0.43, S * 0.52, S * 0.009, 0, Math.PI * 2); ctx.fill();
    // orbit rings
    ctx.strokeStyle = "rgba(255,255,255,0.35)"; ctx.lineWidth = S * 0.003;
    [0.28, 0.34].forEach(function (rr, idx) {
      ctx.save(); ctx.translate(S * 0.5, S * 0.5); ctx.rotate(idx ? -0.5 : 0.4);
      ctx.beginPath(); ctx.ellipse(0, 0, S * rr * 1.3, S * rr * 0.45, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    });
  }

  var SAMPLES = [
    { id: "eegun", name: "Eegun Mask", draw: drawEegunMask },
    { id: "emi", name: "Emi Spirit", draw: drawEmiSpirit },
    { id: "breath", name: "Cosmic Breath", draw: drawCosmicBreath }
  ];

  function renderSample(sample, size) {
    var c = document.createElement("canvas");
    c.width = size; c.height = size;
    sample.draw(c.getContext("2d"), size, mulberry32(hashString(sample.id)));
    return c;
  }

  /* =====================================================================
     STATE
     ===================================================================== */
  var state = {
    theme: "eegun",
    source: null,        // canvas or image
    sourceName: "",
    sourceW: 0,
    sourceH: 0,
    sampleId: null,
    outW: 2000,
    outH: 2000,
    lockAspect: true,
    aspect: 1,
    fit: "cover",
    requestedPieces: 64,
    cols: 8,
    rows: 8,
    puzzle: null
  };

  /* =====================================================================
     GRID COMPUTATION
     ===================================================================== */
  function bestGrid(n, aspect) {
    n = clamp(Math.round(n), 2, MAX_PIECES);
    aspect = aspect > 0 ? aspect : 1;
    var best = null;
    var maxSide = Math.ceil(Math.sqrt(n * Math.max(aspect, 1 / aspect))) + 4;
    for (var cols = 1; cols <= maxSide; cols++) {
      for (var rows = 1; rows <= maxSide; rows++) {
        var count = cols * rows;
        if (count < 2) continue;
        if (cols === 1 && rows === 1) continue;
        var countErr = Math.abs(count - n) / n;
        var aspectErr = Math.abs(Math.log((cols / rows) / aspect));
        // Prefer grids that are not strips when n is moderate
        var strip = (cols === 1 || rows === 1) && n >= 4 ? 0.6 : 0;
        var score = countErr * 3 + aspectErr * 1.0 + strip;
        if (!best || score < best.score - 1e-9) best = { cols: cols, rows: rows, count: count, score: score };
      }
    }
    return best;
  }

  function updateGridReadout() {
    var g = bestGrid(state.requestedPieces, state.outW / state.outH);
    state.cols = g.cols; state.rows = g.rows;
    var txt = "Requested <b>" + state.requestedPieces + "</b> pieces → <b>" + g.cols + " × " + g.rows + "</b> grid = <b>" + g.count + "</b> pieces";
    if (g.count !== state.requestedPieces) txt += " <span style='opacity:.75'>(closest grid that fits the " + state.outW + " × " + state.outH + " shape)</span>";
    $("gridReadout").innerHTML = txt;
    Array.prototype.forEach.call($("piecePresets").children, function (b) {
      b.classList.toggle("active", Number(b.dataset.pieces) === state.requestedPieces);
    });
  }

  /* =====================================================================
     IMAGE FITTING
     ===================================================================== */
  function fitImageTo(src, sw, sh, W, H, fit, bg) {
    var c = document.createElement("canvas");
    c.width = W; c.height = H;
    var ctx = c.getContext("2d");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    if (fit === "contain") {
      ctx.fillStyle = bg || "#0b0908";
      ctx.fillRect(0, 0, W, H);
      var s = Math.min(W / sw, H / sh);
      var dw = sw * s, dh = sh * s;
      ctx.drawImage(src, (W - dw) / 2, (H - dh) / 2, dw, dh);
    } else {
      var s2 = Math.max(W / sw, H / sh);
      var cw = W / s2, ch = H / s2;
      ctx.drawImage(src, (sw - cw) / 2, (sh - ch) / 2, cw, ch, 0, 0, W, H);
    }
    return c;
  }

  function themeBg() { return state.theme === "emi" ? "#05060a" : "#0b0908"; }

  /* =====================================================================
     JIGSAW GEOMETRY
     Edge descriptors are shared between neighbours, so tabs match perfectly.
     vEdges[c][r]: vertical line c (x = c*pw), row r. dir +1 => tab bulges to +x
     hEdges[r][c]: horizontal line r (y = r*ph), col c. dir +1 => tab bulges to +y
     ===================================================================== */
  function makeEdges(cols, rows, seed) {
    var rng = mulberry32(seed);
    function edge() {
      return { dir: rng() < 0.5 ? 1 : -1, jitter: (rng() - 0.5) * 0.1, scale: 0.92 + rng() * 0.16, flat: false };
    }
    var v = [], h = [];
    for (var c = 0; c <= cols; c++) {
      v.push([]);
      for (var r = 0; r < rows; r++) v[c].push(c === 0 || c === cols ? { flat: true } : edge());
    }
    for (var rr = 0; rr <= rows; rr++) {
      h.push([]);
      for (var cc = 0; cc < cols; cc++) h[rr].push(rr === 0 || rr === rows ? { flat: true } : edge());
    }
    return { v: v, h: h };
  }

  // Knob profile in (t along canonical direction, n along bulge), units of edge length.
  var KNOB = [
    ["L", 0.36, 0],
    ["C", 0.36, 0.05, 0.29, 0.09, 0.38, 0.13],
    ["C", 0.24, 0.19, 0.27, 0.31, 0.5, 0.31],
    ["C", 0.73, 0.31, 0.76, 0.19, 0.62, 0.13],
    ["C", 0.71, 0.09, 0.64, 0.05, 0.64, 0],
    ["L", 1, 0]
  ];

  function bez(p0, p1, p2, p3, t) {
    var u = 1 - t;
    return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
  }

  // Returns polyline of [t, n] in canonical order.
  function knobProfile(desc) {
    if (!desc || desc.flat) return [[0, 0], [1, 0]];
    var pts = [[0, 0]];
    var cur = [0, 0];
    var steps = 14;
    KNOB.forEach(function (seg) {
      if (seg[0] === "L") { pts.push([seg[1], seg[2]]); cur = [seg[1], seg[2]]; }
      else {
        for (var i = 1; i <= steps; i++) {
          var t = i / steps;
          pts.push([
            bez(cur[0], seg[1], seg[3], seg[5], t),
            bez(cur[1], seg[2], seg[4], seg[6], t)
          ]);
        }
        cur = [seg[5], seg[6]];
      }
    });
    var jit = desc.jitter || 0, sc = desc.scale || 1;
    return pts.map(function (p) {
      var w = Math.sin(Math.PI * clamp(p[0], 0, 1));
      return [p[0] + jit * w, p[1] * sc * desc.dir];
    });
  }

  /* Build the outline of piece (col,row) in local coordinates where the cell origin is (ox, oy).
     Coordinates are returned as array of [x, y]. */
  function pieceOutline(edges, col, row, pw, ph, ox, oy) {
    var out = [];
    var x0 = ox, y0 = oy, x1 = ox + pw, y1 = oy + ph;
    function add(points) { for (var i = 0; i < points.length; i++) out.push(points[i]); }
    // Top edge: horizontal line row, canonical left->right, traversal left->right
    add(knobProfile(edges.h[row][col]).map(function (p) { return [x0 + p[0] * pw, y0 + p[1] * pw]; }));
    // Right edge: vertical line col+1, canonical top->bottom, traversal top->bottom
    add(knobProfile(edges.v[col + 1][row]).slice(1).map(function (p) { return [x1 + p[1] * ph, y0 + p[0] * ph]; }));
    // Bottom edge: horizontal line row+1, canonical left->right, traversal right->left
    add(knobProfile(edges.h[row + 1][col]).slice(0, -1).reverse().map(function (p) { return [x0 + p[0] * pw, y1 + p[1] * pw]; }));
    // Left edge: vertical line col, canonical top->bottom, traversal bottom->top
    add(knobProfile(edges.v[col][row]).slice(0, -1).reverse().map(function (p) { return [x0 + p[1] * ph, y0 + p[0] * ph]; }));
    return out;
  }

  function outlineToPath(pts) {
    var path = new Path2D();
    path.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < pts.length; i++) path.lineTo(pts[i][0], pts[i][1]);
    path.closePath();
    return path;
  }

  /* =====================================================================
     PUZZLE ENGINE
     ===================================================================== */
  var canvas = $("board");
  var ctx = canvas.getContext("2d");
  var view = { scale: 1, ox: 0, oy: 0 };
  var dpr = 1;

  function resizeCanvas() {
    var rect = canvas.parentElement.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    canvas.width = Math.max(1, Math.round(rect.width * dpr));
    canvas.height = Math.max(1, Math.round(rect.height * dpr));
    draw();
  }

  function buildPuzzle(opts) {
    opts = opts || {};
    if (!state.source) return;
    var cols = state.cols, rows = state.rows;
    // Play image resolution: cap for performance
    var aspect = state.outW / state.outH;
    var longSide = 1600;
    var imgW, imgH;
    if (aspect >= 1) { imgW = longSide; imgH = Math.round(longSide / aspect); }
    else { imgH = longSide; imgW = Math.round(longSide * aspect); }
    var image = fitImageTo(state.source, state.sourceW, state.sourceH, imgW, imgH, state.fit, themeBg());

    var seedStr = [cols, rows, state.sourceName, state.outW, state.outH, state.fit, opts.seed || ""].join("|");
    var seed = hashString(seedStr);
    var edges = makeEdges(cols, rows, seed);

    // Board size in world units: keep area roughly constant
    var boardLong = 1000;
    var bw, bh;
    if (aspect >= 1) { bw = boardLong; bh = boardLong / aspect; } else { bh = boardLong; bw = boardLong * aspect; }
    var pw = bw / cols, ph = bh / rows;
    var pad = Math.max(pw, ph) * 0.36;

    var pieces = [];
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        var pts = pieceOutline(edges, c, r, pw, ph, pad, pad);
        var p = {
          id: r * cols + c, col: c, row: r,
          x: 0, y: 0,
          group: r * cols + c,
          edge: c === 0 || r === 0 || c === cols - 1 || r === rows - 1,
          path: outlineToPath(pts),
          sprite: null,
          placed: false
        };
        pieces.push(p);
      }
    }

    var puzzle = {
      cols: cols, rows: rows, pw: pw, ph: ph, pad: pad, bw: bw, bh: bh,
      boardX: 0, boardY: 0,
      image: image, edges: edges, pieces: pieces, seed: seed,
      moves: 0, elapsed: 0, running: false, startedAt: 0, completed: false,
      ghost: false, ghostOpacity: Number($("ghostOpacity").value) / 100,
      edgesOnly: false,
      zorder: pieces.map(function (p) { return p.id; }),
      scatterBounds: null
    };
    state.puzzle = puzzle;
    renderSprites(puzzle);
    // Begin with the intact artwork on the board; pieces scatter only when play starts.
    puzzle.preview = true;
    puzzle.pieces.forEach(function (p) {
      var s = solvedPos(puzzle, p);
      p.x = s.x; p.y = s.y;
    });
    puzzle.cutPath = makeCutPath(puzzle);
    drag = null;
    canvas.classList.remove("dragging");
    updatePlayUI(puzzle);
    resetView();
    updateStats();
    $("winOverlay").hidden = true;
    $("edgesBtn").setAttribute("aria-pressed", "false");
    $("ghostBtn").setAttribute("aria-pressed", "false");
    $("gridVal").textContent = cols + " × " + rows;
    $("stageHint").hidden = false;
  }

  function renderSprites(pz) {
    var pw = pz.pw, ph = pz.ph, pad = pz.pad;
    var sw = pz.image.width / pz.cols, sh = pz.image.height / pz.rows;
    pz.pieces.forEach(function (p) {
      var c = document.createElement("canvas");
      var scale = 2; // supersample for crisp edges
      c.width = Math.ceil((pw + pad * 2) * scale);
      c.height = Math.ceil((ph + pad * 2) * scale);
      var g = c.getContext("2d");
      g.scale(scale, scale);
      g.save();
      g.clip(p.path);
      // Map image so that the piece cell aligns
      g.drawImage(pz.image, pad - p.col * pw, pad - p.row * ph, pw * pz.cols, ph * pz.rows);
      // subtle inner bevel
      g.lineWidth = Math.max(1, Math.min(pw, ph) * 0.05);
      g.strokeStyle = "rgba(255,255,255,0.22)";
      g.stroke(p.path);
      g.restore();
      g.lineWidth = Math.max(0.8, Math.min(pw, ph) * 0.025);
      g.strokeStyle = "rgba(0,0,0,0.55)";
      g.lineJoin = "round";
      g.stroke(p.path);
      p.sprite = c;
      p.spriteScale = scale;
    });
  }

  function scatter(pz) {
    pz.pieces.forEach(function (p) { p.group = p.id; p.placed = false; });
    var margin = Math.max(pz.pw, pz.ph) * 1.2;
    // Scatter area: a ring around the board. Use a larger outer rectangle.
    var count = pz.pieces.length;
    var spread = 1 + Math.sqrt(count) * 0.16;
    var outerW = pz.bw * spread + margin * 2;
    var outerH = pz.bh * spread + margin * 2;
    var left = pz.boardX - (outerW - pz.bw) / 2;
    var top = pz.boardY - (outerH - pz.bh) / 2;
    var rng = mulberry32((Math.random() * 1e9) >>> 0);
    pz.pieces.forEach(function (p) {
      // rejection sample outside the board frame (with a gap)
      var x, y, tries = 0;
      do {
        x = left + rng() * (outerW - pz.pw);
        y = top + rng() * (outerH - pz.ph);
        tries++;
      } while (tries < 40 &&
        x + pz.pw > pz.boardX - pz.pw * 0.3 && x < pz.boardX + pz.bw + pz.pw * 0.3 &&
        y + pz.ph > pz.boardY - pz.ph * 0.3 && y < pz.boardY + pz.bh + pz.ph * 0.3);
      p.x = x; p.y = y;
    });
    pz.scatterBounds = { left: left - pz.pad, top: top - pz.pad, right: left + outerW + pz.pad, bottom: top + outerH + pz.pad };
    pz.zorder = pz.pieces.map(function (p) { return p.id; });
    // shuffle zorder
    for (var i = pz.zorder.length - 1; i > 0; i--) { var j = Math.floor(rng() * (i + 1)); var t = pz.zorder[i]; pz.zorder[i] = pz.zorder[j]; pz.zorder[j] = t; }
    pz.moves = 0; pz.elapsed = 0; pz.running = true; pz.startedAt = Date.now(); pz.completed = false;
    pz.preview = false;
    pz.playId = (pz.playId || 0) + 1;
    drag = null;
    canvas.classList.remove("dragging");
    $("winOverlay").hidden = true;
    updatePlayUI(pz);
  }

  function startPlay(pz) {
    if (!pz) return;
    Sound.unlock();
    scatter(pz); resetView(); updateStats();
  }

  function makeCutPath(pz) {
    var path = new Path2D();
    function add(points) {
      path.moveTo(points[0][0], points[0][1]);
      for (var i = 1; i < points.length; i++) path.lineTo(points[i][0], points[i][1]);
    }
    var pw = pz.pw, ph = pz.ph;
    path.rect(0, 0, pz.bw, pz.bh);
    for (var c = 1; c < pz.cols; c++) {
      for (var r = 0; r < pz.rows; r++) {
        add(knobProfile(pz.edges.v[c][r]).map(function (p) { return [c * pw + p[1] * ph, r * ph + p[0] * ph]; }));
      }
    }
    for (var rr = 1; rr < pz.rows; rr++) {
      for (var cc = 0; cc < pz.cols; cc++) {
        add(knobProfile(pz.edges.h[rr][cc]).map(function (p) { return [cc * pw + p[0] * pw, rr * ph + p[1] * pw]; }));
      }
    }
    return path;
  }

  function drawAssembled(pz, tc) {
    var first = pz.pieces[0];
    var x = first.x, y = first.y;
    ctx.save();
    ctx.translate(x, y);
    ctx.drawImage(pz.image, 0, 0, pz.bw, pz.bh);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    // Dark under-stroke plus a thin theme-colored line keeps cuts visible on dark and light art.
    ctx.lineWidth = 2.6 / view.scale;
    ctx.strokeStyle = state.theme === "emi" ? "rgba(5,6,10,0.72)" : "rgba(11,9,8,0.72)";
    ctx.stroke(pz.cutPath);
    ctx.lineWidth = 1.15 / view.scale;
    ctx.strokeStyle = tc.accent;
    ctx.globalAlpha = 0.88;
    ctx.stroke(pz.cutPath);
    ctx.restore();
  }

  function updatePlayUI(pz) {
    $("playBar").hidden = !pz.preview;
    if (pz.preview) {
      $("stageHint").textContent = "Your art, cut into " + pz.pieces.length + " pieces. Press Break Apart & Play to start.";
    } else if (pz.completed) {
      $("stageHint").textContent = "Your assembled puzzle, cut into " + pz.pieces.length + " pieces.";
    } else {
      $("stageHint").textContent = "Drag pieces · drag empty space to pan · scroll or pinch to zoom";
    }
  }

  function solvedPos(pz, p) { return { x: pz.boardX + p.col * pz.pw, y: pz.boardY + p.row * pz.ph }; }

  function groupMembers(pz, gid) { return pz.pieces.filter(function (p) { return p.group === gid; }); }

  function bringToFront(pz, gid) {
    var ids = groupMembers(pz, gid).map(function (p) { return p.id; });
    pz.zorder = pz.zorder.filter(function (id) { return ids.indexOf(id) < 0; }).concat(ids);
  }

  function isVisible(pz, p) { return !pz.edgesOnly || p.edge || p.placed; }

  /* Snapping: join with neighbours if relative offset is close to correct; snap to board if close to solved spot. */
  function trySnap(pz, gid) {
    var members = groupMembers(pz, gid);
    var tol = Math.min(pz.pw, pz.ph) * 0.28 / Math.sqrt(Math.max(1, view.scale)) ;
    tol = clamp(Math.min(pz.pw, pz.ph) * 0.3, 6, Math.min(pz.pw, pz.ph) * 0.32);
    var best = null;
    members.forEach(function (p) {
      var neigh = [
        [p.col + 1, p.row], [p.col - 1, p.row], [p.col, p.row + 1], [p.col, p.row - 1]
      ];
      neigh.forEach(function (n) {
        if (n[0] < 0 || n[1] < 0 || n[0] >= pz.cols || n[1] >= pz.rows) return;
        var q = pz.pieces[n[1] * pz.cols + n[0]];
        if (q.group === gid) return;
        var dx = (q.x - p.x) - (q.col - p.col) * pz.pw;
        var dy = (q.y - p.y) - (q.row - p.row) * pz.ph;
        var d = Math.hypot(dx, dy);
        if (d < tol && (!best || d < best.d)) best = { d: d, dx: dx, dy: dy, other: q.group, board: false };
      });
      // board frame
      var s = solvedPos(pz, p);
      var bdx = s.x - p.x, bdy = s.y - p.y;
      var bd = Math.hypot(bdx, bdy);
      if (bd < tol && (!best || bd < best.d)) best = { d: bd, dx: bdx, dy: bdy, board: true };
    });
    if (!best) return false;
    members.forEach(function (p) { p.x += best.dx; p.y += best.dy; });
    if (best.board) {
      members.forEach(function (p) { p.placed = true; });
      // merge with any other placed groups
      pz.pieces.forEach(function (q) { if (q.placed) q.group = -1; });
    } else {
      var target = best.other;
      var otherPlaced = pz.pieces.some(function (q) { return q.group === target && q.placed; });
      members.forEach(function (p) { p.group = target; if (otherPlaced) p.placed = true; });
      if (otherPlaced) pz.pieces.forEach(function (q) { if (q.placed) q.group = -1; });
    }
    Sound.snap();
    return true;
  }

  function correctJoins(pz) {
    var joins = 0;
    function linked(a, b) {
      if (a.group !== b.group) return false;
      var dx = (b.x - a.x) - (b.col - a.col) * pz.pw;
      var dy = (b.y - a.y) - (b.row - a.row) * pz.ph;
      return Math.hypot(dx, dy) < 0.5;
    }
    for (var r = 0; r < pz.rows; r++) for (var c = 0; c < pz.cols; c++) {
      var p = pz.pieces[r * pz.cols + c];
      if (c + 1 < pz.cols && linked(p, pz.pieces[r * pz.cols + c + 1])) joins++;
      if (r + 1 < pz.rows && linked(p, pz.pieces[(r + 1) * pz.cols + c])) joins++;
    }
    return joins;
  }
  function totalJoins(pz) { return pz.rows * (pz.cols - 1) + pz.cols * (pz.rows - 1); }

  function checkComplete(pz) {
    if (pz.preview || pz.completed) return;
    var g = pz.pieces[0].group;
    var all = pz.pieces.every(function (p) { return p.group === g; });
    if (!all) return;
    if (correctJoins(pz) !== totalJoins(pz)) return;
    pz.completed = true;
    pz.elapsed = currentElapsed(pz);
    pz.running = false;
    pz.edgesOnly = false;
    $("edgesBtn").setAttribute("aria-pressed", "false");
    Sound.complete();
    var secs = Math.floor(pz.elapsed / 1000);
    $("winStats").textContent = pz.cols * pz.rows + " pieces · " + fmtTime(secs) + " · " + pz.moves + " moves";
    updatePlayUI(pz);
    var playId = pz.playId;
    setTimeout(function () {
      if (state.puzzle === pz && pz.completed && pz.playId === playId) $("winOverlay").hidden = false;
    }, 450);
  }

  function fmtTime(secs) {
    var h = Math.floor(secs / 3600), m = Math.floor((secs % 3600) / 60), s = secs % 60;
    var mm = String(m).padStart(2, "0"), ss = String(s).padStart(2, "0");
    return h ? h + ":" + mm + ":" + ss : mm + ":" + ss;
  }

  function currentElapsed(pz) {
    return pz.elapsed + (pz.running ? Date.now() - pz.startedAt : 0);
  }

  function updateStats() {
    var pz = state.puzzle;
    if (!pz) return;
    $("timerVal").textContent = fmtTime(Math.floor(currentElapsed(pz) / 1000));
    $("movesVal").textContent = String(pz.moves);
    var total = totalJoins(pz);
    var pct = pz.preview ? 0 : pz.completed ? 100 : Math.round((correctJoins(pz) / Math.max(1, total)) * 100);
    $("progressVal").textContent = pct + "%";
    $("progressFill").style.width = pct + "%";
    $("progressBar").setAttribute("aria-valuenow", String(pct));
  }
  setInterval(function () { if (state.puzzle && state.puzzle.running) updateStats(); }, 500);

  /* ---------------- view ---------------- */
  function resetView() {
    var pz = state.puzzle;
    var rect = canvas.getBoundingClientRect();
    if (!pz || !rect.width) { draw(); return; }
    var b = pz.scatterBounds || { left: pz.boardX, top: pz.boardY, right: pz.boardX + pz.bw, bottom: pz.boardY + pz.bh };
    var w = b.right - b.left, h = b.bottom - b.top;
    var viewH = rect.height;
    if (!pz.scatterBounds) {
      // Fit the assembled artwork to the stage, leaving room for its frame and the hint.
      b = { left: pz.boardX, top: pz.boardY };
      w = pz.bw; h = pz.bh;
      viewH = Math.max(100, rect.height - 64);
    }
    var s = Math.min(rect.width / w, viewH / h) * (pz.scatterBounds ? 0.96 : 0.92);
    view.scale = s;
    view.ox = (rect.width - w * s) / 2 - b.left * s;
    view.oy = (rect.height - h * s) / 2 - b.top * s;
    if (!pz.scatterBounds) view.oy = (rect.height - 48 - h * s) / 2 + 8 - b.top * s;
    draw();
  }

  function zoomAt(factor, sx, sy) {
    var rect = canvas.getBoundingClientRect();
    if (sx == null) { sx = rect.width / 2; sy = rect.height / 2; }
    var ns = clamp(view.scale * factor, 0.05, 12);
    var wx = (sx - view.ox) / view.scale, wy = (sy - view.oy) / view.scale;
    view.scale = ns;
    view.ox = sx - wx * ns;
    view.oy = sy - wy * ns;
    draw();
  }

  function themeColors() {
    var cs = getComputedStyle(document.documentElement);
    return {
      edge: cs.getPropertyValue("--board-edge").trim() || "#d4af37",
      fill: cs.getPropertyValue("--frame-fill").trim() || "rgba(255,255,255,0.05)",
      accent: cs.getPropertyValue("--accent").trim() || "#d4af37"
    };
  }

  function draw() {
    var rect = canvas.getBoundingClientRect();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    var pz = state.puzzle;
    if (!pz) return;
    ctx.setTransform(dpr * view.scale, 0, 0, dpr * view.scale, dpr * view.ox, dpr * view.oy);
    var tc = themeColors();

    // Board frame
    ctx.save();
    ctx.fillStyle = tc.fill;
    ctx.fillRect(pz.boardX, pz.boardY, pz.bw, pz.bh);
    if (pz.ghost) {
      ctx.globalAlpha = pz.ghostOpacity;
      ctx.drawImage(pz.image, pz.boardX, pz.boardY, pz.bw, pz.bh);
      ctx.globalAlpha = 1;
    } else {
      // faint guide of the image so the frame reads as the destination
      ctx.globalAlpha = 0.08;
      ctx.drawImage(pz.image, pz.boardX, pz.boardY, pz.bw, pz.bh);
      ctx.globalAlpha = 1;
    }
    ctx.lineWidth = 2 / view.scale;
    ctx.strokeStyle = tc.edge;
    ctx.strokeRect(pz.boardX, pz.boardY, pz.bw, pz.bh);
    // corner ornaments
    var cl = Math.min(pz.bw, pz.bh) * 0.04;
    ctx.lineWidth = 3 / view.scale;
    [[pz.boardX, pz.boardY, 1, 1], [pz.boardX + pz.bw, pz.boardY, -1, 1], [pz.boardX, pz.boardY + pz.bh, 1, -1], [pz.boardX + pz.bw, pz.boardY + pz.bh, -1, -1]].forEach(function (c) {
      ctx.beginPath(); ctx.moveTo(c[0] + c[2] * cl, c[1]); ctx.lineTo(c[0], c[1]); ctx.lineTo(c[0], c[1] + c[3] * cl); ctx.stroke();
    });
    ctx.restore();

    if (pz.preview || pz.completed) {
      drawAssembled(pz, tc);
      return;
    }

    // Pieces: placed first (bottom), then others in z-order
    var order = pz.zorder.slice().sort(function (a, b) {
      var pa = pz.pieces[a].placed ? 0 : 1, pb = pz.pieces[b].placed ? 0 : 1;
      return pa - pb;
    });
    order.forEach(function (id) {
      var p = pz.pieces[id];
      if (!isVisible(pz, p) && !(pz.edgesOnly && false)) return;
      var dragging = drag && drag.group === p.group && drag.moved;
      ctx.save();
      if (dragging) {
        ctx.shadowColor = "rgba(0,0,0,0.55)";
        ctx.shadowBlur = 18 * dpr * view.scale / Math.max(view.scale, 0.001) * 0.6;
        ctx.shadowOffsetY = 6;
      }
      ctx.drawImage(p.sprite, p.x - pz.pad, p.y - pz.pad, pz.pw + pz.pad * 2, pz.ph + pz.pad * 2);
      ctx.restore();
    });
  }

  /* ---------------- pointer interaction ---------------- */
  var drag = null;
  var pan = null;
  var pointers = new Map();
  var pinch = null;

  function screenToWorld(sx, sy) { return { x: (sx - view.ox) / view.scale, y: (sy - view.oy) / view.scale }; }
  function eventPos(e) { var r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }

  function hitPiece(wx, wy) {
    var pz = state.puzzle;
    if (!pz) return null;
    for (var i = pz.zorder.length - 1; i >= 0; i--) {
      var p = pz.pieces[pz.zorder[i]];
      if (pz.edgesOnly && !p.edge) continue;
      var lx = wx - p.x + pz.pad, ly = wy - p.y + pz.pad;
      if (lx < 0 || ly < 0 || lx > pz.pw + 2 * pz.pad || ly > pz.ph + 2 * pz.pad) continue;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      var hit = ctx.isPointInPath(p.path, lx, ly);
      ctx.restore();
      if (hit) return p;
    }
    return null;
  }

  canvas.addEventListener("pointerdown", function (e) {
    Sound.unlock();
    var pz = state.puzzle;
    if (!pz) return;
    canvas.setPointerCapture(e.pointerId);
    var sp = eventPos(e);
    pointers.set(e.pointerId, sp);
    if (pointers.size === 2) {
      // start pinch; cancel drag/pan
      if (drag) { drag = null; }
      pan = null;
      var pts = Array.from(pointers.values());
      pinch = { dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y), cx: (pts[0].x + pts[1].x) / 2, cy: (pts[0].y + pts[1].y) / 2 };
      return;
    }
    var w = screenToWorld(sp.x, sp.y);
    var p = pz.preview ? null : hitPiece(w.x, w.y);
    if (p && !pz.completed) {
      if (p.placed) {
        // Allow moving a placed cluster only if the puzzle isn't complete: detach from board lock
        groupMembers(pz, p.group).forEach(function (q) { q.placed = false; });
      }
      bringToFront(pz, p.group);
      drag = { group: p.group, sx: w.x, sy: w.y, moved: false, startPositions: groupMembers(pz, p.group).map(function (q) { return { p: q, x: q.x, y: q.y }; }) };
      canvas.classList.add("dragging");
      Sound.pick();
    } else {
      pan = { sx: sp.x, sy: sp.y, ox: view.ox, oy: view.oy };
      canvas.classList.add("panning");
    }
    draw();
  });

  canvas.addEventListener("pointermove", function (e) {
    if (!pointers.has(e.pointerId)) return;
    var sp = eventPos(e);
    pointers.set(e.pointerId, sp);
    if (pinch && pointers.size >= 2) {
      var pts = Array.from(pointers.values());
      var d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      var cx = (pts[0].x + pts[1].x) / 2, cy = (pts[0].y + pts[1].y) / 2;
      if (pinch.dist > 0) zoomAt(d / pinch.dist, cx, cy);
      view.ox += cx - pinch.cx; view.oy += cy - pinch.cy;
      pinch = { dist: d, cx: cx, cy: cy };
      draw();
      return;
    }
    var pz = state.puzzle;
    if (drag && pz) {
      var w = screenToWorld(sp.x, sp.y);
      var dx = w.x - drag.sx, dy = w.y - drag.sy;
      if (Math.hypot(dx, dy) * view.scale > 3) drag.moved = true;
      drag.startPositions.forEach(function (s) { s.p.x = s.x + dx; s.p.y = s.y + dy; });
      draw();
    } else if (pan) {
      view.ox = pan.ox + (sp.x - pan.sx);
      view.oy = pan.oy + (sp.y - pan.sy);
      draw();
    }
  });

  function endPointer(e) {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    var pz = state.puzzle;
    if (drag && pz) {
      if (drag.moved) {
        pz.moves++;
        if (!pz.running && !pz.completed) { pz.running = true; pz.startedAt = Date.now(); }
        trySnap(pz, drag.group);
        checkComplete(pz);
        updateStats();
      }
      drag = null;
      canvas.classList.remove("dragging");
      draw();
    }
    if (pan) { pan = null; canvas.classList.remove("panning"); }
  }
  canvas.addEventListener("pointerup", endPointer);
  canvas.addEventListener("pointercancel", endPointer);

  canvas.addEventListener("wheel", function (e) {
    e.preventDefault();
    var sp = eventPos(e);
    zoomAt(Math.exp(-e.deltaY * 0.0015), sp.x, sp.y);
  }, { passive: false });

  /* =====================================================================
     SOURCE / UPLOAD
     ===================================================================== */
  function setSource(src, w, h, name, sampleId) {
    state.source = src; state.sourceW = w; state.sourceH = h; state.sourceName = name; state.sampleId = sampleId || null;
    state.sourceCors = arguments.length > 5 ? arguments[5] !== false : true;
    $("sourceInfo").textContent = name + " · " + w + " × " + h + " px";
    Array.prototype.forEach.call($("samples").children, function (b) {
      b.setAttribute("aria-selected", b.dataset.sample === sampleId ? "true" : "false");
    });
    buildPuzzle();
  }

  function loadSample(id) {
    var s = SAMPLES.filter(function (x) { return x.id === id; })[0];
    if (!s) return;
    var c = renderSample(s, 1600);
    setSource(c, c.width, c.height, s.name + " (gallery)", id);
  }

  function loadFile(file) {
    if (!file) return;
    var okType = /^image\/(png|jpeg|webp|gif)$/.test(file.type) || /\.(png|jpe?g|webp|gif)$/i.test(file.name);
    if (!okType) { toast("Please choose a PNG, JPG, WebP or GIF image."); return; }
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () {
      // Keep a canvas copy so the object URL can be released
      var c = document.createElement("canvas");
      var maxSide = 6000;
      var s = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
      c.width = Math.max(1, Math.round(img.naturalWidth * s));
      c.height = Math.max(1, Math.round(img.naturalHeight * s));
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      setSource(c, c.width, c.height, file.name, null);
      toast("Artwork loaded");
    };
    img.onerror = function () { URL.revokeObjectURL(url); toast("That image could not be read."); };
    img.src = url;
  }

  function buildSamples() {
    var wrap = $("samples");
    SAMPLES.forEach(function (s) {
      var b = document.createElement("button");
      b.type = "button"; b.className = "sample"; b.dataset.sample = s.id;
      b.setAttribute("role", "option"); b.setAttribute("aria-selected", "false");
      b.title = s.name;
      var c = renderSample(s, 240);
      b.appendChild(c);
      var lab = document.createElement("span"); lab.textContent = s.name;
      b.appendChild(lab);
      b.addEventListener("click", function () { loadSample(s.id); });
      wrap.appendChild(b);
    });
  }

  /* =====================================================================
     CONTROLS WIRING
     ===================================================================== */
  function setTheme(theme) {
    state.theme = theme === "emi" ? "emi" : "eegun";
    document.documentElement.setAttribute("data-theme", state.theme);
    store.set("pbo_theme", state.theme);
    Array.prototype.forEach.call(document.querySelectorAll("[data-theme-choice]"), function (b) {
      b.setAttribute("aria-checked", b.dataset.themeChoice === state.theme ? "true" : "false");
    });
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", state.theme === "emi" ? "#05060a" : "#0b0908");
    draw();
  }

  function readDims(changed) {
    var w = Math.round(Number($("outW").value)), h = Math.round(Number($("outH").value));
    if (!isFinite(w) || w <= 0) w = state.outW;
    if (!isFinite(h) || h <= 0) h = state.outH;
    if (state.lockAspect) {
      if (changed === "w") h = Math.round(w / state.aspect);
      else if (changed === "h") w = Math.round(h * state.aspect);
    }
    w = clamp(w, MIN_DIM, MAX_DIM); h = clamp(h, MIN_DIM, MAX_DIM);
    state.outW = w; state.outH = h;
    if (!state.lockAspect) state.aspect = w / h;
    $("outW").value = w; $("outH").value = h;
    updateSizeChips();
    updateGridReadout();
    var mp = (w * h / 1e6).toFixed(1);
    $("sizeHint").textContent = "Print-ready export renders at exactly " + w + " × " + h + " px (" + mp + " MP · " + (w / 300).toFixed(1) + " × " + (h / 300).toFixed(1) + " in at 300 DPI).";
  }

  function updateSizeChips() {
    Array.prototype.forEach.call($("sizePresets").querySelectorAll("[data-w]"), function (b) {
      b.classList.toggle("active", Number(b.dataset.w) === state.outW && Number(b.dataset.h) === state.outH);
    });
  }

  function wireControls() {
    Array.prototype.forEach.call(document.querySelectorAll("[data-theme-choice]"), function (b) {
      b.addEventListener("click", function () { setTheme(b.dataset.themeChoice); });
    });

    var dz = $("dropzone"), fi = $("fileInput");
    dz.addEventListener("click", function () { fi.click(); });
    dz.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fi.click(); } });
    fi.addEventListener("change", function () { loadFile(fi.files[0]); fi.value = ""; });
    ["dragenter", "dragover"].forEach(function (ev) {
      dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.add("dragover"); });
      document.body.addEventListener(ev, function (e) { e.preventDefault(); });
    });
    ["dragleave", "drop"].forEach(function (ev) { dz.addEventListener(ev, function () { dz.classList.remove("dragover"); }); });
    dz.addEventListener("drop", function (e) {
      e.preventDefault();
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      loadFile(f);
    });
    document.body.addEventListener("drop", function (e) {
      e.preventDefault();
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f && f.type.indexOf("image/") === 0) loadFile(f);
    });

    $("outW").addEventListener("change", function () { readDims("w"); });
    $("outH").addEventListener("change", function () { readDims("h"); });
    $("lockBtn").addEventListener("click", function () {
      state.lockAspect = !state.lockAspect;
      if (state.lockAspect) state.aspect = state.outW / state.outH;
      this.setAttribute("aria-pressed", String(state.lockAspect));
      this.textContent = state.lockAspect ? "🔒" : "🔓";
      this.title = state.lockAspect ? "Aspect ratio locked" : "Aspect ratio unlocked";
    });
    Array.prototype.forEach.call($("sizePresets").querySelectorAll("[data-w]"), function (b) {
      b.addEventListener("click", function () {
        state.outW = Number(b.dataset.w); state.outH = Number(b.dataset.h);
        state.aspect = state.outW / state.outH;
        $("outW").value = state.outW; $("outH").value = state.outH;
        readDims();
      });
    });
    $("matchImageBtn").addEventListener("click", function () {
      if (!state.source) return;
      var w = state.sourceW, h = state.sourceH;
      var s = Math.min(1, MAX_DIM / Math.max(w, h));
      if (Math.max(w, h) < 1000) s = 1000 / Math.max(w, h);
      state.outW = clamp(Math.round(w * s), MIN_DIM, MAX_DIM);
      state.outH = clamp(Math.round(h * s), MIN_DIM, MAX_DIM);
      state.aspect = state.outW / state.outH;
      $("outW").value = state.outW; $("outH").value = state.outH;
      readDims();
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-fit]"), function (b) {
      b.addEventListener("click", function () {
        state.fit = b.dataset.fit;
        Array.prototype.forEach.call(document.querySelectorAll("[data-fit]"), function (x) {
          var on = x === b; x.classList.toggle("active", on); x.setAttribute("aria-checked", String(on));
        });
      });
    });

    Array.prototype.forEach.call($("piecePresets").children, function (b) {
      b.addEventListener("click", function () {
        state.requestedPieces = Number(b.dataset.pieces);
        $("customPieces").value = "";
        updateGridReadout();
      });
    });
    $("customPieces").addEventListener("input", function () {
      var v = Math.round(Number(this.value));
      if (!this.value || !isFinite(v)) return;
      if (v > MAX_PIECES) { v = MAX_PIECES; this.value = v; toast("Custom piece count is capped at " + MAX_PIECES + " for smooth play."); }
      if (v < 4) return;
      state.requestedPieces = v;
      updateGridReadout();
    });
    $("customPieces").addEventListener("change", function () {
      var v = Math.round(Number(this.value));
      if (this.value && v < 4) { this.value = 4; state.requestedPieces = 4; updateGridReadout(); }
    });

    $("makeBtn").addEventListener("click", function () { readDims(); buildPuzzle({ seed: String(Date.now()) }); toast("Puzzle cut: " + state.cols + " × " + state.rows); });

    $("breakBtn").addEventListener("click", function () { startPlay(state.puzzle); });
    $("shuffleBtn").addEventListener("click", function () { startPlay(state.puzzle); });
    $("ghostBtn").addEventListener("click", function () {
      var pz = state.puzzle; if (!pz) return;
      pz.ghost = !pz.ghost;
      this.setAttribute("aria-pressed", String(pz.ghost));
      draw();
    });
    $("ghostOpacity").addEventListener("input", function () {
      var pz = state.puzzle; if (!pz) return;
      pz.ghostOpacity = Number(this.value) / 100;
      if (!pz.ghost) { pz.ghost = true; $("ghostBtn").setAttribute("aria-pressed", "true"); }
      draw();
    });
    $("edgesBtn").addEventListener("click", function () {
      var pz = state.puzzle; if (!pz) return;
      pz.edgesOnly = !pz.edgesOnly;
      this.setAttribute("aria-pressed", String(pz.edgesOnly));
      draw();
    });
    $("zoomInBtn").addEventListener("click", function () { zoomAt(1.25); });
    $("zoomOutBtn").addEventListener("click", function () { zoomAt(0.8); });
    $("resetViewBtn").addEventListener("click", resetView);
    $("solveBtn").addEventListener("click", function () {
      var pz = state.puzzle; if (!pz) return;
      pz.pieces.forEach(function (p) { var s = solvedPos(pz, p); p.x = s.x; p.y = s.y; p.group = -1; p.placed = true; });
      pz.edgesOnly = false;
      $("edgesBtn").setAttribute("aria-pressed", "false");
      pz.elapsed = currentElapsed(pz);
      pz.preview = false;
      pz.scatterBounds = null;
      pz.completed = true; pz.running = false;
      drag = null;
      canvas.classList.remove("dragging");
      updatePlayUI(pz);
      updateStats(); resetView();
    });
    $("winAgainBtn").addEventListener("click", function () { startPlay(state.puzzle); });

    var mute = $("muteBtn");
    function renderMute() {
      mute.setAttribute("aria-pressed", String(Sound.muted));
      mute.textContent = Sound.muted ? "♪̸" : "♪";
      mute.title = Sound.muted ? "Unmute sounds" : "Mute sounds";
    }
    mute.addEventListener("click", function () { Sound.muted = !Sound.muted; store.set("pbo_muted", Sound.muted ? "1" : "0"); renderMute(); if (!Sound.muted) { Sound.unlock(); Sound.snap(); } });
    renderMute();

    window.addEventListener("resize", function () { resizeCanvas(); });
    window.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !$("exportModal").hidden) closeExport();
    });
  }

  /* =====================================================================
     EXPORT + PAYMENT
     ===================================================================== */
  var price = { usd: null, source: "", at: 0 };
  var unlocked = false;

  function fetchJson(url, opts, timeout) {
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, timeout || 9000);
    opts = opts || {};
    if (ctrl) opts.signal = ctrl.signal;
    return fetch(url, opts).then(function (r) {
      clearTimeout(timer);
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }, function (e) { clearTimeout(timer); throw e; });
  }

  function getEthPrice() {
    return fetchJson("https://api.coinbase.com/v2/prices/ETH-USD/spot").then(function (j) {
      var v = Number(j && j.data && j.data.amount);
      if (!(v > 0)) throw new Error("bad coinbase");
      return { usd: v, source: "Coinbase" };
    }).catch(function () {
      return fetchJson("https://api.coingecko.com/api/v3/simple/price?ids=ethereum&vs_currencies=usd").then(function (j) {
        var v = Number(j && j.ethereum && j.ethereum.usd);
        if (!(v > 0)) throw new Error("bad coingecko");
        return { usd: v, source: "CoinGecko" };
      });
    }).catch(function () {
      var last = Number(store.get("pbo_last_eth"));
      if (last > 0) return { usd: last, source: "last known price (offline estimate)" };
      return { usd: 3000, source: "offline fallback estimate" };
    }).then(function (p) {
      price = { usd: p.usd, source: p.source, at: Date.now() };
      if (p.source === "Coinbase" || p.source === "CoinGecko") store.set("pbo_last_eth", String(p.usd));
      renderPrice();
      return price;
    });
  }

  function fmtEth(x) { return x.toFixed(6).replace(/0+$/, "").replace(/\.$/, ""); }

  function renderPrice() {
    if (!price.usd) return;
    $("ethNeeded").textContent = fmtEth(PRICE_USD / price.usd) + " ETH";
    $("ethPrice").textContent = "$" + price.usd.toLocaleString(undefined, { maximumFractionDigits: 2 });
    $("priceNote").textContent = "Price from " + price.source + ". A 5% tolerance is allowed for price movement while your transaction confirms.";
  }

  function renderQR() {
    try {
      window.OgbeQR.draw($("qrCanvas"), WALLET, { scale: 8, border: 3, ecl: "M" });
    } catch (e) {
      console.warn("QR failed", e);
    }
  }

  function copyWallet() {
    var btn = $("copyWalletBtn");
    function done() {
      var old = "Copy wallet address";
      btn.textContent = "Copied!";
      toast("Wallet address copied");
      setTimeout(function () { btn.textContent = old; }, 1800);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(WALLET).then(done, fallback);
    } else fallback();
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = WALLET; ta.setAttribute("readonly", "");
      ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); done(); } catch (e) { toast("Copy failed — please copy the address manually."); }
      document.body.removeChild(ta);
    }
  }

  function rpcCall(method, params) {
    var i = 0;
    var errors = [];
    function next() {
      if (i >= RPCS.length) {
        var err = new Error("All Ethereum RPC endpoints failed");
        err.rpcErrors = errors;
        return Promise.reject(err);
      }
      var url = RPCS[i++];
      return fetchJson(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: method, params: params })
      }, 10000).then(function (j) {
        if (j.error) throw new Error(j.error.message || "RPC error");
        return j.result;
      }).catch(function (e) { errors.push(url + ": " + e.message); return next(); });
    }
    return next();
  }

  function setStatus(msg, kind) {
    var s = $("payStatus");
    s.textContent = msg;
    s.className = "status" + (kind ? " " + kind : "");
  }

  function unlockDownloads(note) {
    unlocked = true;
    $("downloads").hidden = false;
    if (note) $("dlNote").textContent = note;
  }

  /* Verify a transaction hash on Ethereum mainnet. Resolves to { ok, code, message }. Never throws. */
  function verifyPayment(hash) {
    hash = String(hash || "").trim();
    if (!/^0x[0-9a-fA-F]{64}$/.test(hash)) {
      return Promise.resolve({ ok: false, code: "invalid", message: "That doesn't look like a transaction hash. It should start with 0x and be 66 characters long." });
    }
    var txP = rpcCall("eth_getTransactionByHash", [hash]);
    var rcP = rpcCall("eth_getTransactionReceipt", [hash]);
    var priceP = price.usd && Date.now() - price.at < 120000 ? Promise.resolve(price) : getEthPrice();
    return Promise.all([txP, rcP, priceP]).then(function (res) {
      var tx = res[0], rc = res[1], pr = res[2];
      if (!tx) return { ok: false, code: "notfound", message: "Transaction not found on Ethereum Mainnet yet. If you just sent it, wait a moment and verify again. Make sure it was sent on Ethereum Mainnet." };
      if (!rc || rc.blockNumber == null) return { ok: false, code: "pending", message: "Payment found but still pending. Wait for it to be confirmed on-chain, then press Verify Payment again." };
      if (rc.status !== "0x1") return { ok: false, code: "failed", message: "That transaction failed on-chain, so no ETH was delivered." };
      var to = (tx.to || "").toLowerCase();
      if (to !== WALLET.toLowerCase()) return { ok: false, code: "recipient", message: "This transaction was not sent to the payment wallet " + WALLET + "." };
      var wei = BigInt(tx.value || "0x0");
      var eth = Number(wei) / 1e18;
      var usd = eth * pr.usd;
      var required = PRICE_USD * (1 - TOLERANCE);
      var ethNeeded = PRICE_USD / pr.usd;
      if (usd + 1e-9 < required) {
        return { ok: false, code: "underpaid", message: "Payment received, but it is worth about $" + usd.toFixed(2) + " (" + fmtEth(eth) + " ETH). $5 of ETH is about " + fmtEth(ethNeeded) + " ETH right now. Please send the difference and verify the new transaction.", eth: eth, usd: usd };
      }
      return { ok: true, code: "verified", message: "Payment verified! " + fmtEth(eth) + " ETH (about $" + usd.toFixed(2) + ") received. Your print-ready downloads are unlocked.", eth: eth, usd: usd, hash: hash };
    }).catch(function (e) {
      return { ok: false, code: "network", message: "Could not reach Ethereum network nodes right now. Check your connection and try again." };
    });
  }

  function onVerify() {
    var btn = $("verifyBtn");
    var hash = $("txHash").value;
    btn.disabled = true;
    setStatus("Checking Ethereum Mainnet…", "pending");
    verifyPayment(hash).then(function (r) {
      btn.disabled = false;
      setStatus(r.message, r.ok ? "ok" : (r.code === "pending" || r.code === "notfound" ? "warn" : "bad"));
      if (r.ok) {
        store.set("pbo_verified_tx", r.hash);
        unlockDownloads();
      }
    });
  }

  /* ---------- export rendering ---------- */
  function exportDims() {
    var W = state.outW, H = state.outH;
    if (W * H > MAX_EXPORT_PIXELS) {
      var s = Math.sqrt(MAX_EXPORT_PIXELS / (W * H));
      W = Math.floor(W * s); H = Math.floor(H * s);
    }
    return { W: W, H: H };
  }

  function currentEdgesForExport() {
    var pz = state.puzzle;
    if (pz && pz.cols === state.cols && pz.rows === state.rows) return { edges: pz.edges, cols: pz.cols, rows: pz.rows };
    return { edges: makeEdges(state.cols, state.rows, hashString([state.cols, state.rows, state.sourceName].join("|"))), cols: state.cols, rows: state.rows };
  }

  function artworkCanvas() {
    var d = exportDims();
    return fitImageTo(state.source, state.sourceW, state.sourceH, d.W, d.H, state.fit, "#ffffff");
  }

  // Draw all cut lines once each (shared edges are not doubled), in pixel coordinates.
  function eachCutLine(W, H, cb) {
    var info = currentEdgesForExport();
    var cols = info.cols, rows = info.rows, edges = info.edges;
    var pw = W / cols, ph = H / rows;
    var lines = [];
    // outer border
    lines.push([[0, 0], [W, 0], [W, H], [0, H], [0, 0]]);
    for (var c = 1; c < cols; c++) {
      for (var r = 0; r < rows; r++) {
        var prof = knobProfile(edges.v[c][r]);
        var x = c * pw, y = r * ph;
        lines.push(prof.map(function (p) { return [x + p[1] * ph, y + p[0] * ph]; }));
      }
    }
    for (var rr = 1; rr < rows; rr++) {
      for (var cc = 0; cc < cols; cc++) {
        var prof2 = knobProfile(edges.h[rr][cc]);
        var xx = cc * pw, yy = rr * ph;
        lines.push(prof2.map(function (p) { return [xx + p[0] * pw, yy + p[1] * pw]; }));
      }
    }
    lines.forEach(cb);
    return { cols: cols, rows: rows };
  }

  function puzzlePreviewCanvas() {
    var art = artworkCanvas();
    var W = art.width, H = art.height;
    var ctx2 = art.getContext("2d");
    var lw = Math.max(2, Math.min(W, H) / Math.max(state.cols, state.rows) * 0.018);
    ctx2.lineJoin = "round"; ctx2.lineCap = "round";
    eachCutLine(W, H, function (pts) {
      // light halo then dark line for visibility on any art
      [[lw * 2.2, "rgba(255,255,255,0.75)"], [lw, "rgba(10,10,10,0.9)"]].forEach(function (st) {
        ctx2.beginPath();
        ctx2.moveTo(pts[0][0], pts[0][1]);
        for (var i = 1; i < pts.length; i++) ctx2.lineTo(pts[i][0], pts[i][1]);
        ctx2.lineWidth = st[0]; ctx2.strokeStyle = st[1];
        ctx2.stroke();
      });
    });
    return art;
  }

  function dieCutSVG() {
    var d = exportDims();
    var W = d.W, H = d.H;
    var mmW = (W / 300 * 25.4), mmH = (H / 300 * 25.4);
    var parts = [];
    var info = eachCutLine(W, H, function (pts) {
      var s = "M" + pts[0][0].toFixed(2) + " " + pts[0][1].toFixed(2);
      for (var i = 1; i < pts.length; i++) s += "L" + pts[i][0].toFixed(2) + " " + pts[i][1].toFixed(2);
      parts.push('<path d="' + s + '"/>');
    });
    var sw = Math.max(1, Math.min(W, H) / Math.max(info.cols, info.rows) * 0.01);
    return '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<svg xmlns="http://www.w3.org/2000/svg" width="' + mmW.toFixed(2) + 'mm" height="' + mmH.toFixed(2) + 'mm" viewBox="0 0 ' + W + " " + H + '">\n' +
      "<title>Puzzles by Ogbe — die-cut template " + info.cols + "x" + info.rows + " (" + (info.cols * info.rows) + " pieces), " + W + "x" + H + " px</title>\n" +
      "<desc>Created by Ogbe. Precision jigsaw die-cut lines for laser cutting / puzzle manufacturing. Physical size assumes 300 DPI.</desc>\n" +
      '<g id="cut" fill="none" stroke="#000000" stroke-width="' + sw.toFixed(2) + '" stroke-linejoin="round" stroke-linecap="round">\n' +
      parts.join("\n") + "\n</g>\n</svg>\n";
  }

  function canvasBlob(c) {
    return new Promise(function (resolve, reject) {
      c.toBlob(function (b) { b ? resolve(b) : reject(new Error("Could not render PNG")); }, "image/png");
    });
  }

  function downloadBlob(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(url); }, 1500);
  }

  function baseName() {
    var d = exportDims();
    return "puzzles-by-ogbe_" + d.W + "x" + d.H + "_" + (state.cols * state.rows) + "pcs";
  }

  function sourceExportable() {
    if (state.sourceCors === false) {
      $("dlNote").textContent = "This artwork comes from a host that blocks cross-origin export, so the browser won't let the page save it as a high-resolution file. You can still play it, or upload the image file directly.";
      return false;
    }
    return true;
  }

  function guardExport() {
    if (!sourceExportable()) return false;
    if (!unlocked) { setStatus("Please verify your $5 ETH payment to unlock the downloads.", "warn"); return false; }
    if (!state.source) { toast("Add artwork first."); return false; }
    return true;
  }

  /* Minimal ZIP (store only) */
  var CRC_TABLE = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(buf) {
    var c = 0xffffffff;
    for (var i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function makeZip(files) {
    var enc = new TextEncoder();
    var chunks = [], central = [], offset = 0;
    files.forEach(function (f) {
      var name = enc.encode(f.name);
      var crc = crc32(f.data);
      var lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
      lh.setUint16(10, 0, true); lh.setUint16(12, 0x21, true);
      lh.setUint32(14, crc, true); lh.setUint32(18, f.data.length, true); lh.setUint32(22, f.data.length, true);
      lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
      chunks.push(new Uint8Array(lh.buffer), name, f.data);
      var ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
      ch.setUint16(12, 0, true); ch.setUint16(14, 0x21, true);
      ch.setUint32(16, crc, true); ch.setUint32(20, f.data.length, true); ch.setUint32(24, f.data.length, true);
      ch.setUint16(28, name.length, true);
      ch.setUint32(42, offset, true);
      central.push(new Uint8Array(ch.buffer), name);
      offset += 30 + name.length + f.data.length;
    });
    var cdSize = central.reduce(function (a, c) { return a + c.length; }, 0);
    var end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
    return new Blob(chunks.concat(central, [new Uint8Array(end.buffer)]), { type: "application/zip" });
  }

  function blobBytes(b) { return b.arrayBuffer().then(function (a) { return new Uint8Array(a); }); }

  function wireExport() {
    $("exportBtn").addEventListener("click", openExport);
    $("winViewBtn").addEventListener("click", function () { $("winOverlay").hidden = true; });
    $("winExportBtn").addEventListener("click", openExport);
    $("exportClose").addEventListener("click", closeExport);
    $("exportModal").addEventListener("click", function (e) { if (e.target === this) closeExport(); });
    $("copyWalletBtn").addEventListener("click", copyWallet);
    $("refreshPriceBtn").addEventListener("click", function () { price.at = 0; getEthPrice(); });
    $("verifyBtn").addEventListener("click", onVerify);
    $("txHash").addEventListener("keydown", function (e) { if (e.key === "Enter") onVerify(); });

    $("dlArtBtn").addEventListener("click", function () {
      if (!guardExport()) return;
      canvasBlob(artworkCanvas()).then(function (b) { downloadBlob(b, baseName() + "_artwork.png"); });
    });
    $("dlPuzzleBtn").addEventListener("click", function () {
      if (!guardExport()) return;
      canvasBlob(puzzlePreviewCanvas()).then(function (b) { downloadBlob(b, baseName() + "_puzzle-cutlines.png"); });
    });
    $("dlSvgBtn").addEventListener("click", function () {
      if (!guardExport()) return;
      downloadBlob(new Blob([dieCutSVG()], { type: "image/svg+xml" }), baseName() + "_diecut.svg");
    });
    $("dlAllBtn").addEventListener("click", function () {
      if (!guardExport()) return;
      $("dlNote").textContent = "Rendering full-resolution files…";
      Promise.all([canvasBlob(artworkCanvas()).then(blobBytes), canvasBlob(puzzlePreviewCanvas()).then(blobBytes)]).then(function (arr) {
        var svg = new TextEncoder().encode(dieCutSVG());
        var zip = makeZip([
          { name: baseName() + "_artwork.png", data: arr[0] },
          { name: baseName() + "_puzzle-cutlines.png", data: arr[1] },
          { name: baseName() + "_diecut.svg", data: svg }
        ]);
        downloadBlob(zip, baseName() + "_print-ready.zip");
        $("dlNote").textContent = "Downloaded. Files are rendered at " + exportDims().W + " × " + exportDims().H + " px.";
      }).catch(function (e) { $("dlNote").textContent = "Export failed: " + e.message; });
    });
  }

  function openExport() {
    readDims();
    $("exportDims").textContent = state.outW + " × " + state.outH;
    $("exportGrid").textContent = state.cols + " × " + state.rows + " (" + state.cols * state.rows + " pieces)";
    $("exportModal").hidden = false;
    renderQR();
    getEthPrice();
    var saved = store.get("pbo_verified_tx");
    if (saved && !unlocked) {
      $("txHash").value = saved;
      setStatus("Checking your previously verified payment…", "pending");
      verifyPayment(saved).then(function (r) {
        if (r.ok) { setStatus("Payment verified earlier. Your downloads are unlocked.", "ok"); unlockDownloads(); }
        else setStatus(r.message, "warn");
      });
    }
    setTimeout(function () { $("exportClose").focus(); }, 50);
  }
  function closeExport() { $("exportModal").hidden = true; }

  /* =====================================================================
     INIT
     ===================================================================== */
  function init() {
    setTheme(store.get("pbo_theme") || "eegun");
    buildSamples();
    wireControls();
    wireExport();
    readDims();
    resizeCanvas();
    if (!window.OGBE_GALLERY) loadSample("eegun"); // nft-lookup.js loads the first real NFT otherwise
    if (window.ResizeObserver) {
      new ResizeObserver(function () { resizeCanvas(); }).observe(canvas.parentElement);
    }
  }

  window.PuzzlesByOgbe = {
    state: state,
    bestGrid: bestGrid,
    verifyPayment: verifyPayment,
    getEthPrice: getEthPrice,
    dieCutSVG: dieCutSVG,
    artworkCanvas: artworkCanvas,
    puzzlePreviewCanvas: puzzlePreviewCanvas,
    makeZip: makeZip,
    isUnlocked: function () { return unlocked; },
    view: view,
    pieceScreenPos: function (id) {
      var pz = state.puzzle; var p = pz.pieces[id];
      return { x: (p.x + pz.pw / 2) * view.scale + view.ox, y: (p.y + pz.ph / 2) * view.scale + view.oy };
    },
    solvedScreenPos: function (id) {
      var pz = state.puzzle; var p = pz.pieces[id]; var s = solvedPos(pz, p);
      return { x: (s.x + pz.pw / 2) * view.scale + view.ox, y: (s.y + pz.ph / 2) * view.scale + view.oy };
    },
    loadSample: loadSample,
    toast: toast,
    useArtwork: function (img, w, h, name, key, cors) { setSource(img, w, h, name, key || null, cors !== false); },
    buildPuzzle: buildPuzzle
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
