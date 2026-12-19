import { describe, expect, it } from "vitest";
import { createFrameScheduler } from "./stage";

function createFakeClock() {
  let nextId = 1;
  let time = 0;
  let hidden = false;
  const pending = new Map<number, (now: number) => void>();
  let maxPending = 0;

  const schedule = (cb: (now: number) => void) => {
    const id = nextId++;
    pending.set(id, cb);
    if (pending.size > maxPending) maxPending = pending.size;
    return id;
  };
  const cancel = (id: number) => {
    pending.delete(id);
  };
  const flushOne = (dtMs = 16) => {
    time += dtMs;
    const entry = pending.entries().next();
    if (entry.done) return false;
    const [id, cb] = entry.value;
    pending.delete(id);
    cb(time);
    return true;
  };

  return {
    schedule,
    cancel,
    now: () => time,
    isHidden: () => hidden,
    setHidden: (v: boolean) => {
      hidden = v;
    },
    pendingCount: () => pending.size,
    maxPending: () => maxPending,
    flushOne,
  };
}

describe("createFrameScheduler", () => {
  it("prevents re-entrant rAF fork bombs when requestRender runs inside tick", () => {
    const clock = createFakeClock();
    let ticks = 0;
    let settled = 0;
    const scheduler = createFrameScheduler({
      schedule: clock.schedule,
      cancel: clock.cancel,
      now: clock.now,
      isHidden: clock.isHidden,
      continuous: false,
      tick: () => {
        ticks++;
        // Simulates OrbitControls.update() dispatching "change" synchronously inside loop()
        scheduler.requestRender();
        return ticks < 10;
      },
      onSettled: () => settled++,
    });

    scheduler.requestRender();
    for (let i = 0; i < 10; i++) {
      expect(clock.pendingCount()).toBe(1);
      clock.flushOne();
    }
    expect(ticks).toBe(10);
    expect(clock.maxPending()).toBe(1);
    // dirty was set inside tick 10 so one more frame runs; once idle, stop re-triggering
    expect(settled).toBe(0);
    expect(clock.pendingCount()).toBe(1);
  });

  it("coalesces multiple requestRender calls outside tick into one rAF", () => {
    const clock = createFakeClock();
    let ticks = 0;
    let settled = 0;
    const scheduler = createFrameScheduler({
      schedule: clock.schedule,
      cancel: clock.cancel,
      now: clock.now,
      isHidden: clock.isHidden,
      continuous: false,
      tick: () => {
        ticks++;
        return false;
      },
      onSettled: () => settled++,
    });

    scheduler.requestRender();
    scheduler.requestRender();
    scheduler.requestRender();
    expect(clock.pendingCount()).toBe(1);
    clock.flushOne();
    expect(ticks).toBe(1);
    expect(settled).toBe(1);
    expect(clock.pendingCount()).toBe(0);
  });

  it("keeps ticking while interacting and fires onSettled once after release", () => {
    const clock = createFakeClock();
    let ticks = 0;
    let settled = 0;
    const scheduler = createFrameScheduler({
      schedule: clock.schedule,
      cancel: clock.cancel,
      now: clock.now,
      isHidden: clock.isHidden,
      continuous: false,
      tick: () => {
        ticks++;
        return false;
      },
      onSettled: () => settled++,
    });

    scheduler.setInteracting(true);
    clock.flushOne();
    clock.flushOne();
    clock.flushOne();
    expect(ticks).toBe(3);
    expect(settled).toBe(0);
    expect(clock.pendingCount()).toBe(1);

    scheduler.setInteracting(false);
    clock.flushOne();
    expect(ticks).toBe(4);
    expect(settled).toBe(1);
    expect(clock.pendingCount()).toBe(0);
  });

  it("keeps strictly one pending rAF in continuous mode even with re-entrant requestRender", () => {
    const clock = createFakeClock();
    let ticks = 0;
    const scheduler = createFrameScheduler({
      schedule: clock.schedule,
      cancel: clock.cancel,
      now: clock.now,
      isHidden: clock.isHidden,
      continuous: true,
      tick: () => {
        ticks++;
        scheduler.requestRender();
        return true;
      },
    });

    scheduler.requestRender();
    for (let i = 0; i < 8; i++) {
      expect(clock.pendingCount()).toBe(1);
      clock.flushOne();
    }
    expect(ticks).toBe(8);
    expect(clock.maxPending()).toBe(1);
  });

  it("cancels pending rAF while paused and resumes when unpaused", () => {
    const clock = createFakeClock();
    let ticks = 0;
    const scheduler = createFrameScheduler({
      schedule: clock.schedule,
      cancel: clock.cancel,
      now: clock.now,
      isHidden: clock.isHidden,
      continuous: false,
      tick: () => {
        ticks++;
        return false;
      },
    });

    scheduler.requestRender();
    expect(clock.pendingCount()).toBe(1);
    scheduler.setPaused(true);
    expect(clock.pendingCount()).toBe(0);
    scheduler.requestRender();
    expect(clock.pendingCount()).toBe(0);
    scheduler.setPaused(false);
    expect(clock.pendingCount()).toBe(1);
    clock.flushOne();
    expect(ticks).toBe(1);
  });

  it("cancels pending rAF on dispose and ignores subsequent calls", () => {
    const clock = createFakeClock();
    let ticks = 0;
    const scheduler = createFrameScheduler({
      schedule: clock.schedule,
      cancel: clock.cancel,
      now: clock.now,
      isHidden: clock.isHidden,
      continuous: true,
      tick: () => {
        ticks++;
        return true;
      },
    });

    scheduler.requestRender();
    expect(clock.pendingCount()).toBe(1);
    scheduler.dispose();
    expect(clock.pendingCount()).toBe(0);
    scheduler.requestRender();
    scheduler.setInteracting(true);
    scheduler.setPaused(false);
    scheduler.onVisibilityChange();
    expect(clock.pendingCount()).toBe(0);
    expect(ticks).toBe(0);
  });
});
