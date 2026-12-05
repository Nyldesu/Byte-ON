const EXAMPLES = {
  "Variables and text": `num a = 1.
num b = a + 3.
num c.
c = (a * b) + 10 + (4 / 2).
text word = "A".
text word2 = "Name".
showme "Hello, [word2]".
showme "Result: [c]".

num age = 19.
showme "You are [age] years old".`,
  "Math": `num a = 15.
num b = 3.
num sum = a + b.
num product = sum * 4.
num difference = product - 2.
num quotient = difference / b.
showme "Quotient: [quotient]".
showme quotient + a * 2.`,
  "With mistakes": `num a = 5
num b = 3.14.
text w = 10.
showme "c is [c]".
showme "This line still runs".`
};

const $ = (id) => document.getElementById(id);
const code = $("code");

// Makes an element with text (or other elements) inside
function make(tag, className, ...children) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.append(...children);
  return element;
}

/* ----- Running the C programs ----- */

// Runs a compiled C program and returns the lines it printed.
// The code is given both as typed input and as input.txt.
function runProgram(create, source) {
  const input = new TextEncoder().encode(source);
  const lines = [];
  let next = 0;

  return new Promise((resolve, reject) => {
    create({
      preRun: [(program) => program.FS.writeFile("input.txt", source)],
      stdin: () => (next < input.length ? input[next++] : null),
      print: (text) => lines.push({ text, error: false }),
      printErr: (text) => lines.push({ text, error: true }),
      onExit: () => resolve(lines)
    }).catch(reject);
  });
}

async function run() {
  const source = code.value + "\n";
  try {
    const output = await runProgram(createParser, source);
    showOutput(output);
    if (output.some((line) => line.error)) {
      return showNotice("Fix the errors in your code to see the results here.");
    }

    const tokens = await runProgram(createTokens, source);
    const mips = (await runProgram(createMips, source)).map((line) => line.text);
    if (!mips.includes(".code")) {
      return showNotice("This can't be translated to MIPS64. " + (mips.at(-1) || ""));
    }

    showFlow(source);
    showMips(mips);
    showHex(mips, source.split("\n"));
    showTokens(tokens.map((line) => line.text), mips);
  } catch (error) {
    console.error(error);
    showNotice("The program crashed while running.");
  }
}

/* ----- Showing the results ----- */

// Shown in the Flow, MIPS64, Hex and Tokens tabs when they can't be filled
function showNotice(message) {
  for (const id of ["flow", "mips", "hex", "tokens"]) $(id).replaceChildren(make("p", "notice", message));
}

function showOutput(lines) {
  let errors = 0;
  $("output").replaceChildren();
  for (const { text, error } of lines) {
    const match = text.match(/^LINE (\d+): (.*)$/);
    if (!match) continue;
    if (error) errors++;
    $("output").append(make("div", error ? "error" : "", make("small", "", "Line " + match[1]), match[2]));
  }
  const status = errors ? `Finished with ${errors} error${errors > 1 ? "s" : ""}.` : "";
  $("output").append(make("p", errors ? "status error" : "status", status));
}

function showFlow(source) {
  const statements = source.match(/(?:"[^"\n]*"|[^."\n])+\./g) || [];
  const boxes = statements.map((statement) => {
    const text = statement.trim();
    const body = text.slice(0, -1).trim();
    let meaning = body.replace(/^(num|text)\s+/, "");
    if (/^showme\b/.test(body)) meaning = "print " + body.slice(6).trim();
    else if (!body.includes("=")) meaning += body.startsWith("num") ? " = 0" : ' = ""';
    return make("div", "", text, make("small", "", meaning));
  });
  $("flow").replaceChildren(make("div", "end", "Start"), ...boxes, make("div", "end", "End"));
}

function copyButton(text) {
  const button = make("button", "copy", "Copy");
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(text);
      button.textContent = "Copied";
    } catch {
      button.textContent = "Copy failed";
    }
    setTimeout(() => { button.textContent = "Copy"; }, 1500);
  };
  return button;
}

function showMips(mips) {
  const listing = mips.slice(mips.indexOf(".data"), mips.findIndex((line) => line.startsWith("PC "))).join("\n").trim();
  $("mips").replaceChildren(copyButton(listing), make("pre", "listing", listing));
}

