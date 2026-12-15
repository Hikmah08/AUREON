import "dotenv/config";
import Fastify from "fastify";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import { rpc } from "@stellar/stellar-sdk";
import { orderRoutes } from "./routes/orders.js";

const app = Fastify({
  logger: true,
});

const PORT = Number(process.env.PORT || 4000);
const HOST = process.env.HOST || "0.0.0.0";

const CONTRACT_ID = process.env.STELLAR_CONTRACT_ID!;
const RPC_URL =
  process.env.STELLAR_RPC_URL || "https://soroban-testnet.stellar.org";

const stellarServer = new rpc.Server(RPC_URL);

await app.register(helmet);

await app.register(cors, {
  origin: ["http://localhost:3000"],
});

await app.register(orderRoutes, { prefix: "/api" });

app.get("/health", async () => {
  return {
    status: "ok",
    service: "aureon-api",
    timestamp: new Date().toISOString(),
  };
});

app.get("/api/stellar/health", async (_request, reply) => {
  try {
    const health = await stellarServer.getHealth();

    return {
      connected: true,
      network: process.env.STELLAR_NETWORK,
      rpc: health,
      contractId: CONTRACT_ID,
    };
  } catch (error) {
    app.log.error(error);

    return reply.code(503).send({
      connected: false,
      error: "Unable to connect to Stellar RPC",
    });
  }
});

app.get("/api/contract", async () => {
  return {
    name: "AUREON Engine",
    contractId: CONTRACT_ID,
    network: process.env.STELLAR_NETWORK,
    rpcUrl: RPC_URL,
  };
});

try {
  await app.listen({ port: PORT, host: HOST });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}