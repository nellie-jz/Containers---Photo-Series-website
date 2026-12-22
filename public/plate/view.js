// The single-plate view: a clicked plate zooms out of the row, becomes a 3D
// frame that turns with the cursor, and shows its info beside it.
//
// The zoom starts with a flat copy of the photo, and the 3D frame fades in over it
// on the way. The photo under the cursor is prepared in 3D ahead of the click. If the browser can't draw 3D, or the
// photo isn't of a 10 x 21 inch plate, the flat copy simply stays.

const PLATE_ASPECT = 10 / 21;
const ZOOM_MS = 750; // also in the page's styles
const BLEND_MS = 450;

const calm = matchMedia("(prefers-reduced-motion: reduce)");
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createPlateView() {
  const view = document.getElementById("plateView");
  const holder = document.getElementById("plateHolder");
  const canvas = document.getElementById("plateCanvas");
  const flat = document.getElementById("plateFlat");
  const info = document.getElementById("plateInfo");
  const closeButton = document.getElementById("plateClose");
  const stage = document.getElementById("stage");
  const row = document.getElementById("viewport-inner");

  let source = null;      // the photo in the row that is open
  let visit = 0;          // goes up on every open and close, so late work can tell it is stale
  let openedAt = 0;
  let plate = null;       // the 3D frame, created once
  let preparing = null;
  let angle = 0;
  let target = 0;
  let drag = null;
  let shown = "";         // address of the photo the 3D frame currently has
  let warmTimer = null;

  // Loads the 3D frame ahead of the first click.
  function prepare() {
    preparing ??= (async () => {
      const { createPlate } = await import("./plate3d.js");
      const created = createPlate(canvas);
      await created.setSignature("/plate/signature.png");
      // draw every side once, so nothing has to be set up in the middle of a turn
      for (const side of [0.6, -0.6, Math.PI]) {
        await new Promise((resolve) => setTimeout(resolve, 30));
        created.setAngle(side);
        created.render();
      }
      await drawn();
      plate = created;
    })().catch((error) => console.error("The 3D frame isn't available.", error));
    return preparing;
  }

  // Resolves once the graphics card has caught up, so a click during the setup gets
  // a smooth flat zoom rather than a stalled 3D one.
  async function drawn() {
    const gl = canvas.getContext("webgl2");
    const mark = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    for (let i = 0; i < 200 && gl.clientWaitSync(mark, 0, 0) === gl.TIMEOUT_EXPIRED; i++) await wait(25);
    gl.deleteSync(mark);
  }

  const canBe3D = (photo) => Math.abs(photo.aspect / PLATE_ASPECT - 1) <= 0.03;

  // Puts a photo on the 3D frame, facing front. Returns whether that worked.
  function load(image) {
    if (!plate) return false;
    try {
      if (shown !== image.src) plate.setPhoto(image);
      shown = image.src;
      plate.setAngle(0);
      plate.render();
      return true;
    } catch (error) {
      console.error(error);
      return false;
    }
  }

  // Called while the cursor rests on a photo, or as it is pressed.
  function warm(image, photo, delay = 120) {
    clearTimeout(warmTimer);
    warmTimer = setTimeout(() => {
      if (!source && image.complete && image.naturalWidth && canBe3D(photo)) load(image);
    }, delay);
  }

  function fade(element, to, ms) {
    element.style.transition = calm.matches ? "none" : `opacity ${ms}ms ease-in-out`;
    element.style.opacity = to;
  }

  function fillInfo(photo, position, inquiryEmail) {
    const details = photo.info ?? {};
    const number = `Plate ${photo.fileNumber ?? position}`;
    document.getElementById("plateName").textContent = details.name || number;
    const list = document.getElementById("plateFacts");
    list.replaceChildren();
    const facts = [
      ["Number", details.name ? String(photo.fileNumber ?? position) : ""],
      ["Year", details.year],
      ["Edition", details.edition],
      ["Price", details.price],
    ];
    for (const [label, value] of facts) {
      if (!value) continue;
      const term = document.createElement("dt");
      const text = document.createElement("dd");
      term.textContent = label;
      text.textContent = value;
      list.append(term, text);
    }
    const inquire = document.getElementById("plateInquire");
    inquire.hidden = !inquiryEmail;
    if (inquiryEmail) {
      const subject = details.name ? `Inquiry about ${details.name} (${number})` : `Inquiry about ${number}`;
      inquire.href = `mailto:${inquiryEmail}?subject=${encodeURIComponent(subject)}`;
    }
  }

  // The transform that puts the large plate exactly over the photo in the row.
  function overSource() {
    row.style.transition = "none";
    const wasOpen = document.body.classList.contains("plate-open");
    document.body.classList.remove("plate-open");
    const from = source.getBoundingClientRect();
    document.body.classList.toggle("plate-open", wasOpen);
    row.getBoundingClientRect(); // settle before transitions come back
    row.style.transition = "";

    holder.style.transition = "none";
    holder.style.transform = "none";
    const to = flat.getBoundingClientRect();
    const x = from.left + from.width / 2 - (to.left + to.width / 2);
    const y = from.top + from.height / 2 - (to.top + to.height / 2);
    return `translate(${x}px, ${y}px) scale(${from.height / to.height})`;
  }

  async function open(image, photo, position, inquiryEmail) {
    if (source) return;
    const now = ++visit;
    clearTimeout(warmTimer);
    source = image;
    openedAt = performance.now();
    angle = target = 0;
    drag = null;
    fillInfo(photo, position, inquiryEmail);
    const ready = canBe3D(photo) && load(image);

    flat.src = image.src;
    flat.style.aspectRatio = photo.aspect;
    flat.style.fontSize = `${flat.offsetHeight * photo.aspect}px`; // scales the shadow, as in the row
    fade(flat, 1, 0);
    fade(canvas, 0, 0);
    const start = overSource();
    holder.style.transform = start;
    view.classList.add("open");
    image.style.visibility = "hidden";
    holder.getBoundingClientRect(); // start from the photo's place
    holder.style.transition = "";
    holder.style.transform = "none";
    document.body.classList.add("plate-open");
    stage.inert = true;
    view.focus({ preventScroll: true });

    if (!canBe3D(photo)) return;
    if (!ready) {
      await Promise.all([prepare(), image.decode().catch(() => {}), wait(calm.matches ? 0 : ZOOM_MS)]);
      if (now !== visit || !load(image)) return;
    } else if (!calm.matches) {
      await wait(120); // let the photo lift off the row first
      if (now !== visit) return;
    }

    // The frame fades in on top of the photo, which only leaves once it is covered.
    fade(canvas, 1, BLEND_MS);
    view.classList.add("turning");
    const began = performance.now();
    requestAnimationFrame((time) => turn(time, time, began, now));
    await wait(calm.matches ? 0 : BLEND_MS);
    if (now === visit) fade(flat, 0, 200);
  }

  function turn(time, last, began, now) {
    if (now !== visit) return;
    // follows the cursor lazily at first, then more closely
    const settled = Math.min(1, Math.max(0, (time - began) / 1600));
    const lag = 650 - 490 * settled;
    const ease = calm.matches ? 1 : 1 - Math.exp(-(time - last) / lag);
    angle = Math.abs(target - angle) < 0.0005 ? target : angle + (target - angle) * ease;
    plate.setAngle(angle);
    plate.render();
    requestAnimationFrame((next) => turn(next, time, began, now));
  }

  async function close() {
    if (!source) return;
    const now = ++visit;
    const image = source;
    const is3D = view.classList.contains("turning");
    view.classList.remove("turning");
    const end = overSource();
    holder.getBoundingClientRect();
    holder.style.transition = "";
    holder.style.transform = end;
    document.body.classList.remove("plate-open");
    view.classList.add("closing");

    // turn back to the front by the shorter way while gliding home, then blend
    // into the photo again
    if (is3D && !calm.matches) {
      const from = Math.atan2(Math.sin(angle), Math.cos(angle));
      const settleMs = ZOOM_MS * 0.6;
      const started = performance.now();
      fade(flat, 0, 0);
      requestAnimationFrame(function settle(time) {
        if (now !== visit) return;
        const t = Math.min(1, Math.max(0, (time - started) / settleMs));
        plate.setAngle(from * (1 - t) ** 3);
        plate.render();
        if (t < 1) return requestAnimationFrame(settle);
        fade(flat, 1, 0);
        fade(canvas, 0, ZOOM_MS - settleMs);
      });
    }
    await wait(calm.matches ? 0 : ZOOM_MS + 60);
    if (now !== visit) return;
    image.style.visibility = "";
    view.classList.remove("open", "closing");
    stage.inert = false;
    source = null;
  }

  const closing = () => view.classList.contains("closing");

  // Across the frame and the space around it, the cursor turns it from its back
  // (far left) through the front (over the middle) to its back again (far right).
  view.addEventListener("pointermove", (e) => {
    if (closing() || performance.now() - openedAt < ZOOM_MS * 0.8) return; // still on the move
    if (e.pointerType !== "mouse") {
      if (drag === null) return;
      target += (e.clientX - drag) * 0.012;
      drag = e.clientX;
      return;
    }
    const { left, width, height } = holder.getBoundingClientRect();
    const middle = left + width / 2;
    // each side reaches as far as the window or the info allows
    const reach = height * 0.62;
    const beside = info.getBoundingClientRect();
    const leftReach = Math.min(reach, middle - 4);
    const rightReach = beside.left > middle ? Math.min(reach, beside.left - middle - 8) : Math.min(reach, innerWidth - middle - 4);
    const offset = e.clientX - middle;
    const across = offset / (offset < 0 ? leftReach : rightReach);
    const away = Math.abs(across) > 1.05 || info.contains(e.target) || closeButton.contains(e.target);
    target = away ? 0 : Math.max(-1, Math.min(1, across)) * Math.PI;
  });
  view.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "mouse" && holder.contains(e.target)) drag = e.clientX;
  });
  for (const type of ["pointerup", "pointercancel"]) view.addEventListener(type, () => { drag = null; });
  document.documentElement.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") target = 0; });

  view.addEventListener("click", (e) => {
    // a double-click on a photo shouldn't open it and close it again
    if (performance.now() - openedAt < 400) return;
    if (closeButton.contains(e.target) || !(holder.contains(e.target) || info.contains(e.target))) close();
  });
  window.addEventListener("keydown", (e) => {
    if (!source || closing()) return;
    if (e.key === "Escape") close();
    const step = { ArrowLeft: -0.25, ArrowRight: 0.25 }[e.key];
    if (step) {
      target += step;
      e.preventDefault();
    }
  });

  return { open, prepare, warm };
}
