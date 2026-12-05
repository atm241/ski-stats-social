import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "./db";
import { addMaintenanceLog, createGearItem, deleteGearItem, setDayGear, updateGearItem, userQuiver } from "./quiver";
import { makeUser, resetDb, saveParkCityDay } from "./test/db";

beforeEach(resetDb);

describe("Digital Quiver", () => {
  it("auto-defaults the first ski, auto-assigns it on saveDay, and tracks wax wear", async () => {
    const u = await makeUser("skier");
    const first = await createGearItem(u.id, { name: "Enforcer 100", kind: "ski", brand: "Nordica", lengthCm: 184, waistMm: 100, din: 9.5, bslMm: 315 });
    expect("item" in first).toBe(true);
    if (!("item" in first)) return;
    expect(first.item.isDefault).toBe(true);

    // Saving a new day auto-attaches the default active gear
    const day = await saveParkCityDay(u.id);
    const saved = await prisma.skiDay.findUniqueOrThrow({ where: { id: day.id } });
    expect(saved.gearId).toBe(first.item.id);

    let quiver = await userQuiver(u.id);
    expect(quiver).toHaveLength(1);
    expect(quiver[0].totalDays).toBe(1);
    expect(quiver[0].daysSinceWax).toBe(1);
    expect(quiver[0].verticalSinceWaxM).toBeGreaterThan(0);

    // Logging a hot wax on or after the ski date resets wear since wax to 0
    const logRes = await addMaintenanceLog(u.id, first.item.id, { kind: "wax", date: day.localDate, notes: "Swix Blue" });
    expect("log" in logRes).toBe(true);
    quiver = await userQuiver(u.id);
    expect(quiver[0].daysSinceWax).toBe(0);
    expect(quiver[0].verticalSinceWaxM).toBe(0);
    expect(quiver[0].lastWaxDate).toBe(day.localDate);
  });

  it("enforces single default and strict ownership on mutations and day assignment", async () => {
    const [alice, bob] = [await makeUser("alice"), await makeUser("bob")];
    const g1 = await createGearItem(alice.id, { name: "QST 106", kind: "ski" });
    const g2 = await createGearItem(alice.id, { name: "Mindbender 99Ti", kind: "ski", isDefault: true });
    if (!("item" in g1) || !("item" in g2)) throw new Error("gear create failed");

    const aliceGear = await userQuiver(alice.id);
    expect(aliceGear.find((g) => g.id === g1.item.id)?.isDefault).toBe(false);
    expect(aliceGear.find((g) => g.id === g2.item.id)?.isDefault).toBe(true);

    // Bob cannot mutate, log maintenance on, delete, or assign Alice's gear
    expect(await updateGearItem(bob.id, g2.item.id, { name: "Stolen" })).toBeNull();
    expect(await deleteGearItem(bob.id, g2.item.id)).toBe(false);
    const badLog = await addMaintenanceLog(bob.id, g2.item.id, { kind: "wax", date: "2026-01-15" });
    expect("error" in badLog).toBe(true);

    const bobDay = await saveParkCityDay(bob.id);
    expect((await setDayGear(bob.id, bobDay.id, g2.item.id)).ok).toBe(false);
    expect((await setDayGear(alice.id, bobDay.id, g2.item.id)).ok).toBe(false);
  });
});
