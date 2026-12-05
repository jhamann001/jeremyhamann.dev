// The home page's motion, all of it optional decoration:
// - a dot field behind the first screen that drifts when nobody is scrolling, follows the scroll at a slower rate,
//   moves aside for the cursor and stops drawing once the first screen is out of view;
// - a "now" line on the run sheet at the real Eastern time, with the next run of each daily or hourly workflow ringed;
// - the Command Center drawing playing small scripted updates while it is on screen and the visitor is idle.
// With reduced motion the field is drawn once, the run sheet shows the current time without the sweep, and the drawing
// stays still.
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

const hero = document.querySelector<HTMLElement>('.me');
if (hero) dotField(hero);
runSheet();
commandCenter();

// The dot field fills the first screen only, scrolls away with it, fades as the visitor scrolls into the work, and
// stops drawing once the first screen is off screen.
function dotField(host: HTMLElement): void {
  const canvas = document.createElement('canvas');
  canvas.className = 'dot-field';
  canvas.setAttribute('aria-hidden', 'true');
  host.prepend(canvas);
  const maybe = canvas.getContext('2d');
  if (!maybe) return;
  const ctx: CanvasRenderingContext2D = maybe;

  const GAP = 28; // grid pitch, px
  const R = 150; // cursor reach, px
  const PARALLAX = 0.3; // the dots travel at 30% of the scroll
  let w = 0;
  let h = 0;
  let ink = '';
  let inkHi = '';
  const colors = (): void => {
    const s = getComputedStyle(document.documentElement);
    ink = s.getPropertyValue('--dot-field').trim();
    inkHi = s.getPropertyValue('--dot-field-hi').trim();
  };
  const size = (): void => {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    w = host.clientWidth;
    h = host.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  // Everything eases, so the field trails a beat behind the scroll and the cursor.
  let px = 0;
  let py = 0;
  let tx = 0;
  let ty = 0;
  let presence = 0; // 0..1: the cursor's pull fades in and out instead of jumping
  let hasPointer = false;
  let lastInput = -1e4; // the last scroll or pointer move
  // The canvas already moves with the page, so shifting the dots down by 70% of the scroll leaves them at 30% speed.
  const target = (): number => -scrollY * (1 - PARALLAX);
  let off = reduce ? 0 : target();
  let amp = 0; // drift amplitude, px: larger when idle, small while the visitor is moving

  function draw(now: number): void {
    const t = now / 1000;
    if (!reduce) {
      const idle = now - lastInput > 1500;
      amp += ((idle ? 9 : 2.5) - amp) * 0.02;
      off += (target() - off) * 0.08;
      canvas.style.opacity = String(Math.max(0, 1 - scrollY / (h * 0.85)));
      px += (tx - px) * 0.14;
      py += (ty - py) * 0.14;
      presence += ((hasPointer ? 1 : 0) - presence) * 0.08;
    }
    ctx.clearRect(0, 0, w, h);
    const first = Math.floor(off / GAP) - 1;
    const rows = Math.ceil(h / GAP) + 3;
    const cols = Math.ceil(w / GAP) + 2;
    const near: number[] = [];
    ctx.fillStyle = ink;
    ctx.beginPath();
    for (let r = 0; r < rows; r++) {
      const row = first + r; // the dot's row on the page, so its phase stays with it while scrolling
      const by = row * GAP - off;
      for (let c = -1; c < cols; c++) {
        // Two slow swells crossing: the field rises and settles like a surface.
        let x = c * GAP + amp * Math.sin(t * 0.55 + row * 0.32 + c * 0.11);
        let y = by + amp * Math.cos(t * 0.45 + c * 0.27 - row * 0.08);
        if (presence > 0.01) {
          const dx = x - px;
          const dy = y - py;
          const d2 = dx * dx + dy * dy;
          if (d2 < R * R) {
            const d = Math.sqrt(d2) || 1;
            const f = (1 - d / R) * presence;
            x += (dx / d) * f * f * 24;
            y += (dy / d) * f * f * 24;
            near.push(x, y, f);
            continue;
          }
        }
        ctx.rect(x - 1, y - 1, 2, 2);
      }
    }
    ctx.fill();
    ctx.fillStyle = inkHi;
    for (let i = 0; i < near.length; i += 3) {
      const f = near[i + 2];
      const s = 2 + f * 1.4;
      ctx.globalAlpha = 0.18 + f * 0.5;
      ctx.fillRect(near[i] - s / 2, near[i + 1] - s / 2, s, s);
    }
    ctx.globalAlpha = 1;
  }

  colors();
  size();
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    colors();
    if (reduce) draw(0);
  });
  new ResizeObserver(() => {
    size();
    if (reduce) draw(0);
  }).observe(host);
  if (reduce) {
    draw(0); // a still grid, drawn once
    return;
  }
  addEventListener('scroll', () => (lastInput = performance.now()), { passive: true });
  addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType !== 'mouse') return;
      const box = canvas.getBoundingClientRect();
      tx = e.clientX - box.left;
      ty = e.clientY - box.top;
      if (!hasPointer && presence < 0.05) {
        px = tx;
        py = ty;
      }
      hasPointer = true;
      lastInput = performance.now();
    },
    { passive: true },
  );
  document.documentElement.addEventListener('pointerleave', () => (hasPointer = false));

  // About 30 frames a second while it only drifts; every frame while the visitor scrolls or moves the mouse.
  // requestAnimationFrame stops on its own while the tab is hidden.
  let last = 0;
  let raf = 0;
  let visible = true;
  const loop = (now: number): void => {
    if (!visible) {
      raf = 0;
      return;
    }
    raf = requestAnimationFrame(loop);
    if (now - lastInput > 1500 && now - last < 32) return;
    last = now;
    draw(now);
  };
  const start = (): void => {
    if (!raf) raf = requestAnimationFrame(loop);
  };
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible) start();
  }).observe(host);
  start();
}

