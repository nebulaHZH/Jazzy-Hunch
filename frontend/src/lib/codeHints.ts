/**
 * 代码编辑器函数提示库（Python / JavaScript / TypeScript）：
 * - 内置常用函数、方法、关键字的签名与中文说明
 * - 动态提取当前缓冲中自定义的函数与变量
 * - 解析光标所在的活跃函数调用，驱动实时参数提示条
 */

export type EditorLang = "python" | "javascript" | "typescript";

export interface SymbolHint {
  label: string;
  kind: "function" | "method" | "class" | "keyword" | "variable";
  signature?: string; // 不含函数名，例如 "(iterable, key=None)"
  doc: string;
  insertCall?: boolean; // 选中后自动补括号并把光标放进括号内
}

export const PYTHON_FUNCTIONS: SymbolHint[] = [
  { label: "print", kind: "function", signature: "(*values, sep=' ', end='\\n')", doc: "向控制台输出内容", insertCall: true },
  { label: "input", kind: "function", signature: "(prompt='')", doc: "读取一行标准输入并返回字符串", insertCall: true },
  { label: "len", kind: "function", signature: "(obj)", doc: "返回对象长度或元素个数", insertCall: true },
  { label: "range", kind: "function", signature: "(start, stop, step=1)", doc: "生成整数序列，常用于 for 循环", insertCall: true },
  { label: "enumerate", kind: "function", signature: "(iterable, start=0)", doc: "同时迭代下标和元素", insertCall: true },
  { label: "zip", kind: "function", signature: "(*iterables, strict=False)", doc: "按位置将多个序列打包成元组", insertCall: true },
  { label: "map", kind: "function", signature: "(func, *iterables)", doc: "对序列中每个元素应用函数", insertCall: true },
  { label: "filter", kind: "function", signature: "(func, iterable)", doc: "按条件函数过滤元素", insertCall: true },
  { label: "sorted", kind: "function", signature: "(iterable, key=None, reverse=False)", doc: "返回排序后的新列表", insertCall: true },
  { label: "reversed", kind: "function", signature: "(sequence)", doc: "返回反向迭代器", insertCall: true },
  { label: "sum", kind: "function", signature: "(iterable, start=0)", doc: "求和", insertCall: true },
  { label: "min", kind: "function", signature: "(iterable, key=None, default=...)", doc: "返回最小值", insertCall: true },
  { label: "max", kind: "function", signature: "(iterable, key=None, default=...)", doc: "返回最大值", insertCall: true },
  { label: "abs", kind: "function", signature: "(x)", doc: "返回绝对值", insertCall: true },
  { label: "round", kind: "function", signature: "(number, ndigits=None)", doc: "四舍五入到指定小数位", insertCall: true },
  { label: "pow", kind: "function", signature: "(base, exp, mod=None)", doc: "计算幂次（可带取模）", insertCall: true },
  { label: "divmod", kind: "function", signature: "(a, b)", doc: "返回 (商, 余数) 元组", insertCall: true },
  { label: "all", kind: "function", signature: "(iterable)", doc: "所有元素都为真时返回 True", insertCall: true },
  { label: "any", kind: "function", signature: "(iterable)", doc: "任一元素为真时返回 True", insertCall: true },
  { label: "isinstance", kind: "function", signature: "(obj, classinfo)", doc: "检查对象是否为指定类型实例", insertCall: true },
  { label: "type", kind: "function", signature: "(obj)", doc: "返回对象类型", insertCall: true },
  { label: "open", kind: "function", signature: "(file, mode='r', encoding='utf-8')", doc: "打开文件并返回文件对象", insertCall: true },
  { label: "list", kind: "class", signature: "(iterable=())", doc: "构造列表", insertCall: true },
  { label: "dict", kind: "class", signature: "(**kwargs)", doc: "构造字典", insertCall: true },
  { label: "set", kind: "class", signature: "(iterable=())", doc: "构造无重复集合", insertCall: true },
  { label: "tuple", kind: "class", signature: "(iterable=())", doc: "构造不可变元组", insertCall: true },
  { label: "str", kind: "class", signature: "(obj='')", doc: "转为字符串", insertCall: true },
  { label: "int", kind: "class", signature: "(x=0, base=10)", doc: "转为整数", insertCall: true },
  { label: "float", kind: "class", signature: "(x=0.0)", doc: "转为浮点数", insertCall: true },
  { label: "bool", kind: "class", signature: "(x=False)", doc: "转为布尔值", insertCall: true },
  { label: "super", kind: "class", signature: "()", doc: "调用父类方法", insertCall: true },
  { label: "repr", kind: "function", signature: "(obj)", doc: "返回适合调试的字符串表示", insertCall: true },
  { label: "hasattr", kind: "function", signature: "(obj, name)", doc: "判断对象是否存在指定属性", insertCall: true },
  { label: "getattr", kind: "function", signature: "(obj, name, default=None)", doc: "读取对象属性（可给默认值）", insertCall: true },
  { label: "setattr", kind: "function", signature: "(obj, name, value)", doc: "设置对象属性", insertCall: true },
  { label: "next", kind: "function", signature: "(iterator, default=...)", doc: "获取迭代器下一项", insertCall: true },
  { label: "iter", kind: "function", signature: "(obj)", doc: "从可迭代对象生成迭代器", insertCall: true },
  { label: "ord", kind: "function", signature: "(c)", doc: "返回单字符的 Unicode 码点", insertCall: true },
  { label: "chr", kind: "function", signature: "(i)", doc: "将 Unicode 码点转为字符", insertCall: true },
  { label: "async def", kind: "keyword", doc: "定义异步函数" },
  { label: "def", kind: "keyword", doc: "定义函数" },
  { label: "class", kind: "keyword", doc: "定义类" },
  { label: "return", kind: "keyword", doc: "返回结果" },
  { label: "yield", kind: "keyword", doc: "生成器产出单个值" },
  { label: "await", kind: "keyword", doc: "等待协程执行完成" },
  { label: "import", kind: "keyword", doc: "导入模块" },
  { label: "from", kind: "keyword", doc: "从模块导入指定成员" },
  { label: "for", kind: "keyword", doc: "for 循环" },
  { label: "while", kind: "keyword", doc: "while 条件循环" },
  { label: "if", kind: "keyword", doc: "条件分支" },
  { label: "elif", kind: "keyword", doc: "else if 分支" },
  { label: "else", kind: "keyword", doc: "否则分支" },
  { label: "try", kind: "keyword", doc: "异常捕获块" },
  { label: "except", kind: "keyword", doc: "处理异常" },
  { label: "finally", kind: "keyword", doc: "无论是否异常都执行" },
  { label: "with", kind: "keyword", doc: "上下文管理器，自动释放资源" },
  { label: "lambda", kind: "keyword", doc: "匿名单行函数" },
  { label: "True", kind: "keyword", doc: "布尔真" },
  { label: "False", kind: "keyword", doc: "布尔假" },
  { label: "None", kind: "keyword", doc: "空值" },
];

