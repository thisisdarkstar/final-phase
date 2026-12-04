// Runs inside the isolated preview iframe. The window can't read this document (different origin), so element
// probing happens here and the answers travel back by postMessage. Coordinates are the composition's own pixels:
// inside the iframe they are unscaled, which also fixes the old "big container" filter used in the parent.
(() => {
  const clip = (s, n) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
  const area = (el) => {
    const r = el.getBoundingClientRect();
    return r.width * r.height;
  };
  const describe = (el) => {
    const id = el.id ? `#${el.id}` : "";
    const cls = typeof el.className === "string" && el.className.trim() ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : "";
    const text = clip(el.innerText ?? el.textContent ?? "", 60);
    const src = el.getAttribute?.("src") ? ` src=${el.getAttribute("src").split("/").pop()}` : "";
    const comp = el.closest("[data-composition-id]")?.getAttribute("data-composition-id");
    return `<${el.tagName.toLowerCase()}${id}${cls}>${src}${text ? ` "${text}"` : ""}${comp && comp !== "main" ? ` (in ${comp})` : ""}`.slice(0, 160);
  };

  let handEnabled = false;
  let selected = null;
  let hud = null;
  let drag = null;

  function ensureSelectionCss() {
    if (document.getElementById("fp-bridge-style")) return;
    const st = document.createElement("style");
    st.id = "fp-bridge-style";
    st.textContent = `[data-fp-selected="1"] { outline: 2px dashed #ff5a36 !important; outline-offset: 2px; }`;
    document.head?.appendChild(st);
  }

  function ensureHud() {
    ensureSelectionCss();
    if (hud) return hud;
    hud = document.createElement("div");
    hud.style.cssText = "position:fixed;left:16px;top:16px;z-index:2147483647;background:#141418;color:#fff;border:1px solid #333;border-radius:10px;padding:10px 12px;font:12px/1.4 system-ui,sans-serif;display:none;gap:8px;align-items:center;box-shadow:0 12px 32px rgba(0,0,0,0.5)";
    hud.innerHTML = `<span id="fp-sel" style="font-family:monospace;color:#ffa657;max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"></span>
      <label>Color <input id="fp-col" type="color" style="width:24px;height:20px;border:0;background:none;cursor:pointer"></label>
      <label>Size <input id="fp-sz" type="number" min="8" max="240" style="width:52px;background:#222;color:#fff;border:1px solid #444;border-radius:4px;padding:2px 4px"></label>
      <input id="fp-txt" type="text" placeholder="Text" style="width:120px;background:#222;color:#fff;border:1px solid #444;border-radius:4px;padding:2px 6px">
      <button id="fp-save" style="background:#ff5a36;color:#fff;border:0;border-radius:6px;padding:4px 10px;cursor:pointer;font-weight:600">Apply</button>`;
    document.body.appendChild(hud);
    hud.addEventListener("pointerdown", (e) => e.stopPropagation());
    hud.querySelector("#fp-col").addEventListener("input", (e) => { if (selected) selected.style.color = e.target.value; });
    hud.querySelector("#fp-sz").addEventListener("input", (e) => { if (selected && e.target.value) selected.style.fontSize = `${e.target.value}px`; });
    hud.querySelector("#fp-txt").addEventListener("input", (e) => { if (selected && selected.children.length === 0) selected.textContent = e.target.value; });
    hud.querySelector("#fp-save").addEventListener("click", () => {
      if (!selected) return;
      const summary = `Hand-edit on ${describe(selected)}: style="${selected.getAttribute("style") || ""}"${selected.children.length === 0 ? ` text="${clip(selected.textContent, 120)}"` : ""}`;
      parent.postMessage({ source: "lite-preview", type: "hand-edit-apply", summary }, "*");
    });
    return hud;
  }

  document.addEventListener("pointerdown", (e) => {
    if (!handEnabled) return;
    if (hud && hud.contains(e.target)) return;
    const el = e.target;
    if (!el || el === document.documentElement || el === document.body) return;
    e.preventDefault();
    e.stopPropagation();
    if (selected) selected.removeAttribute("data-fp-selected");
    selected = el;
    selected.setAttribute("data-fp-selected", "1");
    const h = ensureHud();
    h.style.display = "flex";
    h.querySelector("#fp-sel").textContent = describe(el);
    const cs = getComputedStyle(el);
    h.querySelector("#fp-sz").value = Math.round(parseFloat(cs.fontSize) || 16);
    h.querySelector("#fp-txt").value = el.children.length === 0 ? el.textContent : "";
    const m = /translate\(([-.\d]+)px,\s*([-.\d]+)px\)/.exec(el.style.transform || "");
    drag = { x0: e.clientX, y0: e.clientY, tx: m ? parseFloat(m[1]) : 0, ty: m ? parseFloat(m[2]) : 0 };
  }, true);

  document.addEventListener("pointermove", (e) => {
    if (!handEnabled || !drag || !selected) return;
    const dx = Math.round(e.clientX - drag.x0);
    const dy = Math.round(e.clientY - drag.y0);
    selected.style.transform = `translate(${drag.tx + dx}px, ${drag.ty + dy}px)`;
  }, true);

  document.addEventListener("pointerup", () => (drag = null), true);

  window.addEventListener("message", (ev) => {
    const d = ev.data;
    if (!d || d.source !== "lite-parent") return;
    if (d.type === "hand-edit") {
      handEnabled = !!d.enabled;
      if (!handEnabled) {
        if (selected) selected.removeAttribute("data-fp-selected");
        selected = null;
        if (hud) hud.style.display = "none";
      }
      return;
    }
    if (d.type !== "probe-elements" || !d.box) return;
    const box = d.box;
    const frameArea = document.documentElement.clientWidth * document.documentElement.clientHeight * 0.85;
    const hits = new Map();
    for (let i = 0; i < 5; i++) {
      for (let j = 0; j < 5; j++) {
        let els = [];
        try {
          els = document.elementsFromPoint(box.x + (box.w * (i + 0.5)) / 5, box.y + (box.h * (j + 0.5)) / 5);
        } catch {}
        for (const el of els) {
          if (el === document.documentElement || el === document.body || area(el) > frameArea) continue;
          const cs = getComputedStyle(el);
          if (cs.visibility === "hidden" || Number(cs.opacity) === 0) continue;
          hits.set(el, (hits.get(el) ?? 0) + 1);
        }
      }
    }
    const elements = [...hits.entries()]
      .sort((a, b) => b[1] - a[1] || area(a[0]) - area(b[0]))
      .slice(0, 6)
      .map(([el]) => describe(el));
    try {
      parent.postMessage({ source: "lite-preview", type: "probe-elements", id: d.id, elements }, "*");
    } catch {}
  });
})();
