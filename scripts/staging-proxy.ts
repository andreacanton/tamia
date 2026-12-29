// Forwards every connection on 3201 to the staging server on 127.0.0.1:3200, bytes
// unchanged. The server binds loopback only, which Docker cannot publish as a port
// (docker-compose.staging.yml).
import { connect, createServer } from "node:net";

const LISTEN = Number(process.env.LISTEN_PORT ?? 3201);
const TARGET = Number(process.env.TARGET_PORT ?? 3200);

createServer((client) => {
  const server = connect(TARGET, "127.0.0.1");
  // Either side failing or closing takes the other down, so no half-open stream is left.
  client.on("error", () => server.destroy()).on("close", () => server.destroy());
  server.on("error", () => client.destroy()).on("close", () => client.destroy());
  client.pipe(server).pipe(client);
}).listen(LISTEN, "0.0.0.0");

// As PID 1 in a container there is no default SIGTERM handling.
for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => process.exit(0));
