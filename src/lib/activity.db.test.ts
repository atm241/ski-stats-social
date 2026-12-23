import { generateKeyPairSync, verify } from "node:crypto";
import { createServer, type Http2Server } from "node:http2";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { activity, announceDay, markSeen, setNotify, unreadCount } from "./activity";
import { addComment } from "./comments";
import { prisma } from "./db";
import { setDayKudos } from "./kudos";
import { mergeSameDaySessions } from "./mergeDays";
import { becomeFriends, setFollowing } from "./people";
import { setDayVisibility } from "./privacy";
import { blockUserByUsername, unblockUserByUsername } from "./safety";
import { makeUser, resetDb, saveParkCityDay } from "./test/db";

beforeEach(resetDb);
afterEach(() => vi.unstubAllEnvs());

/** What someone's Activity page says right now. */
const list = async (id: string) => (await activity(await prisma.user.findUniqueOrThrow({ where: { id } }))).map((n) => `${n.who} ${n.action}`);
const unread = async (id: string) => unreadCount(await prisma.user.findUniqueOrThrow({ where: { id } }));

/** A day skied this morning, so it's news. */
async function freshDay(userId: string, hoursAgo = 8, seed?: number) {
  return saveParkCityDay(userId, new Date(Date.now() - hoursAgo * 3_600_000).toISOString(), seed);
}

async function friends() {
  const [ann, bob] = [await makeUser("ann"), await makeUser("bob")];
  await becomeFriends(ann.id, bob.id);
  await prisma.notification.deleteMany();
  return { ann, bob };
}

describe("a friend's day", () => {
  it("tells friends once, not followers, strangers or yourself", async () => {
    const { ann, bob } = await friends();
    const fan = await makeUser("fan");
    await setFollowing(fan, "bob", true);
    await prisma.notification.deleteMany();
    const day = await freshDay(bob.id);
    await announceDay(day.id);
    await announceDay(day.id);
    expect(await list(ann.id)).toEqual(["Bob skied Park City Mountain Resort"]);
    expect(await list(bob.id)).toEqual([]);
    expect(await list(fan.id)).toEqual([]);
  });

  it("says nothing about private days or old ones, and forgets a day that turns private", async () => {
    const { ann, bob } = await friends();
    await announceDay((await saveParkCityDay(bob.id)).id); // last season
    const day = await freshDay(bob.id);
    await setDayVisibility(bob.id, day.id, "private");
    await announceDay(day.id);
    expect(await prisma.notification.count()).toBe(0);
    await setDayVisibility(bob.id, day.id, "friends");
    await announceDay(day.id);
    expect(await list(ann.id)).toHaveLength(1);
    await setDayVisibility(bob.id, day.id, "private");
    expect(await list(ann.id)).toEqual([]);
    expect(await unread(ann.id)).toBe(0);
  });

  it("shows a friends-only day to nobody who stopped being a friend", async () => {
    const { ann, bob } = await friends();
    const day = await freshDay(bob.id);
    await setDayVisibility(bob.id, day.id, "friends");
    await announceDay(day.id);
    await setFollowing(bob, "ann", false);
    expect(await list(ann.id)).toEqual([]);
  });

  it("isn't news again when it's deleted and uploaded again", async () => {
    const { ann, bob } = await friends();
    const first = await freshDay(bob.id);
    await announceDay(first.id);
    const [before] = await prisma.notification.findMany();
    await prisma.skiDay.delete({ where: { id: first.id } });
    expect(await list(ann.id)).toEqual([]);
    const second = await freshDay(bob.id);
    await announceDay(second.id);
    expect(await prisma.notification.findMany()).toEqual([{ ...before, dayId: second.id }]);
  });
});

describe("kudos, comments and follows", () => {
  it("groups kudos, and taking them back removes them without a repeat later", async () => {
    const { ann, bob } = await friends();
    const [cat, dan] = [await makeUser("cat"), await makeUser("dan")];
    const day = await freshDay(bob.id);
    for (const u of [ann, cat, dan]) await setDayKudos(u.id, day.id, true);
    expect(await list(bob.id)).toEqual(["Dan and 2 others gave you kudos"]);
    await setDayKudos(dan.id, day.id, false);
    expect(await list(bob.id)).toEqual(["Cat and Ann gave you kudos"]);
    await markSeen(bob.id, Date.now());
    await setDayKudos(dan.id, day.id, true);
    expect(await list(bob.id)).toHaveLength(1);
    expect(await unread(bob.id)).toBe(0);
  });

  it("leaves out your own comments, and deleted ones", async () => {
    const { ann, bob } = await friends();
    const day = await freshDay(bob.id);
    await addComment(bob.id, day.id, "my own");
    expect(await list(bob.id)).toEqual([]);
    await addComment(ann.id, day.id, "nice turns");
    expect((await activity(await prisma.user.findUniqueOrThrow({ where: { id: bob.id } })))[0]).toMatchObject({ who: "Ann", action: "commented on your Park City Mountain Resort day", detail: "nice turns", dayId: day.id, unread: true });
    await prisma.comment.deleteMany({ where: { userId: ann.id } });
    expect(await list(bob.id)).toEqual([]);
  });

  it("tells you about a follower once, and an inviter who accepted", async () => {
    const [ann, bob] = [await makeUser("ann"), await makeUser("bob")];
    await setFollowing(ann, "bob", true);
    await setFollowing(ann, "bob", true);
    await setFollowing(ann, "bob", false);
    expect(await list(bob.id)).toEqual([]);
    await setFollowing(ann, "bob", true);
    expect(await list(bob.id)).toEqual(["Ann followed you"]);
    expect(await prisma.notification.count()).toBe(1);
    const cat = await makeUser("cat");
    await becomeFriends(cat.id, ann.id);
    expect(await list(ann.id)).toEqual(["Cat followed you"]);
    expect(await list(cat.id)).toEqual([]);
  });

  it("keeps activity on a day merged into another", async () => {
    const { ann, bob } = await friends();
    const [am, pm] = [await freshDay(bob.id, 30), await freshDay(bob.id, 20, 6)];
    await prisma.skiDay.updateMany({ data: { localDate: am.localDate } });
    await addComment(ann.id, pm.id, "second lap");
    expect((await mergeSameDaySessions(bob.id, am.id, pm.id)).ok).toBe(true);
    expect(await activity(await prisma.user.findUniqueOrThrow({ where: { id: bob.id } }))).toMatchObject([{ dayId: am.id, detail: "second lap" }]);
  });
});

