import assert from "node:assert/strict";
import test from "node:test";
import { translations } from "../client/i18n.ts";

/** 把嵌套文案资源拍平成排序后的 key 列表，用于比较不同语言的结构 */
function collectKeys(resource: unknown, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [key, value] of Object.entries(resource as Record<string, unknown>)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") {
      keys.push(path);
    } else {
      keys.push(...collectKeys(value, path));
    }
  }
  return keys.sort();
}

test("en 与 zh-CN 文案 key 集合完全一致", () => {
  const enKeys = collectKeys(translations.resources.en);
  const zhKeys = collectKeys(translations.resources["zh-CN"]);
  assert.ok(enKeys.length > 0);
  assert.deepEqual(zhKeys, enKeys);
});
