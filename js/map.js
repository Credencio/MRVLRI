/* Mapa de distritos coloridos pela classe do LRI geral (SVG, sem bibliotecas externas) */
(function () {
  const CFG = window.LRI_CONFIG, C = window.LRI_CATALOG, L = window.LRI, I = window.I18N, D = window.DASH;
  const t = I.t, $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const GREY = "#d9d6ca", NS = "http://www.w3.org/2000/svg";
  const FEATS = window.LRI_DISTRICTS || [];
  const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[_\-]+/g, " ").replace(/\s+/g, " ").trim();
  const stripCity = (s) => norm(s).replace(/^cidade (de |da |do )?/, "");
  const NON_DISTRICT = new Set(["ilha licom", "ilha risunodo", "lago niassa"]);

  // projecção simples (equirectangular corrigida pela latitude média)
  const K = Math.cos(17 * Math.PI / 180);
  const px = (lon) => lon * K, py = (lat) => -lat;
  FEATS.forEach((f) => {
    f.key = norm(f.d); f.ckey = stripCity(f.d); f.pkey = stripCity(f.p);
    f.skip = NON_DISTRICT.has(f.key);
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    f.path = f.r.map((ring) => "M" + ring.map(([lo, la], i) => {
      const x = px(lo), y = py(la); if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      return x.toFixed(3) + " " + y.toFixed(3);
    }).join("L") + "Z").join("");
    f.bb = [x0, y0, x1, y1];
  });

  const M = { sel: null, items: [], fmap: new Map(), vb: null, pts: true, pr: [], noGps: 0, base: null, view: null, baseKey: "", full: null };
  const dName = (f) => f.d.replace(/_/g, " ").toLowerCase().replace(/(^|\s|-)\S/g, (c) => c.toUpperCase()).replace(/\b(De|Da|Do)\b/g, (c) => c.toLowerCase());

  // liga cada distrito dos dados (nome da camada) a uma feição do shapefile
  function findFeat(district, province) {
    const k = norm(district), ck = stripCity(district), pk = stripCity(province);
    const c = FEATS.filter((f) => !f.skip && (f.key === k || f.ckey === ck));
    if (!c.length) return null;
    return c.find((f) => f.pkey === pk) || c[0];
  }

  function compute() {
    const S = D.S, yr = S.filters.year;
    const recs = (D.visible ? D.visible() : S.valid).filter((r) => r.ind && (!yr || String(r.year) === String(yr)));
    const groups = new Map();
    recs.forEach((r) => { if (!r.district) return; const k = r.district + "|" + (r.province || ""); (groups.get(k) || groups.set(k, []).get(k)).push(r); });
    const byFeat = new Map(); const unmatched = [];
    groups.forEach((rs) => {
      const f = findFeat(rs[0].district, rs[0].province);
      if (!f) { unmatched.push(rs[0].district); return; }
      const m = L.calc(rs);
      byFeat.set(f, { f, name: rs[0].district, province: rs[0].province || dName({ d: f.p }), lri: m.lri, cls: m.cls, n: m.n, pillars: m.pillars.map((p) => ({ id: p.pillar.id, score: p.score, cls: p.cls })) });
    });
    M.byFeat = byFeat; M.unmatched = unmatched;
    M.items = [...byFeat.values()].filter((x) => x.lri != null).sort((a, b) => b.lri - a.lri);
  }

  function bounds(feats) {
    let b = [1e9, 1e9, -1e9, -1e9];
    feats.forEach((f) => { b = [Math.min(b[0], f.bb[0]), Math.min(b[1], f.bb[1]), Math.max(b[2], f.bb[2]), Math.max(b[3], f.bb[3])]; });
    return b;
  }

  function svgMarkup(sel) {
    const prov = D.S.filters.province;
    const pk = prov ? stripCity(prov) : "";
    // com província seleccionada: faz zoom aos distritos dessa província (por dados ou por shapefile)
    let focus = FEATS.filter((f) => !f.skip);
    M.full = bounds(focus);
    if (pk) {
      const f2 = focus.filter((f) => f.pkey === pk);
      if (f2.length) focus = f2;
    }
    // com distrito seleccionado (filtro): faz zoom a esse distrito
    if (D.S.filters.district && sel && M.byFeat.get(sel)) focus = [sel];
    const b = bounds(focus), pad = focus.length === 1 ? Math.max(0.08, 0.08 * Math.max(b[2] - b[0], b[3] - b[1])) : 0.15;
    const vb = [b[0] - pad, b[1] - pad, b[2] - b[0] + 2 * pad, b[3] - b[1] + 2 * pad];
    M.vb = vb; M.base = vb.slice();
    // o zoom manual mantém-se enquanto o enquadramento base não muda (ex.: ao ligar/desligar os pontos)
    const key = vb.map((v) => v.toFixed(3)).join(" ");
    if (M.baseKey !== key || !M.view) { M.baseKey = key; M.view = vb.slice(); }
    const inFocus = new Set(focus);
    const body = FEATS.filter((f) => !f.skip).map((f) => {
      const d = M.byFeat.get(f), has = d && d.lri != null, fill = has ? L.classColor(d.cls) : GREY;
      const dim = !inFocus.has(f);
      const cls = "md" + (has ? " has" : "") + (sel === f ? " sel" : "") + (dim ? " dim" : "");
      return `<path class="${cls}" data-i="${FEATS.indexOf(f)}" d="${f.path}" fill="${fill}" fill-rule="evenodd"/>`;
    }).join("");
    return { vb: M.view, markup: body + pointsMarkup() };
  }

  // pontos de recolha (geometria do campo location_gps); seguem os filtros do painel (D.S.tableRecs)
  const ptRad = () => { const r = Math.max(M.base[2] * 0.004, 0.012) * Math.pow(M.view[2] / M.base[2], 0.8); return [r, r * 0.25]; };
  function pointsMarkup() {
    const recs = (D.S.tableRecs || []);
    M.pr = recs.filter((r) => r.lat != null && r.lon != null);
    M.noGps = recs.length - M.pr.length;
    if (!M.pts || !M.pr.length) return "";
    const [rad, sw] = ptRad();
    return `<g class="mpts">` + M.pr.map((r, i) => `<circle class="mp" data-p="${i}" cx="${px(r.lon).toFixed(4)}" cy="${py(r.lat).toFixed(4)}" r="${rad.toFixed(4)}" fill="${r.cls ? L.classColor(r.cls) : "#555"}" stroke="#fff" stroke-width="${sw.toFixed(4)}"/>`).join("") + `</g>`;
  }
  const bringFront = (p) => { if (!p || !p.parentNode) return; const g = p.parentNode.querySelector(".mpts"); if (g) p.parentNode.insertBefore(p, g); else p.parentNode.appendChild(p); };
  const unit = (r) => (r.sub && r.sub.unit ? " " + r.sub.unit : "");
  function ptHtml(r) {
    return `<b>${esc(r.ind ? I.pick(r.ind) : r.indicatorRaw)}</b><span class="mt-p">${esc(r.sub ? I.pick(r.sub) : r.subRaw)}</span>`
      + `<div class="mt-r"><span>${esc(t("value"))}</span><b>${r.value == null ? "–" : f2(r.value)}${esc(unit(r))}</b></div>`
      + (r.cls ? `<div class="mt-l"><i style="background:${L.classColor(r.cls)}"></i>${esc(t(r.cls))}</div>` : "")
      + `<div class="mt-n">${esc(r.district)}${r.institution ? " · " + esc(r.institution) : ""}<br>${esc(I.fmtDate(r.collectDate))}<br>${r.lat.toFixed(5)}, ${r.lon.toFixed(5)}</div>`;
  }

  const pName = (id) => I.pick(C.PILLARS.find((p) => p.id === id));
  const f2 = (n) => I.fmt(n, 2);

  function tipHtml(f) {
    const d = M.byFeat.get(f);
    let h = `<b>${esc(d ? d.name : dName(f))}</b><span class="mt-p">${esc(dName({ d: f.p }))}</span>`;
    if (!d || d.lri == null) return h + `<div class="mt-n">${esc(t("mapNoData"))}</div>`;
    h += `<div class="mt-l"><i style="background:${L.classColor(d.cls)}"></i>LRI ${f2(d.lri)} · ${esc(t(d.cls))}</div>`;
    h += d.pillars.map((p) => `<div class="mt-r"><span>${esc(pName(p.id))}</span><b>${p.score == null ? "–" : f2(p.score)}</b></div>`).join("");
    return h + `<div class="mt-n">${esc(t("mapRecords"))}: ${d.n}</div>`;
  }

  function cardHtml(f) {
    if (!f) return `<p class="mp-hint">${esc(t("mapHint"))}</p>`;
    const d = M.byFeat.get(f);
    let h = `<div class="mc-t">${esc(d ? d.name : dName(f))}<small>${esc(dName({ d: f.p }))}</small></div>`;
    if (!d || d.lri == null) return h + `<p class="mp-hint">${esc(t("mapNoData"))}</p>`;
    h += `<div class="mc-lri" style="background:${L.classColor(d.cls)};color:${d.cls === "moderate" || d.cls === "good" ? "#1d2a24" : "#fff"}"><span>LRI</span><b>${f2(d.lri)}</b><em>${esc(t(d.cls))}</em></div>`;
    h += `<div class="mc-pil">` + d.pillars.map((p) => `<div><span>${esc(pName(p.id))}</span><b style="color:${p.score == null ? "#888" : L.classColor(p.cls)}">${p.score == null ? "–" : f2(p.score)}</b></div>`).join("") + `</div>`;
    return h + `<div class="mc-n">${esc(t("mapRecords"))}: ${d.n}</div>`;
  }

  function listHtml() {
    const prov = D.S.filters.province;
    let items = M.items; if (prov) items = items.filter((x) => stripCity(x.province) === stripCity(prov));
    if (!items.length) return `<p class="mp-hint">${esc(t("mapNoData"))}</p>`;
    return items.map((x) => `<button type="button" class="ml-i${M.sel === x.f ? " on" : ""}" data-i="${FEATS.indexOf(x.f)}"><i style="background:${L.classColor(x.cls)}"></i><span>${esc(x.name)}</span><b>${f2(x.lri)}</b></button>`).join("");
  }

  function legendHtml() {
    return CFG.classes.slice().reverse().map((c) => `<li><i style="background:${c.color}"></i>${esc(t(c.key))}</li>`).join("") + `<li><i style="background:${GREY}"></i>${esc(t("mapNoData"))}</li>` + (M.pts && M.pr.length ? `<li><i class="dot"></i>${esc(t("ptLegend"))}</li>` : "");
  }

  function select(f) {
    M.sel = f; $("map-card").innerHTML = cardHtml(f);
    document.querySelectorAll("#map-svg .md").forEach((p) => p.classList.toggle("sel", FEATS[+p.dataset.i] === f));
    document.querySelectorAll("#map-list .ml-i").forEach((b) => b.classList.toggle("on", FEATS[+b.dataset.i] === f));
    const on = document.querySelector("#map-list .ml-i.on"); if (on && on.scrollIntoView) { const l = $("map-list"); l.scrollTop = on.offsetTop - l.offsetTop - 40; }
    bringFront(document.querySelector("#map-svg .md.sel"));
  }

  // dimensiona o SVG com largura/altura explícitas (alguns telemóveis não calculam bem height:auto em SVG)
  function fit() {
    const host = $("map-svg"), svg = host && host.firstElementChild; if (!svg || !M.vb) return;
    const avail = host.clientWidth || (host.parentElement && host.parentElement.clientWidth) || window.innerWidth - 60;
    const aspect = M.vb[2] / M.vb[3], maxH = window.innerWidth <= 860 ? 520 : Math.max(740, window.innerHeight - 100);
    let h = Math.min(maxH, avail / aspect), w = h * aspect;
    if (w > avail) { w = avail; h = w / aspect; }
    svg.setAttribute("width", Math.round(w)); svg.setAttribute("height", Math.round(h));
    svg.style.width = Math.round(w) + "px"; svg.style.height = Math.round(h) + "px";
  }

  function render() {
    const host = $("map-svg"); if (!host || !FEATS.length || !D.S.valid) return;
    compute();
    const dsel = D.S.filters.district;
    if (dsel) { const hit = [...M.byFeat.values()].find((x) => x.name === dsel); M.sel = hit ? hit.f : M.sel; }
    else if (M.sel && M.byFeat.get(M.sel)) M.sel = null;
    const s = svgMarkup(M.sel);
    host.innerHTML = `<svg viewBox="${s.vb.map((v) => v.toFixed(3)).join(" ")}" xmlns="${NS}" role="img" aria-label="${esc(t("mapTitle"))}" preserveAspectRatio="xMidYMid meet">${s.markup}</svg>`;
    fit(); applyView(M.view.slice());
    $("map-legend").innerHTML = legendHtml();
    $("map-list").innerHTML = listHtml();
    $("map-card").innerHTML = cardHtml(M.sel);
    const un = $("map-note"); un.textContent = (M.unmatched.length ? t("mapUnmatched") + " " + [...new Set(M.unmatched)].join(", ") + ". " : "") + (M.pr.length || M.noGps ? t("mapPointsN") + " " + M.pr.length + (M.noGps ? " (" + M.noGps + " " + t("mapNoGps") + ")" : "") : "");
    bringFront(document.querySelector("#map-svg .md.sel"));
  }

  // ---- zoom manual (botões, Ctrl + roda do rato, arrastar para deslocar) ----
  const svgEl = () => document.querySelector("#map-svg svg");
  const maxW = () => {
    const b = M.full, pad = 0.15, a = M.base[2] / M.base[3];
    return Math.max(M.base[2], b[2] - b[0] + 2 * pad, (b[3] - b[1] + 2 * pad) * a);
  };
  function applyView(v) {
    const b = M.full, svg = svgEl(); if (!svg || !b) return;
    const w = Math.min(Math.max(v[2], M.base[2] / 300), maxW()), h = w * M.base[3] / M.base[2];
    // mantém o centro dentro da área do mapa
    const cx = Math.min(Math.max(v[0] + v[2] / 2, b[0]), b[2]), cy = Math.min(Math.max(v[1] + v[3] / 2, b[1]), b[3]);
    M.view = [cx - w / 2, cy - h / 2, w, h];
    svg.setAttribute("viewBox", M.view.map((n) => n.toFixed(3)).join(" "));
    const [rad, sw] = ptRad();
    svg.querySelectorAll(".mp").forEach((c) => { c.setAttribute("r", rad.toFixed(4)); c.setAttribute("stroke-width", sw.toFixed(4)); });
    const zoomed = M.view[2] < M.base[2] * 0.999;
    svg.style.touchAction = zoomed ? "none" : "auto";
    svg.style.cursor = zoomed ? "grab" : "";
    const bt = (id) => document.getElementById(id);
    if (bt("mz-in")) { bt("mz-in").disabled = M.view[2] <= M.base[2] / 300 * 1.001; bt("mz-out").disabled = M.view[2] >= maxW() * 0.999; bt("mz-reset").hidden = !(Math.abs(M.view[0] - M.base[0]) > 1e-3 || Math.abs(M.view[1] - M.base[1]) > 1e-3 || Math.abs(M.view[2] - M.base[2]) > 1e-3); }
  }
  function zoomBy(f, cx, cy) {
    const v = M.view; if (cx == null) { cx = v[0] + v[2] / 2; cy = v[1] + v[3] / 2; }
    const w = Math.min(Math.max(v[2] * f, M.base[2] / 300), maxW()), k = w / v[2];
    applyView([cx - (cx - v[0]) * k, cy - (cy - v[1]) * k, w, v[3] * k]);
  }
  const toMap = (e) => { const r = svgEl().getBoundingClientRect(); return [M.view[0] + (e.clientX - r.left) / r.width * M.view[2], M.view[1] + (e.clientY - r.top) / r.height * M.view[3]]; };
  const lbl = (k, d) => { const v = t(k); return v && v !== k ? v : d; };
  function bindZoom() {
    const wrap = $("map-svg").parentElement, host = $("map-svg"); if (!wrap || $("map-zoom")) return;
    const box = document.createElement("div"); box.id = "map-zoom"; box.className = "map-zoom"; box.title = "Ctrl + roda do rato / Ctrl + scroll";
    const mk = (id, txt, key, def) => `<button type="button" id="${id}" aria-label="${esc(lbl(key, def))}" title="${esc(lbl(key, def))}">${txt}</button>`;
    box.innerHTML = mk("mz-in", "+", "mapZoomIn", "Aumentar zoom") + mk("mz-out", "−", "mapZoomOut", "Diminuir zoom") + mk("mz-reset", "⟲", "mapZoomReset", "Repor vista");
    wrap.appendChild(box);
    $("mz-in").addEventListener("click", () => zoomBy(0.6));
    $("mz-out").addEventListener("click", () => zoomBy(1 / 0.6));
    $("mz-reset").addEventListener("click", () => applyView(M.base.slice()));
    host.addEventListener("wheel", (e) => {
      if (!(e.ctrlKey || e.metaKey) || !svgEl()) return;
      e.preventDefault(); const [cx, cy] = toMap(e); zoomBy(e.deltaY < 0 ? 0.8 : 1.25, cx, cy);
    }, { passive: false });
    // arrastar para deslocar (só quando há zoom)
    let drag = null, moved = false;
    host.addEventListener("pointerdown", (e) => {
      if (e.button > 0 || !svgEl() || M.view[2] >= M.base[2] * 0.999) return;
      drag = { x: e.clientX, y: e.clientY, v: M.view.slice(), id: e.pointerId }; moved = false;
    });
    host.addEventListener("pointermove", (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!moved && Math.hypot(dx, dy) < 5) return;
      if (!moved) { moved = true; try { host.setPointerCapture(e.pointerId); } catch (_) {} svgEl().style.cursor = "grabbing"; $("map-tip").hidden = true; }
      const r = svgEl().getBoundingClientRect();
      applyView([drag.v[0] - dx / r.width * drag.v[2], drag.v[1] - dy / r.height * drag.v[3], drag.v[2], drag.v[3]]);
    });
    const end = () => { if (drag && moved && svgEl()) svgEl().style.cursor = "grab"; drag = null; };
    host.addEventListener("pointerup", end); host.addEventListener("pointercancel", end);
    host.addEventListener("click", (e) => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
  }

  // clique: filtra o resto do painel pelo distrito (se tiver dados) e mostra o cartão
  function pick(f) {
    const d = M.byFeat.get(f);
    if (d && d.lri != null && d.name) { if (D.S.filters.district !== d.name) { M.sel = f; } D.toggleFilter("district", d.name); }
    else select(M.sel === f ? null : f);
  }

  function bind() {
    const host = $("map-svg"), tip = $("map-tip"); if (!host) return;
    const move = (e) => {
      const r = host.getBoundingClientRect(); let x = e.clientX - r.left + 14, y = e.clientY - r.top + 14;
      tip.style.left = Math.min(x, r.width - 190) + "px"; tip.style.top = Math.min(y, r.height - 20) + "px";
    };
    host.addEventListener("mousemove", (e) => {
      const q = e.target.closest && e.target.closest(".mp");
      if (q && M.pr[+q.dataset.p]) { tip.innerHTML = ptHtml(M.pr[+q.dataset.p]); tip.hidden = false; move(e); return; }
      const p = e.target.closest && e.target.closest(".md");
      if (!p) { tip.hidden = true; return; }
      tip.innerHTML = tipHtml(FEATS[+p.dataset.i]); tip.hidden = false; move(e);
    });
    host.addEventListener("mouseleave", () => (tip.hidden = true));
    host.addEventListener("click", (e) => {
      const q = e.target.closest && e.target.closest(".mp");
      if (q && M.pr[+q.dataset.p]) { $("map-card").innerHTML = `<div class="mc-t">${ptHtml(M.pr[+q.dataset.p])}</div>`; return; }
      const p = e.target.closest && e.target.closest(".md"); if (!p) return;
      pick(FEATS[+p.dataset.i]);
    });
    const tg = $("map-pts-toggle"); if (tg) tg.addEventListener("change", () => { M.pts = tg.checked; render(); });
    $("map-list").addEventListener("click", (e) => {
      const b = e.target.closest(".ml-i"); if (b) pick(FEATS[+b.dataset.i]);
    });
  }

  // imagem do mapa para o PDF (SVG -> PNG)
  function image(px_w) {
    return new Promise((res) => {
      const svg = document.querySelector("#map-svg svg"); if (!svg) return res(null);
      const vb = M.vb, w = px_w || 700, h = Math.round((w * vb[3]) / vb[2]);
      const clone = svg.cloneNode(true); clone.setAttribute("width", w); clone.setAttribute("height", h); clone.style.aspectRatio = "";
      clone.querySelectorAll(".mp").forEach((p) => p.removeAttribute("class"));
      clone.querySelectorAll(".md").forEach((p) => { p.setAttribute("stroke", "#fff"); p.setAttribute("stroke-width", "0.012"); p.removeAttribute("class"); });
      const data = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(clone));
      const im = new Image();
      im.onload = () => { try { const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, w, h); x.drawImage(im, 0, 0, w, h); res({ url: c.toDataURL("image/jpeg", 0.92), w, h }); } catch (e) { res(null); } };
      im.onerror = () => res(null); im.src = data;
    });
  }

  window.LRI_MAP = { render, image, items: () => M.items };
  bind(); bindZoom();
  window.addEventListener("lri-render", render);
  let rt; window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(fit, 120); });
  window.addEventListener("orientationchange", () => setTimeout(fit, 200));
  if (window.ResizeObserver && $("map-svg")) new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(fit, 60); }).observe($("map-svg"));
})();
