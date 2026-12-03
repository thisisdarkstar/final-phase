// The server's command line. Kept separate so the folder/port parsing can be tested without starting a server.
export function parseArgs(argv, env = process.env) {
  const optIndex = argv.indexOf("--port");
  const positional = argv.filter((a, i) => !a.startsWith("--") && !(optIndex >= 0 && i === optIndex + 1));
  return {
    folder: positional[0] ?? null,
    port: Number(optIndex >= 0 ? argv[optIndex + 1] : env.LITE_PORT ?? 4848) || 4848,
    open: !argv.includes("--no-open"),
  };
}
