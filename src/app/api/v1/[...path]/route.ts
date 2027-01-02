import { cookies } from "next/headers";
import { z } from "zod";
import { deviceOf, signed, verifyCode } from "@/server/auth";
import { handle, readJson, sameSite } from "@/server/api";
import { Oops } from "@/server/db";
import { checkPasskey } from "@/server/passkeys";

const COOKIE = "docket_session";
const keep = () => ({ httpOnly: true, sameSite: "lax", secure: (process.env.APP_URL ?? "").startsWith("https"), path: "/", maxAge: 90 * 86_400 }) as const;
type Params = { params: Promise<{ path: string[] }> };

async function run(req: Request, { params }: Params) {
  const { path } = await params;
  const jar = await cookies();
  // Signing in, with a code or a passkey, is what sets the cookie.
  const how = req.method === "POST" ? path.join("/") : "";
  if (how === "auth/verify" || how === "auth/passkey/verify") {
    try {
      sameSite(req);
      const device = deviceOf(req.headers.get("user-agent"));
      if (how === "auth/passkey/verify") {
        const k = z.object({ challenge: z.uuid(), response: signed }).safeParse(await readJson(req));
        if (!k.success) return Response.json({ error: "That passkey didn't work. Try again." }, { status: 400 });
        jar.set(COOKIE, await checkPasskey(k.data.challenge, k.data.response as never, device), keep());
        return Response.json({ ok: true });
      }
      const b = z.object({ challenge: z.uuid(), code: z.string().max(12) }).safeParse(await readJson(req));
      if (!b.success) return Response.json({ error: "Enter the 6-digit code." }, { status: 400 });
      jar.set(COOKIE, await verifyCode(b.data.challenge, b.data.code, device), keep());
      return Response.json({ ok: true });
    } catch (e) {
      if (e instanceof Oops) return Response.json({ error: e.message }, { status: e.status });
      throw e;
    }
  }
  const res = await handle(req, path, jar.get(COOKIE)?.value);
  if (path.join("/") === "auth/logout" && res.ok) jar.delete(COOKIE);
  if (path.join("/") === "bundle" && res.ok) jar.set(COOKIE, jar.get(COOKIE)!.value, keep()); // each visit starts the 90 days again
  return res;
}
export { run as GET, run as POST, run as PUT, run as PATCH, run as DELETE };
