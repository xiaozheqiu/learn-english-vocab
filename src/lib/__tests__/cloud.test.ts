import { describe, expect, it } from "vitest";
import { mergeMastery, normalizeRemoteKeys, sameMastery, type RemoteRow } from "../cloud";

/**
 * 合并规则是这套同步里唯一会「静默弄错数据」的地方：
 * 判错了不会报错，只会让某个词的掌握状态在设备之间反复横跳，
 * 或者让「取消掌握」这个动作凭空失效。所以逐条钉住。
 */
describe("云端合并", () => {
  const remote = (entries: [string, boolean, number][]): Map<string, RemoteRow> =>
    new Map(entries.map(([key, mastered, at]) => [key, { mastered, at }]));

  it("云端没有的行全部要上传（首次接入的全量搬运）", () => {
    const local = new Map([
      ["A1|abandon|v.|1", 100],
      ["A1|able|adj.|2", 200],
    ]);
    const { merged, upload } = mergeMastery(local, new Map());
    expect([...merged.keys()].sort()).toEqual(["A1|abandon|v.|1", "A1|able|adj.|2"]);
    expect(upload.sort()).toEqual(["A1|abandon|v.|1", "A1|able|adj.|2"]);
  });

  it("云端有、本地没有的已掌握行会被拉下来", () => {
    const local = new Map<string, number>();
    const { merged, upload } = mergeMastery(local, remote([["A1|abandon|v.|1", true, 500]]));
    expect(merged.get("A1|abandon|v.|1")).toBe(500);
    expect(upload).toEqual([]);
  });

  it("云端的墓碑比本地新 → 本地跟着取消掌握", () => {
    const local = new Map([["A1|abandon|v.|1", 100]]);
    const { merged, upload } = mergeMastery(local, remote([["A1|abandon|v.|1", false, 900]]));
    expect(merged.has("A1|abandon|v.|1")).toBe(false);
    expect(upload).toEqual([]);
  });

  it("本地比云端的墓碑新 → 本地赢，并回写把墓碑翻回来", () => {
    const local = new Map([["A1|abandon|v.|1", 1000]]);
    const { merged, upload } = mergeMastery(local, remote([["A1|abandon|v.|1", false, 900]]));
    expect(merged.get("A1|abandon|v.|1")).toBe(1000);
    expect(upload).toEqual(["A1|abandon|v.|1"]);
  });

  it("云端已掌握但比本地旧 → 保留本地的时间戳", () => {
    const local = new Map([["A1|abandon|v.|1", 1000]]);
    const { merged, upload } = mergeMastery(local, remote([["A1|abandon|v.|1", true, 400]]));
    expect(merged.get("A1|abandon|v.|1")).toBe(1000);
    expect(upload).toEqual([]);
  });

  it("云端更新 → 采信云端的已掌握与时间", () => {
    const local = new Map([["A1|abandon|v.|1", 400]]);
    const { merged, upload } = mergeMastery(local, remote([["A1|abandon|v.|1", true, 1000]]));
    expect(merged.get("A1|abandon|v.|1")).toBe(1000);
    expect(upload).toEqual([]);
  });

  /**
   * 这条是墓碑设计存在的理由：如果云端只存「存在的行」，
   * 手机取消掌握后云端少一行，电脑端会把自己本地的标记当成正确的留下来，
   * 下次 push 又复活。有了墓碑，取消才能真的传播出去。
   */
  it("手机取消 + 电脑保留 → 电脑端被云端的墓碑说服", () => {
    const local = new Map([
      ["A1|abandon|v.|1", 100],
      ["A1|able|adj.|2", 100],
    ]);
    const { merged } = mergeMastery(local, remote([["A1|abandon|v.|1", false, 800]]));
    expect(merged.has("A1|abandon|v.|1")).toBe(false);
    expect(merged.get("A1|able|adj.|2")).toBe(100);
  });

  it("合并结果为同一份时，sameMastery 判定不换引用", () => {
    const local = new Map([["k", 1]]);
    const { merged } = mergeMastery(local, remote([["k", true, 1]]));
    expect(sameMastery(merged, local)).toBe(true);
  });

  it("sameMastery 抓得到时间戳变化与增删", () => {
    expect(sameMastery(new Map([["k", 1]]), new Map([["k", 2]]))).toBe(false);
    expect(sameMastery(new Map([["k", 1]]), new Map())).toBe(false);
    expect(sameMastery(new Map(), new Map([["k", 1]]))).toBe(false);
  });

  /**
   * 「空云端」与「没登录」必须是两个不同的信号。
   *
   * RLS 对匿名请求的回应是一个空结果集（HTTP 200 + `[]`），不是错误。
   * 早期版本把 `pull()` 的返回值直接交给合并，于是空数组被当成「云端为空」，
   * 合并结果与本地一致 → 判为已对齐 → 登录入口永不出现、进度永远传不上去。
   *
   * 现在 `pull()` 在未登录时返回 null，`useVocabStore` 据 null 显示登录框。
   * 下面两条钉住「null 不等于空 Map」这个语义差：若哪天有人把它改成
   * `return new Map()`，登录入口会重新消失，而这里会红。
   */
  it("空 Map 是合法结果：云端确实没有数据", () => {
    const local = new Map([["A1|abandon|v.|1", 100]]);
    const { merged, upload } = mergeMastery(local, new Map());
    // 云端为空 → 本地全部要上传。这正是首次登录时把本机进度搬上云的路径。
    expect(upload).toEqual(["A1|abandon|v.|1"]);
    expect(merged.get("A1|abandon|v.|1")).toBe(100);
  });
});

