import hero from '../../landing/footage/hero.mp4';
import survival from '../../landing/footage/survival.mp4';
import melee from '../../landing/footage/melee.mp4';
import vehicles from '../../landing/footage/vehicles.mp4';

const clips: Record<string, string> = { survival, melee, vehicles };
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
const allowMotion = () => !reduced.matches && !saveData;

// Loading on demand keeps the three previews off the critical path. A failed load leaves the photo in place.
function play(video: HTMLVideoElement, src: string) {
  if (!video.src) video.src = src;
  video.muted = true;
  return video.play();
}

export function setupMotion() {
  const header = document.querySelector('header')!;
  const progress = header.querySelector<HTMLElement>('.scroll-line')!;
  function scroll() {
    const height = Math.max(1, document.documentElement.scrollHeight - innerHeight);
    header.classList.toggle('scrolled', scrollY > 16);
    progress.style.transform = 'scaleX(' + Math.min(1, Math.max(0, scrollY / height)) + ')';
  }
  window.addEventListener('scroll', scroll, { passive: true });
  window.addEventListener('resize', scroll);
  scroll();

  const reveals = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('enter');
      reveals.unobserve(entry.target);
    }
  }, { threshold: 0.06 });
  for (const item of document.querySelectorAll('.caption, .gallery article, .modes article, .info article')) {
    reveals.observe(item);
  }

  const reel = document.querySelector<HTMLVideoElement>('.image video')!;
  const toggle = document.querySelector<HTMLButtonElement>('#reel')!;
  const viewer = document.querySelector<HTMLDialogElement>('#viewer')!;
  const player = viewer.querySelector('video')!;
  const still = viewer.querySelector('img')!;
  const switchView = document.querySelector<HTMLButtonElement>('#switch-view')!;
  const visible = new Set<Element>();
  let enabled = allowMotion();

  function reelState() {
    toggle.setAttribute('aria-label', reel.paused ? 'Play gameplay reel' : 'Pause gameplay reel');
    toggle.querySelector('use')!.setAttribute('href', reel.paused ? '#play-icon' : '#pause-icon');
  }
  reel.onplaying = () => {
    reel.classList.add('ready');
    reelState();
  };
  reel.onpause = reelState;
  reel.onerror = () => {
    enabled = false;
    toggle.hidden = true;
    reel.classList.remove('ready');
  };
  reel.ontimeupdate = () => {
    if (reel.duration) toggle.style.setProperty('--elapsed', String(reel.currentTime / reel.duration));
  };
  toggle.hidden = false;
  toggle.onclick = () => {
    enabled = reel.paused;
    sync();
  };

  const previews = Array.from(document.querySelectorAll<HTMLButtonElement>('.shot'), shot => {
    const video = shot.querySelector('video')!;
    const photo = shot.querySelector('img')!;
    const src = clips[shot.dataset.clip!];
    const card = shot.closest('article')!;
    let hovering = false;
    card.onpointerenter = event => {
      hovering = event.pointerType !== 'touch';
      sync();
    };
    card.onpointerleave = () => { hovering = false; sync(); };
    shot.onfocus = shot.onblur = () => sync();
    video.onplaying = () => video.classList.add('ready');
    video.onpause = video.onerror = () => video.classList.remove('ready');

    shot.onclick = () => {
      still.alt = photo.alt;
      still.src = photo.src;
      player.poster = photo.src;
      player.setAttribute('aria-label', shot.getAttribute('aria-label')!);
      player.src = src;
      if (video.currentTime > 0) player.currentTime = video.currentTime;
      switchView.hidden = false;
      viewer.showModal();
      showStill(false);
    };
    return (active: boolean) => {
      if (active && visible.has(shot) && allowMotion() && (hovering || shot.matches(':focus-visible'))) {
        if (video.paused && !video.error) void play(video, src).catch(() => video.classList.remove('ready'));
      } else if (!video.paused) {
        video.pause();
        video.currentTime = 0;
      }
    };
  });

  function showStill(show: boolean) {
    player.hidden = show;
    still.hidden = !show;
    switchView.textContent = show ? 'Watch clip' : 'View screenshot';
    if (show) player.pause();
    else void player.play().catch(() => { /* Native controls can start playback manually. */ });
  }
  switchView.onclick = () => showStill(!player.hidden);
  player.onerror = () => {
    showStill(true);
    switchView.hidden = true;
  };
  viewer.onclick = event => {
    if (event.target === viewer || event.target === still) viewer.close();
  };
  viewer.onclose = () => player.pause();

  function sync() {
    const active = !document.hidden && !document.querySelector('dialog[open]');
    if (active && enabled && visible.has(reel)) {
      if (reel.paused) void play(reel, hero).catch(error => {
        if (error.name !== 'AbortError') { enabled = false; reelState(); }
      });
    } else reel.pause();
    for (const update of previews) update(active);
    if (document.hidden) player.pause();
  }
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.isIntersecting) visible.add(entry.target);
      else visible.delete(entry.target);
    }
    sync();
  });
  observer.observe(reel);
  for (const shot of document.querySelectorAll('.shot')) observer.observe(shot);
  const dialogs = new MutationObserver(sync);
  for (const dialog of document.querySelectorAll('dialog')) dialogs.observe(dialog, { attributeFilter: ['open'] });
  document.addEventListener('visibilitychange', sync);
  reduced.onchange = () => { enabled = allowMotion(); sync(); };
}
