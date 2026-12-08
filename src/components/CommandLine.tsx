import React, { useEffect, useRef, useState } from 'react';
import { getCommandPrompt, matchCommands, type ActiveCommand } from '../cad/commands';
import type { LogEntry } from '../cad/types';

interface CommandLineProps {
  logs: LogEntry[];
  activeCommand: ActiveCommand | null;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onSubmitLine: (raw: string) => void;
  onKeywordClick: (key: string) => void;
  onCancel: () => void;
}

export const CommandLine: React.FC<CommandLineProps> = ({
  logs,
  activeCommand,
  inputRef,
  onSubmitLine,
  onKeywordClick,
  onCancel,
}) => {
  const [value, setValue] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState(-1);
  const logEndRef = useRef<HTMLDivElement>(null);

  const prompt = getCommandPrompt(activeCommand);
  const suggestions = !activeCommand && value.trim() && !value.includes(' ')
    ? matchCommands(value)
    : [];

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ block: 'end' });
  }, [logs]);

  const submit = (rawText: string) => {
    const trimmed = rawText.trim();
    if (trimmed) {
      setHistory((prev) => [trimmed, ...prev.slice(0, 49)]);
    }
    setHistIdx(-1);
    setValue('');
    onSubmitLine(rawText);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      setValue('');
      onCancel();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      submit(value);
      return;
    }
    if (e.key === ' ' && activeCommand?.id !== 'TEXT') {
      // AutoCAD/CADCraft convention: Space acts as Enter unless typing multi-word tokens or text
      if (value.trim() === '' || (!value.includes(' ') && activeCommand !== null)) {
        e.preventDefault();
        submit(value);
        return;
      }
    }
    if (e.key === 'Tab' && suggestions.length > 0) {
      e.preventDefault();
      setValue(suggestions[0].id);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (history.length > 0) {
        const next = Math.min(history.length - 1, histIdx + 1);
        setHistIdx(next);
        setValue(history[next]);
      }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (histIdx > 0) {
        const next = histIdx - 1;
        setHistIdx(next);
        setValue(history[next]);
      } else {
        setHistIdx(-1);
        setValue('');
      }
    }
  };

  return (
    <div className="bg-[#151a21] border-t border-[#2b3440] flex flex-col shrink-0 relative">
      {/* Autocomplete suggestions */}
      {suggestions.length > 0 && (
        <div className="absolute left-3 bottom-full mb-1 w-72 bg-[#1c232d] border border-[#354354] rounded shadow-xl py-1 z-40">
          {suggestions.map((cmd) => (
            <button
              key={cmd.id}
              type="button"
              onMouseDown={(ev) => {
                ev.preventDefault();
                submit(cmd.id);
              }}
              className="w-full px-2.5 py-1 text-left flex items-center justify-between text-[11px] hover:bg-[#14a3c7] hover:text-white"
            >
              <span className="font-mono font-semibold text-[#e2e8f0]">
                {cmd.id}
                {cmd.aliases.length > 0 && (
                  <span className="ml-1.5 text-[10px] opacity-65">({cmd.aliases[0]})</span>
                )}
              </span>
              <span className="text-[10px] opacity-75 truncate ml-2">{cmd.label}</span>
            </button>
          ))}
        </div>
      )}

      {/* History output */}
      <div className="h-[66px] overflow-y-auto px-3 py-1 font-mono text-[11px] leading-[1.45] border-b border-[#222a35]">
        {logs.map((entry) => (
          <div
            key={entry.id}
            className={
              entry.tone === 'error'
                ? 'text-[#f87171]'
                : entry.tone === 'command'
                  ? 'text-[#7dd3fc]'
                  : entry.tone === 'prompt'
                    ? 'text-[#cbd5e1]'
                    : 'text-[#8ea0b5]'
            }
          >
            {entry.text}
          </div>
        ))}
        <div ref={logEndRef} />
      </div>

      {/* Active prompt & input */}
      <div className="h-8 px-3 flex items-center gap-1.5 bg-[#192029]">
        <span className="font-mono text-[11px] font-semibold text-[#38bdf8] shrink-0">
          {prompt.text}
        </span>

        {prompt.keywords.length > 0 && (
          <div className="flex items-center gap-1 shrink-0">
            <span className="font-mono text-[11px] text-[#7a8b9e]">[</span>
            {prompt.keywords.map((kw, idx) => (
              <React.Fragment key={kw.key}>
                {idx > 0 && <span className="text-[#5d6d80] text-[11px]">/</span>}
                <button
                  type="button"
                  onClick={() => onKeywordClick(kw.key)}
                  className="px-1 py-0.5 rounded bg-[#24303e] hover:bg-[#14a3c7] text-[#7dd3fc] hover:text-white font-mono text-[11px] leading-none transition-colors"
                >
                  {kw.label}
                </button>
              </React.Fragment>
            ))}
            <span className="font-mono text-[11px] text-[#7a8b9e]">]:</span>
          </div>
        )}

        <input
          ref={inputRef}
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={
            activeCommand
              ? 'x,y  @dx,dy  @dist<angle  or value…'
              : 'Command (e.g. L, C, REC, line 0,0 @5,0 @0,3 c, zoom e)'
          }
          spellCheck={false}
          autoComplete="off"
          className="flex-1 min-w-0 bg-transparent text-[#f1f5f9] placeholder:text-[#566579] font-mono text-[11px] outline-none"
        />

        {activeCommand && (
          <button
            type="button"
            onClick={onCancel}
            className="px-1.5 py-0.5 rounded bg-[#28313e] hover:bg-[#3a4759] text-[#cbd5e1] text-[10px] font-mono shrink-0"
          >
            Esc
          </button>
        )}
      </div>
    </div>
  );
};
