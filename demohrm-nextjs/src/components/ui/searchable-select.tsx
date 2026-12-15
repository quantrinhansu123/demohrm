"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { cn } from "@/lib/utils";

function normalize(value: string) {
  return value.toLocaleLowerCase("vi").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
}

export function SearchableSelect({ value, onChange, options, label, emptyLabel }: {
  value: string;
  onChange: (value: string) => void;
  options: string[];
  label: string;
  emptyLabel: string;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const choices = useMemo(() => [{ value: "", label: emptyLabel }, ...options.map((item) => ({ value: item, label: item }))], [options, emptyLabel]);
  const filtered = useMemo(() => choices.filter((item) => normalize(item.label).includes(normalize(query.trim()))), [choices, query]);

  useEffect(() => {
    if (!open) return;
    input.current?.focus({ preventScroll: true });
    const close = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  function choose(next: string) {
    onChange(next);
    setOpen(false);
    trigger.current?.focus();
  }
  function toggle() {
    if (open) setOpen(false);
    else { setQuery(""); setActive(0); setOpen(true); }
  }

  return <div ref={root} className="relative w-full" onKeyDown={(event) => {
    if (event.key === "Escape" && open) { event.stopPropagation(); setOpen(false); trigger.current?.focus(); }
  }}>
    <button ref={trigger} type="button" aria-label={label} aria-haspopup="listbox" aria-expanded={open}
      aria-controls={open ? id : undefined} onClick={toggle}
      className="flex h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 text-left text-[13px] font-medium text-slate-800 shadow-sm transition hover:border-[#9abce9] focus-visible:outline-2 focus-visible:outline-[#0052cc]">
      <span className="truncate">{value || emptyLabel}</span><ChevronDown size={16} className={cn("shrink-0 text-slate-500 transition-transform", open && "rotate-180")} />
    </button>
    {open && <div className="absolute left-0 top-[calc(100%+6px)] z-50 w-full min-w-[210px] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
      <div className="flex items-center gap-2 border-b border-slate-100 p-2">
        <Search size={16} className="shrink-0 text-slate-400" />
        <input ref={input} role="combobox" aria-label="Tìm công ty" aria-autocomplete="list" aria-expanded="true" aria-controls={id}
          aria-activedescendant={filtered.length ? `${id}-${active}` : undefined}
          placeholder="Tìm công ty..." value={query} onChange={(event) => { setQuery(event.target.value); setActive(0); }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              setActive((n) => Math.max(0, Math.min(filtered.length - 1, n + (event.key === "ArrowDown" ? 1 : -1))));
            } else if (event.key === "Enter" && filtered[active]) {
              event.preventDefault(); choose(filtered[active].value);
            }
          }} className="min-w-0 flex-1 bg-transparent py-1 text-[13px] outline-none placeholder:text-slate-400" />
      </div>
      <div id={id} role="listbox" aria-label={label} className="max-h-56 overflow-y-auto p-1">
        {filtered.length === 0 && <p className="px-3 py-4 text-center text-[13px] text-slate-500">Không tìm thấy công ty</p>}
        {filtered.map((item, index) => <button key={item.value} id={`${id}-${index}`} type="button" role="option"
          aria-selected={item.value === value} tabIndex={-1} onMouseEnter={() => setActive(index)} onClick={() => choose(item.value)}
          className={cn("flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[13px]",
            index === active && "bg-blue-50", item.value === value ? "font-semibold text-[#0052cc]" : "text-slate-700")}>
          <span className="truncate">{item.label}</span>{item.value === value && <Check size={15} className="shrink-0" />}
        </button>)}
      </div>
    </div>}
  </div>;
}
