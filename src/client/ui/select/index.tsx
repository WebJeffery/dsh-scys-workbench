import * as Select from "@radix-ui/react-select";
import { Check, ChevronDown, ChevronUp } from "lucide-react";
import type { ReactNode } from "react";
import "./select.css";

interface SelectMenuOption {
  value: string | number;
  label: string;
  description?: string;
  icon?: ReactNode;
  disabled?: boolean;
  heading?: string;
  title?: string;
  className?: string;
}

interface SelectMenuProps {
  value: string | number;
  onValueChange: (value: string) => void;
  options: readonly SelectMenuOption[];
  "aria-label": string;
  disabled?: boolean;
  placeholder?: string;
  leadingIcon?: ReactNode;
  className?: string;
  menuClassName?: string;
  sideOffset?: number;
  side?: "top" | "right" | "bottom" | "left";
  onOpenChange?(open: boolean): void;
  title?: string;
  menuLabel?: string;
  align?: "start" | "center" | "end";
}

// Radix reserves the empty string for placeholders. Prefix every value so
// fields can still use an empty string as a selectable default.
const itemValue = (value: string | number) => `option:${value}`;

export function SelectMenu({
  value,
  onValueChange,
  options,
  "aria-label": label,
  disabled,
  placeholder = "请选择",
  leadingIcon,
  className = "",
  menuClassName = "",
  sideOffset = 4,
  side,
  onOpenChange,
  title,
  menuLabel,
  align = "start",
}: SelectMenuProps) {
  const selected = options.find(
    (option) => itemValue(option.value) === itemValue(value),
  );
  return (
    <Select.Root
      value={selected ? itemValue(selected.value) : ""}
      onValueChange={(value) => onValueChange(value.slice("option:".length))}
      disabled={disabled || options.length === 0}
      onOpenChange={onOpenChange}
    >
      <Select.Trigger
        className={`ui-select-trigger ${className}`}
        aria-label={label}
        title={title}
      >
        {leadingIcon ?? selected?.icon}
        <Select.Value placeholder={placeholder} />
        <Select.Icon asChild>
          <ChevronDown className="ui-select-chevron" size={14} />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content
          className={`ui-select-content ${menuClassName}`}
          position="popper"
          side={side}
          align={align}
          sideOffset={sideOffset}
        >
          {menuLabel && <div className="ui-select-menu-label">{menuLabel}</div>}
          <Select.ScrollUpButton className="ui-select-scroll">
            <ChevronUp size={14} />
          </Select.ScrollUpButton>
          <Select.Viewport className="ui-select-options">
            {options.map((option) => (
              <Select.Item
                key={itemValue(option.value)}
                value={itemValue(option.value)}
                disabled={option.disabled}
                className={`ui-select-option ${option.className ?? ""}`}
                title={option.title}
                textValue={option.label}
              >
                {option.icon && (
                  <span className="ui-select-option-icon" aria-hidden="true">
                    {option.icon}
                  </span>
                )}
                <span className="ui-select-option-label">
                  {option.heading && (
                    <span className="ui-select-description">
                      {option.heading}
                    </span>
                  )}
                  <Select.ItemText>{option.label}</Select.ItemText>
                  {option.description && (
                    <span className="ui-select-description">
                      {option.description}
                    </span>
                  )}
                </span>
                <Select.ItemIndicator asChild>
                  <Check size={14} />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
          <Select.ScrollDownButton className="ui-select-scroll">
            <ChevronDown size={14} />
          </Select.ScrollDownButton>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}
