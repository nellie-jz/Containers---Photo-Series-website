// The single-plate view: a clicked plate zooms out of the row, becomes a 3D
// frame that turns with the cursor, and shows its info beside it.
//
// The zoom starts with a flat copy of the photo, and the 3D frame fades in over it
// on the way. The photo under the cursor is prepared in 3D ahead of the click. If the browser can't draw 3D, or the
// photo isn't of a 10 x 21 inch plate, the flat copy simply stays.

import { plateInfo } from "./info.js";

const PLATE_ASPECT = 10 / 21;
const ZOOM_MS = 750; // also in the page's styles
const BLEND_MS = 450;
const TURN_AREA = 0.5; // share of the window, from its left side, where the cursor turns the frame

const upright = matchMedia("(max-aspect-ratio: 1/1)"); // the info is below the frame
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
  let dragged = 0;        // how far a finger has moved, to tell a turn from a tap
  let near = false;       // whether the cursor is turning the frame
  let easeFrom = 0;       // when the frame last started or stopped following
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
    const details = plateInfo(photo, position);
    document.getElementById("plateName").textContent = details.name;
    const lines = ["year", "edition", "dimensions", "material", "price"].filter((name) => details[name]);
    document.getElementById("plateFacts").replaceChildren(...lines.map((name) => {
      const item = document.createElement("li");
      item.className = name;
      item.textContent = details[name];
      return item;
    }));
    const inquire = document.getElementById("plateInquire");
    inquire.hidden = !inquiryEmail;
    if (inquiryEmail) {
      const subject = `Inquiry about ${details.name}`;
      inquire.href = `mailto:${inquiryEmail}?subject=${encodeURIComponent(subject)}`;
    }
  }

  // Runs `measure` with the row in its normal place, whatever it is doing.
  function withRowAtRest(measure) {
    row.style.transition = "none";
    const wasOpen = document.body.classList.contains("plate-open");
    document.body.classList.remove("plate-open");
    const result = measure();
    document.body.classList.toggle("plate-open", wasOpen);
    row.getBoundingClientRect(); // settle before transitions come back
    row.style.transition = "";
    return result;
  }

  // Moves the faded row so that the empty spot the photo left is behind the info,
  // which is made to fit between the photos on either side.
  function placeRow() {
    withRowAtRest(() => {
      const photo = source.getBoundingClientRect();
      const frame = source.parentElement.getBoundingClientRect();
      const area = row.getBoundingClientRect();
      const text = info.getBoundingClientRect();
      const across = area.left + area.width / 2;
      const down = area.top + area.height / 2;
      const scale = parseFloat(getComputedStyle(row).getPropertyValue("--row-scale"));
      const shift = (to, center, from) => to - (center + (from - center) * scale);
      const x = shift(text.left + text.width / 2, across, photo.left + photo.width / 2);
      const y = shift(text.top + text.height / 2, down, photo.top + photo.height / 2);
      row.style.setProperty("--row-x", upright.matches ? "0px" : `${x}px`);
      row.style.setProperty("--row-y", upright.matches ? "0px" : `${y}px`);
      const gap = parseFloat(getComputedStyle(source.parentElement.parentElement).columnGap) + frame.width - photo.width;
      info.style.setProperty("--slot", `${(photo.width + gap * 2) * scale - 16}px`);
    });
  }

  // The transform that puts the large plate exactly over the photo in the row.
  function overSource() {
    const from = withRowAtRest(() => source.getBoundingClientRect());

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
    near = false;
    view.classList.remove("near");
    fillInfo(photo, position, inquiryEmail);
    const ready = canBe3D(photo) && load(image);

    flat.src = image.src;
    flat.style.aspectRatio = photo.aspect;
    flat.style.fontSize = `${flat.offsetHeight * photo.aspect}px`; // scales the shadow, as in the row
    fade(flat, 1, 0);
    fade(canvas, 0, 0);
    placeRow();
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
    easeFrom = performance.now();
    requestAnimationFrame((time) => turn(time, time, now));
    await wait(calm.matches ? 0 : BLEND_MS);
    if (now === visit) fade(flat, 0, 200);
  }

  function turn(time, last, now) {
    if (now !== visit) return;
    // follows the cursor lazily at first, then more closely
    const settled = Math.min(1, Math.max(0, (time - easeFrom) / 1600));
    const lag = 650 - 490 * settled;
    const ease = calm.matches ? 1 : 1 - Math.exp(-(time - last) / lag);
    angle = Math.abs(target - angle) < 0.0005 ? target : angle + (target - angle) * ease;
    plate.setAngle(angle);
    plate.render();
    requestAnimationFrame((next) => turn(next, time, now));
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

  // The row takes a moment to adjust to a new window size.
  let resizeTimer = null;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (source && !closing()) placeRow(); }, 400);
  });

  const closing = () => view.classList.contains("closing");

  function follow(isNear) {
    if (isNear === near) return;
    near = isNear;
    easeFrom = performance.now(); // start and stop following gently
    view.classList.toggle("near", near);
    if (!near) target = 0;
  }

  // Across the left part of the window, the cursor turns the frame: from its back
  // (left end) through the front (over its middle) to its back again (right end).
  // Anywhere else, the frame rests facing front. In narrow windows, where the frame
  // is in the middle, a margin around it takes the place of the left part.
  view.addEventListener("pointermove", (e) => {
    if (closing() || performance.now() - openedAt < ZOOM_MS * 0.8) return; // still on the move
    if (e.pointerType !== "mouse") {
      if (drag === null) return;
      dragged += Math.abs(e.clientX - drag);
      target += (e.clientX - drag) * 0.012;
      drag = e.clientX;
      return;
    }
    const frame = flat.getBoundingClientRect();
    const middle = frame.left + frame.width / 2;
    const infoBeside = info.getBoundingClientRect().left > frame.right;
    const margin = frame.width * 0.2;
    const start = infoBeside ? 0 : frame.left - margin;
    const end = infoBeside ? Math.max(innerWidth * TURN_AREA, frame.right) : frame.right + margin;
    const offset = e.clientX - middle;
    const across = offset / (offset < 0 ? middle - start : end - middle);
    const isNear = Math.abs(across) <= 1 && !info.contains(e.target) && !closeButton.contains(e.target);
    follow(isNear);
    if (isNear) target = across * Math.PI;
  });
  view.addEventListener("pointerdown", (e) => {
    dragged = 0;
    if (e.pointerType !== "mouse" && holder.contains(e.target)) drag = e.clientX;
  });
  for (const type of ["pointerup", "pointercancel"]) view.addEventListener(type, () => { drag = null; });
  document.documentElement.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") follow(false); });

  view.addEventListener("click", (e) => {
    // a double-click on a photo shouldn't open it and close it again
    if (performance.now() - openedAt < 400) return;
    if (dragged > 8 || document.getElementById("plateInquire").contains(e.target)) return;
    const beside = !holder.contains(e.target) && !info.contains(e.target);
    if (upright.matches || beside) close();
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
