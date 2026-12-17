import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { verifyRead } from "../../lib/cms/command";
import { localTime, registrationState, vietnamTime } from "../../lib/cms/scheduling";
import { isPrivateResultField, isStudioMediaSrc, readResults, studioMediaObjectName, studioMediaUrl } from "../../lib/cms/validation";
test("Giờ Việt Nam và trạng thái không mâu thuẫn", () => {
  assert.equal(localTime("2026-12-15T19:30:00Z"), "2026-12-16T02:30");
  assert.equal(vietnamTime("2026-12-16T02:30"), "2026-12-16T02:30+07:00");
  assert.throws(() => vietnamTime("2026-02-30T02:30"));
  const row = { registration_open: true, registration_url: "https://example.org", registration_closes_at: "2026-12-15T00:00:00Z" };
  assert.equal(registrationState({ ...row, status: "completed" }), "completed");
  assert.equal(registrationState({ ...row, status: "ongoing" }), "ongoing");
  assert.equal(registrationState(row, Date.parse(row.registration_closes_at)), "upcoming");
  assert.equal(registrationState(row, 0), "registration_open");
});
test("Ảnh tách theo vị trí và album", () => {
  const f = new FormData();
  for (const p of [1, 2, 3]) {
    f.set("top_" + p, "Đội " + p);
    f.set("top_" + p + "_image", "/images/" + p);
  }
  f.append("album_image", "/images/a");
  f.append("album_image", "/images/b");
  const validate = (url: string) => url.startsWith("/images/");
  assert.deepEqual(
    readResults(f, validate).placements.map((x) => x.imageUrl),
    ["/images/1", "/images/2", "/images/3"],
  );
  assert.equal(readResults(f, validate).recap_album.length, 2);
  f.delete("top_2");
  assert.throws(() => readResults(f, validate));
});
test("Lệnh đọc có chữ ký hợp lệ, từ chối nhóm, sai chủ, sai nội dung, quá hạn, thay đổi kênh", () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const pub = String(publicKey.export({ type: "spki", format: "pem" }));
  const now = Date.now(),
    origin = "https://demo.invalid",
    path = "/api/cms/v1/tournaments";
  const payload = ["studio.read.v1", "troly", "zalo-private", "owner", "m1", String(now), "GET", origin, path, ""];
  const h = {
    "x-tiger-agent": "troly",
    "x-tiger-channel": "zalo-private",
    "x-tiger-sender": "owner",
    "x-tiger-at": String(now),
    "x-tiger-message": "m1",
    "x-tiger-signature": sign(null, Buffer.from(JSON.stringify(payload)), privateKey).toString("base64"),
  };
  const req = (headers = {}, suffix = "") => new Request(origin + path + suffix, { headers: { ...h, ...headers } });
  assert.ok(verifyRead(req(), pub, "owner", now));
  for (const r of [
    req({ "x-tiger-channel": "group" }),
    req({ "x-tiger-sender": "other" }),
    req({ "x-tiger-agent": "cskh" }),
    req({}, "?id=2"),
    req({ "x-tiger-message": "m2" }),
  ])
    assert.equal(verifyRead(r, pub, "owner", now), false);
  assert.equal(verifyRead(req(), pub, "owner", now + 31000), false);
  assert.equal(verifyRead(req(), undefined, "owner", now), false);
});
test("Ảnh kết quả giải ở kho riêng: chỉ nhận đúng đường dẫn và đúng trường", () => {
  const id = "11111111-2222-3333-4444-555555555555";
  const ok = studioMediaUrl("tournaments/top_1_image/" + id + ".webp");
  assert.equal(ok, "/api/studio-media/tournaments/top_1_image/" + id + ".webp");
  assert.equal(studioMediaObjectName(ok), "tournaments/top_1_image/" + id + ".webp");
  assert.ok(isStudioMediaSrc(ok));
  for (const bad of [
    "/api/studio-media/tournaments/image_url/" + id + ".webp",
    "/api/studio-media/tournaments/top_4_image/" + id + ".webp",
    "/api/studio-media/tournaments/top_1_image/" + id + ".gif",
    "/api/studio-media/tournaments/top_1_image/../" + id + ".webp",
    "/api/studio-media/promotions/recap_cover/" + id + ".webp",
    "/api/studio-media/tournaments/top_1_image/" + id + ".webp?x=1",
    "https://evil.example/api/studio-media/tournaments/top_1_image/" + id + ".webp",
    "tournaments/top_1_image/" + id + ".webp",
  ])
    assert.equal(studioMediaObjectName(bad), null, bad);
  for (const field of ["top_1_image", "top_2_image", "top_3_image", "recap_cover", "album_image"]) assert.ok(isPrivateResultField("tournaments", field), field);
  for (const [resource, field] of [["tournaments", "image_url"], ["tournaments", "poster_url"], ["tournaments", "video_url"], ["promotions", "image_url"], ["promotions", "recap_cover"]]) assert.ok(!isPrivateResultField(resource, field), resource + "." + field);
});
