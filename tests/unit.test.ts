import { describe, expect, it } from "vitest";
import "./helpers";
import { isStaffTransitionAllowed, canGiveFeedback, validRating } from "@/server/workflow";
import { passwordProblems } from "@/lib/password";
import { detectImage, sanitizeFileName } from "@/server/attachments";
import { generateOtp, generateTrackingId } from "@/lib/crypto";
import { parsePaging } from "@/server/complaints";

describe("workflow rules", () => {
  it("allows only permitted staff transitions", () => {
    expect(isStaffTransitionAllowed("PENDING", "IN_PROGRESS")).toBe(true);
    expect(isStaffTransitionAllowed("IN_PROGRESS", "RESOLVED")).toBe(true);
    expect(isStaffTransitionAllowed("RESOLVED", "IN_PROGRESS")).toBe(false);
    expect(isStaffTransitionAllowed("IN_PROGRESS", "PENDING")).toBe(false);
  });
  it("validates feedback eligibility and rating", () => {
    expect(canGiveFeedback("RESOLVED", false)).toBe(true);
    expect(canGiveFeedback("PENDING", false)).toBe(false);
    expect(canGiveFeedback("RESOLVED", true)).toBe(false);
    expect([0, 6, 3.5, "3", null].some(validRating)).toBe(false);
    expect([1, 5].every(validRating)).toBe(true);
  });
});

describe("password policy", () => {
  it("rejects short, common and letter-only passwords", () => {
    expect(passwordProblems("short1")).not.toEqual([]);
    expect(passwordProblems("password123")).not.toEqual([]);
    expect(passwordProblems("onlyletterslong")).not.toEqual([]);
    expect(passwordProblems("Correct-Horse-9")).toEqual([]);
  });
});

describe("uploads", () => {
  it("detects real image types by magic bytes, not names", () => {
    expect(detectImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))?.mime).toBe("image/jpeg");
    expect(detectImage(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))?.mime).toBe("image/png");
    expect(detectImage(Buffer.from("RIFF\0\0\0\0WEBPVP8 "))?.mime).toBe("image/webp");
    expect(detectImage(Buffer.from("<svg onload=alert(1)>"))).toBeNull();
    expect(detectImage(Buffer.from("MZ\x90\0"))).toBeNull();
  });
  it("sanitizes file names", () => {
    expect(sanitizeFileName("../../etc/passwd.png")).toBe("passwd.png");
    expect(sanitizeFileName("a<b>.png")).not.toMatch(/[<>]/);
  });
});

describe("generators and paging", () => {
  it("OTP is 6 digits; tracking IDs are non-sequential and well formed", () => {
    for (let i = 0; i < 50; i++) expect(generateOtp()).toMatch(/^\d{6}$/);
    const ids = new Set(Array.from({ length: 200 }, generateTrackingId));
    expect(ids.size).toBe(200);
    [...ids].forEach((i) => expect(i).toMatch(/^CS-[A-Z2-9]{10}$/));
  });
  it("caps page size", () => {
    expect(parsePaging({ page: "-4", pageSize: "9999" })).toMatchObject({ page: 1, pageSize: 50 });
  });
});
