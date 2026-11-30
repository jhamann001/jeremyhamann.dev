// The "On this page" rail marks the section being read: of the sections whose top has passed the top third of the
// window, the one nearest that line. Nearest rather than last, so a link may point at a section higher up the page
// (an automation page's simulation sits above the case study but is listed last). At the foot of the page the lowest
// section wins, since a short last section never reaches that line.
const links = [...document.querySelectorAll<HTMLAnchorElement>('.toc a')];
const targets = links.map((a) => document.getElementById(a.hash.slice(1)));
let ticking = false;

function mark(): void {
  ticking = false;
  const line = window.innerHeight / 3;
  let current = 0;
  let best = -Infinity;
  const atEnd = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
  targets.forEach((el, i) => {
    const top = el?.getBoundingClientRect().top;
    if (top !== undefined && (atEnd || top <= line) && top > best) { best = top; current = i; }
  });
  links.forEach((a, i) => {
    a.classList.toggle('on', i === current);
    if (i === current) a.setAttribute('aria-current', 'true');
    else a.removeAttribute('aria-current');
  });
}

addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(mark); } }, { passive: true });
mark();
