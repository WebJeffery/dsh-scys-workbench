// Calendar adapted from shadcn/ui (MIT), Copyright (c) 2023 shadcn.
// Source: https://github.com/shadcn-ui/ui/blob/main/apps/v4/registry/new-york-v4/ui/calendar.tsx
import { useState, type ComponentProps } from "react";
import { CalendarDays } from "lucide-react";
import { DayPicker } from "react-day-picker";
import { zhCN } from "react-day-picker/locale";
import {
  Button,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "../picker/controls.tsx";
import "react-day-picker/style.css";
import "./styles.css";

export type { DateRange } from "react-day-picker";

export function Calendar({
  className = "",
  ...props
}: ComponentProps<typeof DayPicker>) {
  return (
    <DayPicker
      locale={zhCN}
      weekStartsOn={1}
      showOutsideDays
      {...props}
      className={`ui-picker-calendar ${className}`}
      labels={{
        labelPrevious: () => "上个月",
        labelNext: () => "下个月",
        ...props.labels,
      }}
    />
  );
}

function dateKey(date: Date) {
  return [
    String(date.getFullYear()).padStart(4, "0"),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

function parseDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = new Date(`${value}T12:00:00`);
  return dateKey(date) === value ? date : undefined;
}

export interface DatePickerProps {
  value: string;
  onValueChange: (value: string) => void;
  label: string;
  disabled?: boolean;
  clearable?: boolean;
  min?: string;
  max?: string;
  className?: string;
}

export function DatePicker({
  value,
  onValueChange,
  label,
  disabled,
  clearable = true,
  min,
  max,
  className = "",
}: DatePickerProps) {
  const [open, setOpen] = useState(false);
  const selected = parseDate(value);
  const start = min ? parseDate(min) : undefined;
  const end = max ? parseDate(max) : undefined;
  const today = new Date();
  const todayKey = dateKey(today);
  const todayAllowed =
    (!start || todayKey >= dateKey(start)) &&
    (!end || todayKey <= dateKey(end));
  const choose = (next: string) => {
    onValueChange(next);
    setOpen(false);
  };
  return (
    <Popover open={open && !disabled} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          disabled={disabled}
          className={`ui-picker-field ${className}`}
          data-empty={!selected}
          aria-label={`${label}：${selected ? value : "未选择"}`}
        >
          <span>{selected ? value.split("-").join(" / ") : "选择日期"}</span>
          <CalendarDays aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" aria-label={label}>
        <Calendar
          mode="single"
          selected={selected}
          defaultMonth={selected ?? (todayAllowed ? today : (start ?? end))}
          startMonth={start}
          endMonth={end}
          disabled={[
            ...(start ? [{ before: start }] : []),
            ...(end ? [{ after: end }] : []),
          ]}
          onSelect={(day) => {
            if (day) choose(dateKey(day));
          }}
          autoFocus
        />
        <div className="ui-picker-footer">
          <Button
            variant="ghost"
            disabled={!todayAllowed}
            onClick={() => choose(todayKey)}
          >
            今天
          </Button>
          {clearable && (
            <Button
              variant="ghost"
              disabled={!value}
              onClick={() => choose("")}
            >
              清除
            </Button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