export const PYTHON_METHODS: SymbolHint[] = [
  { label: "append", kind: "method", signature: "(item)", doc: "在列表末尾添加一个元素", insertCall: true },
  { label: "extend", kind: "method", signature: "(iterable)", doc: "将可迭代对象的所有元素追加到列表末尾", insertCall: true },
  { label: "insert", kind: "method", signature: "(index, item)", doc: "在指定下标插入元素", insertCall: true },
  { label: "pop", kind: "method", signature: "(index=-1)", doc: "弹出并返回指定位置元素", insertCall: true },
  { label: "remove", kind: "method", signature: "(value)", doc: "删除第一个匹配的值", insertCall: true },
  { label: "sort", kind: "method", signature: "(key=None, reverse=False)", doc: "原地对列表排序", insertCall: true },
  { label: "reverse", kind: "method", signature: "()", doc: "原地反转列表", insertCall: true },
  { label: "copy", kind: "method", signature: "()", doc: "返回浅拷贝", insertCall: true },
  { label: "clear", kind: "method", signature: "()", doc: "清空容器", insertCall: true },
  { label: "count", kind: "method", signature: "(value)", doc: "统计元素或子串出现次数", insertCall: true },
  { label: "index", kind: "method", signature: "(value, start=0, stop=...)", doc: "查找元素首次出现下标", insertCall: true },
  { label: "get", kind: "method", signature: "(key, default=None)", doc: "安全读取字典键（不存在返回默认值）", insertCall: true },
  { label: "keys", kind: "method", signature: "()", doc: "返回字典键视图", insertCall: true },
  { label: "values", kind: "method", signature: "()", doc: "返回字典值视图", insertCall: true },
  { label: "items", kind: "method", signature: "()", doc: "返回 (键, 值) 元组视图", insertCall: true },
  { label: "update", kind: "method", signature: "(other)", doc: "批量更新字典或集合", insertCall: true },
  { label: "setdefault", kind: "method", signature: "(key, default=None)", doc: "键不存在时写入默认值并返回", insertCall: true },
  { label: "add", kind: "method", signature: "(elem)", doc: "向集合添加元素", insertCall: true },
  { label: "discard", kind: "method", signature: "(elem)", doc: "从集合移除元素（不存在不报错）", insertCall: true },
  { label: "strip", kind: "method", signature: "(chars=None)", doc: "去除首尾空白或指定字符", insertCall: true },
  { label: "lstrip", kind: "method", signature: "(chars=None)", doc: "去除左侧空白或指定字符", insertCall: true },
  { label: "rstrip", kind: "method", signature: "(chars=None)", doc: "去除右侧空白或指定字符", insertCall: true },
  { label: "split", kind: "method", signature: "(sep=None, maxsplit=-1)", doc: "按分隔符切分为字符串列表", insertCall: true },
  { label: "join", kind: "method", signature: "(iterable)", doc: "用当前字符串连接序列元素", insertCall: true },
  { label: "replace", kind: "method", signature: "(old, new, count=-1)", doc: "替换子串", insertCall: true },
  { label: "startswith", kind: "method", signature: "(prefix)", doc: "判断是否以指定前缀开头", insertCall: true },
  { label: "endswith", kind: "method", signature: "(suffix)", doc: "判断是否以指定后缀结尾", insertCall: true },
  { label: "lower", kind: "method", signature: "()", doc: "转为小写", insertCall: true },
  { label: "upper", kind: "method", signature: "()", doc: "转为大写", insertCall: true },
  { label: "find", kind: "method", signature: "(sub, start=0, end=...)", doc: "查找子串下标（找不到返回 -1）", insertCall: true },
  { label: "format", kind: "method", signature: "(*args, **kwargs)", doc: "格式化字符串模板", insertCall: true },
  { label: "isdigit", kind: "method", signature: "()", doc: "是否全为数字字符", insertCall: true },
  { label: "isalpha", kind: "method", signature: "()", doc: "是否全为字母字符", insertCall: true },
  { label: "read", kind: "method", signature: "(size=-1)", doc: "读取文件内容", insertCall: true },
  { label: "readlines", kind: "method", signature: "()", doc: "按行读取并返回列表", insertCall: true },
  { label: "write", kind: "method", signature: "(data)", doc: "写入内容到文件", insertCall: true },
];

