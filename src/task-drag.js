// Mouse starts after a small movement. Touch leaves native scrolling available until a long press.
function bindTaskDrag(handle, label, locate, drop) {
  handle.classList.add("daily-flow-draggable");
  handle.addEventListener("contextmenu", event => {
    if (event.button !== 2 || event.pointerType === "touch") event.preventDefault();
  });
  function begin(event) {
    const touch = event.type === "touchstart";
    if (touch ? event.touches.length !== 1 : event.button !== 0) return;
    const doc = handle.ownerDocument;
    if (!touch) event.preventDefault();
    const start = touch ? event.touches[0] : event;
    const controller = new AbortController();
    const options = { capture: true, passive: false, signal: controller.signal };
    let ghost, target, timer, frame, source, lift;
    let point = start;
    function clearTarget() {
      target?.element.removeAttribute("data-drop");
      target = null;
    }
    function paint() {
      frame = 0;
      if (!handle.isConnected) return cancel();
      const { clientX: x, clientY: y } = point;
      const hit = doc.elementFromPoint(x, y);
      clearTarget();
      target = hit && locate(hit, y);
      if (target) target.element.dataset.drop = target.side || "inside";
      if (lift) {
        lift.style.transform = 'translate3d(' + (x - start.clientX) + 'px,' + (y - start.clientY) + 'px,0) scale(1.04)';
        ghost.hidden = !target?.hint;
      }
      ghost.textContent = target?.hint || label;
      ghost.style.left = Math.max(4, Math.min(x - 18, doc.documentElement.clientWidth - ghost.offsetWidth - 4)) + "px";
      ghost.style.top = Math.max(0, y - 42) + "px";
      const scroll = hit?.closest(".daily-flow-task-list-scroll, .daily-flow-detail-content, .daily-flow-modal-body, .daily-flow-week-time-scroll, .daily-flow-month-viewport, .daily-flow-week-column");
      if (scroll) {
        const box = scroll.getBoundingClientRect();
        const old = scroll.scrollTop;
        if (y < box.top + 24) scroll.scrollTop -= 6;
        else if (y > box.bottom - 24) scroll.scrollTop += 6;
        if (old !== scroll.scrollTop) frame = requestAnimationFrame(paint);
      }
    }
    function activate() {
      if (!handle.isConnected) return cancel();
      ghost = doc.createElement("div");
      ghost.className = "daily-flow-drag-ghost";
      doc.body.append(ghost);
      if (touch) {
        source = handle.closest(".daily-flow-task-row, .daily-flow-composer-check-row, .daily-flow-agenda-task") || handle;
        const rect = source.getBoundingClientRect();
        lift = doc.createElement("div");
        lift.className = "daily-flow-touch-lift";
        if (handle.closest(".is-calendar")) lift.classList.add("is-calendar");
        lift.inert = true;
        lift.setAttribute("aria-hidden", "true");
        Object.assign(lift.style, {
          left: rect.left + "px", top: rect.top + "px", width: rect.width + "px", height: rect.height + "px",
          transformOrigin: (start.clientX - rect.left) + "px " + (start.clientY - rect.top) + "px"
        });
        const copy = source.cloneNode(true);
        copy.removeAttribute("data-task-id");
        copy.removeAttribute("id");
        for (const el of copy.querySelectorAll("[id]")) el.removeAttribute("id");
        lift.append(copy);
        (handle.closest(".daily-flow-shell") || doc.body).append(lift);
        source.classList.add("is-lifted");
        doc.addEventListener("contextmenu", e => e.preventDefault(), options);
      }
      handle.classList.add("is-dragging");
      paint();
    }
    function move(e) {
      if (touch && e.touches.length !== 1) return cancel();
      point = touch ? e.touches[0] : e;
      if (!ghost) {
        if (Math.hypot(point.clientX - start.clientX, point.clientY - start.clientY) < 7) return;
        if (touch) return cancel();
        activate();
      }
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      if (!frame) frame = requestAnimationFrame(paint);
    }
    function cancel() {
      controller.abort();
      clearTimeout(timer);
      if (frame) cancelAnimationFrame(frame);
      clearTarget();
      ghost?.remove();
      lift?.remove();
      source?.classList.remove("is-lifted");
      handle.classList.remove("is-dragging");
    }
    function end(e) {
      if (!ghost) return cancel();
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      const last = touch ? e.changedTouches[0] : e;
      const hit = doc.elementFromPoint(last.clientX, last.clientY);
      const result = hit && locate(hit, last.clientY);
      cancel();
      if (!touch) {
        const suppress = click => { click.preventDefault(); click.stopPropagation(); };
        doc.addEventListener("click", suppress, { capture: true, once: true });
        setTimeout(() => doc.removeEventListener("click", suppress, true), 0);
      }
      if (result && Math.hypot(last.clientX - start.clientX, last.clientY - start.clientY) >= 7) drop(result);
    }
    if (touch) {
      timer = setTimeout(activate, 380);
      doc.addEventListener("touchcancel", cancel, options);
      doc.addEventListener("touchstart", cancel, options);
    }
    doc.addEventListener(touch ? "touchmove" : "mousemove", move, options);
    doc.addEventListener(touch ? "touchend" : "mouseup", end, options);
    doc.addEventListener("keydown", e => { if (e.key === "Escape") cancel(); }, options);
    doc.defaultView.addEventListener("blur", cancel, { signal: controller.signal });
  }
  handle.addEventListener("mousedown", begin);
  handle.addEventListener("touchstart", begin, { passive: true });
}

module.exports = { bindTaskDrag };
