import { cn } from "@/lib/utils";
import { forwardRef } from "react";

// Primitivos de UI com a identidade da Oxford (ver skills/oxford-design).
// Estados de marca: hover escurece um passo, press aplica translateY(1px),
// foco usa a cor da marca. Sem scale/bounce (a marca é sóbria).

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "accent" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md";
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "primary", size = "md", ...props }, ref) => {
    const variants = {
      primary:
        "bg-brand-500 text-white hover:bg-brand-600 active:bg-brand-700 active:translate-y-px disabled:bg-brand-500/50",
      accent:
        "bg-accent-500 text-white hover:bg-accent-600 active:bg-accent-700 active:translate-y-px disabled:bg-accent-500/50",
      secondary:
        "bg-white text-ink-800 border border-ink-200 hover:border-brand-500 hover:bg-brand-50 active:translate-y-px",
      ghost: "text-ink-600 hover:bg-brand-50 hover:text-brand-700",
      danger:
        "bg-danger text-white hover:brightness-95 active:translate-y-px disabled:opacity-50",
    };
    const sizes = { sm: "h-8 px-3 text-sm", md: "h-10 px-4 text-sm" };
    return (
      <button
        ref={ref}
        className={cn(
          "inline-flex items-center justify-center rounded-lg font-medium transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-brand-500/35 disabled:cursor-not-allowed",
          variants[variant],
          sizes[size],
          className,
        )}
        {...props}
      />
    );
  },
);
Button.displayName = "Button";

export const Input = forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    className={cn(
      "h-10 w-full rounded-lg border border-ink-200 bg-white px-3 text-sm text-ink-900 placeholder:text-ink-400 transition-colors focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25",
      className,
    )}
    {...props}
  />
));
Input.displayName = "Input";

export function Label({
  className,
  ...props
}: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return (
    <label
      className={cn("mb-1.5 block text-sm font-medium text-ink-700", className)}
      {...props}
    />
  );
}

export function Card({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "rounded-xl border border-ink-200 bg-white shadow-sm",
        className,
      )}
      {...props}
    />
  );
}

export function Badge({
  className,
  children,
  color = "slate",
}: {
  className?: string;
  children: React.ReactNode;
  color?: "slate" | "green" | "amber" | "red" | "brand" | "accent";
}) {
  const colors = {
    slate: "bg-ink-100 text-ink-700",
    green: "bg-success-bg text-success",
    amber: "bg-warning-bg text-warning",
    red: "bg-danger-bg text-danger",
    brand: "bg-brand-50 text-brand-700",
    accent: "bg-accent-100 text-accent-700",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium",
        colors[color],
        className,
      )}
    >
      {children}
    </span>
  );
}
