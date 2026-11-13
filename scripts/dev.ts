// Runs the API server (watch mode) and the Vite dev server together; Ctrl+C stops both.
const run = (cmd: string[]) => Bun.spawn(cmd, { stdout: "inherit", stderr: "inherit", stdin: "inherit" });
const procs = [run(["bun", "run", "dev:server"]), run(["bun", "run", "--cwd", "web", "dev"])];

const stop = () => procs.forEach((p) => p.kill());
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

// If either exits, take the other down too.
await Promise.race(procs.map((p) => p.exited));
stop();
