import assert from "node:assert/strict";
import test from "node:test";
import { createMarketingCardModel, drawMarketingCard } from "../public/marketing-visuals.js";

const brief = {
  businessName: "Studio LUNA",
  services: [
    { title: "Consultation", price: "$80", discountPercent: 15, discountedPrice: "$68" },
    { title: "Follow-up", price: "$40" }
  ]
};

test("builds a safe visual model from one selected campaign service", () => {
  assert.deepEqual(createMarketingCardModel(brief, 0, "bold"), {
    businessName: "Studio LUNA",
    serviceTitle: "Consultation",
    price: "$80",
    discountPercent: 15,
    discountedPrice: "$68",
    palette: "bold"
  });
  assert.deepEqual(createMarketingCardModel(brief, 1, "unknown"), {
    businessName: "Studio LUNA",
    serviceTitle: "Follow-up",
    price: "$40",
    palette: "warm"
  });
});

test("rejects missing services and strips control characters from displayed text", () => {
  assert.equal(createMarketingCardModel({ businessName: "LUNA", services: [] }), undefined);
  const model = createMarketingCardModel({ businessName: "Studio\nLUNA", services: [{ title: "A\u0000 service", price: "$10" }] });
  assert.equal(model?.businessName, "Studio LUNA");
  assert.equal(model?.serviceTitle, "A service");
  assert.equal(drawMarketingCard(undefined, undefined), false);
});

test("draws a complete square card using only local canvas operations", () => {
  const operations: Array<{ name: string; args: unknown[] }> = [];
  const context = {
    clearRect: (...args: unknown[]) => operations.push({ name: "clearRect", args }),
    fillRect: (...args: unknown[]) => operations.push({ name: "fillRect", args }),
    beginPath: () => operations.push({ name: "beginPath", args: [] }),
    arc: (...args: unknown[]) => operations.push({ name: "arc", args }),
    fill: () => operations.push({ name: "fill", args: [] }),
    fillText: (...args: unknown[]) => operations.push({ name: "fillText", args }),
    measureText: (text: string) => ({ width: text.length * 12 }),
    fillStyle: "",
    font: ""
  };
  const model = createMarketingCardModel(brief, 0, "minimal");
  assert.equal(drawMarketingCard(context, model), true);
  assert.deepEqual(operations[0], { name: "clearRect", args: [0, 0, 1080, 1080] });
  assert.ok(operations.some((operation) => operation.name === "fillText" && operation.args[0] === "Confirm current price and availability before booking"));
  assert.ok(operations.some((operation) => operation.name === "fillText" && operation.args[0] === "$68"));
});
