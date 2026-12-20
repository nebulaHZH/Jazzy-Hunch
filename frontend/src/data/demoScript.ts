/**
 * 前端互动演示假数据（不调后端 LLM、不改真实会话）：
 * 1) 「手把手推导」：5 小步渐进引导，你真答通/写对并点头「明白了，继续」才推下一步
 * 2) 「自由书桌」：双栏道具 + 隐式桌面上下文 + 停笔/连删主动递台阶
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

export interface QuickChoice {
  label: string;
  value: string;
}

export interface GuidedEvalResult {
  understood: boolean;
  reply: string;
  tone: VoiceTone;
  annotation?: LineAnnotation | null;
  nextCode?: string;
}

export interface GuidedStep {
  id: string;
  shortTitle: string;
  prompt: string;
  tone: VoiceTone;
  props: DeskToolKind[];
  diagram?: string;
  diagramCaption?: string;
  codeStarter?: string;
  codeTask?: string;
  annotation?: LineAnnotation | null;
  reexplain: { text: string; tone: VoiceTone };
  quickChoices: QuickChoice[];
  evaluate: (input: string, code: string) => GuidedEvalResult;
}

const DIAGRAM_STEP_2 = `flowchart LR
  A["尝试调用工具"] --> B{"成功了吗?"}
  B -- "是（第 1 次就成）" --> C["？这里该干嘛"]
  style B fill:#fff3d6,stroke:#d48f1f,stroke-width:2px`;

const DIAGRAM_STEP_3 = `flowchart LR
  A["尝试调用工具"] --> B{"拿到结果了吗?"}
  B -- 是 --> C["立刻 return result"]
  B -- 否 --> D["继续下一次重试"]
  style C fill:#e6f8f0,stroke:#1c9c6d,stroke-width:2px`;

const DIAGRAM_STEP_4 = `flowchart TD
  A["for 循环：最多试 3 次"] --> B["调用一次 run_once"]
  B --> C{"拿到结果了吗?"}
  C -- 是 --> D["立刻 return result"]
  C -- 否 --> E{"3 次都用完了吗?"}
  E -- 还没完 --> A
  E -- 全试完了 --> F["循环外：return None"]
  style F fill:#fff0eb,stroke:#d65b45,stroke-width:2px`;

const DIAGRAM_STEP_5 = `flowchart TD
  A["for 循环：最多试 3 次"] --> B["调用一次 run_once"]
  B --> C{"拿到结果了吗?"}
  C -- 是 --> D["立刻 return result"]
  C -- 否 --> E{"3 次都用完了吗?"}
  E -- 还没完 --> A
  E -- 全试完了 --> F["循环外：return None"]
  style D fill:#e6f8f0,stroke:#1c9c6d,stroke-width:2px
  style F fill:#e6f8f0,stroke:#1c9c6d,stroke-width:2px`;

export const CODE_STEP_3_STARTER = `def call_tool(name, max_retries=3):
    for attempt in range(max_retries):
        result = run_once(name)
        # 在下面补上：拿到结果（不是 None）就立刻返回
        
`;

export const CODE_STEP_3_SOLVED = `def call_tool(name, max_retries=3):
    for attempt in range(max_retries):
        result = run_once(name)
        if result is not None:
            return result
`;

export const CODE_STEP_4_TRAP = `def call_tool(name, max_retries=3):
    for attempt in range(max_retries):
        result = run_once(name)
        if result is not None:
            return result
        return None
`;

export const CODE_STEP_4_SOLVED = `def call_tool(name, max_retries=3):
    for attempt in range(max_retries):
        result = run_once(name)
        if result is not None:
            return result
    return None
`;

export const GUIDED_STEPS: GuidedStep[] = [
  {
    id: "goal",
    shortTitle: "先定目标",
    prompt:
      "别急着敲代码，咱先想个场景。网络抖了一下、工具调用失败了——你觉得外层程序应该怎么办？",
    tone: "warm",
    props: [],
    reexplain: {
      text: "就像你打朋友电话没接通，你会因为嘟一声没接就拉黑他，还是再重拨一两次试试？",
      tone: "warm",
    },
    quickChoices: [
      { label: "再多试几次", value: "再多试几次" },
      { label: "直接认输报错", value: "直接认输报错" },
      { label: "让模型自己编个结果", value: "让模型自己编个结果" },
    ],
    evaluate: (input) => {
      if (/试|重|拨|多|几次|再调|循环|重试/.test(input)) {
        return {
          understood: true,
          tone: "excited",
          reply: "对味儿了！先别慌，给它两三次机会重试。这一步清楚的话，咱接着推下一步？",
        };
      }
      if (/编|猜|幻觉/.test(input)) {
        return {
          understood: false,
          tone: "happy",
          reply: "哈哈，那模型可就真变瞎编大师啦！真实程序不能让它自己凑答案。换个思路——电话没打通，咱通常会怎么做？",
        };
      }
      return {
        understood: false,
        tone: "warm",
        reply: "一次就报错有点太狠啦，万一只是网络闪断半秒呢？再想想，有没有更稳妥的办法？",
      };
    },
  },
  {
    id: "flow",
    shortTitle: "走一遍流程",
    prompt:
      "好，最多试 3 次。假如运气好，第 1 次就拿到结果了——后面那 2 次还要不要继续跑？",
    tone: "calm",
    props: ["diagram"],
    diagram: DIAGRAM_STEP_2,
    diagramCaption: "先看左半边：第 1 次就成功了，顺着“是”该往哪走？",
    reexplain: {
      text: "就像你已经找到钥匙打开门进屋了，还会回楼下把剩下的备用钥匙全试一遍吗？",
      tone: "happy",
    },
    quickChoices: [
      { label: "立刻拿结果走人", value: "立刻拿结果走人" },
      { label: "老实跑满 3 次", value: "老实跑满 3 次" },
    ],
    evaluate: (input) => {
      if (/走|停|立刻|马上|直接|返回|不用|不跑|结束|提前/.test(input)) {
        return {
          understood: true,
          tone: "excited",
          reply: "就是这么干脆！成功就立刻返回，省时间也省钱。觉得顺了就点下面，咱把这一句落成代码。",
        };
      }
      return {
        understood: false,
        tone: "warm",
        reply: "要是跑满 3 次，既慢又可能把刚才拿到的好结果覆盖掉。咱已经拿到结果啦，应该马上停下来对吧？",
      };
    },
  },
  {
    id: "write_success",
    shortTitle: "写成功分支",
    prompt:
      "右边我先搭好一半壳子了。试着补上第 4～5 行：如果 `result` 不是 `None`，就立刻 `return result`。",
    tone: "chat",
    props: ["diagram", "code_lab"],
    diagram: DIAGRAM_STEP_3,
    diagramCaption: "现在只把绿框这一步写出来，不用管失败兜底。",
    codeStarter: CODE_STEP_3_STARTER,
    codeTask: "补上“非 None 就 return result”，写好点「写好了，你看看」或直接在底栏问我。",
    reexplain: {
      text: "大白话翻译成 Python 就两行：`if result is not None:` 回车缩进 `return result`。你亲手敲一下试试？",
      tone: "calm",
    },
    quickChoices: [
      { label: "给我看看这一小段怎么写", value: "帮我填入这一小段" },
      { label: "我卡住了，提示我一下", value: "提示一下" },
    ],
    evaluate: (input, code) => {
      if (/帮我填|给我看|演示写/.test(input)) {
        return {
          understood: true,
          tone: "calm",
          nextCode: CODE_STEP_3_SOLVED,
          annotation: {
            line: 5,
            message: "拿到结果就立刻 return",
            severity: "good",
          },
          reply: "我先帮你填进去了。你盯一眼第 4～5 行：判断非 None 就返回——懂了的话咱再看最容易栽坑的最后一步。",
        };
      }
      const hasIf = /if\s+result\s*(?:is\s+not\s+None|!=\s*None)\s*:/.test(code) || /if\s+result\s*:/.test(code);
      const hasReturn = /return\s+result\b/.test(code);
      if (hasIf && hasReturn) {
        return {
          understood: true,
          tone: "excited",
          annotation: {
            line: 5,
            message: "写得漂亮！成功分支通了",
            severity: "good",
          },
          reply: "漂亮，一次性接通！这里还有个最容易踩的小坑，明白这一步咱就翻过去看它。",
        };
      }
      const codeLines = code.split("\n");
      const ifLineIdx = codeLines.findIndex((l) => /^\s*if\s+result\b/.test(l));
      if (ifLineIdx >= 0 && !codeLines[ifLineIdx].split("#")[0].trimEnd().endsWith(":")) {
        const idx = ifLineIdx + 1;
        return {
          understood: false,
          tone: "warm",
          annotation: {
            line: idx,
            message: "if 尾巴是不是漏了个冒号 :",
            severity: "error",
          },
          reply: `快写对啦！就差第 ${idx} 行尾巴上那个冒号，补上再加一句 \`return result\`。`,
        };
      }
      return {
        understood: false,
        tone: "warm",
        annotation: {
          line: 4,
          message: "在这里写 if result is not None: + return result",
          severity: "warn",
        },
        reply: "先不急着管后面。第 4 行只要判断 `result is not None`，下一行 `return result` 就行，再试一笔？",
      };
    },
  },
  {
    id: "indent_trap",
    shortTitle: "避开缩进坑",
    prompt:
      "我故意把第 6 行的 `return None` 放在这个位置。你算一下：**第 1 次失败时，程序会去试第 2 次，还是直接溜了？**",
    tone: "calm",
    props: ["diagram", "code_lab"],
    diagram: DIAGRAM_STEP_4,
    diagramCaption: "重点盯红框：`return None` 必须在循环外面。",
    codeStarter: CODE_STEP_4_TRAP,
    codeTask: "先用嘴/打字告诉我第 1 次失败会发生啥，再试试把第 6 行往左退 4 格。",
    annotation: {
      line: 6,
      message: "盯紧这一行的缩进！",
      severity: "warn",
    },
    reexplain: {
      text: "缩进决定“谁管着它”。现在第 6 行和第 3 行对齐，等于它还在 `for` 的肚子里——第 1 圈刚跑完就撞见 `return None`，直接把整个函数结束了。",
      tone: "calm",
    },
    quickChoices: [
      { label: "直接 return None 溜了", value: "直接返回 None 结束了" },
      { label: "会接着试第 2 次", value: "会接着试第 2 次" },
      { label: "帮我退格对齐看看", value: "帮我退格" },
    ],
    evaluate: (input, code) => {
      const fixedIndent = /^    return\s+None\b/m.test(code) && !/^        return\s+None\b/m.test(code);
      if (/帮我退格/.test(input)) {
        return {
          understood: true,
          tone: "excited",
          nextCode: CODE_STEP_4_SOLVED,
          annotation: {
            line: 6,
            message: "和 for 对齐 = 全部试完才执行",
            severity: "good",
          },
          reply: "你看，退回 4 格和 `for` 对齐后，它就变成“3 次全失败才兜底”了。看清这个差别了吗？",
        };
      }
      if (fixedIndent) {
        return {
          understood: true,
          tone: "excited",
          annotation: {
            line: 6,
            message: "缩进对了！试完 3 次才返回 None",
            severity: "good",
          },
          reply: "你直接亲手把缩进改对啦！现在只有 3 次全失败才会走到第 6 行。准备好做最后一步“教给我听”了吗？",
        };
      }
      if (/溜|直接|结束|退出|不会试|只试一次|没跑第/.test(input)) {
        return {
          understood: true,
          tone: "excited",
          nextCode: CODE_STEP_4_SOLVED,
          annotation: {
            line: 6,
            message: "退到和 for 对齐，重试就生效了",
            severity: "good",
          },
          reply: "一眼就抓住了！它缩进在循环里，第 1 次失败就直接回家了。我帮你往左退 4 格放回循环外，你看这回顺了吧？",
        };
      }
      return {
        understood: false,
        tone: "warm",
        annotation: {
          line: 6,
          message: "这一行现在还在 for 循环里面哦",
          severity: "warn",
        },
        reply: "再顺着缩进往下走一格试试：第 1 次失败跳过 `if`，下一行紧接着就是第 6 行的 `return None`——`return` 一执行函数就立刻结束啦，还会回头吗？",
      };
    },
  },
  {
    id: "feynman",
    shortTitle: "你讲给我听",
    prompt:
      "最后一关！用你自己的大白话，一句话讲给我听：**为什么 `return None` 必须站在 `for` 循环外面？**",
    tone: "excited",
    props: ["diagram", "code_lab"],
    diagram: DIAGRAM_STEP_5,
    diagramCaption: "整条链路已经全通了，试着用你自己的话收个尾。",
    codeStarter: CODE_STEP_4_SOLVED,
    codeTask: "不用改代码了，直接在下面说一句你的理解。",
    annotation: {
      line: 6,
      message: "站在循环外 = 全部机会用完才兜底",
      severity: "good",
    },
    reexplain: {
      text: "给你个起头词：“因为 `return` 会……，放里面的话第……次失败就……”——你顺着接完就行！",
      tone: "warm",
    },
    quickChoices: [
      { label: "因为放里面第一次失败就直接结束了", value: "因为放里面的话，第一次失败就直接return结束整个函数，后面重试都跑不到" },
      { label: "只有全试完失败才该返回 None", value: "只有全部重试都失败了才该返回None兜底" },
    ],
    evaluate: (input) => {
      if (/试完|全部|第一次|第\s*1|结束|退出|提前|兜底|跑不到|循环|外面|里面/.test(input)) {
        return {
          understood: true,
          tone: "excited",
          annotation: {
            line: 6,
            message: "彻底通透啦",
            severity: "good",
          },
          reply: "讲得比我刚才顺嘴多了！这就是手把手推完一遍的感觉——想再来一轮自由试玩，还是重置重走一遍？",
        };
      }
      return {
        understood: false,
        tone: "warm",
        reply: "快到点了！你试着提一下“放里面会导致第几次失败就发生什么”，再说一句就行。",
      };
    },
  },
];

// ===== 以下保留给「自由书桌」模式 =====

export const DEMO_INITIAL_CODE = `def call_tool(name, max_retries=3):
    for attempt in range(max_retries)
        result = run_once(name)
        if result is not None:
            return result
        return None
`;

export const DEMO_FIXED_CODE = CODE_STEP_4_SOLVED;

export const DEMO_INITIAL_NOTES = `我的思路：
1. 最多试 3 次
2. 某一次拿到结果就马上返回
3. 三次都失败才返回 None`;

export const DEMO_DIAGRAM = DIAGRAM_STEP_4;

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

const BLOCK_HEADER_RE =
  /^(?:def|class|for|while|if|elif|else|try|except|finally|with|async\s+def|async\s+for|async\s+with)\b/;

/** 轻量客户端检查：真正读取用户正在敲的代码并返回精确行号提示 */
export function inspectDemoCode(code: string): {
  annotation: LineAnnotation | null;
  nudgeText: string;
  hintText: string;
  allGood: boolean;
} {
  const lines = code.replace(/\r\n/g, "\n").split("\n");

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

/** 模拟自由书桌下带“隐式桌面上下文 + 自动语气切换”的短句回复 */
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
      : "收到。我正瞄着你代码框呢，想看哪一行直接问我就行，不用点提交。",
    tone: "chat",
  };
}
