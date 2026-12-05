import { useEffect, useRef } from "react";
import { EditorState, StateEffect, StateField, type Extension } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLineGutter,
  drawSelection,
  type DecorationSet,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { bracketMatching, HighlightStyle, indentOnInput, syntaxHighlighting } from "@codemirror/language";
import { cpp } from "@codemirror/lang-cpp";
import { tags as t } from "@lezer/highlight";

const setMarked = StateEffect.define<{ current: number | null; related: number[] }>();
const marked = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) {
      if (!e.is(setMarked)) continue;
      const ranges = [];
      const lines = tr.state.doc.lines;
      for (const n of [...new Set(e.value.related)].sort((a, b) => a - b))
        if (n >= 1 && n <= lines && n !== e.value.current)
          ranges.push(Decoration.line({ class: "cm-related-line" }).range(tr.state.doc.line(n).from));
      if (e.value.current && e.value.current <= lines)
        ranges.push(
          Decoration.line({ class: "cm-exec-line" }).range(tr.state.doc.line(e.value.current).from),
        );
      deco = Decoration.set(ranges, true);
    }
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

const theme = EditorView.theme(
  {
    "&": {
      height: "100%",
      backgroundColor: "var(--bg-inset)",
      color: "var(--text-primary)",
      fontSize: "13px",
    },
    ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "1.6" },
    ".cm-content": { caretColor: "#7cb2ff", padding: "8px 0" },
    ".cm-gutters": {
      backgroundColor: "var(--bg-inset)",
      color: "var(--text-muted)",
      border: "none",
      borderRight: "1px solid var(--border-subtle)",
    },
    ".cm-lineNumbers .cm-gutterElement": { padding: "0 10px 0 12px", cursor: "pointer" },
    ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--text-secondary)" },
    "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": {
      backgroundColor: "#1e3a5f !important",
    },
    ".cm-exec-line": { backgroundColor: "#173a63", boxShadow: "inset 3px 0 0 #3b82f6" },
    ".cm-related-line": { backgroundColor: "#13283c", boxShadow: "inset 3px 0 0 #22d3ee66" },
    "&.cm-focused": { outline: "none" },
    ".cm-matchingBracket": { backgroundColor: "#24415f", color: "inherit" },
  },
  { dark: true },
);
const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.modifier], color: "#c792ea" },
  { tag: [t.typeName, t.standard(t.typeName)], color: "#7dd3fc" },
  { tag: [t.number, t.bool], color: "#fbbf24" },
  { tag: [t.string, t.character], color: "#86efac" },
  { tag: [t.comment, t.lineComment, t.blockComment], color: "#64748b", fontStyle: "italic" },
  { tag: [t.function(t.variableName), t.function(t.definition(t.variableName))], color: "#93c5fd" },
  { tag: [t.processingInstruction, t.meta], color: "#f472b6" },
  { tag: [t.operator, t.punctuation], color: "#94a3b8" },
  { tag: t.variableName, color: "#e2e8f0" },
]);

export default function CodeEditor({
  value,
  onChange,
  currentLine = null,
  relatedLines = [],
  onLineClick,
  onRun,
  label,
  language = "cpp",
}: {
  value: string;
  onChange: (v: string) => void;
  currentLine?: number | null;
  relatedLines?: number[];
  onLineClick?: (line: number) => void;
  onRun?: () => void;
  label: string;
  language?: "cpp" | "plain";
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const callbacks = useRef({ onChange, onLineClick, onRun });
  callbacks.current = { onChange, onLineClick, onRun };
  useEffect(() => {
    const extensions: Extension[] = [
      lineNumbers({
        domEventHandlers: {
          mousedown: (v, block) => {
            callbacks.current.onLineClick?.(v.state.doc.lineAt(block.from).number);
            return false;
          },
        },
      }),
      highlightActiveLineGutter(),
      history(),
      drawSelection(),
      indentOnInput(),
      bracketMatching(),
      ...(language === "cpp" ? [cpp()] : []),
      syntaxHighlighting(highlight),
      theme,
      marked,
      keymap.of([
        { key: "Mod-Enter", run: () => (callbacks.current.onRun?.(), true) },
        indentWithTab,
        ...defaultKeymap,
        ...historyKeymap,
      ]),
      EditorView.updateListener.of((u) => {
        if (u.docChanged) callbacks.current.onChange(u.state.doc.toString());
      }),
      EditorView.contentAttributes.of({ "aria-label": label }),
    ];
    view.current = new EditorView({
      state: EditorState.create({ doc: value, extensions }),
      parent: host.current!,
    });
    return () => view.current?.destroy();
  }, []);
  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== value)
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } });
  }, [value]);
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const effects: StateEffect<unknown>[] = [setMarked.of({ current: currentLine, related: relatedLines })];
    if (currentLine && currentLine <= v.state.doc.lines)
      effects.push(EditorView.scrollIntoView(v.state.doc.line(currentLine).from, { y: "nearest" }));
    v.dispatch({ effects });
  }, [currentLine, relatedLines.join(",")]);
  return <div ref={host} style={{ height: "100%", minHeight: 0 }} />;
}
