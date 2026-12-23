import sharp from "sharp";
import { beforeEach, describe, expect, it } from "vitest";
import { GET as getDay } from "@/app/api/days/[id]/route";
import { POST as addPhoto } from "@/app/api/days/[id]/photos/route";
import { GET as getFeed } from "@/app/api/feed/route";
import { GET as getPhoto } from "@/app/api/photos/[id]/route";
import type { ApiDayDetail, ApiFeed, ApiPhoto } from "./apiTypes";
import { createApiToken } from "./auth";
import { addComment } from "./comments";
import { prisma } from "./db";
import { setDayKudos } from "./kudos";
import { openReports, resolveReport } from "./moderation";
import { becomeFriends } from "./people";
import { blockUserByUsername, createContentReport } from "./safety";
import { makeUser, resetDb, saveParkCityDay } from "./test/db";

beforeEach(resetDb);

const req = (token: string | null, init: RequestInit = {}) => new Request("http://localhost/api", { ...init, headers: token ? { authorization: `Bearer ${token}` } : {} });
const params = (id: string) => ({ params: Promise.resolve({ id }) });

/** A sideways 200x100 phone photo that says where it was taken. */
const phonePhoto = () =>
  sharp({ create: { width: 200, height: 100, channels: 3, background: "#88aacc" } })
    .withExif({ IFD0: { Make: "Apple" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "40/1 37/1 0/1", GPSLongitudeRef: "W", GPSLongitude: "111/1 29/1 0/1" } })
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer();

async function upload(token: string, dayId: string, bytes: Uint8Array, type = "image/jpeg") {
  const form = new FormData();
  form.append("file", new File([new Uint8Array(bytes)], "photo.jpg", { type }));
  return addPhoto(req(token, { method: "POST", body: form }), params(dayId));
}

describe("ski-day photos", () => {
  it("keeps only the picture: no location or camera details, turned upright", async () => {
    const ann = await makeUser("ann");
    const token = await createApiToken(ann.id, "app");
    const day = await saveParkCityDay(ann.id);
    const original = await phonePhoto();
    expect((await sharp(original).metadata()).exif).toBeDefined();

    const res = await upload(token, day.id, original);
    expect(res.status).toBe(200);
    const photo = (await res.json()) as ApiPhoto;
    expect([photo.width, photo.height]).toEqual([100, 200]);

    const served = Buffer.from(await (await getPhoto(req(token), params(photo.id))).arrayBuffer());
    const meta = await sharp(served).metadata();
    expect([meta.exif, meta.xmp, meta.iptc, meta.orientation]).toEqual([undefined, undefined, undefined, undefined]);
    expect(served.includes("Apple")).toBe(false);
  });

  it("refuses files that only claim to be pictures, other people's days, and more than the plan allows", async () => {
    const [ann, bob] = [await makeUser("ann"), await makeUser("bob")];
    const [annToken, bobToken] = [await createApiToken(ann.id, "app"), await createApiToken(bob.id, "app")];
    const day = await saveParkCityDay(ann.id);
    const jpeg = await phonePhoto();
    expect((await upload(annToken, day.id, new TextEncoder().encode("<script>"))).status).toBe(400);
    expect((await upload(annToken, day.id, jpeg.subarray(0, 60))).status).toBe(400);
    expect((await upload(bobToken, day.id, jpeg)).status).toBe(404);
    for (let i = 0; i < 3; i++) expect((await upload(annToken, day.id, jpeg)).status).toBe(200);
    expect((await upload(annToken, day.id, jpeg)).status).toBe(400);
  });

  it("shows photos and kudos in the feed and on the day, and hides them from someone blocked", async () => {
    const [ann, bob, cat] = [await makeUser("ann"), await makeUser("bob"), await makeUser("cat")];
    await becomeFriends(ann.id, bob.id);
    await becomeFriends(bob.id, cat.id);
    const [annToken, bobToken, catToken] = [await createApiToken(ann.id, "app"), await createApiToken(bob.id, "app"), await createApiToken(cat.id, "app")];
    const day = await saveParkCityDay(ann.id);
    await prisma.skiDay.update({ where: { id: day.id }, data: { visibility: "friends" } });
    const photo = (await (await upload(annToken, day.id, await phonePhoto())).json()) as ApiPhoto;
    await setDayKudos(bob.id, day.id, true);
    await addComment(bob.id, day.id, "nice");

    const feedFor = async (token: string | null) => ((await (await getFeed(req(token))).json()) as ApiFeed).days.find((d) => d.id === day.id);
    const photoStatus = async (token: string | null) => (await getPhoto(req(token), params(photo.id))).status;

    expect(await feedFor(bobToken)).toMatchObject({ photos: [photo], kudos: { count: 1, liked: true, canLike: true }, commentCount: 1 });
    expect(await feedFor(annToken)).toMatchObject({ kudos: { count: 1, liked: false, canLike: false } });
    const detail = (await (await getDay(req(bobToken), params(day.id))).json()) as ApiDayDetail;
    expect(detail).toMatchObject({ photos: [photo], maxPhotos: 3, kudos: { count: 1, liked: true, canLike: true } });
    expect(await photoStatus(bobToken)).toBe(200);
    expect(await photoStatus(catToken)).toBe(404); // friends only

    await blockUserByUsername(ann.id, "bob");
    expect(await feedFor(bobToken)).toBeUndefined();
    expect(await photoStatus(bobToken)).toBe(404);
    expect((await setDayKudos(bob.id, day.id, true)).ok).toBe(false);
    expect((await feedFor(annToken))?.commentCount).toBe(0); // the count matches the comments Ann can read
  });

  it("lets a report take a photo and caption down", async () => {
    const [ann, bob] = [await makeUser("ann"), await makeUser("bob")];
    const token = await createApiToken(ann.id, "app");
    const day = await saveParkCityDay(ann.id);
    const photo = (await (await upload(token, day.id, await phonePhoto())).json()) as ApiPhoto;
    const r = await createContentReport(bob.id, { targetType: "day", targetId: day.id, reason: "inappropriate" });
    if (!r.ok) throw new Error(r.error);
    expect((await openReports())[0].photoIds).toEqual([photo.id]);
    await resolveReport(r.id, "remove");
    expect((await getPhoto(req(null), params(photo.id))).status).toBe(404);
  });
});
