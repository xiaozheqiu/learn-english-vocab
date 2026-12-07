// 手工维护的词组补充表 —— 语料里没有、但中国学习者必须会的那一批。
//
// ## 为什么需要这一份
//
// 牛津短语表（02_Oxford_Phrase_List）收集的是「教材里出现的固定说法」，
// 不是「功能词组清单」。拿 54 个高频功能词组去比对全部 5553 条语料，
// 有 18 个查不到 —— 其中 3 个（have to / used to / any more）只在词表里，
// 另 15 个（as well as / in spite of / in order to …）**任何来源都没有**。
//
// 这一类补不进采集流程：它们数量少、稳定、彼此不成体系，硬抓只会抓到变体。
// 所以单独一份，手写、可 review、重导语料时不会被覆盖。
//
// ## 与词表的交接
//
// 前 11 条原本是 `data/A1.js` / `data/A2.js` 里的多词词条（`because of`、
// `have to`、`ice cream` …）。它们从来不是单词：含空格、含不了词形变化、
// 也不该占 A1 的分母。迁到这里之后：
//
//   - 词表 A1 899 → 894、A2 794 → 788，词表只剩真正的单词；
//   - 主键仍然是 `PHRASE|have to`（与旧版一致），所以已经标过掌握的进度
//     不用迁移、也没有一行丢失。
//
// ## 字段
//
//   en     词组本身，小写开头（专有名词除外）
//   zh     释义；分号分多个义项，与词表的写法一致
//   pos    词性；不确定就留空串，界面不渲染空的那一格
//   kind   chunk（固定词组）/ pattern（带空位的句型框架）
//   level  A1–C1；这一批都是高频，按「最早该学到哪一级」估
//   note   为什么补它 —— 只给人看，不参与构建
//
// kind 的判定与导入脚本里那条规则一致：带 `sb` / `sth` / `…` 空位的是 pattern，
// 其余是 chunk。手工这一批已经判好，不用脚本再猜。

