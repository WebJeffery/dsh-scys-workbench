import * as PopoverPrimitive from "@radix-ui/react-popover";
import {
  forwardRef,
  type ComponentPropsWithoutRef,
  type ElementRef,
} from "react";
import "./picker.css";

export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;

export const PopoverContent = forwardRef<
  ElementRef<typeof PopoverPrimitive.Content>,
  ComponentPropsWithoutRef<typeof PopoverPrimitive.Content> & {
    portalContainer?: HTMLElement | null;
  }
>(function PopoverContent(
  { className = "", sideOffset = 6, portalContainer, ...props },
  ref,
) {
  return (
    <PopoverPrimitive.Portal container={portalContainer}>
      <PopoverPrimitive.Content
        {...props}
        ref={ref}
        sideOffset={sideOffset}
        collisionPadding={12}
        className={`ui-picker-popover ${className}`}
      />
    </PopoverPrimitive.Portal>
  );
});

type ButtonProps = ComponentPropsWithoutRef<"button"> & {
  variant?: "outline" | "ghost" | "primary" | "plain";
  size?: "icon-sm" | "icon-xs" | "sm";
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  function Button(
    { className = "", variant = "outline", size, type = "button", ...props },
    ref,
  ) {
    return (
      <button
        {...props}
        ref={ref}
        type={type}
        className={variant === "plain" ? className : `ui-picker-button ${className}`}
        data-variant={variant}
        data-size={size}
      />
    );
  },
);

export const Input = forwardRef<
  HTMLInputElement,
  ComponentPropsWithoutRef<"input">
>(function Input({ className = "", ...props }, ref) {
  return (
    <input {...props} ref={ref} className={`ui-picker-input ${className}`} />
  );
});
