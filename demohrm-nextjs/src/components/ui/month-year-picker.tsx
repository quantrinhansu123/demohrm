"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

const MONTHS = [
  { value: "01", label: "01" },
  { value: "02", label: "02" },
  { value: "03", label: "03" },
  { value: "04", label: "04" },
  { value: "05", label: "05" },
  { value: "06", label: "06" },
  { value: "07", label: "07" },
  { value: "08", label: "08" },
  { value: "09", label: "09" },
  { value: "10", label: "10" },
  { value: "11", label: "11" },
  { value: "12", label: "12" },
] as const;

function parseMonthCode(value: string): { year: number; month: string } | null {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(value.trim());
  if (!match) return null;
  return { year: Number(match[1]), month: match[2] };
}

function toDisplay(value: string): string {
  const parsed = parseMonthCode(value);
  if (!parsed) return "";
  return `${parsed.month}/${parsed.year}`;
}

export function MonthYearPicker({
  value,
  onChange,
  placeholder = "mm/yyyy",
  className,
  variant = "default",
}: {
  /** YYYY-MM hoặc rỗng */
  value: string;
  onChange: (monthCode: string) => void;
  placeholder?: string;
  className?: string;
  variant?: "default" | "filter";
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const parsed = parseMonthCode(value);
  const [viewYear, setViewYear] = useState(() => parsed?.year ?? new Date().getFullYear());

  // Ô chọn nằm sát mép phải (vai trò không có nút bên cạnh) thì kéo bảng tháng vào trong màn hình.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const root = rootRef.current;
      const panel = panelRef.current;
      if (!root || !panel) return;
      const start = root.getBoundingClientRect().left;
      const maxLeft = document.documentElement.clientWidth - panel.offsetWidth - 8;
      panel.style.left = `${Math.max(8, Math.min(start, maxLeft)) - start}px`;
    };
    place();
    const observer = new ResizeObserver(place);
    if (rootRef.current) observer.observe(rootRef.current);
    window.addEventListener("resize", place);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDoc);
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <button
        type="button"
        onClick={() => {
          if (!open) setViewYear(parseMonthCode(value)?.year ?? new Date().getFullYear());
          setOpen(!open);
        }}
        className={cn("flex items-center justify-between gap-2 border border-slate-200 bg-white px-3 text-left text-[13px] outline-none hover:border-slate-300 focus:border-[#0052cc]",
          variant === "filter" ? "h-10 w-full cursor-pointer gap-1.5 rounded-xl shadow-sm hover:border-[#9abce9] focus-visible:ring-2 focus-visible:ring-blue-100" : "w-40 rounded-lg py-2")}
        aria-label={variant === "filter" ? "Tháng và năm" : undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        {variant === "filter" && <CalendarDays className="h-4 w-4 shrink-0 text-[#0052cc]" />}
        <span className={cn("whitespace-nowrap", value ? "font-medium text-slate-800" : "text-slate-400")}>
          {value ? toDisplay(value) : placeholder}
        </span>
        {variant === "filter" ? <ChevronDown className={cn("h-4 w-4 shrink-0 text-slate-500 transition-transform", open && "rotate-180")} /> : <CalendarDays className="h-4 w-4 shrink-0 text-slate-400" />}
      </button>

      {open ? (
        <div ref={panelRef} role="dialog" aria-label="Chọn tháng và năm" className="absolute left-0 top-[calc(100%+6px)] z-50 w-64 max-w-[calc(100vw-16px)] rounded-xl border border-slate-200 bg-white p-3 shadow-lg">
          <div className="mb-3 flex items-center justify-between">
            <button
              type="button"
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              onClick={() => setViewYear((year) => year - 1)}
              aria-label="Năm trước"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span aria-label="Năm đang chọn" className="text-[13px] font-semibold text-slate-800">{viewYear}</span>
            <button
              type="button"
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              onClick={() => setViewYear((year) => year + 1)}
              aria-label="Năm sau"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <div className={cn("grid gap-1.5", variant === "filter" ? "grid-cols-4" : "grid-cols-3")}>
            {MONTHS.map((month) => {
              const code = `${viewYear}-${month.value}`;
              const selected = value === code;
              return (
                <button
                  key={month.value}
                  type="button"
                  aria-label={`Tháng ${Number(month.value)}, ${viewYear}`}
                  aria-pressed={selected}
                  onClick={() => {
                    onChange(code);
                    setOpen(false);
                  }}
                  className={cn(
                    "whitespace-nowrap rounded-lg px-1 py-2 text-[13px] font-medium transition",
                    selected
                      ? "bg-[#0052cc] text-white"
                      : "text-slate-700 hover:bg-slate-100",
                  )}
                >
                  {variant === "filter" ? `Thg ${Number(month.value)}` : month.label}
                </button>
              );
            })}
          </div>
          <p className="mt-3 text-center text-[11px] text-slate-400">{variant === "filter" ? "Chọn tháng để xem kỳ công" : "Định dạng hiển thị: mm/yyyy"}</p>
        </div>
      ) : null}
    </div>
  );
}