window.PXE = [
  /* ── 从词表迁来的 11 条（释义用 scripts/fix-phrases.py 里校正过的版本）── */
  { en: "because of", zh: "因为；由于", pos: "prep.", kind: "chunk", level: "A1", note: "原 A1 词表条目" },
  { en: "have to", zh: "不得不；必须", pos: "modal v.", kind: "pattern", level: "A1", note: "原 A1 词表条目；后接动词原形" },
  { en: "ice cream", zh: "冰淇淋", pos: "n.", kind: "chunk", level: "A1", note: "原 A1 词表条目；复合名词，整体记" },
  { en: "next to", zh: "紧挨着；在…旁边", pos: "prep.", kind: "chunk", level: "A1", note: "原 A1 词表条目" },
  { en: "no one", zh: "没有人", pos: "pron.", kind: "chunk", level: "A1", note: "原 A1 词表条目" },
  { en: "according to", zh: "根据；按照；据…所说", pos: "prep.", kind: "chunk", level: "A2", note: "原 A2 词表条目" },
  { en: "all right", zh: "没问题；还好；好吧", pos: "adj., adv., exclam.", kind: "chunk", level: "A2", note: "原 A2 词表条目" },
  { en: "any more", zh: "不再；再也（不）", pos: "adv.", kind: "chunk", level: "A2", note: "原 A2 词表条目；多与否定句连用" },
  { en: "instead of", zh: "代替；而不是", pos: "prep.", kind: "chunk", level: "A2", note: "原 A2 词表条目" },
  { en: "per cent", zh: "百分之…", pos: "n., adj., adv.", kind: "chunk", level: "A2", note: "原 A2 词表条目；美式拼作 percent" },
  { en: "used to", zh: "过去常常；曾经", pos: "modal v.", kind: "pattern", level: "A2", note: "原 A2 词表条目；后接动词原形" },

  /* ── 语料缺口 15 条：任何来源都没有收录 ── */
  { en: "as well as", zh: "和；以及；除…之外还", pos: "prep.", kind: "chunk", level: "B1", note: "语料缺口" },
  { en: "in spite of", zh: "尽管；不顾", pos: "prep.", kind: "chunk", level: "B2", note: "语料缺口；与 despite 同义" },
  { en: "in order to", zh: "为了；以便", pos: "", kind: "pattern", level: "A2", note: "语料缺口；后接动词原形" },
  { en: "as long as", zh: "只要；长达", pos: "conj.", kind: "pattern", level: "B1", note: "语料缺口；引导条件从句" },
  { en: "as soon as", zh: "一…就；尽快", pos: "conj.", kind: "pattern", level: "A2", note: "语料缺口；引导时间从句" },
  { en: "by the way", zh: "顺便说一句；顺便问一下", pos: "", kind: "chunk", level: "A2", note: "语料缺口" },
  { en: "right away", zh: "立刻；马上", pos: "adv.", kind: "chunk", level: "A2", note: "语料缺口；与 right now 区分：这个指「动作立刻做」" },
  { en: "no wonder", zh: "难怪；怪不得", pos: "", kind: "chunk", level: "B1", note: "语料缺口" },
  /*
   * `what's more` 曾在这里（作为「语料缺口」补进词组栏），现在移走了：
   * 它是插入语，能独立使用 —— 属于短句栏，见文件末尾 `window.PXM`。
   * 同一份文件里两处都写会让「它到底在哪一栏」变成要读两处才知道的事。
   */
  { en: "as usual", zh: "像往常一样", pos: "", kind: "chunk", level: "B1", note: "语料缺口" },
  { en: "on average", zh: "平均而言", pos: "", kind: "chunk", level: "B1", note: "语料缺口" },
  { en: "in total", zh: "总共；合计", pos: "", kind: "chunk", level: "A2", note: "语料缺口" },
  { en: "at all", zh: "根本（用于否定）；究竟（用于疑问）", pos: "adv.", kind: "chunk", level: "A2", note: "语料缺口" },
  { en: "a lot of", zh: "许多；大量", pos: "det.", kind: "chunk", level: "A1", note: "语料缺口；牛津只有 a lot of sth，那是带空位的框架" },
  { en: "lots of", zh: "许多；大量", pos: "det.", kind: "chunk", level: "A1", note: "语料缺口；牛津只有 lots of…" },
  { en: "plenty of", zh: "大量的；充足的", pos: "det.", kind: "chunk", level: "B1", note: "语料缺口" },

  /* ── 第二轮补充 39 条：按「中国学习者会用到但四本书都不收」挑的 ──
   *
   * 四本书是按主题编排的教材，挑词的标准是「这一课讲什么」，不是「学习者
   * 会缺什么」。下面四组正是那个差集 —— 每一组都有一个共同的成因：
   *
   *   动词搭配   牛津短语表按「词」收，`take care of` 落在 care 底下，不单列；
   *   连接词     语法书管它们叫「连词 / 从句引导词」，四本词汇书都不收；
   *   职场商务   语料是通用英语，商务那一册不在采集范围内；
   *   口语标记   语料偏书面，`no worries` 只在口语里活。
   *
   * 总数控制在 39 条，不追求覆盖：词组栏已经偏多（见 extra.js 开头），
   * 这一批的判据是「没有它，一个中级学习者会写不出正确句子」。
   */

  /* 动词搭配：中国学习者最高频的错误点就是 take / do / have 选错 */
  { en: "take care of", zh: "照顾；处理", pos: "", kind: "pattern", level: "B1", note: "动词搭配；后接名词或代词", example: "She takes care of her younger brother after school." },
  { en: "take part in", zh: "参加（活动）", pos: "", kind: "pattern", level: "B1", note: "动词搭配；与 join 区分：这个是参与活动", example: "Over two hundred students took part in the competition." },
  { en: "take a shower", zh: "洗澡（淋浴）", pos: "", kind: "chunk", level: "A2", note: "动词搭配；美式说法", example: "I usually take a shower before breakfast." },
  { en: "take a bath", zh: "洗澡（盆浴）", pos: "", kind: "chunk", level: "A2", note: "动词搭配；美式说法", example: "He took a hot bath and went straight to bed." },
  { en: "have a bath", zh: "洗澡（盆浴）", pos: "", kind: "chunk", level: "A2", note: "动词搭配；英式说法，与 take a bath 同义", example: "The children have a bath every evening at seven." },
  { en: "do the dishes", zh: "洗碗", pos: "", kind: "chunk", level: "A2", note: "动词搭配；不说 wash the dishes 也对，但这个是固定说法", example: "I'll cook if you do the dishes." },
  { en: "do homework", zh: "做作业", pos: "", kind: "chunk", level: "A2", note: "动词搭配；作业用 do 不用 make", example: "She does her homework as soon as she gets home." },
  { en: "do housework", zh: "做家务", pos: "", kind: "chunk", level: "A2", note: "动词搭配；不可数，不加 a", example: "We share the housework equally in our flat." },
  { en: "do exercise", zh: "锻炼；做运动", pos: "", kind: "chunk", level: "A2", note: "动词搭配；运动用 do 不用 make", example: "The doctor told him to do exercise three times a week." },
  { en: "do sport", zh: "做运动；参加体育活动", pos: "", kind: "chunk", level: "B1", note: "动词搭配；英式说法，美式多说 play sports", example: "We do sport every Wednesday afternoon at school." },
  { en: "have a headache", zh: "头疼", pos: "", kind: "chunk", level: "A2", note: "动词搭配；身体不适一律用 have", example: "I have a terrible headache and I can't concentrate." },
  { en: "have a party", zh: "办聚会", pos: "", kind: "chunk", level: "A2", note: "动词搭配；办聚会用 have 不用 make", example: "We're having a party for her birthday on Saturday." },
  { en: "make friends with", zh: "与…交朋友", pos: "", kind: "pattern", level: "A2", note: "动词搭配；friends 必须是复数", example: "He soon made friends with the boys in his class." },
  { en: "make progress", zh: "取得进步", pos: "", kind: "chunk", level: "B1", note: "动词搭配；不可数，不说 make a progress", example: "You're making good progress with your pronunciation." },
  { en: "pay attention to", zh: "注意；关注", pos: "", kind: "pattern", level: "A2", note: "动词搭配；to 是介词，后接名词或动名词", example: "Pay attention to the road when you're driving." },

  /* 连接词与从句引导：写作最缺的一组，语法书收、词汇书不收 */
  { en: "so that", zh: "以便；为了", pos: "conj.", kind: "pattern", level: "A2", note: "连接词；引导目的从句，常与 can / could 连用", example: "I left early so that I could catch the last train." },
  { en: "as if", zh: "好像；仿佛", pos: "conj.", kind: "pattern", level: "B1", note: "连接词；从句常用过去时表示假设", example: "He looked at me as if he had seen a ghost." },
  { en: "as though", zh: "好像；仿佛", pos: "conj.", kind: "pattern", level: "B2", note: "连接词；与 as if 同义，书面更常见", example: "She carried on as though nothing had happened." },
  { en: "in addition to", zh: "除…之外（还）", pos: "prep.", kind: "pattern", level: "B1", note: "连接词；后接名词，不接从句", example: "In addition to the salary, the job comes with a car." },
  { en: "in order that", zh: "为了；以便", pos: "conj.", kind: "pattern", level: "B2", note: "连接词；比 so that 正式，后接完整从句", example: "The notice was translated in order that everyone could read it." },
  { en: "provided that", zh: "条件是；假如", pos: "conj.", kind: "pattern", level: "C1", note: "连接词；正式条件句，比 if 语气强", example: "You can borrow the car provided that you fill it up." },
  { en: "given that", zh: "考虑到；鉴于", pos: "conj.", kind: "pattern", level: "C1", note: "连接词；表示前提已经成立", example: "Given that it was his first attempt, the result was excellent." },
  { en: "owing to", zh: "由于；因为", pos: "prep.", kind: "pattern", level: "B2", note: "连接词；书面，后接名词", example: "The flight was cancelled owing to bad weather." },
  { en: "in conclusion", zh: "总之；最后", pos: "", kind: "chunk", level: "B2", note: "连接词；议论文结尾的标志语", example: "In conclusion, the benefits clearly outweigh the costs." },
  { en: "to sum up", zh: "概括地说；总结一下", pos: "", kind: "chunk", level: "B2", note: "连接词；口语与写作都可用", example: "To sum up, we need more time and less paperwork." },

  /* 职场与商务：通用语料不覆盖的那一层 */
  { en: "responsible for", zh: "对…负责；负责…", pos: "", kind: "pattern", level: "B1", note: "职场高频；后接名词或动名词", example: "She's responsible for all the hiring in the region." },
  { en: "reach out to", zh: "联系；主动接触", pos: "", kind: "pattern", level: "B2", note: "职场高频；比 contact 委婉", example: "Feel free to reach out to me if you have any questions." },
  { en: "move forward", zh: "推进；继续向前", pos: "", kind: "chunk", level: "B2", note: "职场高频；会议里表示「往下走」", example: "Let's move forward with the plan we agreed on." },
  { en: "on track", zh: "按计划进行；在正轨上", pos: "", kind: "chunk", level: "B2", note: "职场高频；常说 stay on track", example: "The project is still on track for a June launch." },
  { en: "in the loop", zh: "知情；在沟通链里", pos: "", kind: "chunk", level: "C1", note: "职场高频；keep someone in the loop", example: "Please keep me in the loop about any changes." },
  { en: "due diligence", zh: "尽职调查", pos: "n.", kind: "chunk", level: "C1", note: "商务；并购与投资场景的固定说法", example: "The buyer spent three months on due diligence before signing." },
  { en: "bottom line", zh: "底线；最关键的一点", pos: "n.", kind: "chunk", level: "C1", note: "商务；也指财务报表的最后一行（净利润）", example: "The bottom line is that we can't afford another delay." },

  /* 口语标记：书面语料收不到，但日常对话里天天用 */
  { en: "no worries", zh: "没关系；不用担心", pos: "", kind: "chunk", level: "B1", note: "口语；澳英通用的回应语", example: "No worries, I'll bring a spare one." },
  { en: "long time no see", zh: "好久不见", pos: "", kind: "chunk", level: "A2", note: "口语；见面时的寒暄", example: "Long time no see! How have you been?" },

  /* 其他高频框架 */
  { en: "at the end of", zh: "在…的末尾", pos: "prep.", kind: "pattern", level: "A2", note: "与 in the end 区分：这个是位置，那个是「最终」", example: "There's a summary at the end of each chapter." },
  { en: "in a row", zh: "连续地；一排", pos: "", kind: "chunk", level: "B2", note: "常说 three days in a row", example: "It rained for five days in a row." },
  { en: "get used to", zh: "（逐渐）习惯于", pos: "", kind: "pattern", level: "B1", note: "强调变化过程；后接名词或动名词", example: "It took me a month to get used to the noise." },
  { en: "be used to", zh: "习惯于（状态）", pos: "", kind: "pattern", level: "B1", note: "强调已有状态；与 used to（过去常常）不是一回事", example: "I'm used to getting up at five." },
  { en: "would rather", zh: "宁愿", pos: "modal v.", kind: "pattern", level: "B2", note: "后接动词原形；否定是 would rather not", example: "I'd rather stay in tonight, if you don't mind." },
];

