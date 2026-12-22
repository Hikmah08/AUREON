import crypto from "node:crypto";

function u32(value) {
  const out = Buffer.alloc(4);
  out.writeUInt32BE(value);
  return out;
}

function u64(value) {
  const out = Buffer.alloc(8);
  out.writeBigUInt64BE(BigInt(value));
  return out;
}

function i128(value) {
  const out = Buffer.alloc(16);
  const big = BigInt(value);
  const encoded = big < 0n ? (1n << 128n) + big : big;
  out.writeBigUInt64BE((encoded >> 64n) & ((1n << 64n) - 1n), 0);
  out.writeBigUInt64BE(encoded & ((1n << 64n) - 1n), 8);
  return out;
}

function fixed(hex) {
  return Buffer.from(hex, "hex");
}

function agreementEnvelope() {
  return Buffer.concat([
    Buffer.from("AUREON\0", "ascii"),
    u32(1),
    Buffer.from("\0AGREEMENT\0", "ascii"),
    u32(1),
    fixed("0707070707070707070707070707070707070707070707070707070707070707"),
    fixed("0808080808080808080808080808080808080808080808080808080808080808"),
    u32(1),
    u64(42),
    u64(100),
    fixed("0909090909090909090909090909090909090909090909090909090909090909"),
    u32(2),
    fixed("0000000000000000000000000000000000000000000000000000000000000000"),
    fixed("0000000000000000000000000000000000000000000000000000000000000000"),
    fixed("1212121212121212121212121212121212121212121212121212121212121212"),
    fixed("0101010101010101010101010101010101010101010101010101010101010101"),
    i128(10_000_000),
    u64(2_000_000_000),
    u64(2_000_003_600),
    u64(259_200),
    u32(2),
    fixed("0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d"),
    fixed("0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e"),
    fixed("0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f"),
    fixed("1010101010101010101010101010101010101010101010101010101010101010"),
    fixed("1111111111111111111111111111111111111111111111111111111111111111"),
    fixed("2222222222222222222222222222222222222222222222222222222222222222"),
  ]);
}

function aiEnvelope() {
  return Buffer.concat([
    Buffer.from("AUREON\0", "ascii"),
    u32(1),
    Buffer.from("\0ATTESTATION\0", "ascii"),
    u32(1),
    fixed("0707070707070707070707070707070707070707070707070707070707070707"),
    fixed("0808080808080808080808080808080808080808080808080808080808080808"),
    u32(3),
    u32(3),
    u64(42),
    u64(100),
    fixed("0909090909090909090909090909090909090909090909090909090909090909"),
    u32(2),
    fixed("0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a"),
    fixed("0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b"),
    u32(3),
    fixed("0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c"),
    fixed("0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d"),
    fixed("0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e"),
    fixed("0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f"),
    fixed("1010101010101010101010101010101010101010101010101010101010101010"),
    fixed("1111111111111111111111111111111111111111111111111111111111111111"),
    u32(1),
    u32(9900),
    u32(0),
    u32(1),
    u64(2_000_000_000),
    u64(2_000_003_600),
    u32(1),
    fixed("2020202020202020202020202020202020202020202020202020202020202020"),
  ]);
}

const agreement = agreementEnvelope();
const ai = aiEnvelope();
const agreementDigest = crypto.createHash("sha256").update(agreement).digest("hex");
const aiDigest = crypto.createHash("sha256").update(ai).digest("hex");

console.log(JSON.stringify({
  protocol_version: 1,
  agreement_canonical_bytes_hex: agreement.toString("hex"),
  agreement_digest_hex: agreementDigest,
  ai_attestation_canonical_bytes_hex: ai.toString("hex"),
  ai_attestation_digest_hex: aiDigest,
  signing_note: "Sign ai_attestation_digest_hex as 32 raw bytes with each fixed test Ed25519 seed.",
}, null, 2));
