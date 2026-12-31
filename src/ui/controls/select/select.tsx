/** A select on Base UI's Select: the caller labels it and owns the value; the popup lists the items. */

import { Select as BaseSelect } from "@base-ui/react/select";
import {
  type ComponentProps,
  type ReactNode,
  type Ref,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Tip } from "../tooltip";
import "./select.css";

export interface SelectItem<V extends string> {
  value: V;
  label: string;
  /** Short note shown under the label in the popup only, and read as the option's description. */
  description?: string;
  disabled?: boolean;
}

export interface SelectProps<V extends string> {
  id?: string;
  value: V;
  items: readonly SelectItem<V>[];
  onValueChange(value: V): void;
  disabled?: boolean;
  /** Extra classes beside `yui-select` on the trigger. */
  className?: string;
  "aria-label": string;
  /** The closed trigger's text, where it differs from the item's label in the popup. */
  valueLabel?: (value: V) => ReactNode;
  /** Where the popup renders (an element or a ref to one); document.body by default. */
  container?: ComponentProps<typeof BaseSelect.Portal>["container"];
  /** A tip on the trigger itself. */
  tip?: string;
  /** Ref to the trigger button. */
  ref?: Ref<HTMLButtonElement>;
}

export function Select<V extends string>({
  id,
  value,
  items,
  onValueChange,
  disabled,
  className,
  "aria-label": ariaLabel,
  valueLabel,
  container,
  tip,
  ref,
}: SelectProps<V>) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const baseId = useId();

  const setTriggerRef = (node: HTMLButtonElement | null): void => {
    trigger.current = node;
    if (typeof ref === "function") ref(node);
    else if (ref) ref.current = node;
  };

  // The popup sits outside the trigger's view, so a render that hides that view closes it.
  useLayoutEffect(() => {
    if (open && trigger.current?.closest("[hidden]")) setOpen(false);
  });

  return (
    <BaseSelect.Root
      open={open}
      onOpenChange={setOpen}
      value={value}
      items={items}
      onValueChange={(next) => {
        // A native select reports no change when its current option is picked again.
        if (next !== null && next !== value) onValueChange(next as V);
      }}
      disabled={disabled}
    >
      <BaseSelect.Trigger
        ref={setTriggerRef}
        id={id}
        className={className ? `yui-select ${className}` : "yui-select"}
        aria-label={ariaLabel}
        render={
          tip
            ? (props) => (
                <Tip text={tip}>
                  <button type="button" {...props} />
                </Tip>
              )
            : undefined
        }
      >
        <BaseSelect.Value>
          {(current: V | null) =>
            current === null
              ? ""
              : (valueLabel?.(current) ?? items.find((item) => item.value === current)?.label)
          }
        </BaseSelect.Value>
      </BaseSelect.Trigger>
      <BaseSelect.Portal container={container}>
        <BaseSelect.Positioner className="yui-select-pos">
          <BaseSelect.Popup className="yui-select-pop">
            <BaseSelect.List className="yui-select-list">
              {items.map((item, index) => {
                const labelId = item.description ? `${baseId}-l-${index}` : undefined;
                const descId = item.description ? `${baseId}-d-${index}` : undefined;
                return (
                  <BaseSelect.Item
                    key={item.value}
                    value={item.value}
                    label={item.label}
                    disabled={item.disabled}
                    className="yui-select-item"
                    aria-labelledby={labelId}
                    aria-describedby={descId}
                  >
                    <BaseSelect.ItemText id={labelId}>{item.label}</BaseSelect.ItemText>
                    {item.description ? (
                      <span id={descId} className="yui-select-item__desc">
                        {item.description}
                      </span>
                    ) : null}
                  </BaseSelect.Item>
                );
              })}
            </BaseSelect.List>
          </BaseSelect.Popup>
        </BaseSelect.Positioner>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  );
}
