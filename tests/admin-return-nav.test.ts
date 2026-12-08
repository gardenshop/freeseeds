import { describe, expect, it } from "vitest";
import { HISTORICAL_PAGE } from "../apps/admin/src/historical-page";
import { PAYMENT_VERIFY_PAGE } from "../apps/admin/src/payment-verify-page";
import admin from "../apps/admin/src/index";
import { POSTAL_PAGE } from "../apps/admin/src/postal-admin";

const link = '<a href="/">Return to Admin</a>';

describe("new Admin pages return to Admin home", () => {
  it("has one link on each static page", () => {
    for (const page of [HISTORICAL_PAGE, PAYMENT_VERIFY_PAGE, POSTAL_PAGE]) expect(page.split(link)).toHaveLength(2);
  });
  it("keeps the link target a real Admin route", () => {
    expect(admin.routes.some((route) => route.method === "GET" && route.path === "/")).toBe(true);
  });
});
