(function () {
  'use strict';

  const loadingEl = document.getElementById('loading');

  function showFatal(message) {
    if (!loadingEl) return;
    loadingEl.classList.remove('hidden');
    loadingEl.innerHTML = '';
    const box = document.createElement('div');
    box.className = 'fatal-box';
    const title = document.createElement('h2');
    title.textContent = '无法启动 3D 场景';
    const text = document.createElement('p');
    text.textContent = message;
    box.append(title, text);
    loadingEl.append(box);
  }

  if (!window.THREE) {
    showFatal('Three.js 未能加载，请确认 lib/three.min.js 存在。');
    return;
  }

  const THREE = window.THREE;
  const reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const FACE_META = {
    U: { axis: 'y', layer: 1, dir: -1, color: 0xf8fbff, css: '#f8fbff', label: '上层', short: '上' },
    D: { axis: 'y', layer: -1, dir: 1, color: 0xffc400, css: '#ffc400', label: '下层', short: '下' },
    R: { axis: 'x', layer: 1, dir: -1, color: 0xff2747, css: '#ff2747', label: '右层', short: '右' },
    L: { axis: 'x', layer: -1, dir: 1, color: 0xff8a00, css: '#ff8a00', label: '左层', short: '左' },
    F: { axis: 'z', layer: 1, dir: -1, color: 0x10cb6c, css: '#10cb6c', label: '前层', short: '前' },
    B: { axis: 'z', layer: -1, dir: 1, color: 0x2a63ff, css: '#2a63ff', label: '后层', short: '后' }
  };
  const FACE_KEYS = ['U', 'D', 'L', 'R', 'F', 'B'];
  const AXIS_VECTORS = {
    x: new THREE.Vector3(1, 0, 0),
    y: new THREE.Vector3(0, 1, 0),
    z: new THREE.Vector3(0, 0, 1)
  };
  const STICKER_DIRECTIONS = [
    { key: 'R', axis: 'x', value: 1, normal: new THREE.Vector3(1, 0, 0) },
    { key: 'L', axis: 'x', value: -1, normal: new THREE.Vector3(-1, 0, 0) },
    { key: 'U', axis: 'y', value: 1, normal: new THREE.Vector3(0, 1, 0) },
    { key: 'D', axis: 'y', value: -1, normal: new THREE.Vector3(0, -1, 0) },
    { key: 'F', axis: 'z', value: 1, normal: new THREE.Vector3(0, 0, 1) },
    { key: 'B', axis: 'z', value: -1, normal: new THREE.Vector3(0, 0, -1) }
  ];
  const BASE_DURATION = { manual: 250, scramble: 120, solve: 135, undo: 210, step: 190 };
  const SPEED_FACTORS = { slow: 1.55, normal: 1, fast: 0.62 };
  const FACE_DRAG_THRESHOLD = 14;
  const CUBIE_SIZE = 0.95;
  const STICKER_OFFSET = CUBIE_SIZE / 2 + 0.003;
  const MIN_RADIUS = 6;
  const MAX_RADIUS = 26;
  const SOLVED_POSITION_EPSILON = 0.0002;
  const SOLVED_ROTATION_EPSILON = 0.012;

  const canvas = document.getElementById('scene');
  const moveCountEl = document.getElementById('moveCount');
  const timerEl = document.getElementById('timer');
  const statusEl = document.getElementById('status');
  const statusTextEl = document.getElementById('statusText');
  const toastEl = document.getElementById('toast');
  const scrambleBtn = document.getElementById('scrambleBtn');
  const solveBtn = document.getElementById('solveBtn');
  const stepBtn = document.getElementById('stepBtn');
  const undoBtn = document.getElementById('undoBtn');
  const resetBtn = document.getElementById('resetBtn');
  const speedSelect = document.getElementById('speedSelect');
  const movesEl = document.getElementById('moves');
  const faceControlsEl = document.getElementById('faceControls');
  const notationPanelEl = document.getElementById('notationPanel');
  const notationToggle = document.getElementById('notationToggle');
  const manualHintEl = document.getElementById('manualHint');
  const notationSwitchEl = notationToggle.closest('.notation-switch');

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance'
    });
  } catch (error) {
    showFatal('浏览器无法创建 WebGL 上下文，请开启硬件加速后重试。');
    return;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.setClearColor(0x000000, 0);
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.9;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.1, 100);

  function createEnvironment() {
    const envCanvas = document.createElement('canvas');
    envCanvas.width = 1024;
    envCanvas.height = 512;
    const ctx = envCanvas.getContext('2d');
    const sky = ctx.createLinearGradient(0, 0, 0, 512);
    sky.addColorStop(0, '#8aa7ff');
    sky.addColorStop(0.34, '#3a4f86');
    sky.addColorStop(0.56, '#111829');
    sky.addColorStop(1, '#05070b');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 1024, 512);

    function glow(x, y, radius, inner, middle) {
      const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
      gradient.addColorStop(0, inner);
      gradient.addColorStop(0.42, middle);
      gradient.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 1024, 512);
    }

    glow(210, 105, 250, 'rgba(235,245,255,0.95)', 'rgba(130,170,255,0.3)');
    glow(820, 360, 300, 'rgba(255,205,150,0.5)', 'rgba(255,150,90,0.15)');
    glow(520, 30, 230, 'rgba(255,255,255,0.65)', 'rgba(170,200,255,0.2)');

    const texture = new THREE.CanvasTexture(envCanvas);
    texture.mapping = THREE.EquirectangularReflectionMapping;
    texture.encoding = THREE.sRGBEncoding;
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const target = pmrem.fromEquirectangular(texture);
    texture.dispose();
    pmrem.dispose();
    return target.texture;
  }

  try {
    scene.environment = createEnvironment();
  } catch (error) {
    scene.environment = null;
  }

  scene.add(new THREE.HemisphereLight(0x9db8ff, 0x05070c, 0.28));
  scene.add(new THREE.AmbientLight(0x30416b, 0.1));

  const keyLight = new THREE.DirectionalLight(0xffffff, 0.95);
  keyLight.position.set(6.5, 9, 7.5);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(window.innerWidth < 720 ? 1024 : 2048, window.innerWidth < 720 ? 1024 : 2048);
  keyLight.shadow.camera.near = 1;
  keyLight.shadow.camera.far = 40;
  keyLight.shadow.camera.left = -6;
  keyLight.shadow.camera.right = 6;
  keyLight.shadow.camera.top = 6;
  keyLight.shadow.camera.bottom = -6;
  keyLight.shadow.bias = -0.0006;
  keyLight.shadow.camera.updateProjectionMatrix();
  scene.add(keyLight);
  scene.add(keyLight.target);

  const fillLight = new THREE.DirectionalLight(0x5b7fff, 0.25);
  fillLight.position.set(-8, 3, -6);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight(0xffa06a, 0.25);
  rimLight.position.set(3, -4, -8);
  scene.add(rimLight);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(60, 60),
    new THREE.ShadowMaterial({ color: 0x000000, opacity: 0.36, transparent: true })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -2.08;
  floor.receiveShadow = true;
  scene.add(floor);

  function createGlowTexture() {
    const glowCanvas = document.createElement('canvas');
    glowCanvas.width = 256;
    glowCanvas.height = 256;
    const ctx = glowCanvas.getContext('2d');
    const gradient = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
    gradient.addColorStop(0, 'rgba(255,255,255,0.9)');
    gradient.addColorStop(0.26, 'rgba(255,255,255,0.32)');
    gradient.addColorStop(0.6, 'rgba(255,255,255,0.08)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 256, 256);
    const texture = new THREE.CanvasTexture(glowCanvas);
    texture.encoding = THREE.sRGBEncoding;
    return texture;
  }

  const glowMaterial = new THREE.MeshBasicMaterial({
    map: createGlowTexture(),
    color: 0x4d7dff,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const contactGlow = new THREE.Mesh(new THREE.PlaneGeometry(9.5, 9.5), glowMaterial);
  contactGlow.rotation.x = -Math.PI / 2;
  contactGlow.position.y = -2.04;
  contactGlow.renderOrder = 1;
  scene.add(contactGlow);

  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(5.2, 5.2),
    new THREE.MeshBasicMaterial({
      map: createGlowTexture(),
      color: 0x000000,
      transparent: true,
      opacity: 0.5,
      depthWrite: false
    })
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = -2.06;
  contactShadow.renderOrder = 0;
  scene.add(contactShadow);

  const dustCount = 160;
  const dustPositions = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    const radius = 7 + Math.random() * 9;
    const angle = Math.random() * Math.PI * 2;
    dustPositions[i * 3] = Math.cos(angle) * radius;
    dustPositions[i * 3 + 1] = -1.5 + Math.random() * 9;
    dustPositions[i * 3 + 2] = Math.sin(angle) * radius;
  }
  const dustGeometry = new THREE.BufferGeometry();
  dustGeometry.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  const dustMaterial = new THREE.PointsMaterial({
    map: createGlowTexture(),
    color: 0x93b4ff,
    size: 0.06,
    transparent: true,
    opacity: 0.5,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true
  });
  const dust = new THREE.Points(dustGeometry, dustMaterial);
  scene.add(dust);

  const cubeGroup = new THREE.Group();
  scene.add(cubeGroup);

  const bodyGeometry = THREE.RoundedBoxGeometry
    ? new THREE.RoundedBoxGeometry(CUBIE_SIZE, CUBIE_SIZE, CUBIE_SIZE, 3, 0.105)
    : new THREE.BoxGeometry(CUBIE_SIZE, CUBIE_SIZE, CUBIE_SIZE);

  const bodyMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x0a0d16,
    metalness: 0.42,
    roughness: 0.3,
    clearcoat: 0.7,
    clearcoatRoughness: 0.3,
    envMapIntensity: 0.55
  });

  function createStickerGeometry() {
    const size = 0.72;
    const radius = 0.12;
    const half = size / 2;
    const shape = new THREE.Shape();
    shape.moveTo(-half + radius, -half);
    shape.lineTo(half - radius, -half);
    shape.quadraticCurveTo(half, -half, half, -half + radius);
    shape.lineTo(half, half - radius);
    shape.quadraticCurveTo(half, half, half - radius, half);
    shape.lineTo(-half + radius, half);
    shape.quadraticCurveTo(-half, half, -half, half - radius);
    shape.lineTo(-half, -half + radius);
    shape.quadraticCurveTo(-half, -half, -half + radius, -half);
    return new THREE.ExtrudeGeometry(shape, {
      depth: 0.016,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 2,
      curveSegments: 10
    });
  }

  const stickerGeometry = createStickerGeometry();
  const faceForward = new THREE.Vector3(0, 0, 1);
  const stickerMaterials = {};
  FACE_KEYS.forEach((face) => {
    stickerMaterials[face] = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(FACE_META[face].color).convertSRGBToLinear(),
      metalness: 0.03,
      roughness: 0.34,
      clearcoat: 0.4,
      clearcoatRoughness: 0.32,
      envMapIntensity: 0.22
    });
  });

  let cubies = [];
  let clickableMeshes = [];

  function buildCube() {
    while (cubeGroup.children.length > 0) {
      cubeGroup.remove(cubeGroup.children[0]);
    }
    cubies = [];
    clickableMeshes = [];

    for (let x = -1; x <= 1; x++) {
      for (let y = -1; y <= 1; y++) {
        for (let z = -1; z <= 1; z++) {
          const cubie = new THREE.Group();
          cubie.position.set(x, y, z);

          const body = new THREE.Mesh(bodyGeometry, bodyMaterial);
          body.castShadow = true;
          body.receiveShadow = true;
          body.userData.cubie = cubie;
          cubie.add(body);
          clickableMeshes.push(body);

          let stickerCount = 0;
          for (let i = 0; i < STICKER_DIRECTIONS.length; i++) {
            const direction = STICKER_DIRECTIONS[i];
            if (cubie.position[direction.axis] !== direction.value) continue;
            const sticker = new THREE.Mesh(stickerGeometry, stickerMaterials[direction.key]);
            sticker.position.copy(direction.normal).multiplyScalar(STICKER_OFFSET);
            sticker.quaternion.setFromUnitVectors(faceForward, direction.normal);
            sticker.receiveShadow = true;
            sticker.userData.cubie = cubie;
            cubie.add(sticker);
            clickableMeshes.push(sticker);
            stickerCount++;
          }

          cubie.userData.home = new THREE.Vector3(x, y, z);
          cubie.userData.stickerCount = stickerCount;
          cubeGroup.add(cubie);
          cubies.push(cubie);
        }
      }
    }
  }

  buildCube();

  const view = {
    theta: 0.72,
    phi: 1.08,
    radius: 10,
    targetTheta: 0.72,
    targetPhi: 1.08,
    targetRadius: 8,
    target: new THREE.Vector3(0, 0, 0)
  };

  function computeBaseRadius() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const aspect = width / height;
    if (height < 480) return 16.2;
    if (height < 560) return 14.6;
    if (width < 720 && height < 720) return 18;
    if (width >= 720 && height < 800) return 12.6;
    if (aspect < 0.52) return 17;
    if (aspect < 0.7) return 15.2;
    if (aspect < 0.9) return 13.6;
    if (aspect < 1.2) return 12.4;
    return 11.3;
  }

  function computeViewTargetY(width, height) {
    if (height < 520) return -0.9;
    if (width < 720 && height < 720) return -0.7;
    if (width >= 720 && height < 800) return -0.9;
    return width < 720 ? -0.45 : -0.5;
  }

  const initialBaseRadius = computeBaseRadius();
  view.radius = initialBaseRadius + 2.3;
  view.targetRadius = initialBaseRadius;
  view.target.y = computeViewTargetY(window.innerWidth, window.innerHeight);

  const clock = new THREE.Clock();
  let visualTime = 0;
  let userAdjustedView = false;

  const intro = { active: !reduceMotion, t: reduceMotion ? 1 : 0 };
  const celebration = { active: false, t: 0 };

  let mode = 'idle';
  let currentMove = null;
  let moveQueue = [];
  let history = [];
  let moveButtons = [];
  let speedKey = 'normal';
  let lastSolved = true;
  let lastTimerText = '';
  let toastTimer = 0;
  let standardNotation = false;

  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const pointerState = new Map();
  let pinchState = null;
  let dragState = null;

  const timeState = {
    startedAt: 0,
    elapsed: 0,
    running: false
  };

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function easeOutBack(t) {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  }

  function isLockedMode() {
    return mode === 'scramble' || mode === 'solve' || mode === 'undo' || mode === 'step';
  }

  function isBusy() {
    return !!currentMove || moveQueue.length > 0 || isLockedMode();
  }

  function isCubeSolved() {
    for (let i = 0; i < cubies.length; i++) {
      const cubie = cubies[i];
      if (cubie.position.distanceToSquared(cubie.userData.home) > SOLVED_POSITION_EPSILON) {
        return false;
      }
      if (cubie.userData.stickerCount >= 2) {
        const q = cubie.quaternion;
        if (
          Math.abs(q.w) < 1 - SOLVED_ROTATION_EPSILON ||
          Math.abs(q.x) > SOLVED_ROTATION_EPSILON ||
          Math.abs(q.y) > SOLVED_ROTATION_EPSILON ||
          Math.abs(q.z) > SOLVED_ROTATION_EPSILON
        ) {
          return false;
        }
      }
    }
    return true;
  }

  function formatTime(milliseconds) {
    const totalTenths = Math.max(0, Math.floor(milliseconds / 100));
    const tenths = totalTenths % 10;
    const totalSeconds = Math.floor(totalTenths / 10);
    const seconds = totalSeconds % 60;
    const minutes = Math.floor(totalSeconds / 60);
    return String(minutes).padStart(2, '0') + ':' + String(seconds).padStart(2, '0') + '.' + tenths;
  }

  function updateTimerText() {
    let milliseconds = timeState.elapsed;
    if (mode !== 'scramble' && timeState.running) {
      milliseconds = performance.now() - timeState.startedAt;
    }
    if (mode === 'scramble') {
      milliseconds = 0;
    }
    const text = formatTime(milliseconds);
    if (text !== lastTimerText) {
      timerEl.textContent = text;
      lastTimerText = text;
    }
  }

  function syncTimer(hadHistory) {
    const hasHistory = history.length > 0;
    if (!hadHistory && hasHistory) {
      timeState.elapsed = 0;
      timeState.startedAt = performance.now();
      timeState.running = true;
    } else if (hadHistory && !hasHistory) {
      if (timeState.running) {
        timeState.elapsed = performance.now() - timeState.startedAt;
      }
      timeState.running = false;
    }
  }

  function updateHUD() {
    const text = String(history.length);
    if (text !== moveCountEl.textContent) {
      moveCountEl.textContent = text;
      moveCountEl.classList.remove('pop');
      void moveCountEl.offsetWidth;
      moveCountEl.classList.add('pop');
    }
  }

  function updateStatus() {
    let text = '已还原';
    let tone = 'solved';
    if (mode === 'scramble') {
      text = '打乱中 · 剩余 ' + (moveQueue.length + (currentMove ? 1 : 0));
      tone = 'working';
    } else if (mode === 'solve') {
      text = '还原中 · 剩余 ' + history.length;
      tone = 'working';
    } else if (mode === 'undo') {
      text = '撤销中';
      tone = 'working';
    } else if (mode === 'step') {
      text = '逐步还原中';
      tone = 'working';
    } else if (mode === 'manual') {
      text = '操作中';
      tone = 'working';
    } else if (history.length > 0) {
      text = '已打乱';
      tone = 'ready';
    }
    statusTextEl.textContent = text;
    statusEl.dataset.tone = tone;
  }

  function updateControls() {
    const busy = isBusy();
    scrambleBtn.disabled = busy;
    solveBtn.disabled = busy || history.length === 0;
    stepBtn.disabled = busy || history.length === 0;
    undoBtn.disabled = busy || history.length === 0;
    resetBtn.disabled = false;
    const locked = isLockedMode();
    for (let i = 0; i < moveButtons.length; i++) {
      moveButtons[i].disabled = locked;
    }
  }

  function showToast(message, type) {
    toastEl.textContent = message;
    toastEl.className = 'toast show' + (type ? ' ' + type : '');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      toastEl.className = 'toast';
    }, 2600);
  }

  function triggerSolved() {
    lastSolved = true;
    celebration.active = !reduceMotion;
    celebration.t = 0;
    const message = timeState.elapsed > 0 ? '还原成功 · 用时 ' + formatTime(timeState.elapsed) : '魔方已还原';
    showToast(message, 'success');
  }

  function onQueueDrained() {
    const finishedMode = mode;
    mode = 'idle';

    if (finishedMode === 'scramble') {
      lastSolved = false;
      timeState.elapsed = 0;
      timeState.startedAt = performance.now();
      timeState.running = history.length > 0;
      updateHUD();
      updateControls();
      updateStatus();
      showToast('打乱完成 · ' + history.length + ' 步', 'info');
      return;
    }

    if (finishedMode === 'solve') {
      if (isCubeSolved()) {
        if (history.length > 0) {
          history = [];
          syncTimer(true);
        }
        triggerSolved();
      } else {
        lastSolved = false;
        showToast('还原未完成，请重试', 'warn');
      }
      updateHUD();
      updateControls();
      updateStatus();
      return;
    }

    const solved = isCubeSolved();
    if (solved) {
      if (history.length > 0) {
        history = [];
        syncTimer(true);
      }
      if (!lastSolved) {
        triggerSolved();
      }
    } else {
      lastSolved = false;
    }
    updateHUD();
    updateControls();
    updateStatus();
    if (finishedMode === 'step' && !solved && history.length > 0) {
      statusTextEl.textContent = '剩余 ' + history.length + ' 步';
      statusEl.dataset.tone = 'ready';
    }
  }

  function startNextMove() {
    if (currentMove || moveQueue.length === 0) return;
    const entry = moveQueue.shift();
    const meta = FACE_META[entry.face];
    const axis = AXIS_VECTORS[meta.axis];
    const angle = meta.dir * (entry.prime ? -1 : 1) * Math.PI / 2;
    const pivot = new THREE.Group();
    cubeGroup.add(pivot);

    const snapshots = [];
    for (let i = 0; i < cubies.length; i++) {
      const cubie = cubies[i];
      if (Math.round(cubie.position[meta.axis]) !== meta.layer) continue;
      snapshots.push({
        cubie: cubie,
        position: cubie.position.clone(),
        quaternion: cubie.quaternion.clone()
      });
      pivot.attach(cubie);
    }

    currentMove = {
      entry: entry,
      meta: meta,
      axis: axis,
      angle: angle,
      pivot: pivot,
      snapshots: snapshots,
      elapsed: 0,
      duration: entry.duration
    };
    updateControls();
    updateStatus();
  }

  function finalizeMove() {
    const move = currentMove;
    const rotation = new THREE.Quaternion().setFromAxisAngle(move.axis, move.angle);
    const hadHistory = history.length > 0;
    move.pivot.rotation[move.meta.axis] = move.angle;

    for (let i = 0; i < move.snapshots.length; i++) {
      const snapshot = move.snapshots[i];
      const cubie = snapshot.cubie;
      cubie.position.copy(snapshot.position).applyAxisAngle(move.axis, move.angle);
      cubie.position.set(
        Math.round(cubie.position.x),
        Math.round(cubie.position.y),
        Math.round(cubie.position.z)
      );
      cubie.quaternion.copy(snapshot.quaternion).premultiply(rotation).normalize();
      cubie.scale.set(1, 1, 1);
      cubeGroup.add(cubie);
    }

    cubeGroup.remove(move.pivot);
    currentMove = null;

    const entry = move.entry;
    if (entry.record) {
      history.push({ face: entry.face, prime: entry.prime });
    }
    if (entry.isSolve && history.length > 0) {
      history.pop();
    }
    syncTimer(hadHistory);
    updateHUD();
    updateControls();
    updateStatus();

    if (moveQueue.length === 0 && !currentMove) {
      onQueueDrained();
    } else {
      startNextMove();
    }
  }

  function updateMoves(dt) {
    if (!currentMove) {
      startNextMove();
    }
    if (!currentMove) return;

    currentMove.elapsed += dt;
    const progress = clamp(currentMove.elapsed / (currentMove.duration / 1000), 0, 1);
    const eased = easeInOutCubic(progress);
    currentMove.pivot.rotation[currentMove.meta.axis] = currentMove.angle * eased;

    if (progress >= 1) {
      finalizeMove();
    }
  }

  function generateScramble(length) {
    const sequence = [];
    let lastFace = null;
    while (sequence.length < length) {
      const face = FACE_KEYS[Math.floor(Math.random() * FACE_KEYS.length)];
      if (face === lastFace) continue;
      sequence.push({ face: face, prime: Math.random() < 0.5 });
      lastFace = face;
    }
    return sequence;
  }

  function handleManualMove(face, prime) {
    if (isLockedMode()) return;
    if (history.length === 0) {
      timeState.elapsed = 0;
      timeState.running = false;
    }
    if (mode === 'idle') {
      mode = 'manual';
    }
    lastSolved = false;
    moveQueue.push({
      face: face,
      prime: !!prime,
      kind: 'manual',
      record: true,
      isSolve: false,
      isUndo: false,
      duration: BASE_DURATION.manual * SPEED_FACTORS[speedKey]
    });
    updateControls();
    updateStatus();
    startNextMove();
  }

  function handleScramble() {
    if (isBusy()) return;
    mode = 'scramble';
    lastSolved = false;
    const sequence = generateScramble(22);
    for (let i = 0; i < sequence.length; i++) {
      moveQueue.push({
        face: sequence[i].face,
        prime: sequence[i].prime,
        kind: 'scramble',
        record: true,
        isSolve: false,
        isUndo: false,
        duration: BASE_DURATION.scramble * SPEED_FACTORS[speedKey]
      });
    }
    updateControls();
    updateStatus();
    startNextMove();
  }

  function handleSolve() {
    if (isBusy()) return;
    if (history.length === 0) {
      showToast('魔方已经是还原状态', 'info');
      return;
    }
    mode = 'solve';
    for (let i = history.length - 1; i >= 0; i--) {
      moveQueue.push({
        face: history[i].face,
        prime: !history[i].prime,
        kind: 'solve',
        record: false,
        isSolve: true,
        isUndo: false,
        duration: BASE_DURATION.solve * SPEED_FACTORS[speedKey]
      });
    }
    updateControls();
    updateStatus();
    startNextMove();
  }

  function handleUndo() {
    if (isBusy()) return;
    if (history.length === 0) {
      showToast('没有可撤销的步骤', 'info');
      return;
    }
    const last = history.pop();
    mode = 'undo';
    moveQueue.push({
      face: last.face,
      prime: !last.prime,
      kind: 'undo',
      record: false,
      isSolve: false,
      isUndo: true,
      duration: BASE_DURATION.undo * SPEED_FACTORS[speedKey]
    });
    syncTimer(true);
    updateHUD();
    updateControls();
    updateStatus();
    startNextMove();
  }

  function handleStepSolve() {
    if (isBusy()) return;
    if (history.length === 0) {
      showToast('魔方已经是还原状态', 'info');
      return;
    }
    lastSolved = false;
    const last = history.pop();
    mode = 'step';
    moveQueue.push({
      face: last.face,
      prime: !last.prime,
      kind: 'step',
      record: false,
      isSolve: false,
      isUndo: false,
      duration: BASE_DURATION.step * SPEED_FACTORS[speedKey]
    });
    syncTimer(true);
    updateHUD();
    updateControls();
    updateStatus();
    startNextMove();
  }

  function handleReset() {
    moveQueue = [];
    currentMove = null;
    mode = 'idle';
    history = [];
    lastSolved = true;
    timeState.elapsed = 0;
    timeState.running = false;
    celebration.active = false;
    buildCube();
    intro.active = !reduceMotion;
    intro.t = reduceMotion ? 1 : 0;
    updateHUD();
    updateControls();
    updateStatus();
    showToast('已重置为还原状态', 'info');
  }

  function updateCamera(dt) {
    const smoothing = 1 - Math.exp(-9 * dt);
    view.theta += (view.targetTheta - view.theta) * smoothing;
    view.phi += (view.targetPhi - view.phi) * smoothing;
    view.radius += (view.targetRadius - view.radius) * smoothing;

    const sinPhi = Math.sin(view.phi);
    camera.position.set(
      view.target.x + view.radius * sinPhi * Math.sin(view.theta),
      view.target.y + view.radius * Math.cos(view.phi),
      view.target.z + view.radius * sinPhi * Math.cos(view.theta)
    );
    camera.lookAt(view.target);
  }

  function updateVisual(dt) {
    let scale = 1;
    if (intro.active) {
      intro.t = Math.min(1, intro.t + dt / 1.05);
      if (intro.t >= 1) {
        intro.active = false;
      }
      scale = easeOutBack(intro.t);
    }

    if (celebration.active) {
      celebration.t += dt / 0.9;
      const progress = Math.min(1, celebration.t);
      scale *= 1 + Math.sin(progress * Math.PI) * 0.075;
      if (progress >= 1) {
        celebration.active = false;
      }
    }

    cubeGroup.scale.setScalar(Math.max(0.001, scale));
    cubeGroup.position.y = Math.sin(visualTime * 0.9) * 0.035 - (intro.active ? (1 - intro.t) * 0.3 : 0);
    glowMaterial.opacity = 0.66 + Math.sin(visualTime * 1.4) * 0.06 + (celebration.active ? 0.18 : 0);
  }

  function animate() {
    window.requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.1);
    visualTime += dt;
    updateMoves(dt);
    updateCamera(dt);
    updateVisual(dt);
    updateTimerText();
    dust.rotation.y += dt * 0.012;
    renderer.render(scene, camera);
  }

  function buildMoveButtons() {
    const fragment = document.createDocumentFragment();
    FACE_KEYS.forEach(function (face) {
      const group = document.createElement('div');
      group.className = 'face-group';
      group.style.setProperty('--face', FACE_META[face].css);

      const dot = document.createElement('span');
      dot.className = 'face-dot';
      dot.setAttribute('aria-hidden', 'true');
      group.append(dot);

      const clockwise = document.createElement('button');
      clockwise.type = 'button';
      clockwise.className = 'move-btn';
      clockwise.dataset.face = face;
      clockwise.dataset.prime = '0';
      clockwise.textContent = face;
      clockwise.title = FACE_META[face].label + '顺时针 (' + face + ')';
      clockwise.setAttribute('aria-label', FACE_META[face].label + '顺时针');
      clockwise.addEventListener('click', function () {
        handleManualMove(face, false);
      });

      const counter = document.createElement('button');
      counter.type = 'button';
      counter.className = 'move-btn';
      counter.dataset.face = face;
      counter.dataset.prime = '1';
      counter.textContent = face + '′';
      counter.title = FACE_META[face].label + '逆时针 (' + face + '′)';
      counter.setAttribute('aria-label', FACE_META[face].label + '逆时针');
      counter.addEventListener('click', function () {
        handleManualMove(face, true);
      });

      group.append(clockwise, counter);
      fragment.appendChild(group);
      moveButtons.push(clockwise, counter);
    });
    movesEl.appendChild(fragment);
  }

  function buildFaceControls() {
    const counterClockwiseIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="1 4 1 10 7 10"></polyline><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path></svg>';
    const clockwiseIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="23 4 23 10 17 10"></polyline><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path></svg>';
    const fragment = document.createDocumentFragment();

    FACE_KEYS.forEach(function (face) {
      const meta = FACE_META[face];
      const group = document.createElement('div');
      group.className = 'face-control';
      group.style.setProperty('--face', meta.css);

      const label = document.createElement('span');
      label.className = 'face-name';
      const dot = document.createElement('i');
      dot.className = 'face-dot';
      dot.setAttribute('aria-hidden', 'true');
      const name = document.createElement('span');
      name.textContent = meta.short;
      label.append(dot, name);

      const counterClockwise = document.createElement('button');
      counterClockwise.type = 'button';
      counterClockwise.className = 'arrow-btn';
      counterClockwise.dataset.face = face;
      counterClockwise.dataset.prime = '1';
      counterClockwise.innerHTML = counterClockwiseIcon;
      counterClockwise.title = meta.label + '逆时针（面向该面看）';
      counterClockwise.setAttribute('aria-label', meta.label + '逆时针');
      counterClockwise.addEventListener('click', function () {
        handleManualMove(face, true);
      });

      const clockwise = document.createElement('button');
      clockwise.type = 'button';
      clockwise.className = 'arrow-btn';
      clockwise.dataset.face = face;
      clockwise.dataset.prime = '0';
      clockwise.innerHTML = clockwiseIcon;
      clockwise.title = meta.label + '顺时针（面向该面看）';
      clockwise.setAttribute('aria-label', meta.label + '顺时针');
      clockwise.addEventListener('click', function () {
        handleManualMove(face, false);
      });

      group.append(label, counterClockwise, clockwise);
      fragment.appendChild(group);
      moveButtons.push(counterClockwise, clockwise);
    });

    faceControlsEl.appendChild(fragment);
  }

  function loadNotationPreference() {
    try {
      return window.localStorage.getItem('rubik.standardNotation') === '1';
    } catch (error) {
      return false;
    }
  }

  function setStandardNotation(enabled, persist) {
    standardNotation = !!enabled;
    notationToggle.checked = standardNotation;
    notationSwitchEl.classList.toggle('is-on', standardNotation);
    faceControlsEl.hidden = standardNotation;
    notationPanelEl.hidden = !standardNotation;
    document.body.classList.toggle('standard-notation', standardNotation);
    manualHintEl.textContent = standardNotation
      ? 'U上 D下 L左 R右 F前 B后 · ′逆时针'
      : '拖动表面转动 · 空白处旋转视角';
    manualHintEl.title = standardNotation
      ? 'U / D / L / R / F / B 分别对应上、下、左、右、前、后层；带 ′ 为逆时针'
      : '直接拖动魔方表面也可转动，拖动空白处可旋转视角，滚轮或双指缩放';
    if (persist) {
      try {
        window.localStorage.setItem('rubik.standardNotation', standardNotation ? '1' : '0');
      } catch (error) {}
    }
    updateControls();
  }

  function handleResize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    view.target.y = computeViewTargetY(width, height);
    if (!userAdjustedView) {
      view.targetRadius = computeBaseRadius();
    }
  }

  function updatePinch() {
    if (!pinchState) return;
    const points = Array.from(pointerState.values());
    if (points.length < 2) return;
    const first = points[0];
    const second = points[1];
    const centerX = (first.x + second.x) / 2;
    const centerY = (first.y + second.y) / 2;
    const distance = Math.hypot(first.x - second.x, first.y - second.y) || 1;
    view.targetTheta = pinchState.theta - (centerX - pinchState.centerX) * 0.0055;
    view.targetPhi = clamp(pinchState.phi + (centerY - pinchState.centerY) * 0.0055, 0.22, Math.PI - 0.22);
    view.targetRadius = clamp(pinchState.radius * (pinchState.distance / distance), MIN_RADIUS, MAX_RADIUS);
    userAdjustedView = true;
  }

  function beginPinch() {
    const points = Array.from(pointerState.values());
    if (points.length < 2) return;
    const first = points[0];
    const second = points[1];
    pinchState = {
      centerX: (first.x + second.x) / 2,
      centerY: (first.y + second.y) / 2,
      distance: Math.hypot(first.x - second.x, first.y - second.y) || 1,
      theta: view.targetTheta,
      phi: view.targetPhi,
      radius: view.targetRadius
    };
    dragState = { mode: 'pinch' };
  }

  function pickCubeFace(clientX, clientY) {
    if (clickableMeshes.length === 0) return null;
    const rect = canvas.getBoundingClientRect();
    pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    camera.updateMatrixWorld(true);
    cubeGroup.updateMatrixWorld(true);
    raycaster.setFromCamera(pointerNdc, camera);
    const hits = raycaster.intersectObjects(clickableMeshes, false);
    if (hits.length === 0) return null;

    const intersection = hits[0];
    const cubie = intersection.object.userData.cubie;
    if (!cubie || !intersection.face) return null;

    const localNormal = intersection.face.normal
      .clone()
      .transformDirection(intersection.object.matrixWorld)
      .applyQuaternion(cubeGroup.quaternion.clone().invert());

    let selected = null;
    for (let i = 0; i < STICKER_DIRECTIONS.length; i++) {
      const direction = STICKER_DIRECTIONS[i];
      if (Math.sign(cubie.position[direction.axis]) !== direction.value) continue;
      const score = localNormal.dot(direction.normal);
      if (!selected || score > selected.score) {
        selected = {
          face: direction.key,
          normal: direction.normal.clone(),
          score: score
        };
      }
    }
    if (!selected || selected.score < 0.15) return null;

    const localPoint = cubeGroup.worldToLocal(intersection.point.clone());
    return {
      face: selected.face,
      normal: selected.normal,
      localPoint: localPoint,
      center: selected.normal.clone()
    };
  }

  function triggerFaceTurn(hit, dx, dy) {
    camera.updateMatrixWorld(true);
    cubeGroup.updateMatrixWorld(true);
    const inverse = cubeGroup.quaternion.clone().invert();
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).applyQuaternion(inverse);
    const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1).applyQuaternion(inverse);
    const normal = hit.normal;
    const drag = right.clone().multiplyScalar(dx).add(up.clone().multiplyScalar(-dy));
    drag.addScaledVector(normal, -drag.dot(normal));
    if (drag.lengthSq() < 0.000001) return;

    let radial = hit.localPoint.clone().sub(hit.center);
    radial.addScaledVector(normal, -radial.dot(normal));
    if (radial.lengthSq() < 0.02) {
      const fallbackUp = up.clone().addScaledVector(normal, -up.dot(normal));
      const fallbackRight = right.clone().addScaledVector(normal, -right.dot(normal));
      if (Math.abs(dx) >= Math.abs(dy) && fallbackUp.lengthSq() > 0.000001) {
        radial.copy(fallbackUp);
      } else if (fallbackRight.lengthSq() > 0.000001) {
        radial.copy(fallbackRight);
      } else if (fallbackUp.lengthSq() > 0.000001) {
        radial.copy(fallbackUp);
      } else {
        return;
      }
    }

    const cross = new THREE.Vector3().crossVectors(radial, drag);
    const sign = cross.dot(normal);
    if (Math.abs(sign) < 0.0000001) return;
    handleManualMove(hit.face, sign > 0);
  }

  function releasePointer(event) {
    pointerState.delete(event.pointerId);
    if (pointerState.size === 0) {
      pinchState = null;
      dragState = null;
      canvas.classList.remove('dragging');
    } else if (pointerState.size === 1) {
      pinchState = null;
      dragState = { mode: 'suppress' };
    } else {
      beginPinch();
    }
  }

  canvas.addEventListener('pointerdown', function (event) {
    canvas.setPointerCapture(event.pointerId);
    pointerState.set(event.pointerId, { x: event.clientX, y: event.clientY });
    canvas.classList.add('dragging');

    if (pointerState.size === 2) {
      beginPinch();
      return;
    }
    if (pointerState.size > 2) {
      return;
    }

    const orbitButton = event.button === 1 || event.button === 2 || event.shiftKey;
    const hit = !orbitButton && event.button === 0 && !isBusy()
      ? pickCubeFace(event.clientX, event.clientY)
      : null;

    dragState = {
      mode: hit ? 'face' : 'orbit',
      startX: event.clientX,
      startY: event.clientY,
      hit: hit,
      triggered: false
    };
  });

  canvas.addEventListener('pointermove', function (event) {
    const point = pointerState.get(event.pointerId);
    if (!point) return;
    const dx = event.clientX - point.x;
    const dy = event.clientY - point.y;
    point.x = event.clientX;
    point.y = event.clientY;

    if (pointerState.size >= 2) {
      updatePinch();
      return;
    }
    if (!dragState) return;

    if (dragState.mode === 'orbit') {
      view.targetTheta -= dx * 0.0055;
      view.targetPhi = clamp(view.targetPhi + dy * 0.0055, 0.22, Math.PI - 0.22);
    } else if (dragState.mode === 'face' && !dragState.triggered) {
      const totalDx = event.clientX - dragState.startX;
      const totalDy = event.clientY - dragState.startY;
      if (Math.hypot(totalDx, totalDy) >= FACE_DRAG_THRESHOLD) {
        dragState.triggered = true;
        if (!isBusy()) {
          triggerFaceTurn(dragState.hit, totalDx, totalDy);
        }
      }
    }
  });

  canvas.addEventListener('pointerup', releasePointer);
  canvas.addEventListener('pointercancel', releasePointer);
  canvas.addEventListener('lostpointercapture', releasePointer);

  canvas.addEventListener('contextmenu', function (event) {
    event.preventDefault();
  });

  canvas.addEventListener('wheel', function (event) {
    event.preventDefault();
    view.targetRadius = clamp(view.targetRadius + event.deltaY * 0.0018, MIN_RADIUS, MAX_RADIUS);
    userAdjustedView = true;
  }, { passive: false });

  canvas.addEventListener('dblclick', function () {
    view.targetTheta = 0.72;
    view.targetPhi = 1.08;
    view.targetRadius = computeBaseRadius();
    userAdjustedView = false;
  });

  window.addEventListener('keydown', function (event) {
    if (event.repeat) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target;
    const tag = target && target.tagName ? target.tagName : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (tag === 'BUTTON' && (event.code === 'Space' || event.key === 'Enter')) return;

    const face = event.key && event.key.length === 1 ? event.key.toUpperCase() : '';
    if (FACE_META[face]) {
      event.preventDefault();
      handleManualMove(face, event.shiftKey);
      return;
    }
    if (event.code === 'Space') {
      event.preventDefault();
      handleScramble();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      handleSolve();
    } else if (event.key.toLowerCase() === 'n') {
      event.preventDefault();
      handleStepSolve();
    } else if (event.key === 'Backspace') {
      event.preventDefault();
      handleUndo();
    }
  });

  scrambleBtn.addEventListener('click', handleScramble);
  solveBtn.addEventListener('click', handleSolve);
  stepBtn.addEventListener('click', handleStepSolve);
  undoBtn.addEventListener('click', handleUndo);
  resetBtn.addEventListener('click', handleReset);
  notationToggle.addEventListener('change', function () {
    setStandardNotation(notationToggle.checked, true);
  });
  speedSelect.addEventListener('change', function () {
    speedKey = speedSelect.value;
  });
  document.addEventListener('click', function (event) {
    const target = event.target;
    if (!target || !target.closest) return;
    const button = target.closest('button');
    if (button && event.detail > 0) {
      button.blur();
    }
    if (target.closest('.notation-switch') && event.detail > 0) {
      notationToggle.blur();
    }
  });
  window.addEventListener('resize', handleResize);

  window.rubikCube = Object.freeze({
    scramble: handleScramble,
    solve: handleSolve,
    step: handleStepSolve,
    undo: handleUndo,
    reset: handleReset,
    turn: function (face, prime) {
      const key = String(face || '').toUpperCase();
      if (FACE_META[key]) {
        handleManualMove(key, !!prime);
      }
    },
    facePoint: function (face) {
      const key = String(face || '').toUpperCase();
      const meta = FACE_META[key];
      if (!meta) return null;
      cubeGroup.updateMatrixWorld(true);
      camera.updateMatrixWorld(true);
      const point = new THREE.Vector3();
      point[meta.axis] = meta.layer * 1.49;
      point.applyMatrix4(cubeGroup.matrixWorld).project(camera);
      return {
        x: (point.x * 0.5 + 0.5) * window.innerWidth,
        y: (-point.y * 0.5 + 0.5) * window.innerHeight
      };
    },
    getState: function () {
      return {
        mode: mode,
        busy: isBusy(),
        animating: !!currentMove,
        queued: moveQueue.length,
        solved: isCubeSolved(),
        history: history.map(function (item) {
          return item.face + (item.prime ? '′' : '');
        }),
        speed: speedKey,
        timer: formatTime(mode === 'scramble' ? 0 : timeState.running ? performance.now() - timeState.startedAt : timeState.elapsed),
        notation: standardNotation,
        cameraRadius: view.radius,
        cameraTargetRadius: view.targetRadius,
        cameraTheta: view.theta,
        cameraPhi: view.phi
      };
    }
  });

  buildFaceControls();
  buildMoveButtons();
  setStandardNotation(loadNotationPreference(), false);
  updateHUD();
  updateControls();
  updateStatus();
  updateCamera(0);

  animate();

  window.setTimeout(function () {
    if (loadingEl) {
      loadingEl.classList.add('hidden');
    }
  }, 520);

  window.setTimeout(function () {
    if (loadingEl && loadingEl.parentNode) {
      loadingEl.parentNode.removeChild(loadingEl);
    }
  }, 1600);
})();
