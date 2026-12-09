import * as Popover from "@radix-ui/react-popover";
import { Check, ChevronDown, PencilLine, Search } from "lucide-react";
import { useRef, useState, type KeyboardEvent } from "react";
import type { AssistantPreferences } from "../../../assistant/contracts.ts";
import type { AvailableModel } from "../../assistant/api.ts";
import "./creative-model-picker.css";

type Effort = NonNullable<AssistantPreferences["effort"]>;
const effortLabels: Record<Effort, string> = {
  low: "低",
  medium: "中",
  high: "高",
};
const effortLevels: Effort[] = ["low", "medium", "high"];

interface CreativeModelPickerProps {
  models: readonly AvailableModel[];
  selected?: AvailableModel;
  disabled?: boolean;
  effort?: Effort;
  onSelect: (model: AvailableModel | null) => void;
  onEffort: (effort: Effort | null) => void;
  onConfigure?: () => void;
  onEmpty?: () => void;
}

export function CreativeModelPicker({
  models,
  selected,
  disabled,
  effort,
  onSelect,
  onEffort,
  onConfigure,
  onEmpty,
}: CreativeModelPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const defaultModel = models.find((model) => model.isDefault);
  const current = selected ?? defaultModel;
  const supportedEfforts = effortLevels.filter((level) =>
    current?.efforts.includes(level),
  );
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const groups = new Map<string, { name: string; models: AvailableModel[] }>();
  for (const model of models) {
    const keywords = [model.name, model.id, model.providerName, model.provider]
      .join(" ")
      .toLowerCase();
    if (!words.every((word) => keywords.includes(word))) continue;
    const group = groups.get(model.provider);
    if (group) group.models.push(model);
    else
      groups.set(model.provider, { name: model.providerName, models: [model] });
  }

  function changeOpen(next: boolean) {
    setOpen(next);
    if (!next) setQuery("");
  }

  function choose(model: AvailableModel | null) {
    onSelect(model);
    changeOpen(false);
  }

  function moveFocus(event: KeyboardEvent) {
    const { key, target } = event;
    const fromSearch = target instanceof HTMLInputElement;
    if (
      fromSearch
        ? !["ArrowUp", "ArrowDown"].includes(key)
        : !["ArrowUp", "ArrowDown", "Home", "End"].includes(key)
    )
      return;
    const options = Array.from(
      list.current?.querySelectorAll<HTMLButtonElement>(
        ".creative-model-option",
      ) ?? [],
    );
    if (!options.length) return;
    const index = options.indexOf(target as HTMLButtonElement);
    const last = options.length - 1;
    let next = key === "ArrowUp" ? index - 1 : index + 1;
    if (key === "Home" || next > last) next = 0;
    if (key === "End" || next < 0) next = last;
    event.preventDefault();
    options[next]?.focus();
  }

  if (!models.length) {
    return (
      <button
        type="button"
        className="creative-model-trigger"
        disabled={disabled}
        onClick={onConfigure ?? onEmpty}
      >
        <PencilLine size={14} aria-hidden="true" />
        <span className="creative-model-name">配置模型</span>
      </button>
    );
  }

  const name = current?.name ?? "跟随默认";
  return (
    <Popover.Root open={open} onOpenChange={changeOpen}>
      <Popover.Trigger
        type="button"
        disabled={disabled}
        className="creative-model-trigger"
        aria-label={`选择模型：${name}`}
        title={name}
      >
        <span className="creative-model-name">{name}</span>
        <ChevronDown
          className="creative-model-chevron"
          size={14}
          aria-hidden="true"
        />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="scys-model-popover"
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={12}
          aria-label="选择模型"
          onOpenAutoFocus={(event) => {
            const active = list.current?.querySelector<HTMLButtonElement>(
              '[aria-pressed="true"]',
            );
            if (active) {
              event.preventDefault();
              active.focus({ preventScroll: true });
              active.scrollIntoView({ block: "nearest" });
            }
          }}
        >
          {models.length > 4 && (
            <label className="scys-model-search">
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                aria-label="搜索模型"
                placeholder="搜索模型或供应商"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={moveFocus}
              />
            </label>
          )}
          <div className="scys-model-options" ref={list} onKeyDown={moveFocus}>
            {!words.length && (
              <button
                type="button"
                className="creative-model-option"
                aria-pressed={!selected}
                onClick={() => choose(null)}
              >
                <span>
                  <span className="scys-model-option-name">跟随默认</span>
                  {defaultModel && (
                    <span className="scys-model-default-name">
                      {defaultModel.name}
                    </span>
                  )}
                </span>
                {!selected && (
                  <Check
                    className="scys-model-check"
                    size={16}
                    aria-hidden="true"
                  />
                )}
              </button>
            )}
            {[...groups].map(([provider, group]) => (
              <div
                className="scys-model-group"
                key={provider}
                role="group"
                aria-label={group.name}
              >
                <div className="scys-model-provider" aria-hidden="true">
                  {group.name}
                </div>
                {group.models.map((model) => {
                  const active =
                    selected?.provider === model.provider &&
                    selected.id === model.id;
                  return (
                    <button
                      key={model.id}
                      type="button"
                      className="creative-model-option"
                      aria-pressed={active}
                      onClick={() => choose(model)}
                    >
                      <span className="scys-model-option-name">
                        {model.name}
                      </span>
                      {active && (
                        <Check
                          className="scys-model-check"
                          size={16}
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
            {words.length > 0 && !groups.size && (
              <p className="scys-model-empty" role="status">
                未找到匹配的模型
              </p>
            )}
          </div>
          {supportedEfforts.length > 0 && (
            <div
              className="scys-model-effort"
              role="group"
              aria-label="推理强度"
            >
              <span>推理强度</span>
              <div className="scys-model-effort-options">
                <button
                  type="button"
                  aria-pressed={!effort || !supportedEfforts.includes(effort)}
                  onClick={() => onEffort(null)}
                >
                  默认
                </button>
                {supportedEfforts.map((level) => (
                  <button
                    key={level}
                    type="button"
                    aria-pressed={effort === level}
                    onClick={() => onEffort(level)}
                  >
                    {effortLabels[level]}
                  </button>
                ))}
              </div>
            </div>
          )}
          {onConfigure && (
            <div className="scys-model-footer">
              <button
                type="button"
                className="creative-model-option"
                onClick={() => {
                  changeOpen(false);
                  onConfigure();
                }}
              >
                <span>模型设置</span>
                <PencilLine size={14} aria-hidden="true" />
              </button>
            </div>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
