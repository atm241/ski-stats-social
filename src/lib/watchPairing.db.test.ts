import { beforeEach, describe, expect, it } from "vitest";
import { POST as approve } from "@/app/api/watch/approve/route";
import { createApiToken } from "./auth";
import { prisma } from "./db";
import { makeUser, resetDb } from "./test/db";
import { approvePairing, claimPairing, PAIRING_MS, startPairing } from "./watchPairing";

beforeEach(resetDb);

describe("connecting a watch", () => {
  it("hands the watch one working token after the code is entered", async () => {
    const u = await makeUser();
    const { code, secret } = await startPairing();
    expect(code).toMatch(/^[A-Z2-9]{6}$/);
    expect(await claimPairing(secret)).toEqual({ status: "waiting" });

    // typed sloppily on a phone
    expect(await approvePairing(u.id, ` ${code.slice(0, 3)}-${code.slice(3).toLowerCase()} `)).toBe(true);
    const claims = await Promise.all([claimPairing(secret), claimPairing(secret)]);
    const got = claims.filter((c) => c.status === "connected");
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ username: u.username });
    expect(await prisma.apiToken.findMany({ select: { userId: true, name: true } })).toEqual([{ userId: u.id, name: "Apple Watch" }]);
    expect(await claimPairing(secret)).toEqual({ status: "expired" });
  });

  it("can't be taken over with the code alone, or by a second account", async () => {
    const [a, b] = [await makeUser(), await makeUser()];
    const { code, secret } = await startPairing();
    expect(await claimPairing(code)).toEqual({ status: "expired" });
    expect(await approvePairing(a.id, code)).toBe(true);
    expect(await approvePairing(b.id, code)).toBe(false);
    expect(await claimPairing(secret)).toMatchObject({ status: "connected", username: a.username });
  });

  it("stops working after ten minutes", async () => {
    const u = await makeUser();
    const { code, secret } = await startPairing();
    const later = new Date(Date.now() + PAIRING_MS + 1000);
    expect(await approvePairing(u.id, code, later)).toBe(false);
    expect(await claimPairing(secret, later)).toEqual({ status: "expired" });
    await startPairing(later);
    expect(await prisma.watchPairing.count()).toBe(1);
  });

  it("needs a signed-in caller and limits guesses", async () => {
    const u = await makeUser();
    const token = await createApiToken(u.id, "Gapr app");
    const send = (code: string, auth = `Bearer ${token}`) => approve(new Request("http://localhost/api/watch/approve", { method: "POST", headers: { authorization: auth }, body: JSON.stringify({ code }) }));
    expect((await send("abcdef", "Bearer pp_nope")).status).toBe(401);
    const { code } = await startPairing();
    expect((await send(code)).status).toBe(200);
    for (let i = 0; i < 9; i++) expect((await send("222222")).status).toBe(404);
    expect((await send("222222")).status).toBe(429);
  });
});
