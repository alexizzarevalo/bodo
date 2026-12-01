import React from "react";

export type ButtonVariant = "default" | "primary" | "ghost" | "link";
export type ButtonSize = "md" | "sm";

function buildClasses(variant: ButtonVariant, size: ButtonSize, className?: string): string {
  const parts = ["btn"];
  if (variant !== "default") parts.push(`btn-${variant}`);
  if (size === "sm") parts.push("btn-sm");
  if (className) parts.push(className);
  return parts.join(" ");
}

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  hasLeadingIcon?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "default", size = "md", hasLeadingIcon = false, type = "button", className, ...rest },
  ref
) {
  const cls = [
    buildClasses(variant, size, className),
    hasLeadingIcon ? "btn-has-leading" : "",
  ]
    .filter(Boolean)
    .join(" ");
  return <button ref={ref} type={type} className={cls} {...rest} />;
});

export interface LinkButtonProps extends React.AnchorHTMLAttributes<HTMLAnchorElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export function LinkButton({
  variant = "ghost",
  size = "sm",
  className,
  ...rest
}: LinkButtonProps) {
  return <a className={buildClasses(variant, size, className)} {...rest} />;
}
