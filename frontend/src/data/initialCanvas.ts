import type { CanvasBoard, CanvasEdge, CanvasNode } from "../types/canvas";

export const INITIAL_NODES: CanvasNode[] = [
  {
    id: "node_scope",
    kind: "concept",
    title: "函数作用域 · 厨房关门",
    body: "外层函数就像厨房，门关上后，里面的食材外面看不见，但做好的菜还在。",
    status: "mastered",
    x: 52,
    y: 112,
    width: 262,
  },
  {
    id: "node_closure",
    kind: "concept",
    title: "闭包 Closure · 核心",
    body: "内层函数记住了外层函数的变量，即使外层函数已经执行结束，这份记忆依然鲜活。",
    code: "def make_counter():\n    count = 0\n    return lambda: (count := count + 1)",
    tag: "来自 02_函数.md",
    status: "active",
    x: 400,
    y: 108,
    width: 376,
  },
  {
    id: "node_analogy",
    kind: "note",
    title: "我的外卖小哥例子",
    body: "外卖员临走把热汤装进保温杯，人走了，汤还是热的 🍲",
    status: "mastered",
    x: 52,
    y: 344,
    width: 232,
    tilt: -2,
  },
  {
    id: "node_tutor",
    kind: "tutor",
    title: "小灵追问",
    body: "那如果在 for 循环里一口气造 3 个背包，里面装的是各自不同的值，还是同一份呢？",
    status: "active",
    x: 848,
    y: 235,
    width: 332,
    tools: [
      {
        tool_call_id: "demo_1",
        tool_name: "get_student_message",
        status: "success",
        content: '{"name":"小明","learning_style":"生活类比"}',
      },
      {
        tool_call_id: "demo_2",
        tool_name: "read_material",
        status: "success",
        content: "当内层函数引用了外层函数的局部变量，并且外层函数返回了内层函数时，就形成了闭包……",
      },
    ],
  },
  {
    id: "node_lambda",
    kind: "concept",
    title: "lambda 延迟绑定",
    body: "只记住了变量名 i，没有记住创建那一刻的数值。",
    tag: "概念卡",
    status: "draft",
    x: 345,
    y: 500,
    width: 218,
    tilt: -1.8,
  },
  {
    id: "node_loop_i",
    kind: "variable",
    title: "循环变量 i",
    body: "当循环跑完结束时，i 已经停在了 2。",
    tag: "变量卡",
    status: "draft",
    x: 785,
    y: 500,
    width: 218,
    tilt: 1.8,
  },
];

export const INITIAL_EDGES: CanvasEdge[] = [
  { id: "e_scope_closure", from: "node_scope", to: "node_closure", style: "solid" },
  { id: "e_analogy_closure", from: "node_analogy", to: "node_closure", style: "dashed" },
  { id: "e_closure_tutor", from: "node_closure", to: "node_tutor", style: "flow" },
  { id: "e_closure_lambda", from: "node_closure", to: "node_lambda", style: "dashed" },
];

export const DEMO_READING_MARKDOWN = `# 2.3 闭包与自由变量

当一个内部函数引用了外部函数作用域中的变量，并且这个外部函数已经返回时，Python 会把这些被引用到的自由变量打包保存在内部函数的 \`__closure__\` 属性里，让它们在离开原本的调用栈后依然能被安全访问。

\`\`\`python
def make_counter(start=0):
    count = start
    def inc():
        nonlocal count
        count += 1
        return count
    return inc

funcs = [lambda: i for i in range(3)]
\`\`\`

初学者最容易踩坑的地方在于晚绑定（Late Binding）：上面列表推导式生成的 3 个 \`lambda\` 函数，在真正被调用时，它们共享的自由变量 \`i\` 已经不再是创建时的值了。

如果把写法改成 \`lambda i=i: i\`，默认参数会在函数创建那一刻就把当前值“拍照”保存下来，三个函数就会各自输出 \`0\`、\`1\`、\`2\`。`;

export function createEmptyBoard(title: string): CanvasBoard {
  return {
    id: `board_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: title.trim() || "未命名画布",
    nodes: [],
    edges: [],
    annotations: [],
    highlights: [],
    bookSourceKey: "board",
    deckIndex: 0,
    pan: { x: 0, y: 0 },
    zoom: 1,
    updatedAt: new Date().toISOString(),
  };
}

export function createDemoBoard(): CanvasBoard {
  return {
    id: `demo_${Date.now()}`,
    title: "Python 闭包岛（示例）",
    nodes: INITIAL_NODES.map((n) => ({ ...n, tools: n.tools?.map((t) => ({ ...t })) })),
    edges: INITIAL_EDGES.map((e) => ({ ...e })),
    annotations: [
      {
        id: "ann_demo_1",
        sourceKey: "demo",
        blockIndex: 3,
        quote: "共享的自由变量 i 已经不再是创建时的值了",
        kind: "quiz",
        title: "小灵旁注 · 晚绑定直觉",
        body: "把这 3 个 lambda 想象成 3 张写了同一个房间号的纸条——循环跑完，门牌号变成几了？",
        createdAt: "示例批注",
      },
    ],
    highlights: [
      {
        id: "hl_demo_1",
        sourceKey: "demo",
        blockIndex: 3,
        text: "晚绑定（Late Binding）",
        color: "blue",
      },
    ],
    bookSourceKey: "demo",
    deckIndex: 1,
    pan: { x: 0, y: 0 },
    zoom: 1,
    isDemo: true,
    updatedAt: new Date().toISOString(),
  };
}
