// Loaded before everything else: reads .env and sets the clinic's timezone.
import "dotenv/config";

// Appointment times are the clinic's local times. Hosts usually run on UTC, which would
// shift every reminder, slot and refund deadline by 5.5 hours, so the zone is set here.
const zone = process.env.CLINIC_TIMEZONE || "Asia/Kolkata";
try {
  new Intl.DateTimeFormat("en", { timeZone: zone });
} catch {
  console.error(`[env] CLINIC_TIMEZONE "${zone}" isn't a timezone name. Use one like Asia/Kolkata.`);
  process.exit(1);
}
process.env.TZ = zone;
