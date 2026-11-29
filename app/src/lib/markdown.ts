// Turns the HTML this app writes (docs sections) into Markdown for agents. It only needs to
// handle our own small vocabulary of tags, not arbitrary HTML.

const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&nbsp;": " ", "&rarr;": "→", "&times;": "×" };
const decode = (s: string) => s.replace(/&(?:amp|lt|gt|quot|#39|nbsp|rarr|times);/g, (e) => ENTITIES[e] ?? e);
const strip = (s: string) => s.replace(/<[^>]+>/g, "");

function inline(s: string, origin: string) {
  return s
    .replace(/<code>([\s\S]*?)<\/code>/g, (_, t) => "`" + strip(t) + "`")
    .replace(/<b>([\s\S]*?)<\/b>/g, (_, t) => `**${t.trim()}**`)
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g, (_, href: string, t) => `[${strip(t).trim()}](${href.startsWith("/") ? origin + href : href})`);
}

export function htmlToMarkdown(input: string, origin: string) {
  let s = input
    .replace(/<canvas[\s\S]*?<\/canvas>/g, "")
    .replace(/<svg[\s\S]*?<\/svg>/g, "")
    .replace(/<button[\s\S]*?<\/button>/g, "")
    .replace(/<span class="amark[^"]*"[^>]*>[\s\S]*?<\/span>/g, "") // agent logos
    .replace(/<\/b><small>/g, "</b>: <small>")
    // Copyable commands become fenced blocks.
    .replace(/<div class="code"><code>([\s\S]*?)<\/code>/g, (_, t) => `\n\n\`\`\`\n${strip(t)}\n\`\`\`\n\n`)
    .replace(/<pre[^>]*>([\s\S]*?)<\/pre>/g, (_, t) => `\n\n\`\`\`\n${strip(t)}\n\`\`\`\n\n`);

  // Tables: the first row is the header.
  s = s.replace(/<table[^>]*>([\s\S]*?)<\/table>/g, (_, body: string) => {
    const rows = [...body.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((r) =>
      [...r[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((c) => strip(inline(c[1], origin)).replace(/\|/g, "\\|").trim()),
    );
    if (!rows.length) return "";
    // Tables without <th> get an empty header row, so every row stays a body row.
    const hasHead = /<th[\s>]/.test(body);
    const head = hasHead ? rows[0] : rows[0].map(() => " ");
    const rest = hasHead ? rows.slice(1) : rows;
    const lines = [`| ${head.join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`, ...rest.map((r) => `| ${r.join(" | ")} |`)];
    return `\n\n${lines.join("\n")}\n\n`;
  });

  s = inline(s, origin)
    .replace(/<span class="step-n">(\d+)<\/span>/g, "$1. ")
    .replace(/<li[^>]*>\s*(\d+\. )/g, "\n$1")
    .replace(/<li[^>]*>/g, "\n- ")
    .replace(/<br\s*\/?>/g, "\n")
    .replace(/<\/(p|div|ul|ol|h3)>/g, "\n")
    .replace(/<(p|h3)[^>]*>/g, "\n\n");
  s = decode(strip(s));
  // Keep fenced blocks intact; tidy whitespace everywhere else.
  return s
    .split(/(```[\s\S]*?```)/g)
    .map((part, i) => (i % 2 ? part : part.replace(/[ \t]+/g, " ").replace(/\n /g, "\n").replace(/ \n/g, "\n")))
    .join("")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export const wantsMarkdown = (accept: string | undefined) => !!accept && /text\/markdown/.test(accept) && !/text\/html/.test(accept);