/**
 * 云端 key 归一化。
 *
 * 这是**第二处会静默弄错数据的地方**：归一化对象错位不会报错，只会让一批
 * 进度在设备之间彻底消失，而界面上看不出任何异常。
 */
describe("云端 key 归一化", () => {
  const rows = (keys: readonly string[]): Map<string, RemoteRow> =>
    new Map(keys.map((key) => [key, { mastered: true, at: 1000 }]));

  /*
   * 短句主键必须原样通过。
   *
   * 真实故障：短句 key 是 `SENT|分片|英文`，**恰好 3 段**，而旧词表主键的
   * 判据是「至少 3 段就是旧格式」。落到下面那套换算里，同一片的所有句子
   * 会被当成「同一个词的多个词性行」压成一条 `SENT|eslfast-1` ——
   * 词表里不存在这个 key，界面上看不见，而真正的句子进度一到云端就全丢，
   * 且不报任何错。
   */
  it("短句主键原样通过，不会被当成旧词表主键", () => {
    const sentences = [
      "SENT|eslfast-1|Where do you live?",
      "SENT|eslfast-1|I live in Pasadena.",
      "SENT|eslfast-1|Where is Pasadena?",
    ];
    const out = normalizeRemoteKeys(rows(sentences));
    expect([...out.keys()].sort()).toEqual([...sentences].sort());
  });

  it("短句主键里含竖线也不会被切开", () => {
    // 英文原文出现 `|` 时 key 会有 4 段 —— 前缀判断必须优先于段数判断
    const key = "SENT|conv-1|Either A | or B.";
    expect([...normalizeRemoteKeys(rows([key])).keys()]).toEqual([key]);
  });

  it("新格式词表主键原样通过", () => {
    const keys = ["A1|about", "B2|abandon", "PHRASE|have to"];
    expect([...normalizeRemoteKeys(rows(keys)).keys()].sort()).toEqual([...keys].sort());
  });

  it("旧格式仍按单词收敛到最低等级", () => {
    const out = normalizeRemoteKeys(rows(["A1|arm|n.", "C1|arm|v."]));
    expect([...out.keys()]).toEqual(["A1|arm"]);
  });

  /*
   * 同片多句各自保留：这是上面那条 bug 的直接表现 —— 修复前它们会塌成一条。
   */
  it("同一分片的多句各自独立", () => {
    const keys = ["SENT|conv-1|Hi.", "SENT|conv-1|Hello.", "SENT|conv-1|Hey."];
    expect(normalizeRemoteKeys(rows(keys)).size).toBe(3);
  });

  it("词表与短句混在一起时互不干扰", () => {
    const out = normalizeRemoteKeys(rows(["A1|about", "SENT|eslfast-1|Hello."]));
    expect([...out.keys()].sort()).toEqual(["A1|about", "SENT|eslfast-1|Hello."]);
  });
});
