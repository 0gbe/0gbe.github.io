/* Puzzles by Ogbe — NFT gallery + OpenSea / ord.net lookup. Created by Ogbe.
   Data sources verified to work from a browser origin:
   - Ethereum contracts: public JSON-RPC (publicnode, llamarpc, 1rpc) -> tokenURI / uri
   - Robinhood Chain contracts (Emi by Ogbe): robinhood-rpc.publicnode.com / rpc.mainnet.chain.robinhood.com
   - IPFS: gateway.pinata.cloud (CORS *). ipfs.io / dweb.link now refuse gateway fetches.
   - Ordinals images: ord.xverse.app/content/<id> (CORS *)
   - Inscription number -> id: open-api.unisat.io (CORS *)
   - ord.net collection API and OpenSea API do not allow cross-origin browser requests, so
     Eegun by Ogbe is browsed from the embedded index in gallery-data.js and OpenSea slugs are
     mapped to contracts for Ogbe's collections (other collections: paste the contract address). */
(function () {
  "use strict";

  var App = null;
  var $ = function (id) { return document.getElementById(id); };

  var CHAINS = {
    ethereum: { label: "Ethereum", rpcs: ["https://ethereum-rpc.publicnode.com", "https://eth.llamarpc.com", "https://1rpc.io/eth"] },
    robinhood: { label: "Robinhood Chain", rpcs: ["https://robinhood-rpc.publicnode.com", "https://rpc.mainnet.chain.robinhood.com"] }
  };
  var IPFS_GATEWAYS = ["https://eu.orbitor.dev/ipfs/", "https://latam.orbitor.dev/ipfs/", "https://apac.orbitor.dev/ipfs/", "https://gateway.pinata.cloud/ipfs/", "https://ipfs.filebase.io/ipfs/"];
  var ORD_CONTENT = ["https://ord.xverse.app/content/"];

  var KNOWN = {
    "emi-by-ogbe": { name: "Emi by Ogbe", platform: "opensea", chain: "robinhood", contract: "0x9a08c037e631e901ed205a26e7632148f48e3d9c", start: 1, supply: 222 },
    "eye-floaters-by-ogbe": { name: "Eye Floaters by Ogbe", platform: "opensea", chain: "ethereum", contract: "0xea9ce33c635319c9d0e74eb6d772de80b3817904", start: 1, supply: 33 },
    "eegun_by_ogbe": { name: "Eegun by Ogbe", platform: "ordnet", slug: "eegun_by_ogbe" },
    "eegun": { name: "Eegun by Ogbe", platform: "ordnet", slug: "eegun_by_ogbe" },
    "eegun-by-ogbe": { name: "Eegun by Ogbe", platform: "ordnet", slug: "eegun_by_ogbe" }
  };
  var CONTRACT_NAMES = {
    "0x9a08c037e631e901ed205a26e7632148f48e3d9c": KNOWN["emi-by-ogbe"],
    "0xea9ce33c635319c9d0e74eb6d772de80b3817904": KNOWN["eye-floaters-by-ogbe"]
  };

  function fetchTimeout(url, opts, ms) {
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    opts = opts || {};
    if (ctrl) opts.signal = ctrl.signal;
    var t = setTimeout(function () { if (ctrl) ctrl.abort(); }, ms || 15000);
    return fetch(url, opts).then(function (r) { clearTimeout(t); return r; }, function (e) { clearTimeout(t); throw e; });
  }

  /* ---------------- image loading with CORS check ---------------- */
  function loadImageOnce(url, cors) {
    return new Promise(function (resolve) {
      var img = new Image();
      var isLocal = /^data:|^blob:/.test(url);
      if (cors && !isLocal) img.crossOrigin = "anonymous";
      img.onload = function () {
        var clean = true;
        try {
          var c = document.createElement("canvas"); c.width = 2; c.height = 2;
          var g = c.getContext("2d"); g.drawImage(img, 0, 0, 2, 2); c.toDataURL();
        } catch (e) { clean = false; }
        resolve({ img: img, cors: clean, w: img.naturalWidth, h: img.naturalHeight });
      };
      img.onerror = function () { resolve(null); };
      img.src = url;
    });
  }
  function loadImage(url) {
    return loadImageOnce(url, true).then(function (r) {
      if (r) return r;
      return sleep(600).then(function () { return loadImageOnce(url, true); });
    }).then(function (r) {
      if (r) return r;
      return loadImageOnce(url, false);
    });
  }

  /* Thumbnails use a downscaled data URL of the already-loaded image, so the grid does not
     re-download full 3000px files (and does not depend on the host a second time). */
  function thumbSrc(art) {
    try {
      var max = 320;
      var sc = Math.min(1, max / Math.max(art.w, art.h));
      var c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(art.w * sc));
      c.height = Math.max(1, Math.round(art.h * sc));
      var g = c.getContext("2d");
      g.imageSmoothingQuality = "high";
      g.drawImage(art.img, 0, 0, c.width, c.height);
      return c.toDataURL("image/webp", 0.85);
    } catch (e) {
      return art.img.src;
    }
  }

  function ipfsToHttp(uri) {
    if (!uri) return [];
    uri = String(uri).trim();
    if (/^ipfs:\/\//i.test(uri)) {
      var path = uri.replace(/^ipfs:\/\//i, "").replace(/^ipfs\//i, "");
      return IPFS_GATEWAYS.map(function (g) { return g + path; });
    }
    if (/^ar:\/\//i.test(uri)) return ["https://arweave.net/" + uri.slice(5)];
    if (/^https?:\/\//i.test(uri) || /^data:/i.test(uri)) {
      // rewrite gateway URLs that no longer serve plain fetches
      var m = uri.match(/^https?:\/\/(?:ipfs\.io|dweb\.link|cloudflare-ipfs\.com|[a-z0-9]+\.ipfs\.dweb\.link)\/ipfs\/(.+)$/i);
      if (m) return IPFS_GATEWAYS.map(function (g) { return g + m[1]; }).concat([uri]);
      return [uri];
    }
    return [uri];
  }

  function loadFirstImage(urls) {
    var i = 0;
    var fallback = null;
    function next() {
      if (i >= urls.length) return Promise.resolve(fallback);
      return loadImage(urls[i++]).then(function (r) {
        if (r && r.w && r.cors) return r;
        if (r && r.w && !fallback) fallback = r;
        return next();
      });
    }
    return next();
  }

  /* Limit concurrent gateway requests and retry transient failures (gateways sometimes
     answer bursts with an error page that carries no CORS header). */
  var MAX_ACTIVE = 4, active = 0, queue = [];
  function schedule(fn) {
    return new Promise(function (resolve, reject) {
      queue.push({ fn: fn, resolve: resolve, reject: reject });
      pump();
    });
  }
  function pump() {
    while (active < MAX_ACTIVE && queue.length) {
      (function (job) {
        active++;
        job.fn().then(job.resolve, job.reject).then(function () { active--; pump(); });
      })(queue.shift());
    }
  }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function fetchFirstJson(urls) {
    var i = 0;
    function next() {
      if (i >= urls.length) return Promise.reject(new Error("Could not load metadata"));
      var u = urls[i++];
      if (/^data:/i.test(u)) {
        try {
          var comma = u.indexOf(",");
          var meta = u.slice(0, comma), body = u.slice(comma + 1);
          var text = /;base64/i.test(meta) ? decodeURIComponent(escape(atob(body))) : decodeURIComponent(body);
          if (/^data:image/i.test(u)) return Promise.resolve({ __image: u });
          return Promise.resolve(JSON.parse(text));
        } catch (e) { return next(); }
      }
      return schedule(function () {
        var attempt = 0;
        function go() {
          return fetchTimeout(u, {}, 15000).then(function (r) {
            if (!r.ok) throw new Error("HTTP " + r.status);
            return r;
          }).catch(function (e) {
            if (attempt++ < 2) return sleep(500 * attempt + Math.random() * 400).then(go);
            throw e;
          });
        }
        return go();
      }).then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        var ct = r.headers.get("content-type") || "";
        if (/^image\//i.test(ct)) return { __image: u };
        return r.text().then(function (t) {
          try { return JSON.parse(t); } catch (e) {
            if (/^\s*</.test(t)) throw new Error("not json");
            throw e;
          }
        });
      }).catch(function () { return next(); });
    }
    return next();
  }

  /* ---------------- EVM ---------------- */
  function rpcCall(chain, method, params) {
    var rpcs = CHAINS[chain].rpcs, i = 0;
    function next() {
      if (i >= rpcs.length) return Promise.reject(new Error("Could not reach " + CHAINS[chain].label + " nodes"));
      var url = rpcs[i++];
      return fetchTimeout(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: method, params: params }) }, 12000)
        .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
        .then(function (j) {
          if (j.error) { var e = new Error(j.error.message || "RPC error"); e.reverted = true; throw e; }
          return j.result;
        })
        .catch(function (e) { if (e.reverted) throw e; return next(); });
    }
    return next();
  }
  function ethCall(chain, to, data) { return rpcCall(chain, "eth_call", [{ to: to, data: data }, "latest"]); }
  function hexPad(n) { return BigInt(n).toString(16).padStart(64, "0"); }
  function decodeString(hex) {
    if (!hex || hex === "0x") return "";
    var b = hex.slice(2);
    var len = parseInt(b.slice(64, 128), 16);
    var data = b.slice(128, 128 + len * 2);
    var bytes = new Uint8Array(data.length / 2);
    for (var i = 0; i < bytes.length; i++) bytes[i] = parseInt(data.substr(i * 2, 2), 16);
    return new TextDecoder().decode(bytes);
  }
  function decodeUint(hex) { try { return Number(BigInt(hex)); } catch (e) { return null; } }

  function contractName(chain, addr) {
    return ethCall(chain, addr, "0x06fdde03").then(decodeString).catch(function () { return ""; });
  }
  function totalSupply(chain, addr) {
    return ethCall(chain, addr, "0x18160ddd").then(decodeUint).catch(function () { return null; });
  }
  function tokenURI(chain, addr, id) {
    var erc721 = "0xc87b56dd" + hexPad(id);
    var erc1155 = "0x0e89341c" + hexPad(id);
    return ethCall(chain, addr, erc721).then(decodeString).catch(function () {
      return ethCall(chain, addr, erc1155).then(function (u) {
        u = decodeString(u);
        var hexId = BigInt(id).toString(16).padStart(64, "0");
        return u.replace(/\{id\}/gi, hexId);
      });
    });
  }

  var artCache = {};
  function resolveToken(chain, addr, id, collectionName) {
    var key = chain + ":" + addr.toLowerCase() + ":" + id;
    if (artCache[key]) return artCache[key];
    var pr = resolveTokenUncached(chain, addr, id, collectionName).then(function (art) {
      if (!art.cors) delete artCache[key];
      return art;
    }, function (e) { delete artCache[key]; throw e; });
    artCache[key] = pr;
    return pr;
  }
  function resolveTokenUncached(chain, addr, id, collectionName) {
    return tokenURI(chain, addr, id).then(function (uri) {
      if (!uri) throw new Error("No token URI");
      var urls = ipfsToHttp(uri);
      if (/^data:image/i.test(uri)) return { __image: uri };
      return fetchFirstJson(urls);
    }).then(function (meta) {
      var imageUri = meta.__image || meta.image || meta.image_url || meta.image_data;
      if (meta.image_data && !meta.image) imageUri = "data:image/svg+xml;utf8," + encodeURIComponent(meta.image_data);
      if (!imageUri) throw new Error("Metadata has no image");
      return loadFirstImage(ipfsToHttp(imageUri)).then(function (res) {
        if (!res) throw new Error("Image could not be loaded");
        var known = CONTRACT_NAMES[addr.toLowerCase()];
        var cname = collectionName || (known && known.name) || "";
        var link = "https://opensea.io/item/" + chain + "/" + addr + "/" + id;
        return {
          img: res.img, w: res.w, h: res.h, cors: res.cors,
          name: meta.name || ("#" + id),
          collection: cname,
          link: link,
          id: id
        };
      });
    });
  }

  /* ---------------- ordinals ---------------- */
  function ordImageUrls(id) { return ORD_CONTENT.map(function (b) { return b + id; }); }
  function inscriptionNumberToId(num) {
    return fetchTimeout("https://open-api.unisat.io/v1/indexer/inscription/info/" + encodeURIComponent(num), {}, 15000)
      .then(function (r) { return r.json(); })
      .then(function (j) {
        var list = j && j.data && j.data.utxo && j.data.utxo.inscriptions;
        if (!list || !list.length) throw new Error("Inscription not found");
        var hit = list.filter(function (x) { return String(x.inscriptionNumber) === String(num); })[0] || list[0];
        return { id: hit.inscriptionId, number: hit.inscriptionNumber };
      });
  }
  function resolveInscription(id, label, number) {
    return loadFirstImage(ordImageUrls(id)).then(function (res) {
      if (!res) throw new Error("This inscription's content is not an image the browser can load.");
      return {
        img: res.img, w: res.w, h: res.h, cors: res.cors,
        name: label || (number != null ? "Inscription " + number : id.slice(0, 10) + "…"),
        collection: "",
        link: "https://ord.net/inscription/" + (number != null ? number : id),
        inscriptionId: id
      };
    });
  }

  /* ---------------- query parsing ---------------- */
  function parseOpenSea(q) {
    q = q.trim();
    var m;
    // item URL: opensea.io/item/<chain>/<contract>/<id> or /assets/<chain>/<contract>/<id>
    m = q.match(/opensea\.io\/(?:item|assets)\/([a-z0-9_-]+)\/(0x[0-9a-fA-F]{40})\/(\d+)/i);
    if (m) return { type: "token", chain: m[1].toLowerCase(), contract: m[2], id: m[3] };
    m = q.match(/opensea\.io\/collection\/([a-z0-9_-]+)/i);
    if (m) return { type: "slug", slug: m[1].toLowerCase() };
    m = q.match(/^(0x[0-9a-fA-F]{40})(?:[\s\/:#]+(\d+))?$/);
    if (m) return { type: "contract", contract: m[1], id: m[2] || null };
    if (/^[a-z0-9][a-z0-9_-]*$/i.test(q)) return { type: "slug", slug: q.toLowerCase() };
    return { type: "unknown" };
  }
  function parseOrd(q) {
    q = q.trim();
    var m;
    m = q.match(/([0-9a-f]{64}i\d+)/i);
    if (m) return { type: "inscription", id: m[1].toLowerCase() };
    m = q.match(/ord\.net\/inscription\/(\d+)/i);
    if (m) return { type: "number", number: m[1] };
    m = q.match(/ord\.net\/collection\/([a-z0-9_.-]+)/i);
    if (m) return { type: "collection", slug: m[1].toLowerCase() };
    if (/^\d+$/.test(q) || /^-\d+$/.test(q)) return { type: "number", number: q };
    if (/^[a-z0-9][a-z0-9_.-]*$/i.test(q)) return { type: "collection", slug: q.toLowerCase() };
    return { type: "unknown" };
  }

  /* ---------------- UI state ---------------- */
  var ui = { platform: "opensea", items: [], shown: 0, title: "", status: "" };
  var PAGE = 24;

  function setStatus(msg, kind) {
    var s = $("nftStatus");
    s.textContent = msg || "";
    s.className = "hint nft-status" + (kind ? " " + kind : "");
  }

  function useArtwork(art) {
    var label = art.name + (art.collection && art.name.indexOf(art.collection) < 0 ? " · " + art.collection : "");
    App.useArtwork(art.img, art.w, art.h, label, art.key || null, art.cors);
    if (!art.cors) {
      App.toast("Loaded for play. This image host blocks cross-origin export, so the IRL export may not work for it.");
    } else {
      App.toast("Puzzle made from " + art.name);
    }
  }

  function renderGrid(reset) {
    var grid = $("nftGrid");
    if (reset) { grid.innerHTML = ""; ui.shown = 0; }
    var slice = ui.items.slice(ui.shown, ui.shown + PAGE);
    slice.forEach(function (item) {
      var card = document.createElement("div");
      card.className = "nft-card";
      var img = document.createElement("img");
      img.loading = "lazy";
      img.alt = item.label;
      if (item.thumb) img.src = item.thumb;
      img.onerror = function () { img.classList.add("broken"); };
      var name = document.createElement("span");
      name.className = "nft-name";
      name.textContent = item.label;
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "nft-make";
      btn.textContent = "Make Puzzle";
      btn.addEventListener("click", function () {
        btn.disabled = true; btn.textContent = "Loading…";
        item.load().then(function (art) {
          art.key = item.key;
          useArtwork(art);
        }).catch(function (e) {
          setStatus(e.message || "Could not load that NFT.", "bad");
        }).then(function () { btn.disabled = false; btn.textContent = "Make Puzzle"; });
      });
      card.appendChild(img); card.appendChild(name); card.appendChild(btn);
      if (item.link) {
        var a = document.createElement("a");
        a.href = item.link; a.target = "_blank"; a.rel = "noopener"; a.className = "nft-link";
        a.textContent = item.linkLabel || "View ↗";
        card.appendChild(a);
      }
      grid.appendChild(card);
    });
    ui.shown += slice.length;
    $("nftMoreBtn").hidden = ui.shown >= ui.items.length;
    $("nftResultsHead").hidden = !ui.items.length;
    $("nftResultsTitle").textContent = ui.title + (ui.items.length ? " · " + ui.items.length + (ui.items.length === 1 ? " piece" : " pieces") : "");
  }

  function evmItems(chain, contract, start, count, collectionName) {
    var items = [];
    for (var i = 0; i < count; i++) {
      (function (id) {
        items.push({
          key: "evm:" + contract.toLowerCase() + ":" + id,
          label: "#" + id,
          thumb: "",
          link: "https://opensea.io/item/" + chain + "/" + contract + "/" + id,
          linkLabel: "OpenSea ↗",
          load: function () { return resolveToken(chain, contract, id, collectionName); },
          thumbLoad: function (imgEl) {
            if (!imgEl.isConnected) return Promise.resolve();
            return resolveToken(chain, contract, id, collectionName).then(function (art) {
              imgEl.src = thumbSrc(art);
            }).catch(function () { imgEl.classList.add("broken"); });
          }
        });
      })(start + i);
    }
    return items;
  }

  var lookupSeq = 0;
  function showEvmCollection(chain, contract, tokenId, collectionName) {
    var seq = ++lookupSeq;
    if (!CHAINS[chain]) {
      setStatus("Chain \"" + chain + "\" isn't supported yet. Ethereum and Robinhood Chain contracts work.", "bad");
      return Promise.resolve();
    }
    setStatus("Reading " + CHAINS[chain].label + " contract…");
    if (tokenId != null) {
      return resolveToken(chain, contract, tokenId, collectionName).then(function (art) {
        if (seq !== lookupSeq) return;
        ui.items = [{
          key: "evm:" + contract.toLowerCase() + ":" + tokenId,
          label: art.name, thumb: thumbSrc(art), link: art.link, linkLabel: "OpenSea ↗",
          load: function () { return Promise.resolve(art); }
        }];
        ui.title = (collectionName || art.collection || "Token") + " #" + tokenId;
        renderGrid(true);
        setStatus("Found " + art.name + ". Press Make Puzzle to play it.");
      }).catch(function (e) { setStatus("Could not load token #" + tokenId + ": " + e.message, "bad"); });
    }
    return Promise.all([contractName(chain, contract), totalSupply(chain, contract)]).then(function (r) {
      if (seq !== lookupSeq) return;
      var name = collectionName || r[0] || "Contract " + contract.slice(0, 8) + "…";
      var supply = r[1];
      function build(start, count) {
        ui.items = evmItems(chain, contract, start, count, name);
        ui.title = name;
        renderGrid(true);
        // lazy thumbnails
        setStatus(count + " pieces from " + name + " on " + CHAINS[chain].label + ". Press Make Puzzle on any piece.");
        fillThumbs();
      }
      if (supply && supply > 0 && supply < 100000) {
        // detect start id: try 0 then 1
        return tokenURI(chain, contract, 0).then(function () { build(0, supply); }, function () { build(1, supply); });
      }
      // no enumerable supply: probe sequentially up to 60
      var ids = [], id = 0;
      function probe() {
        if (ids.length >= 60 || id > 200) return Promise.resolve();
        var cur = id++;
        return tokenURI(chain, contract, cur).then(function () { ids.push(cur); return probe(); }, function () { return ids.length ? Promise.resolve() : probe(); });
      }
      return probe().then(function () {
        if (!ids.length) { setStatus("No tokens found on this contract.", "bad"); return; }
        ui.items = ids.map(function (tid) { return evmItems(chain, contract, tid, 1, name)[0]; });
        ui.title = name;
        renderGrid(true);
        setStatus("Showing " + ids.length + " pieces from " + name + ".");
        fillThumbs();
      });
    }).catch(function (e) { setStatus(e.message, "bad"); });
  }

  function fillThumbs() {
    var cards = $("nftGrid").children;
    ui.items.forEach(function (item, i) {
      if (i >= ui.shown) return;
      var card = cards[i];
      if (!card || card.dataset.thumb === "1") return;
      card.dataset.thumb = "1";
      var img = card.querySelector("img");
      if (item.thumb) { img.src = item.thumb; return; }
      // Do not schedule here: thumbLoad fetches metadata through schedule(), and holding a
      // scheduler slot while waiting for a nested scheduled job deadlocks the queue.
      if (item.thumbLoad) item.thumbLoad(img);
    });
  }

  function eegunItems() {
    var idx = window.OGBE_EEGUN_INDEX || [];
    return idx.map(function (row) {
      var n = row[0], num = row[1], id = row[2];
      return {
        key: "ord:" + id,
        label: "Eegun #" + n,
        thumb: ordImageUrls(id)[0],
        link: "https://ord.net/inscription/" + num,
        linkLabel: "ord.net ↗",
        load: function () {
          return resolveInscription(id, "EEGUN BY OGBE #" + n, num).then(function (a) { a.collection = "Eegun by Ogbe"; return a; });
        }
      };
    });
  }

  function showEegun() {
    lookupSeq++;
    ui.items = eegunItems();
    ui.title = "Eegun by Ogbe · ord.net";
    renderGrid(true);
    setStatus("All " + ui.items.length + " Eegun by Ogbe inscriptions. Press Make Puzzle on any piece.");
  }

  function runLookup(platform, q) {
    q = (q || "").trim();
    if (!q) { setStatus("Type a collection, URL, contract or inscription.", "bad"); return Promise.resolve(); }
    if (platform === "opensea") {
      var p = parseOpenSea(q);
      if (p.type === "token") return showEvmCollection(p.chain, p.contract, p.id);
      if (p.type === "contract") {
        // try ethereum first; if no code, try robinhood
        var addr = p.contract;
        return rpcCall("ethereum", "eth_getCode", [addr, "latest"]).then(function (code) {
          if (code && code !== "0x") return showEvmCollection("ethereum", addr, p.id);
          return rpcCall("robinhood", "eth_getCode", [addr, "latest"]).then(function (c2) {
            if (c2 && c2 !== "0x") return showEvmCollection("robinhood", addr, p.id);
            setStatus("No contract found at that address on Ethereum or Robinhood Chain.", "bad");
          });
        }).catch(function (e) { setStatus(e.message, "bad"); });
      }
      if (p.type === "slug") {
        var k = KNOWN[p.slug];
        if (k && k.platform === "opensea") return showEvmCollection(k.chain, k.contract, null, k.name);
        if (k && k.platform === "ordnet") { setPlatform("ordnet"); return Promise.resolve(showEegun()); }
        setStatus("OpenSea's API needs a private key and blocks browser lookups by collection name. Paste the collection's contract address (0x…) or an OpenSea item URL instead. Emi by Ogbe and Eye Floaters by Ogbe work by name.", "bad");
        return Promise.resolve();
      }
      setStatus("Couldn't understand that. Try a collection slug, an OpenSea URL, or a contract address 0x…", "bad");
      return Promise.resolve();
    }
    // ord.net
    var o = parseOrd(q);
    if (o.type === "collection") {
      if (KNOWN[o.slug] && KNOWN[o.slug].platform === "ordnet") { showEegun(); return Promise.resolve(); }
      if (KNOWN[o.slug]) { setPlatform("opensea"); return runLookup("opensea", o.slug); }
      setStatus("ord.net doesn't allow other websites to read its collection listings. Eegun by Ogbe is built in; for any other inscription, paste its inscription ID (64 hex characters + i0) or its inscription number.", "bad");
      return Promise.resolve();
    }
    if (o.type === "inscription") {
      setStatus("Loading inscription…");
      return resolveInscription(o.id).then(function (art) {
        ui.items = [{ key: "ord:" + o.id, label: art.name, thumb: thumbSrc(art), link: art.link, linkLabel: "ord.net ↗", load: function () { return Promise.resolve(art); } }];
        ui.title = "Inscription";
        renderGrid(true);
        setStatus("Found the inscription. Press Make Puzzle to play it.");
      }).catch(function (e) { setStatus(e.message, "bad"); });
    }
    if (o.type === "number") {
      setStatus("Looking up inscription " + o.number + "…");
      return inscriptionNumberToId(o.number).then(function (r) {
        return resolveInscription(r.id, "Inscription " + r.number, r.number);
      }).then(function (art) {
        ui.items = [{ key: "ord:" + o.number, label: art.name, thumb: thumbSrc(art), link: art.link, linkLabel: "ord.net ↗", load: function () { return Promise.resolve(art); } }];
        ui.title = "Inscription " + o.number;
        renderGrid(true);
        setStatus("Found inscription " + o.number + ". Press Make Puzzle to play it.");
      }).catch(function (e) { setStatus("Could not find inscription " + o.number + ". " + (e.message || ""), "bad"); });
    }
    setStatus("Couldn't understand that. Try an ord.net collection or inscription URL, an inscription ID, or a number.", "bad");
    return Promise.resolve();
  }

  function setPlatform(pf) {
    ui.platform = pf === "ordnet" ? "ordnet" : "opensea";
    Array.prototype.forEach.call(document.querySelectorAll("[data-platform]"), function (b) {
      var on = b.dataset.platform === ui.platform;
      b.classList.toggle("active", on);
      b.setAttribute("aria-checked", String(on));
    });
    $("nftQuery").placeholder = ui.platform === "opensea"
      ? "Slug, OpenSea URL, or 0x contract…"
      : "ord.net URL, inscription ID, or number…";
  }

  /* ---------------- gallery ---------------- */
  function buildGallery() {
    var wrap = $("samples");
    wrap.innerHTML = "";
    var list = window.OGBE_GALLERY || [];
    list.forEach(function (g) {
      var cell = document.createElement("div");
      cell.className = "sample-cell";
      var b = document.createElement("button");
      b.type = "button"; b.className = "sample"; b.dataset.sample = g.id;
      b.setAttribute("role", "option"); b.setAttribute("aria-selected", "false");
      b.title = g.piece + " · " + g.collection;
      var img = document.createElement("img");
      img.src = g.image; img.alt = g.piece + ", " + g.collection; img.loading = "eager";
      img.crossOrigin = "anonymous";
      b.appendChild(img);
      var lab = document.createElement("span");
      lab.innerHTML = "<b></b><small></small>";
      lab.querySelector("b").textContent = g.piece;
      lab.querySelector("small").textContent = g.collection;
      b.appendChild(lab);
      b.addEventListener("click", function () { loadGalleryPiece(g); });
      var a = document.createElement("a");
      a.className = "sample-link"; a.href = g.link; a.target = "_blank"; a.rel = "noopener";
      a.textContent = g.platform + " ↗";
      a.setAttribute("aria-label", "View " + g.piece + " on " + g.platform);
      cell.appendChild(b); cell.appendChild(a);
      wrap.appendChild(cell);
    });
  }

  function loadGalleryPiece(g) {
    $("sourceInfo").textContent = "Loading " + g.piece + "…";
    return loadImage(g.image).then(function (res) {
      if (!res) { $("sourceInfo").textContent = "Could not load " + g.piece + ". Check your connection."; return null; }
      App.useArtwork(res.img, res.w, res.h, g.piece + " · " + g.collection, g.id, res.cors);
      var info = $("sourceInfo");
      info.textContent = "";
      info.appendChild(document.createTextNode(g.piece + " · " + g.collection + " · " + res.w + " × " + res.h + " px · "));
      var a = document.createElement("a");
      a.href = g.link; a.target = "_blank"; a.rel = "noopener"; a.textContent = "View on " + g.platform + " ↗";
      info.appendChild(a);
      return res;
    });
  }

  function init() {
    App = window.PuzzlesByOgbe;
    if (!App) return;
    buildGallery();
    var first = (window.OGBE_GALLERY || [])[0];
    if (first) loadGalleryPiece(first);

    Array.prototype.forEach.call(document.querySelectorAll("[data-platform]"), function (b) {
      b.addEventListener("click", function () { setPlatform(b.dataset.platform); });
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-quick]"), function (b) {
      b.addEventListener("click", function () {
        var k = KNOWN[b.dataset.quick];
        if (!k) return;
        setPlatform(k.platform);
        $("nftQuery").value = b.dataset.quick;
        if (k.platform === "ordnet") showEegun();
        else showEvmCollection(k.chain, k.contract, null, k.name);
      });
    });
    $("nftSearchBtn").addEventListener("click", function () { runLookup(ui.platform, $("nftQuery").value); });
    $("nftQuery").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); runLookup(ui.platform, $("nftQuery").value); } });
    $("nftMoreBtn").addEventListener("click", function () { renderGrid(false); fillThumbs(); });
    setPlatform("opensea");

    App.nft = {
      runLookup: runLookup,
      resolveToken: resolveToken,
      resolveInscription: resolveInscription,
      loadImage: loadImage,
      showEegun: showEegun,
      loadGalleryPiece: loadGalleryPiece
    };
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
