// Shows the SMS credit left and, given a number, sends one test text: npx tsx scripts/check-sms.ts 0241234567
import { sendSms, smsBalance } from "../src/server/sms";
import { ghanaPhone } from "../src/shared/rules";

async function main() {
  console.log(`Sending through ${process.env.SMS_PROVIDER === "mnotify" ? "mNotify" : "Moolre"}`);
  console.log(`SMS credit left: ${await smsBalance()}`);
  if (!process.argv[2]) return;
  const phone = ghanaPhone(process.argv[2]);
  if (!phone) throw new Error("That is not a Ghana phone number");
  await sendSms(phone, "Ministry Tracker can send texts.");
  console.log(`Accepted for ${phone}. Check the phone.`);
}
main().catch((e) => { console.error((e as Error).message); process.exit(1); });
