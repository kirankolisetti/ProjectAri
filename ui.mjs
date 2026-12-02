const angles = [
  ['Living room', 1], ['Living room', 2], ['Bedroom', 1], ['Living room', 3],
  ['Living room', 4], ['Bedroom', 2], ['Bedroom', 3], ['Bedroom', 4],
  ['Kitchen', 1], ['Bathroom', 1], ['Bathroom', 2], ['Bathroom', 3],
  ['Kitchen', 2], ['Kitchen', 3], ['Kitchen', 4], ['Bathroom', 4],
];
const photos = angles.map(([room, angle], index) => ({
  label: room + ' · ' + angle,
  description: room + ' reference, view ' + angle,
  src: './assets/reference/' + String(index + 1).padStart(2, '0') + '.jpg',
}));
photos.push({
  label: 'Ari Kale',
  description: 'Ari Kale character reference with front, three-quarter and full-length views',
  src: './assets/ari-reference.jpg',
});

export function setupUI({ start, pause, resume, reset, interact, drink, cycleView }) {
  const get = id => document.getElementById(id);
  const canvas = get('view');
  const title = get('title-screen');
  const pauseScreen = get('pause-screen');
  const startButton = get('start');
  const hud = get('hud');
  const dialog = get('info-dialog');
  const grid = get('gallery-grid');
  const detail = get('gallery-detail');
  const action = get('interact');
  const actionText = get('prompt-text');
  const drinkButton = get('drink');
  const toastBox = get('toast');
  const stick = get('stick');
  const stickCap = get('stick-cap');
  const touch = { x: 0, z: 0, lookX: 0, lookY: 0 };
  let stickPointer = null;
  let currentPhoto = 0;
  let selectedThumbnail = null;
  let opener = null;
  let toastTimer = 0;

  function centerStick() {
    touch.x = 0;
    touch.z = 0;
    touch.lookX = 0;
    touch.lookY = 0;
    stickPointer = null;
    stickCap.style.transform = '';
  }

  function setState(state) {
    document.body.dataset.state = state;
    if (dialog.open) dialog.close();
    title.hidden = state !== 'title';
    pauseScreen.hidden = state !== 'paused';
    hud.hidden = state !== 'playing';
    centerStick();
    if (state === 'playing') canvas.focus({ preventScroll: true });
    if (state === 'paused') get('resume').focus({ preventScroll: true });
  }

  function showGrid(restoreFocus) {
    detail.hidden = true;
    grid.hidden = false;
    if (restoreFocus && selectedThumbnail) selectedThumbnail.focus({ preventScroll: false });
  }

  function showPhoto(index) {
    currentPhoto = (index + photos.length) % photos.length;
    const photo = photos[currentPhoto];
    selectedThumbnail = grid.children[currentPhoto];
    const image = get('detail-image');
    image.src = photo.src;
    image.alt = photo.description;
    get('detail-caption').textContent = photo.label;
    const entering = detail.hidden;
    grid.hidden = true;
    detail.hidden = false;
    dialog.scrollTop = 0;
    if (entering) get('back-grid').focus({ preventScroll: true });
  }

  for (const [index, photo] of photos.entries()) {
    const button = document.createElement('button');
    button.className = 'gallery-item';
    button.type = 'button';
    button.setAttribute('aria-label', 'View ' + photo.description);
    const image = document.createElement('img');
    image.loading = 'lazy';
    image.decoding = 'async';
    image.src = photo.src;
    image.alt = '';
    const caption = document.createElement('span');
    caption.textContent = photo.label;
    button.append(image, caption);
    button.addEventListener('click', () => showPhoto(index));
    grid.append(button);
  }

  function openInfo(kind, button) {
    opener = button;
    get('dialog-heading').textContent = kind === 'gallery' ? 'Photo references' : 'Controls';
    get('gallery').hidden = kind !== 'gallery';
    get('controls').hidden = kind !== 'controls';
    showGrid(false);
    dialog.showModal();
    dialog.scrollTop = 0;
    get('close-info').focus({ preventScroll: true });
  }

  document.querySelectorAll('[data-open]').forEach(button => {
    button.addEventListener('click', () => openInfo(button.dataset.open, button));
  });
  get('close-info').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    if (opener && opener.offsetParent !== null) opener.focus({ preventScroll: true });
    opener = null;
  });
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  });
  window.addEventListener('keydown', event => {
    if (!dialog.open) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!detail.hidden && !get('gallery').hidden) showGrid(true);
      else dialog.close();
      return;
    }
    if (!detail.hidden && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault();
      event.stopImmediatePropagation();
      showPhoto(currentPhoto + (event.key === 'ArrowLeft' ? -1 : 1));
    }
  }, { capture: true });
  get('prev-photo').addEventListener('click', () => showPhoto(currentPhoto - 1));
  get('next-photo').addEventListener('click', () => showPhoto(currentPhoto + 1));
  get('back-grid').addEventListener('click', () => showGrid(true));

  startButton.addEventListener('click', () => start());
  get('pause-game').addEventListener('click', () => pause());
  get('resume').addEventListener('click', () => resume());
  get('reset').addEventListener('click', () => reset());
  get('touch-view').addEventListener('click', () => cycleView());
  action.addEventListener('click', () => interact());
  drinkButton.addEventListener('click', () => drink());

  function updateStick(event) {
    if (event.pointerId !== stickPointer) return;
    const box = stick.getBoundingClientRect();
    const radius = box.width * 0.34;
    const dx = event.clientX - box.left - box.width / 2;
    const dy = event.clientY - box.top - box.height / 2;
    const distance = Math.hypot(dx, dy);
    const magnitude = Math.min(1, distance / radius);
    touch.x = distance ? dx / distance * magnitude : 0;
    touch.z = distance ? dy / distance * magnitude : 0;
    stickCap.style.transform = 'translate(' + touch.x * radius + 'px,' + touch.z * radius + 'px)';
  }

  stick.addEventListener('pointerdown', event => {
    if (stickPointer !== null) return;
    event.preventDefault();
    stickPointer = event.pointerId;
    stick.setPointerCapture(event.pointerId);
    updateStick(event);
  });
  stick.addEventListener('pointermove', updateStick);
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    stick.addEventListener(type, event => {
      if (event.pointerId === stickPointer) centerStick();
    });
  }
  window.addEventListener('blur', centerStick);

  return {
    touch,
    ready() {
      get('load-error').hidden = true;
      startButton.disabled = false;
      startButton.querySelector('span').textContent = 'Enter apartment';
    },
    fail(message) {
      setState('title');
      startButton.disabled = true;
      startButton.querySelector('span').textContent = 'Apartment unavailable';
      const error = get('load-error');
      error.textContent = message;
      error.hidden = false;
    },
    playing() { setState('playing'); },
    paused() { setState('paused'); },
    room(name) {
      const label = get('room-name');
      if (label.textContent !== name) label.textContent = name;
    },
    drinkPrompt(available,label='Drink') {
      const caption=drinkButton.querySelector('span');if(available&&caption.textContent!==label)caption.textContent=label;
      if (drinkButton.hidden !== !available) drinkButton.hidden = !available;
    },
    prompt(text) {
      const label = text || '';
      if (actionText.textContent !== label) actionText.textContent = label;
      if (action.hidden !== !label) action.hidden = !label;
    },
    toast(text) {
      window.clearTimeout(toastTimer);
      toastBox.textContent = text || '';
      toastBox.hidden = !text;
      if (text) toastTimer = window.setTimeout(() => { toastBox.hidden = true; }, 2400);
    },
  };
}
