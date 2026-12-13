// Optional director for the private range. Loaded only by playtest.mjs.
// No game imports. The controls send actual input and read game events.
(() => {
  'use strict';
  const { version, first, live } = document.currentScript.dataset;
  const params = new URLSearchParams(location.search);
  const previous = '11e7f2c26';
  const setups = [
    { id: 'single', title: 'Single hit', range: 3.85, y: 1.29, rounds: 1 },
    { id: 'burst', title: 'Burst', range: 3.85, y: 1.31, rounds: 3, tough: true },
    { id: 'close', title: 'Close kill', range: 2.35, y: 1.32, rounds: 3 },
    { id: 'plate', title: 'Armour', range: 4.25, y: 1.55, rounds: 5, who: 'brute' },
    { id: 'back', title: 'Runoff', range: 3.35, y: 1.29, rounds: 1, back: true },
    { id: 'far', title: 'Distance', range: 12, y: 1.30, rounds: 1 },
    { id: 'sleeve', title: 'Sleeve', range: 4.4, y: 1.25, rounds: 3, tough: true, side: true },
    { id: 'spread', title: 'Spread', range: 3.4, y: 1.26, rounds: 1, tough: true, gun: 'shotgun' },
    { id: 'layers', title: 'Layers', range: 3.85, y: 1.31, rounds: 1, tough: true },
    { id: 'carry', title: 'Continue', range: 3.85, y: 1.31, rounds: 1 },
  ];
  let selected = setups.find(s => s.id === params.get('take')) || setups[0];
  let close = params.get('cam') === 'detail';
  let slow = params.get('slow') === '1';
  let inspect = params.get('inspect') === '1';
  const pinned = location.pathname.startsWith('/v/');
  const branch = pinned && version === previous ? 'previous' : pinned && version === first ? 'first' : pinned && version !== live ? 'pinned' :
    params.get('gore3') === '0' ? 'off' : 'live';
  // Register before the game's capture listeners. Escape and the range
  // editor shortcuts would otherwise pause a scene behind hidden controls.
  let keys;
  window.addEventListener('keydown', e => {
    if (!keys) return;
    e.stopImmediatePropagation();
    if (e.metaKey || e.altKey || e.ctrlKey || e.repeat) return;
    keys(e);
  }, true);
  const whenReady = () => {
    if (window.__op2?.game.state === 'playing' && window.__lab) start(window.__op2, window.__lab);
    else requestAnimationFrame(whenReady);
  };
  window.addEventListener('DOMContentLoaded', whenReady, { once: true });

  function start({ ctx, game }, lab) {
    const host = document.createElement('div');
    host.id = 'impact-lab';
    document.body.append(host);
    const view = host.attachShadow({ mode: 'open' });
    const query = mode => {
      const url = new URL(mode === 'previous' ? '/v/' + previous + '/' : mode === 'first' ? '/v/' + first + '/' : mode === 'pinned' ? location.pathname : '/', location.origin);
      url.searchParams.set('map', 'range');
      url.searchParams.set('gore3', mode === 'off' ? '0' : '1');
      url.searchParams.set('take', selected.id);
      if (close) url.searchParams.set('cam', 'detail');
      if (slow) url.searchParams.set('slow', '1');
      if (inspect) url.searchParams.set('inspect', '1');
      return url.pathname + url.search;
    };
    const $ = selector => view.querySelector(selector);
    const all = selector => view.querySelectorAll(selector);
    document.title = 'OP2  /  Impact lab';
    view.innerHTML = `
      <link rel="stylesheet" href="/impact-lab.css">
      <div id="orbit" hidden></div>
      <header>
        <div class="title"><b aria-hidden="true"></b> IMPACT LAB <small>OP2 &nbsp;/&nbsp; PRIVATE</small></div>
        <nav aria-label="Compare builds">
          <a data-mode="live">Latest</a><a data-mode="previous">Previous</a><a data-mode="first">First</a><a data-mode="off">All off</a>
        </nav>
        <div class="meta"><span id="rate"></span><a class="films" href="/films">Films</a><a class="exit" href="/?map=range&gore3=1">Free play ↗</a></div>
      </header>
      <section class="receipt" aria-live="polite">
        <div class="small" id="target"></div>
        <div id="event"></div>
        <div class="small" id="model"></div>
        <div id="detail" hidden></div>
        <div id="review" hidden>
          <div class="transport">
            <button id="prev" aria-label="Previous contact" title="Previous contact (left arrow)">←</button>
            <span id="index"></span>
            <button id="next" aria-label="Next contact" title="Next contact (right arrow)">→</button>
            <button id="advance" title="Advance the simulation one step"><kbd>.</kbd>Step</button>
          </div>
          <div class="small" id="hint"></div>
        </div>
      </section>
      <footer>
        <div class="row">
          <div class="banks" role="group" aria-label="Shot setup">
            ${setups.map((s, i) => '<button data-setup="' + s.id + '"><kbd>' + ((i+1)%10) + '</kbd>' + s.title + '</button>').join('')}
          </div>
          <button class="trigger" id="fire"><span>FIRE</span><kbd>SPACE</kbd></button>
        </div>
        <div class="row">
          <div class="options">
            <button id="camera" title="Change camera"><kbd>C</kbd><span></span></button>
            <button id="speed" title="Toggle slow motion"><kbd>S</kbd><span></span></button>
            <button id="inspect" title="Hold after the last hit to inspect individual contacts"><kbd>I</kbd><span></span></button>
            <button id="clean"><kbd>R</kbd>Reset</button>
          </div>
          <div class="stamp">RANGE &nbsp;/&nbsp; ${version}</div>
        </div>
      </footer>`;

    // Keep the normal surface for audio gestures but do not let a button
    // press also fire a shot or ask for pointer lock.
    const ui = document.createElement('style');
    ui.textContent = 'body > #ui,body > .lab-hint {visibility:hidden !important}';
    document.head.append(ui);
    for (const name of ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'wheel']) {
      host.addEventListener(name, e => e.stopPropagation());
    }
    function controls() {
      for (const a of all('[data-mode]')) {
        a.href = query(a.dataset.mode);
        if (a.dataset.mode === branch) a.setAttribute('aria-current', 'page');
      }
      for (const b of all('[data-setup]')) b.setAttribute('aria-pressed', String(selected.id === b.dataset.setup));
      $('#camera span').textContent = close ? 'Contact camera' : 'Player view';
      $('#speed span').textContent = slow ? '¼ speed' : 'Real time';
      $('#camera').setAttribute('aria-pressed', String(close));
      $('#speed').setAttribute('aria-pressed', String(slow));
      $('#inspect span').textContent = held ? 'Resume' : inspect ? 'Auto hold' : 'Inspect';
      $('#inspect').title = held ? 'Resume (I or Esc)' : inspect ? 'Cancel automatic hold' : 'Hold after the last hit to inspect individual contacts';
      $('#inspect').setAttribute('aria-pressed', String(inspect));
      $('#review').hidden = !held;
      $('#orbit').hidden = !held || !close;
      $('#hint').textContent = close ? 'Drag to orbit · Scroll to zoom' : 'C for contact camera';
      $('.exit').href = location.pathname + '?map=range&gore3=' + (params.get('gore3') === '0' ? 0 : 1);
      const current = new URL(query(branch), location.origin);
      // Keep an investigator's feature switches on the current URL only.
      // Latest always returns to the complete build.
      for (const [key, value] of params) if (key === 'gore3Next' || key.endsWith('4')) current.searchParams.set(key, value);
      if (pinned) current.pathname = location.pathname;
      if (params.get('gore3') === '0') current.searchParams.set('gore3', '0');
      history.replaceState(null, '', current);
    }

    const { player, weapons, render, time, input } = ctx;
    const V = player.position.constructor;
    const origin = new V(0, 0.1, 9);
    const target = new V(), aim = new V();
    let actor, subject, bodyPress, follow, hits, shots, phase, since, queued, gun;
    const contacts = [];
    let held = false, index = 0, yaw = 0, pitch = 0, zoom = 1, drag;
    let latest = null, probe = null, repeats = 0;
    let panelState, onPanel = false, browsingHits = false;
    const panelPoint = new V();
    function status(text) {
      $('#detail').hidden = !text;
      $('#detail').textContent = text;
    }
    lab.settings.overlay = false;
    lab.paused = false;
    player.modifiers.invulnerable = true;
    function reset(auto = false) {
      input.simulate('fire', false);
      since = time.realElapsed;
      phase = 'settle';
      queued = auto;
      held = lab.paused = false;
      contacts.length = 0;
      drag = null;
      yaw = pitch = index = 0;
      zoom = 1;
      follow = latest = probe = null;
      onPanel = browsingHits = false;
      panelState = undefined;
      repeats = 0;
      bodyPress = null;
      status(selected.id === 'layers' ? 'First hit live. Space repeats its surface point.' :
        selected.id === 'carry' ? 'Space fires once. R replaces the body.' : '');
      shots = hits = 0;
      lab.settings.speed = 1;
      ctx.enemies.reset();
      lab.spawner.clearBodies();
      ctx.viewmodel.cleanBlood?.();
      player.teleport(origin.clone(), 0);
      gun = selected.gun || 'smg';
      weapons.give(gun);
      weapons.switchTo(gun);
      weapons.refillMagazines();
      const pos = new V(0, 0, origin.z - selected.range);
      actor = lab.spawner.place(selected.who || 'trooper', pos, 'off');
      subject = actor.char;
      actor.yaw = selected.back ? Math.PI : selected.side ? 1.5 : 0;
      if (selected.tough) {
        actor.health = actor.maxHealth = 3000;
        for (const key of actor.limbHp.keys()) actor.limbHp.set(key, 1e6);
      }
      aim.copy(pos);
      aim.y = selected.y;
      look();
      $('#target').textContent = gun.toUpperCase() + '  /  ' + selected.range + ' M  /  ' + (selected.who ? 'BRUTE' : 'TROOPER');
      $('#model').textContent = selected.tough ? 'Raised health for repeated hits' : 'Standard health';
      $('#event').textContent = selected.title;
      $('#fire span').textContent = auto ? 'RESETTING' : 'FIRE';
      controls();
    }
    function look() {
      const d = target.copy(aim).sub(player.eye);
      player.yaw = Math.atan2(-d.x, -d.z);
      player.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
    }
    // Only this optional range study replays a point. There is no new
    // combat event or HP change for a sample. Continue uses live input.
    function layerReadout() {
      const cells = actor.char.book?.cells;
      const cell = cells?.find(c => c.bone === probe.bone && c.surface &&
        Math.hypot(c.cx - probe.surface.point.x, c.cy - probe.surface.point.y, c.cz - probe.surface.point.z) < 0.004);
      const material = !cell ? 'Surface' : cell.fracture > 0.85 ? 'Fractured' : cell.fracture > 0 ? 'Cracking' :
        cell.muscle <= 0 ? 'Bone depth' : cell.skin <= 0 ? 'Muscle depth' : 'Outer layer';
      status(material + '  ·  ' + (repeats ? repeats + (repeats === 1 ? ' fixed repeat' : ' fixed repeats') : 'Press Space to repeat this point'));
      $('#fire span').textContent = repeats < 8 ? 'REPEAT' : 'RESTART';
    }
    // The normal break can shatter the panel immediately. Only offer a
    // follow-up when the actual chest mesh is still caught on the actor.
    function chestTether() {
      const mesh = actor?.plates?.[0]?.mesh;
      return mesh && ctx.enemies.debris?.active?.find(f => f.mesh === mesh)?.tether;
    }
    function panelReadout() {
      const tether = chestTether();
      const state = !tether ? 'none' : tether.hanging ? 'held' : tether.settled ? 'rest' :
        tether.landed ? 'slide' : 'free';
      if (state === panelState) return;
      panelState = state;
      const again = state === 'held' && shots === selected.rounds;
      $('#fire span').textContent = again ? 'CONTINUE' : 'REPLAY';
      status(again ? 'Hanging  ·  Space to continue' :
        state === 'held' ? 'Still hanging' : state === 'rest' ? 'Plate at rest' :
        state === 'slide' ? 'Plate sliding' : state === 'free' ? 'Plate released' : '');
    }
    function fire() {
      ctx.audio.unlock?.();
      if (phase === 'settle') { queued = true; return; }
      if (phase === 'firing') return;
      if (phase === 'spent') {
        if (selected.id === 'layers' && probe && repeats < 8) {
          actor.char.wound(probe);
          repeats++;
          if (held) lab.step(1);
          layerReadout();
          return;
        }
        const panel = selected.id === 'plate' && shots === selected.rounds && chestTether()?.hanging;
        const anchor = panel ? latest : follow;
        if ((!panel && selected.id !== 'carry') || !anchor?.bone?.parent || shots >= 12) { reset(true); return; }
        held = lab.paused = false;
        drag = null;
        controls();
        aim.copy(anchor.local).applyMatrix4(anchor.bone.matrixWorld);
        if (!Number.isFinite(aim.lengthSq()) || aim.distanceToSquared(origin) > 20 * 20) { reset(true); return; }
      }
      look();
      if (selected.id === 'carry' && !actor.alive) bodyPress = { revision: subject.book?.damageRevision };
      phase = 'firing';
      since = time.realElapsed;
      $('#fire span').textContent = 'FIRING';
      input.simulate('fire', true);
    }
    function release() {
      input.simulate('fire', false);
      phase = 'spent';
      if (selected.id === 'carry' || selected.id === 'plate') since = time.elapsed;
      panelState = undefined;
      $('#fire span').textContent = 'REPLAY';
      if (selected.id === 'carry' && latest) {
        $('#fire span').textContent = shots < 12 ? 'CONTINUE' : 'RESTART';
        status('Live input  ·  ' + shots + ' of 12  ·  R resets');
      }
      if (selected.id === 'layers' && probe) layerReadout();
      if (!latest) $('#event').textContent = shots ? 'Miss' : 'Try again';
    }
    ctx.events.on('weapon:fired', e => {
      if (e.weapon === gun && phase === 'firing' && ++shots >= selected.rounds) {
        release();
      }
    });
    ctx.events.on('enemy:hit', ({ enemy, damage, result }) => {
      if (actor !== enemy || damage.source !== gun) return;
      const location = damage.region || 'body';
      const where = location.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/ L$/, ' · left').replace(/ R$/, ' · right');
      const bone = actor.char.bones[damage.bone];
      const outcome = result.killed ? 'KILL' : result.blocked ? 'STOPPED' : result.armour === 'broken' ? 'BROKEN' : 'HIT';
      hits++;
      latest = { where, outcome, time: time.elapsed, bone, local: bone?.worldToLocal(damage.point.clone()) };
      if (bone) {
        contacts.push(latest);
        follow ??= latest;
      }
      if (selected.id === 'layers' && !probe && damage.surface?.part === -1 && !result.killed) {
        const { normal, point, mask } = damage.surface;
        probe = { kind: 0, bone: damage.bone, point: damage.point.clone(), dir: damage.dir.clone(),
          radius: 0.0125, depth: 0.05, ragged: 0.4,
          surface: { point: point.clone(), normal: normal.clone(), part: -1, mask } };
        layerReadout();
      } else if (selected.id === 'carry') {
        status('Live input  ·  ' + shots + ' of 12  ·  R resets');
        $('#fire span').textContent = 'CONTINUE';
      }
      describe(latest);
    });
    function describe(contact) {
      const panel = onPanel && (!held || !browsingHits);
      $('#event').textContent = panel ? 'Chest panel' : contact.where;
      $('#model').textContent = (panel ? 'BROKEN' : contact.outcome) + '  /  ' + (held ? 'HELD' : hits + (hits === 1 ? ' CONTACT' : ' CONTACTS')) +
        (selected.tough ? '  /  RAISED HEALTH' : '');
    }
    function focus(delta) {
      if (!held) return;
      browsingHits = delta !== 0;
      index = (index + delta + contacts.length) % contacts.length;
      follow = contacts[index];
      describe(follow);
      $('#index').textContent = (index + 1) + ' / ' + contacts.length;
      $('#prev').disabled = $('#next').disabled = contacts.length === 1;
    }
    function inspection() {
      inspect = !inspect;
      if (held) {
        held = lab.paused = false;
        drag = null;
        follow = contacts[0];
        describe(latest);
      }
      controls();
    }
    function advance() { if (held) lab.step(1); }
    const orbit = $('#orbit');
    const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
    orbit.onpointerdown = e => {
      if (!e.isPrimary || e.button !== 0) return;
      orbit.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, yaw, pitch };
    };
    orbit.onpointermove = e => {
      if (!drag || !orbit.hasPointerCapture(e.pointerId)) return;
      yaw = clamp(drag.yaw + (drag.x - e.clientX) * 0.005, -1.24, 1.24);
      pitch = clamp(drag.pitch + (e.clientY - drag.y) * 0.005, -0.64, 0.78);
    };
    orbit.onlostpointercapture = () => { drag = null; };
    orbit.addEventListener('wheel', e => {
      e.preventDefault();
      zoom = clamp(zoom * Math.exp(e.deltaY * (e.deltaMode === 0 ? 0.0015 : 0.04)), 0.5, 1.9);
    }, { passive: false });

    // This is the game's single draw. The detail camera follows the first
    // measured point. Restore the original camera before the next simulation.
    const draw = render.render.bind(render), cam = render.camera;
    const savedPos = cam.position.clone(), savedQ = cam.quaternion.clone();
    render.render = function(...args) {
      if (!close || !actor || game.state !== 'playing') return draw(...args);
      const fov = cam.fov, visible = render.viewScene.visible;
      savedPos.copy(cam.position);
      savedQ.copy(cam.quaternion);
      try {
        target.copy(aim);
        // Frame the plate itself through a release. The first contact can
        // be on a sleeve. Arrows still inspect each recorded contact.
        if (selected.id === 'plate' && chestTether()) {
          actor.plates[0].mesh.getWorldPosition(panelPoint);
          if (!onPanel) {
            onPanel = true;
            if (latest) describe(latest);
          }
        }
        const track = onPanel && (!held || !browsingHits);
        if (track) target.copy(panelPoint);
        else if (follow && (selected.id !== 'plate' || held)) {
          target.copy(follow.local).applyMatrix4(follow.bone.matrixWorld);
          if (target.distanceToSquared(aim) > 25) target.copy(aim);
        }
        cam.position.copy(target);
        cam.position.x += track ? 0.09 : selected.id === 'plate' ? -0.3 : 0.19;
        // Continue re-aims at the moving point. Keep the original standing
        // height as the reference so the lens can still see over a fallen body.
        cam.position.y += 0.14 + (track ? Math.max(0, 1.33 - target.y) * 0.52 :
          actor.alive ? 0 : Math.max(0, selected.y - target.y) * 1.08);
        cam.position.z += 1.13;
        if (held) {
          const dx = cam.position.x - target.x, dy = cam.position.y - target.y;
          const radius = Math.hypot(dx, dy, 1.13) * zoom;
          const az = Math.atan2(dx, 1.13) + yaw;
          const el = clamp(Math.atan2(dy, Math.hypot(dx, 1.13)) + pitch, -1.1, 1.45);
          const planar = radius * Math.cos(el);
          cam.position.set(target.x + Math.sin(az) * planar, Math.max(0.09, target.y + Math.sin(el) * radius),
            target.z + Math.cos(az) * planar);
        }
        cam.lookAt(target);
        cam.fov = track ? 38 : selected.id === 'layers' && follow ? 15 : selected.id === 'close' ? 49 : selected.id === 'spread' ? 41 : 28;
        cam.updateProjectionMatrix();
        cam.updateMatrixWorld();
        render.viewScene.visible = false;
        return draw(...args);
      } finally {
        cam.position.copy(savedPos);
        cam.quaternion.copy(savedQ);
        cam.fov = fov;
        cam.updateProjectionMatrix();
        cam.updateMatrixWorld();
        render.viewScene.visible = visible;
      }
    };
    function choose(s) { selected = s; reset(); }
    function camera() { close = !close; controls(); }
    function speed() {
      slow = !slow;
      if (phase !== 'settle') lab.settings.speed = slow ? 0.25 : 1;
      controls();
    }
    $('#camera').onclick = camera;
    $('#inspect').onclick = inspection;
    $('#prev').onclick = () => focus(-1);
    $('#next').onclick = () => focus(1);
    $('#advance').onclick = advance;
    $('#speed').onclick = speed;
    $('#fire').onclick = fire;
    $('#clean').onclick = () => reset();
    all('[data-setup]').forEach((b, i) => b.onclick = () => choose(setups[i]));
    keys = e => {
      const cmd = { Space: fire, KeyS: speed, KeyR: () => reset(), KeyC: camera, KeyI: inspection,
        Period: advance, ArrowLeft: () => focus(-1), ArrowRight: () => focus(1), Escape: inspect && inspection }[e.code];
      const preset = /^\d$/.test(e.key) ? setups[(Number(e.key) + 9) % 10] : undefined;
      if (!cmd && !preset) return;
      e.preventDefault();
      if (cmd) cmd(); else choose(preset);
    };
    function stopFiring() {
      queued = false;
      if (phase === 'firing') release();
    }
    window.addEventListener('blur', stopFiring);
    document.addEventListener('visibilitychange', () => { if (document.hidden) stopFiring(); });
    let last = -1;
    function tick() {
      if (game.state === 'playing') {
        if (phase === 'settle') {
          look();
          if (time.realElapsed - since > 0.54 && weapons.current === gun) {
            phase = 'ready';
            lab.settings.speed = slow ? 0.25 : 1;
            if (queued) fire();
          }
        } else if (phase === 'firing' && time.realElapsed - since > 2.4) release();
        if (bodyPress && phase === 'spent' && time.elapsed - since >= 0.06) {
          const detail = bodyPress.revision == null ? 'Body follow-up' :
            subject.book.damageRevision !== bodyPress.revision ? 'New mark on body' : 'No new mark';
          status(detail + '  ·  ' + shots + ' of 12  ·  R resets');
          bodyPress = null;
        }
        // Wait until the volley has finished and the spray has begun to clear.
        // Use the range's own pause and step. Never leave the trigger held.
        if (phase === 'spent' && selected.id === 'plate') panelReadout();
        const lastInput = selected.id === 'carry' || selected.id === 'plate' ? since : 0;
        if (inspect && !held && phase === 'spent' && contacts.length && time.elapsed - Math.max(latest.time, lastInput) >= 0.125) {
          held = lab.paused = true;
          close = true;
          focus(0);
          controls();
        }
        if (time.realElapsed - last > 0.45) {
          last = time.realElapsed;
          $('#rate').textContent = game.stats().fps + ' FPS';
        }
      }
      requestAnimationFrame(tick);
    }
    reset();
    requestAnimationFrame(tick);
  }
})();
