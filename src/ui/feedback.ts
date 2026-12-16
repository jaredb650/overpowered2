import { diagnostics } from '../core/diagnostics';

let snapshot: ((url: string) => void) | undefined;
/** WebGL clears the drawing buffer after presentation. Copy inside the render callback, only on request. */
export function captureFeedbackFrame(canvas?: HTMLCanvasElement) {
  if (!snapshot || !canvas?.width) return;
  const finish = snapshot;
  snapshot = undefined;
  try {
    const copy = document.createElement('canvas');
    const scale = Math.min(1, 640 / canvas.width, 400 / canvas.height);
    copy.width = Math.round(canvas.width * scale);
    copy.height = Math.round(canvas.height * scale);
    copy.getContext('2d')!.drawImage(canvas, 0, 0, copy.width, copy.height);
    const image = copy.toDataURL('image/jpeg', 0.65);
    finish(image.length <= 160000 ? image : '');
  } catch { finish(''); }
}

export function installFeedback() {
  const log = diagnostics;
  if (!log) return;
  window.addEventListener('keydown', event => {
    if (event.code !== 'F8' || event.repeat || document.querySelector('dialog#op2-feedback')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    document.exitPointerLock?.();
    const dialog = document.createElement('dialog');
    dialog.id = 'op2-feedback';
    dialog.style.cssText = 'background:#10171c;color:#eef4f7;border:1px solid #54616b;padding:24px;width:min(430px,80vw);font:15px/1.45 var(--mono,monospace)';
    dialog.innerHTML = `<style>
      #op2-feedback::backdrop{background:#000b}
      #op2-feedback button{font:inherit;padding:8px 15px;border:none;cursor:pointer}
      #op2-feedback textarea{display:block;width:100%;box-sizing:border-box;margin:10px 0;background:#091014;color:white;padding:12px;font:inherit}
    </style><strong style="font-size:22px">Report a bug</strong>
      <p>Include what you expected and what happened. Leave out personal details. We include this visit’s technical diagnostics and keep reports for 30 days.</p>
      <label>What went wrong?<textarea rows="4" maxlength="600"></textarea></label>
      <label><input type="checkbox"> Include a game image</label>
      <img alt="Game image preview" hidden style="max-width:100%;max-height:24vh">
      <p role="status"></p><button style="background:#ffad58">Send report</button> <button>Close</button>`;
    const note = dialog.querySelector('textarea')!;
    const check = dialog.querySelector('input')!;
    const preview = dialog.querySelector('img')!;
    const status = dialog.querySelector<HTMLElement>('[role=status]')!;
    const [send, close] = dialog.querySelectorAll('button');
    let image = '';
    check.onchange = () => {
      image = ''; preview.hidden = true; snapshot = undefined;
      if (!check.checked) { status.textContent = ''; return; }
      status.textContent = 'Waiting for a game frame…';
      snapshot = url => {
        image = url;
        if (url) { preview.src = url; preview.hidden = false; status.textContent = ''; }
        else { check.checked = false; status.textContent = 'Image unavailable. You can still send a note.'; }
      };
    };
    if (!log.enabled()) {
      status.textContent = 'To send a report, enable both reporting options in Settings → Privacy.';
      send.disabled = check.disabled = note.disabled = true;
    }
    send.onclick = async () => {
      if (!note.value.trim()) { note.focus(); return; }
      if (check.checked && !image) { status.textContent = 'Wait for the preview or uncheck the image option.'; return; }
      send.disabled = check.disabled = note.disabled = true;
      status.textContent = 'Sending…';
      if (await log.feedback(note.value.trim(), image)) {
        status.textContent = 'Report sent · Visit ' + log.session.slice(0, 8);
      } else {
        status.textContent = 'Could not confirm delivery. Copy your note or try again.';
        send.disabled = check.disabled = note.disabled = false;
      }
    };
    close.onclick = () => dialog.close();
    dialog.onclose = () => { snapshot = undefined; dialog.remove(); };
    for (const name of ['keydown', 'keyup', 'pointerdown', 'pointerup', 'click', 'wheel']) {
      dialog.addEventListener(name, e => e.stopPropagation());
    }
    document.body.append(dialog);
    dialog.showModal();
    note.focus();
  }, true);
}
