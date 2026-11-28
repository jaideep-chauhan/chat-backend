const host = process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8088";
const deadline = Date.now() + 60_000;

while (Date.now() < deadline) {
  try {
    const response = await fetch(`http://${host}/`, { signal: AbortSignal.timeout(1000) });
    if (response.status > 0) {
      process.exit(0);
    }
  } catch {
    // Emulator is still starting.
  }
  await new Promise((resolve) => setTimeout(resolve, 500));
}

console.error("Firestore emulator did not become ready");
process.exit(1);
