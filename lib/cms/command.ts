import { verify, createHash } from "node:crypto";
export const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export function verifyCommand(request: Request, raw: string, module: string) {
  const url = new URL(request.url);
  if (
    request.method !== "POST" ||
    url.origin !== "https://studio-staging.invalid" ||
    url.pathname !== "/api/cms/v1/" + module ||
    url.search ||
    raw.length > 65536
  )
    return null;
  try {
    const { agent, channel, sender, message, at, original, source } = JSON.parse(raw);
    if (
      agent !== "troly" ||
      !Number.isSafeInteger(at) ||
      Math.abs(Date.now() - at) > 30000 ||
      typeof message !== "string" ||
      !/^[a-zA-Z0-9_-]{1,100}$/.test(message) ||
      typeof original !== "string"
    )
      return null;
    const proposal = source === "suggestion";
    if (
      proposal ? sender !== "troly" || channel !== "internal" : source !== "human" || channel !== "zalo-private" || sender !== "owner-demo"
    )
      return null;
    const key = proposal ? process.env.STUDIO_PROPOSAL_PUBLIC : process.env.STUDIO_OWNER_PUBLIC;
    if (
      !key ||
      !verify(
        null,
        Buffer.from(JSON.stringify(["studio.command.v1", request.url, raw])),
        key.replaceAll("\\n", "\n"),
        Buffer.from(request.headers.get("x-tiger-signature") ?? "", "base64"),
      )
    )
      return null;
    // The simulator signs the original structured instruction. No second action supplied by a model.
    const instruction = JSON.parse(original);
    if (instruction.module !== module || proposal !== (instruction.action === "propose")) return null;
    return {
      instruction,
      message,
      original_hash: sha(original),
      digest: sha(JSON.stringify([agent, channel, sender, message, original])),
    };
  } catch {
    return null;
  }
}
// Only the trusted inbound adapter may sign. No private key lives in the CMS.
export function verifyRead(request: Request, publicKey: string | undefined, owner: string | undefined, now = Date.now()) {
  const h = request.headers,
    url = new URL(request.url);
  const time = h.get("x-tiger-at") ?? "",
    message = h.get("x-tiger-message") ?? "";
  const signature = h.get("x-tiger-signature") ?? "";
  if (
    !owner ||
    !publicKey ||
    request.method !== "GET" ||
    url.protocol !== "https:" ||
    !/^\d{13}$/.test(time) ||
    Math.abs(now - Number(time)) > 30000 ||
    !message ||
    !signature
  )
    return false;
  if (h.get("x-tiger-sender") !== owner || h.get("x-tiger-channel") !== "zalo-private" || h.get("x-tiger-agent") !== "troly") return false;
  const payload = JSON.stringify([
    "studio.read.v1",
    "troly",
    "zalo-private",
    owner,
    message,
    time,
    "GET",
    url.origin,
    url.pathname,
    url.search,
  ]);
  try {
    return verify(null, Buffer.from(payload), publicKey.replaceAll("\\n", "\n"), Buffer.from(signature, "base64"));
  } catch {
    return false;
  }
}
