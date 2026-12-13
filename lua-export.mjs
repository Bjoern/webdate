const compound = new Set(["+=", "-=", "*=", "/=", "//=", "%=", "<<=", ">>=", "&=", "|=", "^="]);
const binary = new Set("or and < > <= >= ~= == | ~ & << >> .. + - * / // % ^".split(" "));
const unary = new Set(["not", "#", "-", "~"]);
const keywords = new Set(
  "and break do else elseif end false for function goto if in local nil not or repeat return then true until while"
    .split(" "),
);

// Keep offsets so edits can preserve comments, literals and line breaks verbatim.
function tokenize(source) {
  const pattern =
    /\s+|(?:--)?\[(=*)\[|--[^\r\n]*|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|[a-zA-Z_]\w*|0[xX](?:[\da-fA-F]+(?:\.[\da-fA-F]*)?|\.[\da-fA-F]+)(?:[pP][+-]?\d+)?|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|\.\.\.|\.\.|\/\/=?|<<=?|>>=?|::|[<>~=+*/%&|^-]=|[\s\S]/g;
  const tokens = [];
  const stack = [];
  for (let match; (match = pattern.exec(source));) {
    let [value, equals] = match;
    if (equals !== undefined) {
      const close = "]" + equals + "]";
      const end = source.indexOf(close, pattern.lastIndex);
      pattern.lastIndex = end < 0 ? source.length : end + close.length;
      value = source.slice(match.index, pattern.lastIndex);
    }
    if (value.startsWith("--") || /^\s/.test(value)) continue;
    const token = {
      value,
      start: match.index,
      end: pattern.lastIndex,
      string: equals !== undefined || /^["']/.test(value),
      name: /^[a-zA-Z_]/.test(value) && !keywords.has(value),
    };
    // A loop's 'do' opens its block. 'elseif' shares the original 'if'.
    if (["(", "[", "{", "function", "do", "if"].includes(value)) {
      stack.push(tokens.length);
    } else if ([")", "]", "}", "end"].includes(value) && stack.length) {
      token.pair = stack.pop();
      tokens[token.pair].pair = tokens.length;
    }
    tokens.push(token);
  }
  return tokens;
}

// Only the extent of the expression matters. Lua handles precedence inside it.
function expressionEnd(tokens, i) {
  const value = () => tokens[i]?.value;
  const skipGroup = () => i = (tokens[i].pair ?? i) + 1;
  do {
    while (unary.has(value())) i++;
    if (tokens[i]?.name || value() === "(") {
      if (value() === "(") skipGroup();
      else i++;
      while (i < tokens.length) {
        if (value() === "." || value() === ":") i += 2;
        else if (["(", "[", "{"].includes(value())) skipGroup();
        else if (tokens[i].string) i++;
        else break;
      }
    } else if (value() === "function" || value() === "{") skipGroup();
    else i++;
    if (!binary.has(value())) break;
    i++;
  } while (i < tokens.length);
  return tokens[i - 1];
}

// Walk a prefix expression backwards through fields, indices and call arguments.
function targetStart(tokens, i) {
  while (i > 0) {
    const token = tokens[i];
    if (token.name) {
      if (![".", ":"].includes(tokens[i - 1].value)) break;
      i -= 2;
    } else if (token.string) i--;
    else if (token.pair !== undefined) {
      i = token.pair;
      const prev = tokens[i - 1];
      if (
        token.value === ")" && !prev?.name && ![")", "]", "}"].includes(prev?.value) && !prev?.string
      ) break;
      i--;
    } else break;
  }
  return i;
}

export function normalizeImport(path) {
  return path.replace(/^(?:\.?\/)+/, "").replace(/\.lua$/, "");
}

function literalImport(tokens, i) {
  if ([".", ":"].includes(tokens[i - 1]?.value)) return;
  const parens = tokens[i + 1]?.value === "(";
  const arg = tokens[i + (parens ? 2 : 1)];
  if (!arg?.string || (parens && tokens[i + 3]?.value !== ")")) return;
  const length = arg.value.startsWith("[") ? arg.value.indexOf("[", 1) + 1 : 1;
  return normalizeImport(arg.value.slice(length, -length));
}

export function preprocessLua(source) {
  const tokens = tokenize(source);
  const imports = new Set();
  const edits = [];
  let prefix = "__webdate";
  while (source.includes(prefix)) prefix += "_";
  for (const [i, op] of tokens.entries()) {
    if (op.value === "import") {
      const path = literalImport(tokens, i);
      if (path?.startsWith("CoreLibs/")) imports.add(path);
    }
    if (!compound.has(op.value)) continue;
    const first = targetStart(tokens, i - 1);
    const last = tokens[i - 1];
    const rhs = expressionEnd(tokens, i + 1);
    if (!tokens[first] || !rhs || !tokens[i + 1]) throw Error("Incomplete assignment " + op.value);
    // The SDK's ControllerTest uses an assignment as a call argument.
    // In that position return the new value without reading the field again.
    const argument = ["(", ","].includes(tokens[first - 1]?.value);
    const start = tokens[first].start;
    const result = prefix + "Value";
    const capture = argument ? "local " + result + " = " : "";
    if (argument && first === i - 1) edits.push([start, start, "(function() " + capture]);
    let target = last.value;
    let close = ")";
    if (first !== i - 1) {
      // Capture the receiver and key once, even for nested calls or metamethods.
      const table = prefix + "Table", key = prefix + "Key";
      const indexed = last.value === "]";
      const split = tokens[indexed ? last.pair : i - 2];
      const open = argument ? "(function() " : " do ";
      edits.push([start, start, open + "local " + table + (indexed ? ", " + key : "") + " = "]);
      edits.push([split.start, split.end, indexed ? ", " : "; " + capture + table + "."]);
      if (indexed) {
        target = table + "[" + key + "]";
        edits.push([last.start, last.end, "; " + capture + target]);
      } else target = table + "." + last.value;
      close += " end ";
    }
    if (argument) close = ") " + target + " = " + result + " return " + result + " end)()";
    const assign = argument ? "" : "= " + target + " ";
    edits.push([
      op.start,
      tokens[i + 1].start,
      assign + op.value.slice(0, -1) + " (" +
      source.slice(op.end, tokens[i + 1].start).replace(/^[ \t]+/, ""),
    ]);
    edits.push([rhs.end, rhs.end, close]);
  }
  // Nested assignments inside anonymous functions can interleave these edits.
  let output = "", cursor = 0;
  for (const [start, end, text] of edits.sort((a, b) => a[0] - b[0])) {
    output += source.slice(cursor, start) + text;
    cursor = end;
  }
  return { source: output + source.slice(cursor), imports };
}
