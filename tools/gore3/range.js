// Optional director for the private range. Loaded only by playtest.mjs.
// No game imports. The controls send actual input and read game events.
(() => {
  'use strict';
  const { version, first, live } = document.currentScript.dataset;
  const params = new URLSearchParams(location.search);
  const previous = '11e7f2c26';
  const studies = [
    { id: 'single', title: 'Single hit', range: 3.85, y: 1.29, rounds: 1 },
    { id: 'burst', title: 'Burst', range: 3.85, y: 1.31, rounds: 3, tough: true },
    { id: 'close', title: 'Close kill', range: 2.35, y: 1.32, rounds: 3 },
    { id: 'plate', title: 'Armour', range: 4.25, y: 1.55, rounds: 5, who: 'brute' },
    { id: 'back', title: 'Runoff', range: 3.35, y: 1.29, rounds: 1, back: true },
    { id: 'far', title: 'Distance', range: 12, y: 1.30, rounds: 1 },
    { id: 'sleeve', title: 'Sleeve', range: 4.4, y: 1.25, rounds: 3, tough: true, side: true },
    { id: 'spread', title: 'Spread', range: 3.4, y: 1.26, rounds: 1, tough: true, gun: 'shotgun' },
    { id: 'layers', title: 'Layers', range: 3.85, y: 1.31, rounds: 1, tough: true, sample: true },
    { id: 'carry', title: 'Continue', range: 3.85, y: 1.31, rounds: 1 },
  ];
  // Every scene in the comparison reel can also be tried with live
  // inputs. A preset names an existing loadout in this private range.
  const scenes = [
    { id: 'sidearm', title: 'Pistol', gun: 'sprig' },
    { id: 'rifle', title: 'Rifle', gun: 'harrow' },
    { id: 'heavy', title: 'Heavy', gun: 'awl', preset: 'awl50' },
    { id: 'exit', title: 'Reverse', gun: 'awl', preset: 'awl50', lens: [0.51, 0.04, -1.24, 32] },
    { id: 'cannon', title: 'Cannon', gun: 'autocannon', wide: true, lens: [3.78, 1.2, -4.63, 42], delay: 0.35 },
    { id: 'top', title: 'Helmet', gun: 'harrow', y: 1.64, lens: [0.22, 0.09, 0.88, 34] },
    { id: 'top2', title: 'Crown', gun: 'awl', preset: 'awl50', y: 1.64, lens: [-0.52, 0.1, 0.98, 37] },
    { id: 'sweep', title: 'Sword', gun: 'sword', range: 1.75, y: 1.09, lens: [0.66, 0.14, 1.31, 40] },
    { id: 'part', title: 'Slash', gun: 'greatsword', range: 1.45, y: 1.13, tap: true, lens: [0.46, 0.21, 1.28, 40] },
    { id: 'organs', title: 'Spill', gun: 'awl', y: 1.015, lens: [-0.72, 0.07, -1.22, 31], delay: 0.26 },
    { id: 'split', title: 'Split', gun: 'greatsword', range: 1.45, y: 1.13, hold: 98 / 60, wide: true, lens: [0.61, 0.24, 1.83, 49], delay: 0.146 },
    { id: 'broad', title: 'Fall', gun: 'greatsword', range: 1.95, y: 0.95, hold: 118 / 60, wide: true, lens: [-0.81, 0.5, 1.45, 47], delay: 0.48 },
  ].map(s => ({ range: 3.85, y: 1.31, rounds: 1, scene: true, ...s }));
  const fabric = { ...studies[8], id: 'fabric', title: 'Fabric', range: 4.4, y: 1.25, side: true };
  const allCases = [...studies, ...scenes, fabric];
  const hotkeys = '1234567890-=';
  let selected = allCases.find(s => s.id === params.get('take')) || studies[0];
  let setups = selected.scene ? scenes : studies;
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
          <div class="banks" role="group" aria-label="Choose a scene"></div>
          <button class="trigger" id="fire"><span>FIRE</span><kbd>SPACE</kbd></button>
        </div>
        <div class="row">
          <div class="options">
            <button id="bank" title="Switch between impact studies and twelve live scenes"><kbd>B</kbd><span></span></button>
            <button id="sample" title="Switch between a fabric sleeve and the chest panel"><kbd>F</kbd><span></span></button>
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
    function banks() {
      const buttons = $('.banks');
      buttons.classList.toggle('scenes', setups === scenes);
      buttons.innerHTML = setups.map((s, i) => '<button data-setup="' + s.id + '"><kbd>' + hotkeys[i] + '</kbd>' + s.title + '</button>').join('');
      all('[data-setup]').forEach((b, i) => b.onclick = () => choose(setups[i]));
    }
    function controls() {
      for (const a of all('[data-mode]')) {
        a.href = query(a.dataset.mode);
        if (a.dataset.mode === branch) a.setAttribute('aria-current', 'page');
      }
      for (const b of all('[data-setup]')) b.setAttribute('aria-pressed', String((selected.sample ? 'layers' : selected.id) === b.dataset.setup));
      $('#bank span').textContent = selected.scene ? 'Studies' : '12 scenes';
      $('#sample').hidden = !selected.sample;
      $('#sample span').textContent = selected === fabric ? 'Chest' : 'Fabric';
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
    let inputAt = 0, released = false, sceneState = '';
    const panelPoint = new V();
    const group = new V();
    let trackedLoop;
    function followPieces(age) {
      // A divided character loses the original bone. Follow the actual
      // moving sections or organ loops instead of orbiting an empty point.
      let n = 0;
      group.setScalar(0);
      if (selected.id === 'broad' || selected.id === 'organs') {
        // Two released loops can land metres apart. Follow a single
        // strand continuously as the group separates.
        if (!trackedLoop?.alive) trackedLoop = ctx.gore.ropes?.ropes?.find(r => r.alive);
        if (trackedLoop) {
          const p = trackedLoop.x;
          group.fromArray(p, 3 * Math.floor(p.length / 6));
          if (group.distanceToSquared(aim) < 64) n = 1;
          else group.setScalar(0);
        }
      }
      if (!n && selected.id !== 'organs') for (const piece of ctx.gore.sliced?.halves || []) {
        const at = piece.rag?.center || piece.mesh?.position;
        if (!at || aim.distanceToSquared(at) > 16) continue;
        group.add(at);
        n++;
      }
      if (!n) return;
      group.multiplyScalar(1 / n);
      const mix = clamp((age - 0.023) / 0.22, 0, 1);
      target.lerp(group, mix * mix * (3 - 2 * mix));
      target.y = Math.max(0.103, target.y);
    }
    function status(text) {
      $('#detail').hidden = !text;
      $('#detail').textContent = text;
    }
    lab.settings.overlay = false;
    lab.settings.progression = false;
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
      released = false;
      sceneState = '';
      trackedLoop = undefined;
      bodyPress = null;
      status(selected.sample ? 'First hit live. Space repeats its surface point.' :
        selected.hold ? 'One press plays the charged swing.' :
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
      if (selected.preset) {
        weapons.grantMod?.(selected.preset);
        weapons.fitMod?.(selected.preset, true);
      } else if (weapons.fitted?.has('awl50')) weapons.fitMod('awl50', false);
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
      $('#target').textContent = gun.toUpperCase() + (selected.preset && weapons.fitted?.has(selected.preset) ? ' 50' : '') +
        '  /  ' + selected.range + ' M  /  ' + (selected.who ? 'BRUTE' : 'TROOPER');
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
      const broken = cell?.breaks ? cell.breaks.toString(2).replaceAll('0', '').length : 0;
      status(material + (broken ? '  ·  ' + broken + '/16 links parted' : '') +
        '  ·  ' + (repeats ? repeats + (repeats === 1 ? ' fixed repeat' : ' fixed repeats') : 'Press Space to repeat this point'));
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
        if (selected.sample && probe && repeats < 8) {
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
      inputAt = time.elapsed;
      released = false;
      $('#fire span').textContent = selected.hold ? 'WINDUP' : 'PLAYING';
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
      if (selected.sample && probe) layerReadout();
      if (!latest) $('#event').textContent = shots ? 'Miss' : 'Try again';
    }
    ctx.events.on('weapon:fired', e => {
      if (e.weapon === gun && phase === 'firing' && ++shots >= selected.rounds) {
        release();
      }
    });
    ctx.events.on('enemy:hit', ({ enemy, damage, result }) => {
      if (actor !== enemy || (damage.source !== gun && damage.source !== gun + '_heavy')) return;
      const location = damage.region || 'body';
      const where = location.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/ L$/, ' · left').replace(/ R$/, ' · right');
      const bone = actor.char.bones[damage.bone];
      const outcome = result.killed ? 'KILL' : result.blocked ? 'STOPPED' : result.armour === 'broken' ? 'BROKEN' : 'HIT';
      hits++;
      latest = { where, outcome, time: time.elapsed, bone, local: bone?.worldToLocal(damage.point.clone()), point: damage.point.clone() };
      if (bone) {
        contacts.push(latest);
        follow ??= latest;
      }
      if (selected.sample && !probe && damage.surface?.part === -1 && !result.killed) {
        const { normal, point, mask } = damage.surface;
        probe = { kind: 0, bone: damage.bone, point: damage.point.clone(), dir: damage.dir.clone(),
          radius: 0.0125, depth: 0.05, ragged: 0.4, family: damage.family || 1,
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
    function sceneReadout() {
      // Results come from the current room. Keep the status honest when
      // a moving target takes the contact somewhere else on a replay.
      const stats = ctx.gore.stats?.();
      const notes = [];
      if (subject.severed?.size || stats?.limbs) notes.push('Detached');
      if (stats?.halves) notes.push(stats.halves + ' sections');
      if (stats?.guts) notes.push(stats.guts + (stats.guts === 1 ? ' strand' : ' strands'));
      const line = notes.join('  ·  ') || 'Standard health  ·  Live input';
      if (line !== sceneState) { sceneState = line; status(line); }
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
          if (selected.wide || !follow.bone.parent || !subject.root?.parent) target.copy(follow.point);
          else target.copy(follow.local).applyMatrix4(follow.bone.matrixWorld);
          if (!Number.isFinite(target.lengthSq()) || target.distanceToSquared(aim) > 25) target.copy(follow.point);
        }
        const lens = selected.lens;
        const age = latest ? time.elapsed - latest.time : 0;
        const widen = selected.scene ? clamp((age - 0.16) / 0.61, 0, 1) : 0;
        if (selected.scene && latest && (selected.wide || selected.id === 'organs' || !subject.root?.parent)) followPieces(age);
        cam.position.copy(target);
        cam.position.x += lens ? lens[0] : track ? 0.09 : selected.id === 'plate' ? -0.3 : 0.19;
        // Continue re-aims at the moving point. Keep the original standing
        // height as the reference so the lens can still see over a fallen body.
        cam.position.y += (lens ? lens[1] : 0.14) + (track ? Math.max(0, 1.33 - target.y) * 0.52 :
          selected.wide ? widen * 0.63 + Math.max(0, 0.82 - target.y) * 0.69 : actor.alive ? 0 : Math.max(0, selected.y - target.y) * 1.08);
        cam.position.z += (lens ? lens[2] : 1.13) * (1 + 0.25 * widen);
        if (held) {
          const dx = cam.position.x - target.x, dy = cam.position.y - target.y;
          const dz = cam.position.z - target.z;
          const radius = Math.hypot(dx, dy, dz) * zoom;
          const az = Math.atan2(dx, dz) + yaw;
          const el = clamp(Math.atan2(dy, Math.hypot(dx, dz)) + pitch, -1.1, 1.45);
          const planar = radius * Math.cos(el);
          cam.position.set(target.x + Math.sin(az) * planar, Math.max(0.09, target.y + Math.sin(el) * radius),
            target.z + Math.cos(az) * planar);
        }
        cam.lookAt(target);
        cam.fov = track ? 38 : selected.sample && follow ? 15 : selected.id === 'close' ? 49 :
          selected.id === 'spread' ? 41 : (lens ? lens[3] : selected.scene ? 32 : 28) + widen * 11;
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
    function choose(s) {
      selected = s;
      const next = s.scene ? scenes : studies;
      if (next !== setups) { setups = next; banks(); }
      reset();
    }
    function switchBank() { choose(setups === scenes ? studies[0] : scenes[0]); }
    function sample() { choose(selected === fabric ? studies[8] : fabric); }
    function camera() { close = !close; controls(); }
    function speed() {
      slow = !slow;
      if (phase !== 'settle') lab.settings.speed = slow ? 0.25 : 1;
      controls();
    }
    $('#camera').onclick = camera;
    $('#bank').onclick = switchBank;
    $('#sample').onclick = sample;
    $('#inspect').onclick = inspection;
    $('#prev').onclick = () => focus(-1);
    $('#next').onclick = () => focus(1);
    $('#advance').onclick = advance;
    $('#speed').onclick = speed;
    $('#fire').onclick = fire;
    $('#clean').onclick = () => reset();
    banks();
    keys = e => {
      const cmd = { Space: fire, KeyB: switchBank, KeyF: sample, KeyS: speed, KeyR: () => reset(), KeyC: camera, KeyI: inspection,
        Period: advance, ArrowLeft: () => focus(-1), ArrowRight: () => focus(1), Escape: inspect && inspection }[e.code];
      const preset = e.key.length === 1 ? setups[hotkeys.indexOf(e.key)] : undefined;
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
        } else if (phase === 'firing') {
          // Release once on the simulation clock. The swing can land a few
          // frames after weapon:fired. Slow motion must not shorten it.
          const age = time.elapsed - inputAt;
          if (!released && (selected.hold || selected.tap) && age >= (selected.hold || 0.012)) {
            released = true;
            input.simulate('fire', false);
          }
          if (age > (selected.hold || 0) + 2.4 || time.realElapsed - since > (slow ? 21 : 6)) release();
        }
        if (bodyPress && phase === 'spent' && time.elapsed - since >= 0.06) {
          const detail = bodyPress.revision == null ? 'Body follow-up' :
            subject.book.damageRevision !== bodyPress.revision ? 'New mark on body' : 'No new mark';
          status(detail + '  ·  ' + shots + ' of 12  ·  R resets');
          bodyPress = null;
        }
        // Wait until the volley has finished and the spray has begun to clear.
        // Use the range's own pause and step. Never leave the trigger held.
        if (phase === 'spent' && selected.id === 'plate') panelReadout();
        if (phase === 'spent' && selected.scene && latest && time.elapsed - latest.time < 1.5) sceneReadout();
        const lastInput = selected.id === 'carry' || selected.id === 'plate' ? since : 0;
        if (inspect && !held && phase === 'spent' && contacts.length && time.elapsed - Math.max(latest.time, lastInput) >= (selected.delay ?? 0.125)) {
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