// A "now" line on the run sheet at the current Eastern time. The first time the sheet comes into view the line sweeps
// from midnight to now, dimming each run it passes. Afterwards it moves with the clock, and the next run of each daily
// or hourly workflow is ringed (monthly and on-event workflows are left alone).
function runSheet(): void {
  const board = document.querySelector<HTMLElement>('.board');
  const axis = board?.querySelector<HTMLElement>('.axis');
  if (!board || !axis) return;
  const et = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
  const etNow = (): number => {
    const parts = et.formatToParts(new Date());
    const get = (type: string): number => Number(parts.find((p) => p.type === type)?.value ?? 0);
    return get('hour') + get('minute') / 60;
  };
  const clock = (hour: number): string => {
    const minutes = Math.round(hour * 60);
    const hh = Math.floor(minutes / 60) % 24;
    const mm = minutes % 60;
    return `${hh % 12 || 12}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'AM' : 'PM'}`;
  };

  board.classList.add('is-live');
  const line = document.createElement('span');
  line.className = 'now';
  const tag = document.createElement('span');
  tag.className = 'now-lab tab';
  const hours = [...axis.querySelectorAll<HTMLElement>('span.tab')];
  axis.append(line, tag);
  const tracks = [...board.querySelectorAll<HTMLElement>('.trk')].filter((t) => t.querySelector('.tk'));
  for (const t of tracks) {
    const elapsed = document.createElement('span');
    elapsed.className = 'elapsed';
    const now = document.createElement('span');
    now.className = 'now';
    t.append(elapsed, now);
  }
  const ringed = tracks.filter((t) => t.dataset.per !== 'monthly');

  function set(hour: number, sweeping: boolean): void {
    const pct = (hour / 24) * 100;
    board!.style.setProperty('--now', `${pct}%`);
    tag.textContent = sweeping ? clock(hour) : `Now ${clock(hour)} ET`;
    tag.style.transform = pct < 7 ? 'none' : pct > 93 ? 'translateX(-100%)' : '';
    // Hide the hour labels the tag would sit on.
    const reach = ((tag.offsetWidth / 2 + 10) / axis!.clientWidth) * 100;
    for (const l of hours) l.style.visibility = Math.abs(parseFloat(l.style.left) - pct) < reach ? 'hidden' : '';
    let soonest: HTMLElement | null = null;
    // A run already past today is next again tomorrow.
    const due = (tk: HTMLElement): number => Number(tk.dataset.h) + (Number(tk.dataset.h) <= hour ? 24 : 0);
    for (const t of tracks) {
      let next: HTMLElement | null = null;
      for (const tk of t.querySelectorAll<HTMLElement>('.tk')) {
        const past = Number(tk.dataset.h) <= hour;
        if (sweeping && past && !tk.classList.contains('past')) {
          tk.classList.add('hit');
          setTimeout(() => tk.classList.remove('hit'), 450);
        }
        tk.classList.toggle('past', past);
        tk.classList.remove('next', 'soonest');
        if (!past && !next && !sweeping && ringed.includes(t)) next = tk;
      }
      // After a row's last run today, its next run is tomorrow's first.
      if (!next && !sweeping && ringed.includes(t)) next = t.querySelector<HTMLElement>('.tk');
      if (next) {
        next.classList.add('next');
        // Only rows the visitor can see compete for the pulse; the home page folds some rows into a closed <details>.
        if (!t.closest('details:not([open])') && (!soonest || due(next) < due(soonest))) soonest = next;
      }
    }
    soonest?.classList.add('soonest');
  }

  let swept = reduce;
  if (reduce) set(etNow(), false);
  else {
    set(0, true);
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        const start = performance.now();
        const step = (now: number): void => {
          const k = Math.min(1, (now - start) / 1800);
          const eased = 1 - Math.pow(1 - k, 3);
          set(etNow() * eased, k < 1);
          if (k < 1) requestAnimationFrame(step);
          else swept = true;
        };
        requestAnimationFrame(step);
      },
      { threshold: 0.35 },
    );
    io.observe(board);
  }
  setInterval(() => swept && set(etNow(), false), 30_000);
  // Re-pick the pulse when the folded rows open or close, and re-place the hour labels when the axis appears (it is
  // hidden below 1280px).
  board.querySelector('details')?.addEventListener('toggle', () => swept && set(etNow(), false));
  new ResizeObserver(() => swept && set(etNow(), false)).observe(axis);
}

