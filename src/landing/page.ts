import { isPhone } from '../core/phone';
import { legacyGameLink } from './links';

declare const __DEMO__: boolean;

const invite = legacyGameLink(new URL(location.href));
if (invite) location.replace(invite);

const demo = document.querySelector<HTMLAnchorElement>('#demo')!;
const share = document.querySelector<HTMLButtonElement>('#share')!;
const shareText = share.querySelector('span')!;
const manual = document.querySelector<HTMLDialogElement>('#manual-copy')!;

// The standalone preview also works when opened from the filesystem.
if (location.protocol === 'file:') demo.href = 'https://overpowered2.com/play/';
else if (!__DEMO__ || import.meta.env.DEV) demo.href = '../';
if (isPhone()) {
  demo.hidden = true;
  share.className = 'btn play';
  document.querySelector('#requirements')!.textContent = 'Play the demo free in a desktop browser';
}

let reset: number;
share.hidden = false;
share.onclick = async () => {
  try {
    await navigator.clipboard.writeText(demo.href);
    clearTimeout(reset);
    shareText.textContent = 'Link copied';
    reset = window.setTimeout(() => { shareText.textContent = 'Copy demo link'; }, 2200);
  } catch {
    const input = manual.querySelector('input')!;
    input.value = demo.href;
    manual.showModal();
    input.select();
  }
};

const viewer = document.querySelector<HTMLDialogElement>('#viewer')!;
const full = viewer.querySelector('img')!;
for (const shot of document.querySelectorAll<HTMLButtonElement>('.shot')) {
  shot.onclick = () => {
    const image = shot.querySelector('img')!;
    full.alt = image.alt;
    full.src = image.src;
    viewer.showModal();
  };
}
viewer.onclick = event => {
  if (event.target === viewer || event.target === full) viewer.close();
};
const privacy = document.querySelector<HTMLButtonElement>('#privacy')!;
privacy.hidden = false;
privacy.onclick = () => document.querySelector<HTMLDialogElement>('#privacy-details')!.showModal();

function publicUrl(value?: string) {
  if (!value) return;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password) return url;
  } catch { /* An invalid setting leaves that section hidden. */ }
}

// These are public addresses. No provider credentials belong in a Vite build.
// Vite selects and validates the public sandbox or live link before bundling.
const checkout = import.meta.env.VITE_OP2_TIP_URL;
const newsletter = publicUrl(import.meta.env.VITE_OP2_NEWSLETTER_URL);
if (checkout) {
  document.querySelector<HTMLAnchorElement>('.tip')!.href = checkout;
  for (const element of document.querySelectorAll<HTMLElement>('[data-support]')) element.hidden = false;
}
if (newsletter) {
  for (const element of document.querySelectorAll<HTMLElement>('[data-newsletter]')) element.hidden = false;
  setupNewsletter(newsletter);
}
if (newsletter || checkout) {
  document.querySelector<HTMLElement>('.info')!.hidden = false;
  document.getElementById('modes-link')!.hidden = true;
  if (newsletter && checkout) document.querySelector('nav a')!.classList.add('desk');
  else document.querySelector('.info article:not([hidden])')!.classList.add('solo');
}

function setupNewsletter(endpoint: URL) {
  async function post(path: string, body: Record<string, string>) {
    try {
      const response = await fetch(new URL(path, endpoint), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        credentials: 'omit', redirect: 'error', body: JSON.stringify(body),
        signal: AbortSignal.timeout(12000),
      });
      return response.status;
    } catch {
      return 0;
    }
  }

  const form = document.querySelector<HTMLFormElement>('.join')!;
  const email = form.querySelector('input')!;
  const submit = form.querySelector('button')!;
  const status = document.querySelector('#signup-status')!;
  form.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled) return;
    submit.disabled = email.readOnly = true;
    status.textContent = 'Sending…';
    const result = await post('/signup', { email: email.value.trim() });
    if (result === 202) {
      form.reset();
      status.textContent = 'Check your inbox for a confirmation link. You can play while you wait.';
    } else if (result === 429) {
      status.textContent = 'Too many requests. Please wait a minute and try again.';
    } else if (result === 400) {
      status.textContent = 'Check your email address and try again.';
    } else {
      status.textContent = 'Couldn’t send the confirmation. Please try again later.';
    }
    submit.disabled = email.readOnly = false;
  };

  // Also handle a link pasted into the tab that requested the email.
  window.addEventListener('hashchange', openConfirmation);
  openConfirmation();

  function openConfirmation() {
    // An email scanner opening the link must never subscribe the recipient.
    const match = /^#confirm=([a-f0-9]{64})$/.exec(location.hash);
    if (!match) return;
    history.replaceState(null, '', location.pathname + location.search);
    const dialog = document.querySelector<HTMLDialogElement>('#confirmation')!;
    const message = dialog.querySelector('p')!;
    const confirm = dialog.querySelector<HTMLButtonElement>('.btn')!;
    if (confirm.disabled && !confirm.hidden) return;
    confirm.disabled = confirm.hidden = false;
    message.textContent = 'Confirm your email to receive occasional demo and release news. You can unsubscribe anytime.';
    confirm.onclick = async () => {
      confirm.disabled = true;
      message.textContent = 'Confirming…';
      const result = await post('/confirm', { token: match[1] });
      if (result === 204 || result === 410 || result === 409) {
        confirm.hidden = true;
        if (result === 204) message.textContent = 'You’re on the list. Thanks for playing!';
        if (result === 410) message.textContent = 'This link has expired or was already used. Sign up again to request a new one.';
        if (result === 409) message.textContent = 'This address previously opted out. It will stay unsubscribed.';
        dialog.querySelector<HTMLButtonElement>('.close')!.focus();
      } else {
        message.textContent = 'Couldn’t confirm right now. Please try again in a minute.';
        confirm.disabled = false;
      }
    };
    dialog.showModal();
  }
}
