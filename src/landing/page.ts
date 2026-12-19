import { isPhone } from '../core/phone';
import { legacyGameLink } from './links';
import { setupMotion } from './motion';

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
const beforePlay = document.querySelector<HTMLDialogElement>('#before-play')!;
const proceed = document.querySelector<HTMLAnchorElement>('#continue')!;
if (checkout) {
  for (const tip of document.querySelectorAll<HTMLAnchorElement>('.tip')) tip.href = checkout;
  for (const element of document.querySelectorAll<HTMLElement>('[data-support]')) element.hidden = false;
}
if (newsletter) {
  for (const element of document.querySelectorAll<HTMLElement>('[data-newsletter]')) element.hidden = false;
  const form = document.querySelector('#newsletter .join')!.cloneNode(true) as HTMLFormElement;
  const field = form.querySelector('input')!;
  field.setAttribute('aria-describedby', 'prompt-consent');
  field.placeholder = 'Email address';
  document.getElementById('prompt-form')!.append(form);
  setupNewsletter(newsletter);
}
if (newsletter || checkout) {
  if (!newsletter) beforePlay.setAttribute('aria-labelledby', 'support-title');
  proceed.href = demo.href;
  demo.setAttribute('aria-haspopup', 'dialog');
  demo.onclick = event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    beforePlay.showModal();
  };
  proceed.onclick = () => beforePlay.close();
  document.querySelector<HTMLElement>('.info')!.hidden = false;
  document.getElementById('modes-link')!.hidden = true;
  if (newsletter && checkout) document.querySelector('nav a')!.classList.add('desk');
  else document.querySelector('.info article:not([hidden])')!.classList.add('solo');
}

if (!invite) setupMotion();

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

  for (const form of document.querySelectorAll<HTMLFormElement>('.join')) {
    const email = form.querySelector('input')!;
    const submit = form.querySelector('button')!;
    const status = form.closest('dialog, article')!.querySelector('[role=status]')!;
    form.onsubmit = async event => {
      event.preventDefault();
      if (submit.disabled) return;
      submit.disabled = email.readOnly = true;
      status.textContent = 'Sending…';
      const result = await post('/signup', { email: email.value.trim() });
      if (result === 202) {
        form.reset();
        document.getElementById('before-title')!.textContent = 'Check your inbox';
        for (const id of ['prompt-copy', 'prompt-form', 'prompt-consent']) document.getElementById(id)!.hidden = true;
        beforePlay.querySelector('.signup-result')!.textContent = 'Use the link in your inbox to confirm your email. You can play while you wait.';
        proceed.querySelector('span')!.textContent = 'Play the demo';
        if (!beforePlay.contains(form)) status.textContent = 'Check your inbox for a confirmation link. You can play while you wait.';
        if (beforePlay.open) proceed.focus();
      } else if (result === 429) {
        status.textContent = 'Too many requests. Please wait a minute and try again.';
      } else if (result === 400) {
        status.textContent = 'Check your email address and try again.';
      } else {
        status.textContent = 'Couldn’t send the confirmation. Please try again later.';
      }
      submit.disabled = email.readOnly = false;
    };
  }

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
