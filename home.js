// Home do Estagia: campo de blocos, heatmap do ano, demonstrações e cadeado.
// Nada aqui chama servidor nenhum: o site não rastreia.
(() => {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const finePointer = window.matchMedia("(pointer: fine)").matches;

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const smooth = (a, b, v) => {
    const t = clamp((v - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const hash = (x, y) => {
    let h = (x * 374761393 + y * 668265263) | 0;
    h = (h ^ (h >>> 13)) * 1274126177;
    return (((h ^ (h >>> 16)) >>> 0) % 10000) / 10000;
  };
  const rng = (seed) => () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const onView = (el, cb, threshold = 0.3) => {
    if (!("IntersectionObserver" in window)) {
      cb(true);
      return;
    }
    new IntersectionObserver(
      (entries) => entries.forEach((e) => cb(e.isIntersecting)),
      { threshold },
    ).observe(el);
  };

  /* ---------------------------------------------------------------
     Campo de blocos: a grade do heatmap como cenário vivo.
     Ambiente = atividade espalhada; onda = faixa diagonal que passa;
     cursor = rastro; clique = onda circular; entrada = anel do centro.
     --------------------------------------------------------------- */
  class Field {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.host = canvas.closest("[data-field-host]");
      const ink = canvas.classList.contains("field-ink");
      this.rgb = ink ? "10,14,9" : "198,242,78";
      this.amp = ink ? 0.85 : 1;
      this.introFrom = canvas.dataset.field === "hero" ? [0.74, 0.5] : [0.5, 0.5];
      this.pointer = { x: -999, y: -999 };
      this.ripples = [];
      this.t0 = performance.now();
      this.last = this.t0;
      this.visible = false;
      this.raf = 0;

      this.resize();
      new ResizeObserver(() => this.resize()).observe(this.host);

      if (reduce) {
        this.draw(2.6);
        return;
      }
      onView(this.host, (v) => {
        this.visible = v;
        if (v) this.start();
      }, 0.01);
      document.addEventListener("visibilitychange", () => {
        if (!document.hidden && this.visible) this.start();
      });

      this.host.addEventListener("pointermove", (e) => {
        const r = this.host.getBoundingClientRect();
        this.pointer.x = e.clientX - r.left;
        this.pointer.y = e.clientY - r.top;
        this.touch(this.pointer.x, this.pointer.y, 130);
      });
      this.host.addEventListener("pointerleave", () => {
        this.pointer.x = this.pointer.y = -999;
      });
      this.host.addEventListener("pointerdown", (e) => {
        const r = this.host.getBoundingClientRect();
        const x = e.clientX - r.left;
        const y = e.clientY - r.top;
        this.ripples.push({ x, y, t: performance.now() });
        this.touch(x, y, 150);
      });
    }

    resize() {
      const r = this.host.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.w = Math.max(1, r.width);
      this.h = Math.max(1, r.height);
      this.canvas.width = Math.round(this.w * dpr);
      this.canvas.height = Math.round(this.h * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const small = this.w < 640;
      this.size = small ? 15 : 22;
      this.gap = small ? 2 : 3;
      this.step = this.size + this.gap;
      this.cols = Math.ceil(this.w / this.step) + 1;
      this.rows = Math.ceil(this.h / this.step) + 1;
      const n = this.cols * this.rows;
      this.heat = new Float32Array(n);
      this.ambient = new Float32Array(n);
      for (let y = 0; y < this.rows; y++) {
        for (let x = 0; x < this.cols; x++) {
          const bias = 0.35 + 0.65 * (x / this.cols);
          this.ambient[y * this.cols + x] = Math.pow(hash(x, y), 3) * 0.42 * bias;
        }
      }
      this.computeMask();
      if (reduce) this.draw(2.6);
    }

    computeMask() {
      const hr = this.host.getBoundingClientRect();
      const rects = [...this.host.querySelectorAll("[data-field-mask]")].map((el) => {
        const r = el.getBoundingClientRect();
        return { l: r.left - hr.left, t: r.top - hr.top, r: r.right - hr.left, b: r.bottom - hr.top };
      });
      this.mask = new Float32Array(this.cols * this.rows).fill(1);
      for (let y = 0; y < this.rows; y++) {
        for (let x = 0; x < this.cols; x++) {
          const cx = x * this.step + this.size / 2;
          const cy = y * this.step + this.size / 2;
          let m = 1;
          for (const r of rects) {
            const dx = Math.max(r.l - 18 - cx, 0, cx - (r.r + 18));
            const dy = Math.max(r.t - 12 - cy, 0, cy - (r.b + 12));
            m = Math.min(m, 0.16 + 0.84 * smooth(0, 120, Math.hypot(dx, dy)));
          }
          this.mask[y * this.cols + x] = m;
        }
      }
    }

    touch(px, py, radius) {
      const c0 = Math.max(0, Math.floor((px - radius) / this.step));
      const c1 = Math.min(this.cols - 1, Math.ceil((px + radius) / this.step));
      const r0 = Math.max(0, Math.floor((py - radius) / this.step));
      const r1 = Math.min(this.rows - 1, Math.ceil((py + radius) / this.step));
      for (let y = r0; y <= r1; y++) {
        for (let x = c0; x <= c1; x++) {
          const d = Math.hypot(x * this.step + this.size / 2 - px, y * this.step + this.size / 2 - py);
          if (d > radius) continue;
          const f = Math.pow(1 - d / radius, 1.5);
          const i = y * this.cols + x;
          if (f > this.heat[i]) this.heat[i] = f;
        }
      }
    }

    start() {
      if (this.raf || reduce) return;
      this.last = performance.now();
      const loop = (now) => {
        this.raf = 0;
        if (!this.visible || document.hidden) return;
        const dt = Math.min(0.05, (now - this.last) / 1000);
        this.last = now;
        this.advance(dt, now);
        this.draw((now - this.t0) / 1000);
        this.raf = requestAnimationFrame(loop);
      };
      this.raf = requestAnimationFrame(loop);
    }

    advance(dt, now) {
      const decay = Math.pow(0.5, dt / 0.5);
      for (let i = 0; i < this.heat.length; i++) this.heat[i] *= decay;
      this.ripples = this.ripples.filter((r) => now - r.t < 1700);
      for (const r of this.ripples) {
        const age = (now - r.t) / 1000;
        const radius = age * 640;
        const life = 1 - age / 1.7;
        const c0 = Math.max(0, Math.floor((r.x - radius - 60) / this.step));
        const c1 = Math.min(this.cols - 1, Math.ceil((r.x + radius + 60) / this.step));
        const r0 = Math.max(0, Math.floor((r.y - radius - 60) / this.step));
        const r1 = Math.min(this.rows - 1, Math.ceil((r.y + radius + 60) / this.step));
        for (let y = r0; y <= r1; y++) {
          for (let x = c0; x <= c1; x++) {
            const d = Math.hypot(x * this.step - r.x, y * this.step - r.y);
            const band = 1 - Math.abs(d - radius) / 64;
            if (band <= 0) continue;
            const i = y * this.cols + x;
            const v = band * life;
            if (v > this.heat[i]) this.heat[i] = v;
          }
        }
      }
    }

    draw(t) {
      const { ctx, cols, rows, step, size } = this;
      ctx.clearRect(0, 0, this.w, this.h);
      const buckets = 7;
      const paths = Array.from({ length: buckets }, () => new Path2D());
      const introR = t * 1150;
      const ix = this.introFrom[0] * this.w;
      const iy = this.introFrom[1] * this.h;
      const rad = size * 0.2;
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const i = y * cols + x;
          const px = x * step;
          const py = y * step;
          const wave = Math.pow(0.5 + 0.5 * Math.sin(x * 0.16 + y * 0.11 - t * 1.05), 9);
          const wave2 = Math.pow(0.5 + 0.5 * Math.sin(-x * 0.09 + y * 0.17 - t * 0.6 + 2), 14);
          let v = this.ambient[i] + wave * 0.78 + wave2 * 0.45;
          if (t < 3) {
            const d = Math.hypot(px - ix, py - iy);
            v = Math.max(v, Math.max(0, 1 - Math.abs(d - introR) / 190) * 0.95);
          }
          const m = this.mask[i];
          v = Math.max(v * m, this.heat[i] * (0.55 + 0.45 * m));
          const b = Math.min(buckets - 1, Math.floor(clamp(v, 0, 1) * buckets));
          if (typeof paths[b].roundRect === "function") {
            paths[b].roundRect(px, py, size, size, rad);
          } else {
            paths[b].rect(px, py, size, size);
          }
        }
      }
      for (let b = 0; b < buckets; b++) {
        const a = (0.06 + (b / (buckets - 1)) * 0.94) * this.amp;
        ctx.fillStyle = `rgba(${this.rgb},${a.toFixed(3)})`;
        ctx.fill(paths[b]);
      }
    }
  }

  document.querySelectorAll("canvas[data-field]").forEach((c) => new Field(c));

  /* ---------------------------------------------------------------
     Inclinação do aparelho do topo, seguindo o cursor.
     --------------------------------------------------------------- */
  const tilt = document.querySelector("[data-tilt]");
  const hero = document.querySelector("#inicio");
  if (tilt && hero && finePointer && !reduce) {
    hero.addEventListener("pointermove", (e) => {
      const r = hero.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5;
      const y = (e.clientY - r.top) / r.height - 0.5;
      tilt.style.setProperty("--ry", `${(x * 16).toFixed(2)}deg`);
      tilt.style.setProperty("--rx", `${(-y * 10).toFixed(2)}deg`);
    });
    hero.addEventListener("pointerleave", () => {
      tilt.style.setProperty("--ry", "0deg");
      tilt.style.setProperty("--rx", "0deg");
    });
  }

  /* ---------------------------------------------------------------
     Blocos que acendem sob o cursor nos cartões.
     --------------------------------------------------------------- */
  document.querySelectorAll("[data-spot]").forEach((tile) => {
    tile.addEventListener("pointermove", (e) => {
      const r = tile.getBoundingClientRect();
      tile.style.setProperty("--mx", `${e.clientX - r.left}px`);
      tile.style.setProperty("--my", `${e.clientY - r.top}px`);
    });
  });

  /* ---------------------------------------------------------------
     Heatmap do ano (dados de exemplo, gerados aqui).
     --------------------------------------------------------------- */
  const grid = document.querySelector("[data-heat]");
  if (grid) {
    const monthsEl = document.querySelector("[data-heat-months]");
    const tip = document.querySelector("[data-heat-tip]");
    const card = grid.closest(".heat-card");
    const weeks = window.innerWidth < 640 ? 27 : 53;
    const rand = rng(11);
    const months = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
    const days = ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"];
    const hoursByLevel = [0, 1.5, 3.5, 6, 8];
    const first = new Date(2026, 0, 5);
    first.setDate(first.getDate() + (53 - weeks) * 7);
    grid.style.setProperty("--cols", weeks);

    let totalHours = 0;
    let activeDays = 0;
    let peak = 0;
    let lastMonth = -1;
    const frag = document.createDocumentFragment();

    for (let w = 0; w < weeks; w++) {
      let weekHours = 0;
      const abs = w + (53 - weeks);
      const recess = abs % 26 === 21 || abs % 26 === 22;
      const busy = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(abs * 0.33 + 1));
      for (let d = 0; d < 7; d++) {
        const date = new Date(first);
        date.setDate(first.getDate() + w * 7 + d);
        let level = 0;
        const weekend = d >= 5;
        const p = recess ? 0.05 : weekend ? 0.1 : 0.9;
        if (rand() < p) {
          const r = rand() * busy;
          level = r > 0.72 ? 4 : r > 0.46 ? 3 : r > 0.22 ? 2 : 1;
        }
        const hours = hoursByLevel[level];
        weekHours += hours;
        totalHours += hours;
        if (level) activeDays++;
        if (d === 0 && date.getMonth() !== lastMonth) {
          lastMonth = date.getMonth();
          if (w / weeks < 0.93) {
            const label = document.createElement("span");
            label.textContent = months[lastMonth];
            label.style.left = `${(w / weeks) * 100}%`;
            monthsEl.appendChild(label);
          }
        }
        const cell = document.createElement("i");
        cell.className = "hm-cell";
        cell.dataset.l = String(level);
        cell.dataset.tip = `${days[d]}, ${date.getDate()} ${months[date.getMonth()]} · ${
          hours ? `${String(hours).replace(".", ",")}h` : "sem registro"
        }`;
        cell.style.setProperty("--d", `${w * 16 + d * 30}ms`);
        frag.appendChild(cell);
      }
      peak = Math.max(peak, weekHours);
    }
    grid.appendChild(frag);

    const values = { hours: Math.round(totalHours), days: activeDays, peak: Math.round(peak) };
    const counters = [...document.querySelectorAll("[data-count]")];
    const count = () => {
      const t0 = performance.now();
      const tick = (now) => {
        const k = clamp((now - t0) / 1500, 0, 1);
        const e = 1 - Math.pow(1 - k, 3);
        counters.forEach((el) => {
          el.textContent = Math.round(values[el.dataset.count] * e).toLocaleString("pt-BR");
        });
        if (k < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    };

    if (reduce) {
      grid.classList.add("is-filled");
      counters.forEach((el) => (el.textContent = values[el.dataset.count].toLocaleString("pt-BR")));
    } else {
      let done = false;
      onView(card, (v) => {
        if (!v || done) return;
        done = true;
        grid.classList.add("is-filled");
        count();
      }, 0.35);
    }

    grid.addEventListener("pointerover", (e) => {
      const cell = e.target.closest(".hm-cell");
      if (!cell) return;
      const c = cell.getBoundingClientRect();
      const k = card.getBoundingClientRect();
      tip.textContent = cell.dataset.tip;
      tip.style.left = `${c.left - k.left + c.width / 2}px`;
      tip.style.top = `${c.top - k.top}px`;
      tip.hidden = false;
    });
    grid.addEventListener("pointerleave", () => (tip.hidden = true));
  }

  /* ---------------------------------------------------------------
     Demonstração: texto vira pessoas, atividades, habilidades, ferramentas.
     --------------------------------------------------------------- */
  const typing = document.querySelector("[data-typing]");
  if (typing) {
    const textEl = typing.querySelector("[data-typing-text]");
    const tags = [...typing.querySelectorAll(".tag")];
    const text = "Hoje revisei o dashboard de vendas com a Ana e ajustei as consultas em SQL no Power BI.";
    let token = 0;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

    const run = async () => {
      const my = ++token;
      const alive = () => my === token;
      while (alive()) {
        textEl.textContent = "";
        tags.forEach((t) => t.classList.remove("is-on"));
        await sleep(500);
        for (let i = 1; i <= text.length && alive(); i++) {
          textEl.textContent = text.slice(0, i);
          await sleep(26 + (text[i - 1] === " " ? 30 : 0));
        }
        await sleep(450);
        for (const t of tags) {
          if (!alive()) return;
          t.classList.add("is-on");
          await sleep(320);
        }
        await sleep(3400);
      }
    };

    if (reduce) {
      textEl.textContent = text;
      tags.forEach((t) => t.classList.add("is-on"));
    } else {
      onView(typing, (v) => (v ? run() : token++), 0.35);
    }
  }

  /* ---------------------------------------------------------------
     Barra de blocos do relatório.
     --------------------------------------------------------------- */
  const progress = document.querySelector("[data-progress]");
  if (progress) {
    const cells = [...progress.querySelectorAll("i")];
    const label = progress.querySelector("[data-progress-label]");
    let token = 0;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

    const run = async () => {
      const my = ++token;
      while (my === token) {
        cells.forEach((c) => c.classList.remove("is-on"));
        progress.classList.remove("is-done");
        label.textContent = "Gerando relatório…";
        await sleep(600);
        for (const c of cells) {
          if (my !== token) return;
          c.classList.add("is-on");
          await sleep(120);
        }
        progress.classList.add("is-done");
        label.textContent = "Relatório pronto · PDF";
        await sleep(3000);
      }
    };

    if (reduce) {
      cells.forEach((c) => c.classList.add("is-on"));
      progress.classList.add("is-done");
      label.textContent = "Relatório pronto · PDF";
    } else {
      onView(progress, (v) => (v ? run() : token++), 0.5);
    }
  }

  /* ---------------------------------------------------------------
     Cadeado em pixel art que se monta.
     --------------------------------------------------------------- */
  const lock = document.querySelector("[data-lock]");
  if (lock) {
    const art = [
      "...XXXXX...",
      "..XX...XX..",
      "..X.....X..",
      "..X.....X..",
      "..X.....X..",
      ".XXXXXXXXX.",
      ".XXXXKXXXX.",
      ".XXXKKKXXX.",
      ".XXXXKXXXX.",
      ".XXXXXXXXX.",
      ".XXXXXXXXX.",
    ];
    art.forEach((row, y) => {
      [...row].forEach((ch, x) => {
        const cell = document.createElement("i");
        if (ch !== ".") {
          cell.dataset.on = "";
          if (ch === "K") cell.dataset.key = "";
          cell.style.setProperty("--d", `${(10 - y) * 45 + x * 14}ms`);
        }
        lock.appendChild(cell);
      });
    });
    if (reduce) lock.classList.add("is-on");
    else onView(lock, (v) => v && lock.classList.add("is-on"), 0.6);
  }
})();