export const JS_FUNCTIONS: SymbolHint[] = [
  { label: "console.log", kind: "function", signature: "(...data)", doc: "输出调试信息到控制台", insertCall: true },
  { label: "fetch", kind: "function", signature: "(input, init?)", doc: "发起异步 HTTP 请求", insertCall: true },
  { label: "setTimeout", kind: "function", signature: "(callback, delayMs)", doc: "延迟指定毫秒执行回调", insertCall: true },
  { label: "clearTimeout", kind: "function", signature: "(timerId)", doc: "取消定时器", insertCall: true },
  { label: "parseInt", kind: "function", signature: "(string, radix?)", doc: "将字符串解析为整数", insertCall: true },
  { label: "parseFloat", kind: "function", signature: "(string)", doc: "将字符串解析为浮点数", insertCall: true },
  { label: "Number", kind: "function", signature: "(value)", doc: "转换为数字", insertCall: true },
  { label: "String", kind: "function", signature: "(value)", doc: "转换为字符串", insertCall: true },
  { label: "Boolean", kind: "function", signature: "(value)", doc: "转换为布尔值", insertCall: true },
  { label: "Array.from", kind: "function", signature: "(iterable, mapFn?)", doc: "从类数组或可迭代对象创建数组", insertCall: true },
  { label: "Array.isArray", kind: "function", signature: "(value)", doc: "判断是否为数组", insertCall: true },
  { label: "Object.keys", kind: "function", signature: "(obj)", doc: "返回对象自身可枚举键数组", insertCall: true },
  { label: "Object.values", kind: "function", signature: "(obj)", doc: "返回对象自身值数组", insertCall: true },
  { label: "Object.entries", kind: "function", signature: "(obj)", doc: "返回 [key, value] 键值对数组", insertCall: true },
  { label: "JSON.parse", kind: "function", signature: "(text, reviver?)", doc: "将 JSON 字符串解析为对象", insertCall: true },
  { label: "JSON.stringify", kind: "function", signature: "(value, replacer?, space?)", doc: "将对象序列化为 JSON 字符串", insertCall: true },
  { label: "Promise.all", kind: "function", signature: "(promises)", doc: "并发等待所有 Promise 完成", insertCall: true },
  { label: "Math.max", kind: "function", signature: "(...values)", doc: "返回最大值", insertCall: true },
  { label: "Math.min", kind: "function", signature: "(...values)", doc: "返回最小值", insertCall: true },
  { label: "Math.floor", kind: "function", signature: "(x)", doc: "向下取整", insertCall: true },
  { label: "Math.ceil", kind: "function", signature: "(x)", doc: "向上取整", insertCall: true },
  { label: "Math.round", kind: "function", signature: "(x)", doc: "四舍五入", insertCall: true },
  { label: "Math.random", kind: "function", signature: "()", doc: "返回 [0, 1) 随机数", insertCall: true },
  { label: "Map", kind: "class", signature: "(entries?)", doc: "键值映射集合", insertCall: true },
  { label: "Set", kind: "class", signature: "(values?)", doc: "不重复值集合", insertCall: true },
  { label: "function", kind: "keyword", doc: "定义函数" },
  { label: "const", kind: "keyword", doc: "声明不可重新赋值常量" },
  { label: "let", kind: "keyword", doc: "声明块级作用域变量" },
  { label: "async", kind: "keyword", doc: "声明异步函数" },
  { label: "await", kind: "keyword", doc: "等待 Promise 结果" },
  { label: "return", kind: "keyword", doc: "返回函数结果" },
  { label: "try", kind: "keyword", doc: "异常捕获块" },
  { label: "catch", kind: "keyword", doc: "捕获并处理异常" },
];

