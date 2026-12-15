import { rpc } from "@stellar/stellar-sdk";

const CONTRACT_ID = process.env.STELLAR_CONTRACT_ID!;
const RPC_URL =
  process.env.STELLAR_RPC_URL || "https://soroban-testnet.stellar.org";

const server = new rpc.Server(RPC_URL);

function serialize(value: any): any {
  if (typeof value === "bigint") return value.toString();

  if (value instanceof Uint8Array) {
    return Buffer.from(value).toString("hex");
  }

  if (Array.isArray(value)) {
    return value.map(serialize);
  }

  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        serialize(item),
      ]),
    );
  }

  return value;
}

export async function getParent(parentId: number) {
  const response = await server.queryContract(
    CONTRACT_ID,
    "get_parent",
    { parent_id: BigInt(parentId) },
  );

  return serialize(response.result);
}

export async function getChild(childId: number) {
  const response = await server.queryContract(
    CONTRACT_ID,
    "get_child",
    { child_id: BigInt(childId) },
  );

  return serialize(response.result);
}