function makeTable(headings, rows) {
  const table = make("table", "", make("tr", "", ...headings.map((text) => make("th", "", text))));
  for (const row of rows) table.append(make("tr", "", ...row.map((text) => make("td", "", text))));
  return make("div", "scroll", table);
}

function showHex(mips, sourceLines) {
  const words = [];
  let lastLine = "";
  const rows = [];
  for (const text of mips) {
    const match = text.match(/^(0x\w{4})\s+(\d+)\s+([01 ]+?)\s+(0x\w{8})$/);
    if (!match) continue;
    const [, pc, line, binary, hex] = match;
    rows.push([pc, line === lastLine ? "" : sourceLines[line - 1].trim(), hex, binary]);
    words.push(hex);
    lastLine = line;
  }
  $("hex").replaceChildren(copyButton(words.join("\n")), makeTable(["PC", "Code", "Hex", "Binary"], rows));
}

function showTokens(tokens, mips) {
  const groups = new Map(); // one row of tokens for each line of code
  for (const token of tokens) {
    const match = token.match(/^(\d+) (\w+) (.*)$/);
    if (!match) continue;
    const [, line, kind, text] = match;
    if (!groups.has(line)) groups.set(line, make("div", "tokens"));
    groups.get(line).append(make("span", "", make("small", "", kind), text));
  }
  const symbols = mips.slice(mips.indexOf("Symbol table") + 1).filter(Boolean).map((line) => line.split(" "));
  $("tokens").replaceChildren(
    ...groups.values(),
    make("h2", "", "Symbol table"),
    makeTable(["Name", "Type", "Register"], symbols)
  );
}

/* ----- Editor ----- */

function colorCode() {
  const pattern = /("[^"\n]*"?)|\b(num|text|showme)\b|\b(\d+)\b/g;
  const parts = [];
  let last = 0;
  for (const match of code.value.matchAll(pattern)) {
    parts.push(code.value.slice(last, match.index));
    if (match[1]) {
      // names in [ ] get their own color inside the string
      const pieces = match[1].split(/(\[[a-zA-Z0-9]+\])/);
      parts.push(make("span", "string", ...pieces.map((piece, i) => (i % 2 ? make("span", "name", piece) : piece))));
    } else {
      parts.push(make("span", match[2] ? "keyword" : "number", match[0]));
    }
    last = match.index + match[0].length;
  }
  $("colors").replaceChildren(...parts, code.value.slice(last) + "\n");
  $("lines").textContent = code.value.split("\n").map((_, i) => i + 1).join("\n");
  syncScroll();
}

function syncScroll() {
  $("colors").scrollTop = $("lines").scrollTop = code.scrollTop;
  $("colors").scrollLeft = code.scrollLeft;
}

/* ----- Start ----- */

for (const name in EXAMPLES) $("example").append(new Option(name));

function loadExample() {
  code.value = EXAMPLES[$("example").value];
  colorCode();
  run();
}

$("example").onchange = loadExample;
$("run").onclick = run;
code.oninput = colorCode;
code.onscroll = syncScroll;
code.onkeydown = (event) => {
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    run();
  }
};

for (const tab of document.querySelectorAll("[role=tab]")) {
  tab.onclick = () => {
    for (const other of document.querySelectorAll("[role=tab]")) {
      other.setAttribute("aria-selected", other === tab);
      $(other.dataset.tab).hidden = other !== tab;
    }
  };
}

// Drag the divider (or use the arrow keys on it) to resize the two sides
let split = 50;
const divider = $("divider");

function setSplit(percent) {
  split = Math.min(80, Math.max(20, percent));
  $("workspace").style.setProperty("--split", split + "%");
}

divider.onpointerdown = (event) => {
  divider.setPointerCapture(event.pointerId);
  divider.onpointermove = (move) => {
    const box = $("workspace").getBoundingClientRect();
    setSplit(((move.clientX - box.left) / box.width) * 100);
  };
};
divider.onpointerup = () => { divider.onpointermove = null; };
divider.onkeydown = (event) => {
  if (event.key === "ArrowLeft") setSplit(split - 5);
  if (event.key === "ArrowRight") setSplit(split + 5);
};

$("openGuide").onclick = () => $("guide").showModal();

loadExample();