export const JS_METHODS: SymbolHint[] = [
  { label: "map", kind: "method", signature: "(callback(item, index))", doc: "映射每个元素生成新数组", insertCall: true },
  { label: "filter", kind: "method", signature: "(predicate(item, index))", doc: "筛选满足条件的元素生成新数组", insertCall: true },
  { label: "reduce", kind: "method", signature: "(callback(acc, item), initialValue)", doc: "累加归并为单一结果", insertCall: true },
  { label: "forEach", kind: "method", signature: "(callback(item, index))", doc: "遍历数组执行回调", insertCall: true },
  { label: "find", kind: "method", signature: "(predicate(item))", doc: "返回第一个满足条件的元素", insertCall: true },
  { label: "findIndex", kind: "method", signature: "(predicate(item))", doc: "返回第一个满足条件的下标", insertCall: true },
  { label: "some", kind: "method", signature: "(predicate(item))", doc: "是否有任一元素满足条件", insertCall: true },
  { label: "every", kind: "method", signature: "(predicate(item))", doc: "是否所有元素都满足条件", insertCall: true },
  { label: "includes", kind: "method", signature: "(searchElement)", doc: "是否包含指定元素或子串", insertCall: true },
  { label: "push", kind: "method", signature: "(...items)", doc: "向数组末尾添加元素", insertCall: true },
  { label: "pop", kind: "method", signature: "()", doc: "弹出数组末尾元素", insertCall: true },
  { label: "slice", kind: "method", signature: "(start?, end?)", doc: "切片返回新数组或子串", insertCall: true },
  { label: "splice", kind: "method", signature: "(start, deleteCount?, ...items)", doc: "原地删除或插入数组元素", insertCall: true },
  { label: "sort", kind: "method", signature: "(compareFn(a, b)?)", doc: "原地排序数组", insertCall: true },
  { label: "split", kind: "method", signature: "(separator)", doc: "将字符串拆分为数组", insertCall: true },
  { label: "join", kind: "method", signature: "(separator=',')", doc: "用分隔符拼接数组为字符串", insertCall: true },
  { label: "trim", kind: "method", signature: "()", doc: "去除字符串首尾空白", insertCall: true },
  { label: "replace", kind: "method", signature: "(searchValue, replaceValue)", doc: "替换匹配子串", insertCall: true },
  { label: "startsWith", kind: "method", signature: "(prefix)", doc: "是否以指定前缀开头", insertCall: true },
  { label: "endsWith", kind: "method", signature: "(suffix)", doc: "是否以指定后缀结尾", insertCall: true },
  { label: "then", kind: "method", signature: "(onFulfilled)", doc: "Promise 成功回调", insertCall: true },
  { label: "catch", kind: "method", signature: "(onRejected)", doc: "Promise 失败回调", insertCall: true },
  { label: "json", kind: "method", signature: "()", doc: "将 Response 响应解析为 JSON", insertCall: true },
  { label: "log", kind: "method", signature: "(...data)", doc: "输出调试日志", insertCall: true },
  { label: "get", kind: "method", signature: "(key)", doc: "从 Map 读取键对应的值", insertCall: true },
  { label: "set", kind: "method", signature: "(key, value)", doc: "向 Map 写入键值", insertCall: true },
  { label: "has", kind: "method", signature: "(key)", doc: "判断 Set/Map 是否包含该项", insertCall: true },
  { label: "add", kind: "method", signature: "(value)", doc: "向 Set 添加元素", insertCall: true },
];

