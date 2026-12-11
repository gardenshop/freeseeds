import { describe, expect, it } from "vitest";
import { receiptSignatureMatches } from "../packages/core/src/receipt";

const bytes = (...values: number[]) => new Uint8Array(values).buffer;
const text = (value: string) => new TextEncoder().encode(value).buffer as ArrayBuffer;

describe("Task106 receipt file signatures", () => {
  it("accepts only bytes that match the declared receipt type", () => {
    expect(receiptSignatureMatches("image/png", bytes(0x89, 0x50, 0x4e, 0x47, 0x0d))).toBe(true);
    expect(receiptSignatureMatches("image/jpeg", bytes(0xff, 0xd8, 0xff, 0xe0))).toBe(true);
    expect(receiptSignatureMatches("image/webp", text("RIFF1234WEBPVP8 "))).toBe(true);
    expect(receiptSignatureMatches("application/pdf", text("%PDF-1.7\n"))).toBe(true);
  });
  it("rejects a mismatched, empty or unsupported file", () => {
    expect(receiptSignatureMatches("image/png", bytes(0xff, 0xd8, 0xff))).toBe(false);
    expect(receiptSignatureMatches("application/pdf", text("<html>"))).toBe(false);
    expect(receiptSignatureMatches("image/jpeg", bytes())).toBe(false);
    expect(receiptSignatureMatches("application/msword", text("%PDF-1.7"))).toBe(false);
  });
});
