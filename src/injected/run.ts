import type { AddressInfo } from "node:net";

import { createServer } from "node:http";
import { EOL } from "node:os";
import { WebSocket, WebSocketServer } from "ws";

import { VSCodeTestServer } from "./server";

/**
 * @example
 * ```ts
 * await run();
 * ```
 */
export async function run() {
  process.stderr.write("injected/index.ts run\n");
  const server = createServer();
  const wsServer = new WebSocketServer({ server });
  try {
    await new Promise<void>((r) => server.listen(0, r));
    const address = server.address() as AddressInfo;
    process.stderr.write(
      `VSCodeTestServer listening on http://localhost:${String(address.port)}${EOL}`,
    );
    console.error(
      `VSCodeTestServer listening on http://localhost:${String(address.port)}`,
    );
    const ws = await new Promise<WebSocket>((resolve, reject) => {
      wsServer.once("connection", resolve);
      wsServer.once("error", reject);
    });
    const testServer = new VSCodeTestServer(ws);
    await testServer.run();
  } finally {
    wsServer.close();
    server.close();
  }
}