export function normalizeEditorLang(raw: string | undefined): EditorLang {
  const s = (raw || "python").trim().toLowerCase();
  if (s === "js" || s === "javascript" || s === "jsx") return "javascript";
  if (s === "ts" || s === "typescript" || s === "tsx") return "typescript";
  return "python";
}

/** 从当前代码文本提取自定义函数、类与变量，避免重复提示 */
export function extractLocalSymbols(doc: string, lang: EditorLang): SymbolHint[] {
  const found = new Map<string, SymbolHint>();

  if (lang === "python") {
    const defRe = /(?:^|\n)\s*(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/g;
    let m: RegExpExecArray | null = null;
    while ((m = defRe.exec(doc)) !== null) {
      const params = m[2].replace(/\s+/g, " ").trim();
      found.set(m[1], {
        label: m[1],
        kind: "function",
        signature: `(${params})`,
        doc: "当前代码里定义的函数",
        insertCall: true,
      });
    }
    const clsRe = /(?:^|\n)\s*class\s+([A-Za-z_]\w*)/g;
    while ((m = clsRe.exec(doc)) !== null) {
      if (!found.has(m[1])) {
        found.set(m[1], {
          label: m[1],
          kind: "class",
          signature: "()",
          doc: "当前代码里定义的类",
          insertCall: true,
        });
      }
    }
    const varRe = /(?:^|\n)\s*([A-Za-z_]\w*)\s*(?::[^=\n]+)?=/g;
    while ((m = varRe.exec(doc)) !== null) {
      if (!found.has(m[1]) && m[1] !== "_") {
        found.set(m[1], { label: m[1], kind: "variable", doc: "当前代码里的变量" });
      }
    }
  } else {
    const fnRe = /\bfunction\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)/g;
    let m: RegExpExecArray | null = null;
    while ((m = fnRe.exec(doc)) !== null) {
      found.set(m[1], {
        label: m[1],
        kind: "function",
        signature: `(${m[2].replace(/\s+/g, " ").trim()})`,
        doc: "当前代码里定义的函数",
        insertCall: true,
      });
    }
    const arrowRe = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?\(([^)]*)\)\s*=>/g;
    while ((m = arrowRe.exec(doc)) !== null) {
      found.set(m[1], {
        label: m[1],
        kind: "function",
        signature: `(${m[2].replace(/\s+/g, " ").trim()})`,
        doc: "当前代码里定义的箭头函数",
        insertCall: true,
      });
    }
    const varRe = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/g;
    while ((m = varRe.exec(doc)) !== null) {
      if (!found.has(m[1])) {
        found.set(m[1], { label: m[1], kind: "variable", doc: "当前代码里的变量" });
      }
    }
  }

  return Array.from(found.values());
}

