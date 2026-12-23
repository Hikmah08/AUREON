import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";
import {
  createWalletChallenge,
  verifyChallengeTransactionSignature,
  verifySessionToken,
  verifyStellarSignature,
  verifyWalletChallengeAndIssueToken,
} from "../services/auth.js";
import {
  computeSha256Hex,
  saveEvidence,
  validateEvidenceFile,
  verifyEvidenceIntegrity,
} from "../services/evidence.js";
import { resetConfigCache } from "../config/env.js";

const tmpDir = path.join(os.tmpdir(), `aureon-evidence-test-${Date.now()}`);
process.env.EVIDENCE_STORAGE_DIR = tmpDir;
delete process.env.DATABASE_URL;
resetConfigCache();

after(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe("Stellar wallet challenge authentication", () => {
  it("verifies a real ed25519 Stellar signature and issues a session token", async () => {
    const kp = Keypair.random();
    const challenge = await createWalletChallenge(kp.publicKey());

    const signature = Buffer.from(
      kp.sign(Buffer.from(challenge.message, "utf8")),
    ).toString("base64");
    assert.equal(
      verifyStellarSignature(kp.publicKey(), challenge.message, signature),
      true,
    );

    const session = await verifyWalletChallengeAndIssueToken({
      walletAddress: kp.publicKey(),
      nonce: challenge.nonce,
      signature,
    });

    assert.equal(session.walletAddress, kp.publicKey());
    const decoded = verifySessionToken(session.token);
    assert.equal(decoded.sub, kp.publicKey());
  });

  it("rejects tampered signatures and nonce replay", async () => {
    const kp = Keypair.random();
    const other = Keypair.random();
    const challenge = await createWalletChallenge(kp.publicKey());

    const badSig = Buffer.from(
      other.sign(Buffer.from(challenge.message, "utf8")),
    ).toString("base64");
    await assert.rejects(() =>
      verifyWalletChallengeAndIssueToken({
        walletAddress: kp.publicKey(),
        nonce: challenge.nonce,
        signature: badSig,
      }),
    );

    const goodSig = Buffer.from(
      kp.sign(Buffer.from(challenge.message, "utf8")),
    ).toString("base64");
    await verifyWalletChallengeAndIssueToken({
      walletAddress: kp.publicKey(),
      nonce: challenge.nonce,
      signature: goodSig,
    });

    // Replay must fail
    await assert.rejects(() =>
      verifyWalletChallengeAndIssueToken({
        walletAddress: kp.publicKey(),
        nonce: challenge.nonce,
        signature: goodSig,
      }),
    );
  });

  it("accepts SEP-53 message signatures used by Freighter/Varial and other wallets", async () => {
    const kp = Keypair.random();
    const challenge = await createWalletChallenge(kp.publicKey());
    assert.ok(challenge.transactionXdr.length > 0);

    const sep53Signature = Buffer.from(
      kp.signMessage(challenge.message),
    ).toString("base64");

    assert.equal(
      verifyStellarSignature(kp.publicKey(), challenge.message, sep53Signature),
      true,
    );

    // A signature from another key must still be rejected.
    const other = Keypair.random();
    const otherSignature = Buffer.from(
      other.signMessage(challenge.message),
    ).toString("base64");
    assert.equal(
      verifyStellarSignature(kp.publicKey(), challenge.message, otherSignature),
      false,
    );

    // A signature over tampered message bytes must still be rejected.
    const wrongSignature = Buffer.from(
      kp.signMessage(`${challenge.message}-tampered`),
    ).toString("base64");
    assert.equal(
      verifyStellarSignature(kp.publicKey(), challenge.message, wrongSignature),
      false,
    );

    const session = await verifyWalletChallengeAndIssueToken({
      walletAddress: kp.publicKey(),
      nonce: challenge.nonce,
      signature: sep53Signature,
    });
    assert.equal(verifySessionToken(session.token).sub, kp.publicKey());

    // Replay of the same SEP-53 signature must fail.
    await assert.rejects(() =>
      verifyWalletChallengeAndIssueToken({
        walletAddress: kp.publicKey(),
        nonce: challenge.nonce,
        signature: sep53Signature,
      }),
    );
  });

  it("matches the official SEP-53 test vector used by Varial/Freighter", () => {
    const address = "GBXFXNDLV4LSWA4VB7YIL5GBD7BVNR22SGBTDKMO2SBZZHDXSKZYCP7L";
    const signature =
      "fO5dbYhXUhBMhe6kId/cuVq/AfEnHRHEvsP8vXh03M1uLpi5e46yO2Q8rEBzu3feXQewcQE5GArp88u6ePK6BA==";
    assert.equal(verifyStellarSignature(address, "Hello, World!", signature), true);
    assert.equal(verifyStellarSignature(address, "Hello, Varial!", signature), false);
  });

  it("keeps legacy raw and unhashed-prefixed signatures accepted for older wallets", async () => {
    const kp = Keypair.random();
    const challenge = await createWalletChallenge(kp.publicKey());
    const rawBytes = Buffer.from(challenge.message, "utf8");
    const legacyPrefixBytes = Buffer.concat([
      Buffer.from("Stellar Signed Message:\n", "utf8"),
      rawBytes,
    ]);

    const rawSignature = Buffer.from(kp.sign(rawBytes)).toString("base64");
    const legacyPrefixSignature = Buffer.from(kp.sign(legacyPrefixBytes)).toString(
      "base64",
    );

    assert.equal(
      verifyStellarSignature(kp.publicKey(), challenge.message, rawSignature),
      true,
    );
    assert.equal(
      verifyStellarSignature(
        kp.publicKey(),
        challenge.message,
        legacyPrefixSignature,
      ),
      true,
    );
  });

  it("authenticates wallets without message signing via a signed challenge transaction", async () => {
    const kp = Keypair.random();
    const challenge = await createWalletChallenge(kp.publicKey());

    const tx = TransactionBuilder.fromXDR(
      challenge.transactionXdr,
      "Test SDF Network ; September 2015",
    );
    if ("innerTransaction" in tx) assert.fail("expected a regular transaction");
    tx.sign(kp);
    const signedXdr = tx.toXDR();

    assert.equal(
      verifyChallengeTransactionSignature({
        walletAddress: kp.publicKey(),
        nonce: challenge.nonce,
        expiresAt: challenge.expiresAt,
        signedXdr,
      }),
      true,
    );

    // A different wallet must not be able to use the signed transaction.
    const other = Keypair.random();
    assert.equal(
      verifyChallengeTransactionSignature({
        walletAddress: other.publicKey(),
        nonce: challenge.nonce,
        expiresAt: challenge.expiresAt,
        signedXdr,
      }),
      false,
    );

    // A transaction signed for a different nonce must be rejected.
    const otherChallenge = await createWalletChallenge(kp.publicKey());
    assert.equal(
      verifyChallengeTransactionSignature({
        walletAddress: kp.publicKey(),
        nonce: otherChallenge.nonce,
        expiresAt: otherChallenge.expiresAt,
        signedXdr,
      }),
      false,
    );

    const session = await verifyWalletChallengeAndIssueToken({
      walletAddress: kp.publicKey(),
      nonce: challenge.nonce,
      signedXdr,
    });
    assert.equal(session.walletAddress, kp.publicKey());

    // Replay of the signed transaction must fail.
    await assert.rejects(() =>
      verifyWalletChallengeAndIssueToken({
        walletAddress: kp.publicKey(),
        nonce: challenge.nonce,
        signedXdr,
      }),
    );
  });
});

describe("Evidence management & SHA-256 verification", () => {
  it("rejects disallowed MIME types and empty files", () => {
    assert.throws(() => validateEvidenceFile("application/x-msdownload", 100));
    assert.throws(() => validateEvidenceFile("application/pdf", 0));
  });

  it("stores off-chain evidence, versions it, and verifies SHA-256 hash", async () => {
    const kp = Keypair.random();
    const payload = Buffer.from(JSON.stringify({ deliverable: "dataset-v1" }), "utf8");
    const expectedHash = computeSha256Hex(payload);

    const v1 = await saveEvidence({
      childOnchainId: 99,
      submittedBy: kp.publicKey(),
      title: "Dataset Deliverable",
      description: "First version",
      originalFilename: "../evil/dataset.json",
      mimeType: "application/json",
      buffer: payload,
    });

    assert.equal(v1.version, 1);
    assert.equal(v1.sha256_hash, expectedHash);
    assert.ok(!v1.original_filename.includes(".."));

    const verified = await verifyEvidenceIntegrity(v1.id, expectedHash);
    assert.equal(verified.fileIntegrityValid, true);
    assert.equal(verified.matchesOnchainHash, true);

    const mismatch = await verifyEvidenceIntegrity(v1.id, "a".repeat(64));
    assert.equal(mismatch.matchesOnchainHash, false);

    const v2 = await saveEvidence({
      childOnchainId: 99,
      submittedBy: kp.publicKey(),
      title: "Dataset Deliverable v2",
      originalFilename: "dataset_v2.json",
      mimeType: "application/json",
      buffer: Buffer.from("updated deliverable"),
    });
    assert.equal(v2.version, 2);
  });
});
