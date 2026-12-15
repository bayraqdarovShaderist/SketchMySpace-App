// Main menu presentation: opening curtain, hero slideshow and scroll motion.
// The pictures are renders of this app's own demo scenes.
import living from './assets/living.jpg';
import club from './assets/club.jpg';
import bar from './assets/bar.jpg';
import model from './assets/model.jpg';

const SLIDES = [bar, model, living, club];
const SLIDE_MS = 5500;
const INTRO_MS = 1900;
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export const LOGO = '<svg class="logo" viewBox="0 0 64 64" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 42V22l20-12 20 12v20L32 54z"/><path d="M12 42l20-12 20 12M32 10v20"/></svg>';

export const heroHTML = () => `
  <section class="hero">
    <div class="hero-slides">${SLIDES.map((s, i) => `<div class="slide ${i ? '' : 'on'}" style="background-image:url(${s})"></div>`).join('')}</div>
    <div class="hero-text">
      <p class="label"><span class="mask"><span>3D space planner</span></span></p>
      <h1 class="display"><span class="mask"><span>See it before</span></span><span class="mask"><span><i>you</i> buy it</span></span></h1>
    </div>
    <div class="hero-side"><div id="mContinue"></div><button class="explore" data-goto="mNew">Explore</button></div>
  </section>`;

export const demosHTML = () => [
  ['home', 'Two-bedroom flat', '5 rooms, 33 items', model],
  ['billiard', 'Billiard club', '3 tables, bar and lounge', club],
].map(([id, name, info, img], i, all) => `
  <article class="demo-panel">
    <div class="demo-panel-img" style="background-image:url(${img})"></div>
    <span class="demo-panel-n">0${i + 1} / 0${all.length}</span>
    <div class="demo-panel-text reveal">
      <h2 class="display"><span class="mask"><span>${name}</span></span></h2>
      <p class="label">${info}</p>
      <button class="pill light" data-demo="${id}">Open this demo</button>
    </div>
  </article>`).join('');

// Splits text into words that darken one after another while scrolling.
export const wordsHTML = (text) => text.split(' ').map((w) => `<span class="w">${w}</span>`).join(' ');

function playIntro(done) {
  const el = document.createElement('div');
  el.className = 'intro';
  el.innerHTML = `<div class="intro-name">${'Sketch my Space'.split(' ').map((w) => `<span class="intro-w">${[...w].map((c) => `<span class="mask"><span>${c}</span></span>`).join('')}</span>`).join('')}</div>
    <div class="intro-line"></div><button class="intro-skip" type="button">Skip</button>`;
  el.querySelectorAll('.mask > span').forEach((s, i) => { s.style.animationDelay = `${i * 45}ms`; });
  document.body.appendChild(el);
  let over = false;
  const finish = (e) => {
    if (over) return;
    over = true;
    if (e) { e.preventDefault(); e.stopPropagation(); }
    clearTimeout(timer);
    window.removeEventListener('keydown', finish, true);
    el.classList.add('out');
    setTimeout(() => el.remove(), 1100);
    done();
  };
  const timer = setTimeout(finish, INTRO_MS);
  el.addEventListener('click', finish);
  window.addEventListener('keydown', finish, true);
}

// Starts the motion inside the menu element. Returns a function that stops it.
export function startLanding(el, { intro = false } = {}) {
  const still = reduced();
  const play = () => el.classList.add('play');
  el.classList.remove('play', 'scrolled');
  if (intro && !still) playIntro(play);
  else requestAnimationFrame(() => requestAnimationFrame(play));

  const slides = [...el.querySelectorAll('.slide')];
  let k = 0;
  const slideT = still ? 0 : setInterval(() => {
    slides[k].classList.remove('on');
    k = (k + 1) % slides.length;
    slides[k].classList.add('on');
  }, SLIDE_MS);

  const io = new IntersectionObserver((list) => {
    for (const e of list) if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
  }, { root: el, threshold: 0.15 });
  el.querySelectorAll('.reveal').forEach((x) => io.observe(x));

  const heroSlides = el.querySelector('.hero-slides');
  const words = [...el.querySelectorAll('.w')];
  const shows = [...el.querySelectorAll('.demo-panel')];
  let queued = false;
  const update = () => {
    queued = false;
    const H = el.clientHeight || 1;
    el.classList.toggle('scrolled', el.scrollTop > 40);
    if (words.length) {
      const top = words[0].parentElement.getBoundingClientRect().top;
      const p = still ? 1 : (H * 0.85 - top) / (H * 0.5);
      words.forEach((w, i) => w.classList.toggle('lit', i / words.length < p));
    }
    if (still) return;
    heroSlides.style.transform = `translateY(${Math.min(el.scrollTop, H) * 0.3}px)`;
    for (const s of shows) {
      const t = Math.max(-1, Math.min(1, s.getBoundingClientRect().top / H));
      s.firstElementChild.style.transform = `translateY(${t * -8}%) scale(1.18)`;
    }
  };
  const onScroll = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };
  el.addEventListener('scroll', onScroll, { passive: true });
  update();

  el.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => {
    el.querySelector('#' + b.dataset.goto).scrollIntoView({ behavior: still ? 'auto' : 'smooth' });
  }));

  return () => { clearInterval(slideT); io.disconnect(); el.removeEventListener('scroll', onScroll); };
}