export interface ActiveCallHint {
  name: string;
  signature: string;
  doc: string;
  paramIndex: number;
}

/** 正向扫描括号栈（跳过字符串字面量），识别光标所在的活跃函数调用和当前参数序号 */
export function detectActiveCall(
  doc: string,
  cursorPos: number,
  lang: EditorLang,
): ActiveCallHint | null {
  const start = Math.max(0, cursorPos - 600);
  const slice = doc.slice(start, cursorPos);
  const stack: { openIdx: number; commas: number; braceDepth: number }[] = [];
  let quote: string | null = null;

  for (let i = 0; i < slice.length; i += 1) {
    const ch = slice[i];
    if (quote) {
      if (ch === "\\") {
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (lang === "python" && ch === "#") {
      while (i < slice.length && slice[i] !== "\n") i += 1;
      continue;
    }
    if (lang !== "python" && ch === "/" && slice[i + 1] === "/") {
      while (i < slice.length && slice[i] !== "\n") i += 1;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      quote = ch;
      continue;
    }
    if (ch === "(") {
      stack.push({ openIdx: i, commas: 0, braceDepth: 0 });
    } else if (ch === ")") {
      stack.pop();
    } else if (ch === "[" || ch === "{") {
      if (stack.length > 0) stack[stack.length - 1].braceDepth += 1;
    } else if (ch === "]" || ch === "}") {
      if (stack.length > 0 && stack[stack.length - 1].braceDepth > 0) {
        stack[stack.length - 1].braceDepth -= 1;
      }
    } else if (ch === "," && stack.length > 0 && stack[stack.length - 1].braceDepth === 0) {
      stack[stack.length - 1].commas += 1;
    }
  }

  const top = stack[stack.length - 1];
  if (!top || top.openIdx <= 0) return null;

  const prefix = slice.slice(0, top.openIdx).trimEnd();
  const identMatch = /([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)?)$/.exec(prefix);
  if (!identMatch) return null;

  const fullName = identMatch[1];
  const shortName = fullName.includes(".") ? fullName.split(".").pop()! : fullName;

  const locals = extractLocalSymbols(doc, lang);
  const builtins = lang === "python" ? PYTHON_FUNCTIONS : JS_FUNCTIONS;
  const methods = lang === "python" ? PYTHON_METHODS : JS_METHODS;

  const hit =
    locals.find((s) => s.label === fullName || s.label === shortName) ??
    builtins.find((s) => s.label === fullName) ??
    (fullName.includes(".")
      ? methods.find((s) => s.label === shortName)
      : builtins.find((s) => s.label === shortName));

  if (!hit || !hit.signature) return null;
  return {
    name: hit.label,
    signature: hit.signature,
    doc: hit.doc,
    paramIndex: top.commas,
  };
}

export function getBuiltinHints(lang: EditorLang): {
  globals: SymbolHint[];
  methods: SymbolHint[];
} {
  return lang === "python"
    ? { globals: PYTHON_FUNCTIONS, methods: PYTHON_METHODS }
    : { globals: JS_FUNCTIONS, methods: JS_METHODS };
}
