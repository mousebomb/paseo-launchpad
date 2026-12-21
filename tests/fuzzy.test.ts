import assert from "node:assert/strict";
import test from "node:test";
import {
  compareMatchScores,
  compareProjectsForQuery,
  matchesProject,
  scoreProject,
  scoreTextFields,
  scoreMatch,
  tokenizeQuery,
} from "../shared/fuzzy.ts";

const jessamine = {
  displayName: "jessamine-backend",
  rootPath: "/Users/alex/Projects/2026/jessamine-backend",
};

test("散落子序列：jessaba 能命中 jessamine-backend", () => {
  assert.equal(matchesProject(jessamine, "jessaba"), true);
  assert.ok(scoreProject(jessamine, "jessaba"));
  assert.equal(scoreProject(jessamine, "jessazz"), null);
});

test("完全相等、词首、前缀、词内、散落子序列的分档依次降低", () => {
  assert.equal(scoreMatch("jessamine", "jessamine")?.tier, 0);
  const word = scoreMatch("jessamine", "foo-jessamine-bar");
  const prefix = scoreMatch("jessamine", "jessaminefoo");
  const wordStart = scoreMatch("jessamine", "foo-jessaminebar");
  const inside = scoreMatch("jessamine", "foojessaminebar");
  const scattered = scoreMatch("jessamine", "j-e-s-s-a-m-i-n-e");
  assert.ok(word && prefix && wordStart && inside && scattered);
  assert.equal(word.tier, 1);
  assert.equal(prefix.tier, 2);
  assert.equal(wordStart.tier, 3);
  assert.equal(inside.tier, 4);
  assert.equal(scattered.tier, 5);
});

test("大小写不敏感，显示名或路径任一命中即可", () => {
  assert.equal(matchesProject(jessamine, "JESSAMINE"), true);
  assert.equal(matchesProject(jessamine, "Projects/2026"), true);
  assert.equal(matchesProject(jessamine, "2026 jess"), true);
  assert.equal(matchesProject(jessamine, ""), true);
  assert.equal(matchesProject(jessamine, "   "), true);
});

test("多个查询词必须全部命中，可分别命中不同字段", () => {
  const score = scoreTextFields("2026 jess", [jessamine.displayName, jessamine.rootPath]);
  assert.ok(score);
  assert.equal(scoreTextFields("2026 markdown", [jessamine.displayName, jessamine.rootPath]), null);
  assert.deepEqual(tokenizeQuery("  Foo   BAR "), ["foo", "bar"]);
});

test("散落子序列不跨候选文本里的空白（对齐 Paseo）", () => {
  // 候选文本被空格分开后，jessaba 无法连成一条子序列
  assert.equal(scoreMatch("jessaba", "jess amine backend"), null);
});

test("多个命中位置取最靠前/最高档的那一个", () => {
  const score = scoreMatch("abc", "xabc-abcz");
  assert.ok(score);
  // 后面那次是词首命中（tier 3），优于更靠前但落在词内的命中（tier 4）
  assert.equal(score.tier, 3);
  assert.equal(score.offset, 5);
});

test("排序：完全匹配 > 词命中 > 散落子序列；同分按名称", () => {
  const list = [
    { displayName: "xjessamine", rootPath: "/p/xjessamine" },
    { displayName: "jessamine-foo", rootPath: "/p/jessamine-foo" },
    { displayName: "jessamine", rootPath: "/p/jessamine" },
  ];
  const ranked = [...list].sort((a, b) => compareProjectsForQuery("jessamine", a, b));
  assert.deepEqual(
    ranked.map((p) => p.displayName),
    ["jessamine", "jessamine-foo", "xjessamine"],
  );
  const tied = [
    { displayName: "gamma-jessamine", rootPath: "/p/a" },
    { displayName: "alpha-jessamine", rootPath: "/p/b" },
  ];
  tied.sort((a, b) => compareProjectsForQuery("jessamine", a, b));
  assert.deepEqual(
    tied.map((p) => p.displayName),
    ["alpha-jessamine", "gamma-jessamine"],
  );
});

test("compareMatchScores 依次比较 tier、offset、spread", () => {
  assert.ok(compareMatchScores({ tier: 1, offset: 5 }, { tier: 2, offset: 0 }) < 0);
  assert.ok(compareMatchScores({ tier: 1, offset: 2 }, { tier: 1, offset: 5 }) < 0);
  assert.ok(compareMatchScores({ tier: 5, offset: 0, spread: 3 }, { tier: 5, offset: 0, spread: 5 }) < 0);
});
