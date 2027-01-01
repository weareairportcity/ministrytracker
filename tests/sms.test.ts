import { afterEach, expect, it, vi } from "vitest";
import { sendSms, smsBalance } from "@/server/sms";

const answer = (body: object, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status }));
const live = (f: ReturnType<typeof answer>) => {
  vi.stubEnv("SMS_MODE", ""); vi.stubEnv("SMS_PROVIDER", ""); vi.stubEnv("MOOLRE_SMS_VASKEY", "vas"); vi.stubEnv("MOOLRE_SENDER_ID", "TACC"); vi.stubEnv("MOOLRE_API_URL", "");
  vi.stubGlobal("fetch", f);
  return () => { const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]; return { url, headers: init.headers as Record<string, string>, body: JSON.parse(init.body as string) }; };
};
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("sends a text the way Moolre asks", async () => {
  const sent = live(answer({ status: 1, code: "SMS01" }));
  await sendSms("0241112222", "Yaa’s code");
  const { url, headers, body } = sent();
  expect(url).toBe("https://api.moolre.com/open/sms/send");
  expect(headers["X-API-VASKEY"]).toBe("vas");
  expect(body).toMatchObject({ type: 1, senderid: "TACC", messages: [{ recipient: "0241112222", message: "Yaa's code" }] });
  expect(body.messages[0].ref).toBeTruthy();
});
it("fails when Moolre refuses with HTTP 200", async () => {
  live(answer({ status: 0, code: "ASMS07", message: "Sender ID is not approved" }));
  await expect(sendSms("0241112222", "Hi")).rejects.toThrow("ASMS07");
});
it("fails on a bad key or an unreadable answer", async () => {
  live(answer({ status: 0, code: "AIN01" }, 401));
  await expect(sendSms("0241112222", "Hi")).rejects.toThrow("AIN01");
  vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>", { status: 200 })));
  await expect(sendSms("0241112222", "Hi")).rejects.toThrow("refused");
});
it("never texts a made-up number", async () => {
  const f = answer({ status: 1 }); live(f);
  await sendSms("0001112222", "Hi");
  expect(f).not.toHaveBeenCalled();
});
it("reads the credit left", async () => {
  live(answer({ status: 1, code: "ASMQ03", data: { balance: 857 } }));
  expect(await smsBalance()).toBe(857);
});

const mnotify = (f: ReturnType<typeof answer>) => { const sent = live(f); vi.stubEnv("SMS_PROVIDER", "mnotify"); vi.stubEnv("MNOTIFY_API_KEY", "mk"); vi.stubEnv("MNOTIFY_SENDER_ID", "Church"); return sent; };
it("sends through mNotify when told to", async () => {
  const sent = mnotify(answer({ status: "success" }));
  await sendSms("0241112222", "Hi");
  const { url, body } = sent();
  expect(url).toBe("https://api.mnotify.com/api/sms/quick?key=mk");
  expect(body).toMatchObject({ recipient: ["233241112222"], sender: "Church", message: "Hi" });
});
it("fails when mNotify refuses", async () => {
  mnotify(answer({ status: "error", message: "sender id not found" }));
  await expect(sendSms("0241112222", "Hi")).rejects.toThrow("sender id not found");
});