describe("blocking and turning kinds off", () => {
  it("never tells blocked or suspended people about each other", async () => {
    const { ann, bob } = await friends();
    const day = await freshDay(bob.id);
    await setDayKudos(ann.id, day.id, true);
    await addComment(ann.id, day.id, "hi");
    await announceDay(day.id);
    expect(await list(bob.id)).toHaveLength(2);
    await blockUserByUsername(bob.id, "ann");
    expect([await list(ann.id), await list(bob.id), await unread(bob.id)]).toEqual([[], [], 0]);
    const before = await prisma.notification.count();
    await announceDay((await freshDay(bob.id, 40, 6)).id);
    await addComment(ann.id, day.id, "still here?");
    await setFollowing(ann, "bob", true);
    expect(await prisma.notification.count()).toBe(before);
    await unblockUserByUsername(bob.id, "ann");
    await prisma.user.update({ where: { id: ann.id }, data: { suspendedAt: new Date() } });
    expect(await list(bob.id)).toEqual([]);
  });

  it("drops a kind you turned off, old and new", async () => {
    const { ann, bob } = await friends();
    const day = await freshDay(bob.id);
    await setDayKudos(ann.id, day.id, true);
    await setNotify(bob, "kudos", false);
    expect(await list(bob.id)).toEqual([]);
    await addComment(ann.id, day.id, "hi");
    expect(await list(bob.id)).toHaveLength(1);
    expect(await setNotify({ id: bob.id, notifyOff: ["kudos"] }, "kudos", true)).toEqual([]);
  });
});

describe("push to iPhones", () => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  let apple: Http2Server;
  let sent: { path: string; headers: Record<string, unknown>; body: { aps: Record<string, unknown>; body: { url: string } } }[] = [];
  let answer = { status: 200, body: "" };

  beforeAll(async () => {
    apple = createServer();
    apple.on("stream", (stream, headers) => {
      let text = "";
      stream.on("data", (c) => (text += c));
      stream.on("end", () => {
        sent.push({ path: String(headers[":path"]), headers, body: JSON.parse(text) });
        stream.respond({ ":status": answer.status });
        stream.end(answer.body);
      });
    });
    await new Promise<void>((done) => apple.listen(0, done));
  });
  afterAll(() => void apple.close());
  beforeEach(() => {
    sent = [];
    answer = { status: 200, body: "" };
    vi.stubEnv("APNS_URL", `http://localhost:${(apple.address() as AddressInfo).port}`);
    vi.stubEnv("APNS_KEY", Buffer.from(privateKey.export({ type: "pkcs8", format: "pem" })).toString("base64"));
    vi.stubEnv("APNS_KEY_ID", "KEY1234567");
    vi.stubEnv("APNS_TEAM_ID", "TEAM123456");
  });

  const phone = async (userId: string, token: string) => {
    const apiToken = await prisma.apiToken.create({ data: { userId, name: "Gapr app", tokenHash: token } });
    await prisma.pushDevice.create({ data: { token, userId, apiTokenId: apiToken.id } });
    return apiToken;
  };

  it("signs and sends what the list says, once", async () => {
    const { ann, bob } = await friends();
    await phone(bob.id, "b0b");
    const day = await freshDay(bob.id);
    await addComment(ann.id, day.id, "nice turns");
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({
      path: "/3/device/b0b",
      headers: { "apns-topic": "app.gapr.mobile", "apns-push-type": "alert", "apns-priority": "10" },
      body: { aps: { alert: { title: "Ann commented on your Park City Mountain Resort day", body: "nice turns" }, badge: 1, sound: "default" }, body: { url: `/day/${day.id}` } },
    });
    const [head, claims, signature] = String(sent[0].headers.authorization).replace("bearer ", "").split(".");
    expect(JSON.parse(Buffer.from(head, "base64url").toString())).toEqual({ alg: "ES256", kid: "KEY1234567" });
    expect(verify("sha256", Buffer.from(`${head}.${claims}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"))).toBe(true);

    await addComment(ann.id, day.id, "and again"); // right after: listed, but the phone stays quiet
    await setDayKudos(ann.id, day.id, true);
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1].body.aps).toMatchObject({ badge: 3, "interruption-level": "passive" });
    expect(sent[1].body.aps).not.toHaveProperty("sound");
    expect(await list(bob.id)).toHaveLength(3);
  });

  it("forgets a phone that removed the app, and stops when the sign-in is revoked", async () => {
    const { ann, bob } = await friends();
    await phone(bob.id, "gone");
    const day = await freshDay(bob.id);
    answer = { status: 410, body: '{"reason":"Unregistered"}' };
    await addComment(ann.id, day.id, "hello");
    await vi.waitFor(async () => expect(await prisma.pushDevice.count()).toBe(0));

    const signIn = await phone(bob.id, "b0b");
    await prisma.apiToken.delete({ where: { id: signIn.id } });
    expect(await prisma.pushDevice.count()).toBe(0);
  });
});
