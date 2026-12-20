/**
 * 前端互动演示假数据（不调后端 LLM、不改真实会话）：
 * - 老朋友记忆式开场
 * - 实时检查演示代码框里的真实内容并标出可疑行
 * - 按语气情绪（emotion）返回短句口语 + 桌边道具动作
 */

import type { VoiceTone } from "../lib/voice";
import type { DeskToolKind } from "../types/desk";

export interface LineAnnotation {
  line: number; // 1-indexed
  message: string;
  severity: "error" | "warn" | "good";
}

export interface DemoReply {
  text: string;
  tone: VoiceTone;
  annotation?: LineAnnotation | null;
  openProp?: DeskToolKind;
  setQuiet?: boolean;
}

export const DEMO_INITIAL_CODE = `def call_tool(name, max_retries=3):
    for attempt in range(max_retries)
        result = run_once(name)
        if result is not None:
            return result
        return None
`;

export const DEMO_FIXED_CODE = `def call_tool(name, max_retries=3):
    for attempt in range(max_retries):
        result = run_once(name)
        if result is not None:
            return result
    return None
`;

export const DEMO_INITIAL_NOTES = `我的思路：
1. 最多试 3 次
2. 某一次拿到结果就马上返回
3. 三次都失败才返回 None`;

export const DEMO_DIAGRAM = `flowchart TD
  A["尝试调用工具"] --> B{"拿到有效结果?"}
  B -- 是 --> C["立刻返回结果"]
  B -- 否 --> D{"还有重试次数?"}
  D -- 是 --> A
  D -- 否 --> E["返回 None"]`;

export const DEMO_REF_EXCERPT =
  "模型只负责提出“要调哪个工具、传什么参数”，真正执行、拦截非法工具名和做失败重试的，是你的外层程序。";

export const DEMO_REF_FULL = `# Agent 工具执行与重试（节选 · 演示资料）

1. 模型不是执行器
   模型只产出调用意图和参数，真正执行代码、校验参数、处理失败和重试的是你的程序。

2. 最小重试循环
   - 先设定最大重试次数（避免死循环烧 Token）；
   - 单次成功就立刻返回结果；
   - 只有所有次数都失败后，才兜底返回 None 或报错信息。

3. 常见新手坑
   把 return None 误缩进到 for 循环内部，导致第 1 次失败就直接结束，后面的重试一次都没跑。`;

export const DEMO_OPENING: { text: string; tone: VoiceTone } = {
  text: "哎，你来啦！上次工具并发撞车刚理顺，今天想接着把重试函数补完，还是先扯两句歇会儿？",
  tone: "warm",
};

const BLOCK_HEADER_RE = /^(?:def|class|for|while|if|elif|else|try|except|finally|with|async\s+def|async\s+for|async\s+with)\b/;

/** 轻量客户端检查：真正读取用户正在敲的代码并返回精确行号提示 */
export function inspectDemoCode(code: string): {
  annotation: LineAnnotation | null;
  nudgeText: string;
  hintText: string;
  allGood: boolean;
} {
  const lines = code.replace(/\r\n/g, "\n").split("\n");

  // 1) 检查漏冒号
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const stripped = raw.split("#")[0].trim();
    if (!stripped) continue;
    if (BLOCK_HEADER_RE.test(stripped) && !stripped.endsWith(":") && !stripped.endsWith("\\")) {
      return {
        annotation: {
          line: i + 1,
          message: "尾巴好像漏了个冒号 :",
          severity: "error",
        },
        nudgeText: `第 ${i + 1} 行那儿是不是卡了一下？要不要我给个小提示？`,
        hintText: `瞄一眼第 ${i + 1} 行行尾，Python 的循环/判断头后面是不是少了点什么符号？`,
        allGood: false,
      };
    }
  }

  // 2) 检查 return None 误缩进在 for 循环里
  let loopIndent: number | null = null;
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const noComment = raw.split("#")[0];
    const trimmed = noComment.trim();
    if (!trimmed) continue;
    const indent = noComment.length - noComment.trimStart().length;
    if (/^(?:async\s+)?for\s+/.test(trimmed) && trimmed.endsWith(":")) {
      loopIndent = indent;
      continue;
    }
    if (loopIndent !== null && indent <= loopIndent && !/^#/.test(trimmed)) {
      loopIndent = null;
    }
    if (loopIndent !== null && indent > loopIndent && /^return\s+None\b/.test(trimmed)) {
      return {
        annotation: {
          line: i + 1,
          message: "缩进在循环里，失败一次就直接退出了",
          severity: "warn",
        },
        nudgeText: `第 ${i + 1} 行的缩进有点意思，想听听我怎么看吗？`,
        hintText: `你看左边示意图，是不是应该**所有次数都试完**才返回 None？第 ${i + 1} 行现在的位置好像太早收工啦。`,
        allGood: false,
      };
    }
  }

  // 3) 空实现提示
  const passIdx = lines.findIndex((ln) => ln.trim() === "pass");
  if (passIdx >= 0) {
    return {
      annotation: {
        line: passIdx + 1,
        message: "这里还空着呢",
        severity: "warn",
      },
      nudgeText: `第 ${passIdx + 1} 行还留着占位符呢，需要搭把手吗？`,
      hintText: `先把“调用一次、成功就返回”这两句写进第 ${passIdx + 1} 行试试？`,
      allGood: false,
    };
  }

  // 4) 基本写对了
  if (/for\s+/.test(code) && /return\s+result/.test(code) && /return\s+None/.test(code)) {
    return {
      annotation: {
        line: Math.max(1, lines.findIndex((ln) => ln.includes("return None")) + 1),
        message: "顺多了！退回逻辑也在循环外面了",
        severity: "good",
      },
      nudgeText: "",
      hintText: "漂亮！冒号补上了，退回逻辑也放对了。要不要我再加个小边界考考你？",
      allGood: true,
    };
  }

  return {
    annotation: null,
    nudgeText: "",
    hintText: "这段代码结构看着还挺干净，你打算让它在失败时怎么处理？",
    allGood: false,
  };
}

