import assert from "node:assert/strict";
import test from "node:test";
import { classifyTypeToSearchKey } from "../shared/type-to-search.ts";

const base = { ctrlKey: false, metaKey: false, altKey: false };

test("普通字母、数字、中文标点都应填入搜索框", () => {
  assert.equal(classifyTypeToSearchKey({ ...base, key: "a" }), "consume");
  assert.equal(classifyTypeToSearchKey({ ...base, key: "P" }), "consume");
  assert.equal(classifyTypeToSearchKey({ ...base, key: "7" }), "consume");
  assert.equal(classifyTypeToSearchKey({ ...base, key: "启" }), "consume");
});

test("带修饰键的组合不拦截", () => {
  assert.equal(classifyTypeToSearchKey({ ...base, key: "l", metaKey: true }), "ignore");
  assert.equal(classifyTypeToSearchKey({ ...base, key: "c", ctrlKey: true }), "ignore");
  assert.equal(classifyTypeToSearchKey({ ...base, key: "a", altKey: true }), "ignore");
});

test("导航键、回车、空格、退格不填入搜索框", () => {
  for (const key of ["Enter", "Escape", "Tab", "ArrowDown", "Backspace", "PageUp", " "]) {
    assert.equal(classifyTypeToSearchKey({ ...base, key }), "ignore", `key=${key}`);
  }
});

test("输入法组字只聚焦搜索框", () => {
  assert.equal(classifyTypeToSearchKey({ ...base, key: "Process", isComposing: true }), "focus");
  assert.equal(classifyTypeToSearchKey({ ...base, key: "a", isComposing: true }), "ignore");
});
