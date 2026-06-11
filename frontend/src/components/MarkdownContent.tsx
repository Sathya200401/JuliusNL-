"use client";

import React from "react";
import ReactMarkdown from "react-markdown";

interface MarkdownContentProps {
  content: string;
  className?: string;
}

export function MarkdownContent({ content, className = "" }: MarkdownContentProps) {
  return (
    <div className={`prose-chat ${className}`}>
    <ReactMarkdown
      components={{
        p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
        strong: ({ children }) => <strong className="font-semibold text-white">{children}</strong>,
        em: ({ children }) => <em className="italic text-slate-300">{children}</em>,
        ul: ({ children }) => <ul className="list-disc pl-4 mb-2 space-y-1">{children}</ul>,
        ol: ({ children }) => <ol className="list-decimal pl-4 mb-2 space-y-1">{children}</ol>,
        li: ({ children }) => <li className="text-slate-300">{children}</li>,
        code: ({ children, className: codeClassName }) => {
          const isBlock = codeClassName?.includes("language-");
          if (isBlock) {
            return (
              <code className="block p-2 rounded-lg bg-black/50 text-emerald-400 font-mono text-[10px] overflow-x-auto my-2">
                {children}
              </code>
            );
          }
          return (
            <code className="px-1 py-0.5 rounded bg-white/10 text-indigo-300 font-mono text-[10px]">
              {children}
            </code>
          );
        },
        pre: ({ children }) => <pre className="my-2">{children}</pre>,
        h1: ({ children }) => <h1 className="text-sm font-bold text-white mb-2">{children}</h1>,
        h2: ({ children }) => <h2 className="text-xs font-bold text-white mb-1.5">{children}</h2>,
        h3: ({ children }) => <h3 className="text-xs font-semibold text-slate-200 mb-1">{children}</h3>,
        a: ({ href, children }) => (
          <a href={href} target="_blank" rel="noreferrer" className="text-indigo-400 underline hover:text-indigo-300">
            {children}
          </a>
        ),
        table: ({ children }) => (
          <div className="overflow-x-auto my-2">
            <table className="w-full text-[10px] border-collapse border border-white/10">{children}</table>
          </div>
        ),
        th: ({ children }) => (
          <th className="p-1.5 border border-white/10 bg-white/5 text-slate-400 font-bold">{children}</th>
        ),
        td: ({ children }) => (
          <td className="p-1.5 border border-white/10 text-slate-300">{children}</td>
        ),
      }}
    >
      {content}
    </ReactMarkdown>
    </div>
  );
}
