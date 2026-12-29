/** Next.js runs this once when the server starts. */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NODE_ENV === "production") {
    const { startPowderAlerts } = await import("./lib/powderAlerts");
    startPowderAlerts();
    const { startRunChecks } = await import("./lib/runOpenings");
    startRunChecks();
    const { startRopeCalls } = await import("./lib/ropeCalls");
    startRopeCalls();
  }
}
