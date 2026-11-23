import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, it } from "node:test";
import {
  decryptSecret,
  encryptSecret,
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  verifyPassword,
} from "../db/crypto.js";

describe("crypto utilities", () => {
  it("hashes and verifies passwords with scrypt", () => {
    const hash = hashPassword("correct-horse-battery");
    assert.ok(hash.startsWith("scrypt:"));
    assert.equal(verifyPassword("correct-horse-battery", hash), true);
    assert.equal(verifyPassword("wrong-password", hash), false);
    assert.equal(verifyPassword("anything", null), false);
  });

  it("produces unique salts for identical passwords", () => {
    const first = hashPassword("same-password");
    const second = hashPassword("same-password");
    assert.notEqual(first, second);
  });

  it("encrypts and decrypts secrets with AES-256-GCM and rejects tampering", () => {
    const key = crypto.randomBytes(32);
    const secret = JSON.stringify({ apiKey: "danbooru_secret_123" });
    const encrypted = encryptSecret(secret, key);

    assert.ok(encrypted.startsWith("v1:"));
    assert.equal(decryptSecret(encrypted, key), secret);

    const tampered = encrypted.slice(0, -2) + (encrypted.endsWith("00") ? "ff" : "00");
    assert.throws(() => decryptSecret(tampered, key));
  });

  it("generates unique session tokens and hashes them deterministically", () => {
    const tokenA = generateSessionToken();
    const tokenB = generateSessionToken();
    assert.notEqual(tokenA, tokenB);
    assert.equal(hashSessionToken(tokenA), hashSessionToken(tokenA));
    assert.notEqual(hashSessionToken(tokenA), hashSessionToken(tokenB));
  });
});