// The Command Center drawing plays small updates while it is on screen and the visitor is idle: a stalled transfer
// gets its signature, a transfer funds, a proposal is accepted. It pauses while the page scrolls, while the cursor is
// over it and while the tab is hidden, then resets and starts over. All names are the demo's invented sample data.
function commandCenter(): void {
  const fig = document.querySelector<HTMLElement>('.proj-fig');
  const main = fig?.querySelector<HTMLElement>('.win-main');
  if (!fig || !main || reduce) return;
  const initial = main.innerHTML;
  const q = (sel: string): HTMLElement | null => main.querySelector<HTMLElement>(sel);
  const replay = (el: HTMLElement | null, cls: string): void => {
    if (!el) return;
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
  };
  const bump = (sel: string, by: number): void => {
    const b = q(`${sel} b`);
    if (!b) return;
    b.textContent = String(Number(b.textContent) + by);
    replay(b, 'roll');
    replay(q(sel), 'flash');
  };
  // A stalled row resolves, then the next stalled item takes its place, so the drawing never changes height.
  const resolve = (n: number, done: string, next: [title: string, kind: string, age: string]): void => {
    const row = main.querySelectorAll<HTMLElement>('.stl')[n];
    const pill = row?.querySelector<HTMLElement>('.pill');
    if (!row || !pill) return;
    row.classList.add('resolved');
    pill.className = 'pill ok';
    pill.textContent = done;
    setTimeout(() => {
      row.classList.add('out');
      setTimeout(() => {
        row.querySelector('p')!.textContent = next[0];
        pill.className = 'pill mu';
        pill.textContent = next[1];
        row.querySelector('.d')!.textContent = next[2];
        row.classList.remove('resolved', 'out');
        replay(row, 'in');
      }, 320);
    }, 1200);
  };
  // Starting counts: Potential 9, Committed 10, In Process 16, Funded 11, At risk 4.
  const steps: (() => void)[] = [
    () => {
      resolve(0, 'Signed', ['Rossi kickoff prep notes', 'Task', '1 day']);
      bump('.pt.rk', -1);
      bump('.pt.am2', +1);
    },
    () => {
      bump('.pt.am2', -1);
      bump('.pt.ok', +1);
    },
    () => {
      resolve(1, 'Accepted', ['O’Reilly planning packet', 'Task', '2 days']);
      bump('.pt:not(.am):not(.am2):not(.ok):not(.rk)', -1);
      bump('.pt.am', +1);
    },
    () => {
      bump('.pt.am2', -1);
      bump('.pt.ok', +1);
    },
  ];

  let inView = false;
  let hover = false;
  let lastScroll = -1e4;
  let i = 0;
  let acc = 0;
  let wait = 1400;
  new IntersectionObserver(([e]) => (inView = e.isIntersecting), { threshold: 0.5 }).observe(fig);
  fig.addEventListener('pointerenter', () => (hover = true));
  fig.addEventListener('pointerleave', () => (hover = false));
  addEventListener('scroll', () => (lastScroll = performance.now()), { passive: true });
  setInterval(() => {
    const running = inView && !hover && !document.hidden && performance.now() - lastScroll > 1200;
    if (!running) return;
    acc += 200;
    if (acc < wait) return;
    acc = 0;
    if (i < steps.length) {
      steps[i++]();
      wait = i === steps.length ? 4200 : 2600;
    } else {
      main.classList.add('fade');
      setTimeout(() => {
        main.innerHTML = initial;
        main.classList.remove('fade');
      }, 320);
      i = 0;
      wait = 2000;
    }
  }, 200);
}