/** 模拟小灵带“隐式桌面上下文 + 自动语气切换”的短句回复 */
export function respondDemoMessage(
  input: string,
  ctx: {
    code: string;
    notes: string;
    openProps: DeskToolKind[];
  },
): DemoReply {
  const q = input.trim();
  const check = inspectDemoCode(ctx.code);

  if (/别管我|安静|闭嘴|自己想|我自己来/.test(q)) {
    return {
      text: "好咧，我闭嘴安静陪你坐着。想找我随时叫一声就行。",
      tone: "warm",
      setQuiet: true,
      annotation: null,
    };
  }

  if (/笑话|累|摸鱼|歇|家常|好难/.test(q)) {
    return {
      text: "给你乐一个：程序员去买西瓜，老婆说“看到番茄就买两个”，结果他拎了两个西瓜回来。歇口气息，待会咱接着看。",
      tone: "happy",
    };
  }

  if (/草稿|手绘|算一下/.test(q)) {
    return {
      text: "草稿纸给你掀开啦，右边代码我还留着。随便写画，不用拘束。",
      tone: "chat",
      openProp: "scratchpad",
    };
  }

  if (/流程图|示意图|画图|画个图|图/.test(q)) {
    return {
      text: "图摊在桌上了，照着箭头走一遍是不是一下就顺了？",
      tone: "calm",
      openProp: "diagram",
    };
  }

  if (/原文|资料|书|笔记/.test(q)) {
    return {
      text: "给你翻到那一页了。你划选任意一句，我就用人话翻译给你听。",
      tone: "calm",
      openProp: "reference",
    };
  }

  if (/这行|对不对|错|卡|提示|怎么改|帮我看|代码|bug|问题|检查|看下/.test(q)) {
    if (check.allGood) {
      return {
        text: "漂亮！我刚瞄了一眼你的代码，冒号和退回位置全对了。要是 `run_once` 直接抛异常怎么办？",
        tone: "excited",
        annotation: check.annotation,
        openProp: "code_lab",
      };
    }
    return {
      text: check.hintText,
      tone: check.annotation?.severity === "error" ? "warm" : "calm",
      annotation: check.annotation,
      openProp: "code_lab",
    };
  }

  if (/懂了|明白|原来/.test(q)) {
    return {
      text: "嗯哼，别光说懂啦——你用自己的话讲一遍，为什么不能把 `return None` 放循环里面？",
      tone: "excited",
    };
  }

  if (ctx.openProps.includes("scratchpad") && ctx.notes.trim()) {
    return {
      text: "我看着你的草稿步骤挺清的。对照代码框里那几行，第三步落到代码里放在哪个缩进最合适？",
      tone: "calm",
    };
  }

  return {
    text: check.allGood
      ? "我看着你这边已经挺顺啦。要不要试试把异常捕获也加进去？"
      : `收到。我正瞄着你代码框呢，想看哪一行直接问我就行，不用点提交。`,
    tone: "chat",
  };
}
