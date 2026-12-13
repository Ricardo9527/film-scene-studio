// A decoded SPZ still needs Spark's first sort. Keep drawing the old scene until then.
export function splatSwitch(load, notify, redraw) {
  let serial = 0, current, pending;
  const emit = (id,state) => notify({splatEvent:state,id,hasPrevious:!!current});
  return {
    get active() { return current; },
    async select(id, enabled) {
      serial = id;
      pending?.dispose();
      pending = undefined;
      if (!enabled) {
        current?.dispose();
        current = undefined;
        emit(id,'frames');
        redraw();
        return;
      }
      emit(id,'loading');
      try {
        const next = await load(id,redraw);
        if (serial !== id) { next.dispose(); return; }
        pending = next;
        redraw();
      } catch {
        if (serial === id) emit(id,'failed');
      }
    },
    draw(render, frames) {
      if (pending) {
        try {
          render(pending.scene);
          if (pending.isDrawable()) {
            current?.dispose();
            current = pending;
            pending = undefined;
            emit(serial,'ready');
            return;
          }
        } catch {
          pending.dispose();
          pending = undefined;
          emit(serial,'failed');
        }
      }
      render(current?.scene ?? frames);
    },
  };
}