/**
 * 从词组栏迁出、进短句栏的条目。
 *
 * ## 为什么单独一份
 *
 * 「一句能独立说出口的话」属于短句栏，不属于词组栏 —— 但四本书把它们
 * 混在词组条目里收了。其中 4 条（`How are you?` / `I'm sorry` /
 * `You're welcome` / `that's it`）在短句语料里本来就有大量副本，
 * 直接从词组栏删掉即可；另外 4 条短句语料一条都没有
 * （`Oh no!` / `Come on!` / `I don't care` / `what's more`），
 * 直接删就是丢内容，所以迁进短句栏。
 *
 * ## 为什么放在 phrases/ 而不是 sentences/
 *
 * 它们**删除的源头**在词组栏。迁移记录跟着源头走，才能一眼看出
 * 「这 4 条是从词组栏搬过来的」；放进 sentences/ 会让人以为它们是语料的一部分。
 *
 * `import-sentences.mjs` 读这份，`import-phrases.mjs` 用它来确认
 * 「这些词头移走之后确实有归宿」—— 两边共用一份真值，不各写一遍。
 *
 * 字段与短句源一致：`[英文, 中文, 单元]`。单元名统一用下面的
 * `unit` 字段，界面上会显示成一个独立主题。
 */
window.PXM = {
  unit: "口语短句 · 从词组栏迁入",
  rows: [
    ["Oh no!", "哦不！", "口语短句 · 从词组栏迁入"],
    ["Come on!", "来吧！；快点", "口语短句 · 从词组栏迁入"],
    ["I don't care", "我不在乎", "口语短句 · 从词组栏迁入"],
    ["what's more", "而且；更重要的是", "口语短句 · 从词组栏迁入"],
  ],
};
