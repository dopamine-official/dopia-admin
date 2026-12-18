import { expect, test } from "vitest";
import { modelPatches } from "@/lib/models";

const models = [
  { id: "a", name: "A", credits_per_turn: 1, enabled: true, is_default: true },
  {
    id: "b",
    name: "B",
    credits_per_turn: 2,
    enabled: false,
    is_default: false,
  },
];

test("nothing edited, nothing sent", () => {
  expect(modelPatches(models, {}, null)).toEqual([]);
  expect(
    modelPatches(
      models,
      { a: { name: " A ", credits: "1", enabled: true } },
      "a",
    ),
  ).toEqual([]);
});

test("one request per changed model, with only the changed fields", () => {
  expect(
    modelPatches(
      models,
      { a: { name: "A2", credits: "5" }, b: { credits: "2" } },
      null,
    ),
  ).toEqual([["a", { name: "A2", credits_per_turn: 5 }]]);
});

test("the new default is sent before the old default is turned off", () => {
  expect(
    modelPatches(models, { a: { enabled: false }, b: { enabled: true } }, "b"),
  ).toEqual([
    ["b", { enabled: true, is_default: true }],
    ["a", { enabled: false }],
  ]);
});

test("values that cannot be saved are left out", () => {
  expect(
    modelPatches(
      models,
      { a: { name: "  ", credits: "" }, b: { credits: "1001" } },
      null,
    ),
  ).toEqual([]);
  expect(modelPatches(models, { a: { credits: "1.5" } }, null)).toEqual([]);
});
