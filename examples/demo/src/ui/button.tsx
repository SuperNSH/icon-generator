import { type JSX } from "nsh";
import { Button as Pressable } from "nsh/base";
import { TOUCH } from "./theme";

type Variant = "primary" | "outline" | "ghost";
type Size = "sm" | "md";

const FILL: Record<Variant, string> = {
  primary:
    "bg-primary text-primary-foreground active:bg-primary/90 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-foreground",
  outline:
    "border border-border bg-card text-foreground hover:bg-muted active:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
  ghost: "text-foreground hover:bg-muted active:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
};
const FRAME: Record<Size, string> = { sm: "min-h-8 px-3 py-1 text-xs", md: "min-h-10 px-4 py-2 text-sm" };
const REACH: Record<Size, number> = { sm: 6, md: 2 };
export const control = TOUCH ? "md" : "sm";

export function Button(props: {
  onPress?: () => void;
  variant?: Variant;
  size?: Size;
  class?: string;
  testID?: string;
  accessibilityLabel?: string | null;
  disabled?: boolean;
  selected?: boolean;
  children?: JSX.Element;
}) {
  return (
    <Pressable
      onPress={props.onPress}
      disabled={props.disabled}
      selected={props.selected}
      testID={props.testID}
      accessibilityLabel={props.accessibilityLabel}
      hitSlop={TOUCH ? REACH[props.size ?? "md"] : undefined}
      class={`flex-row items-center justify-center gap-2 rounded-(--radius) font-medium ${FRAME[props.size ?? "md"]} ${FILL[props.variant ?? "outline"]}${props.class ? ` ${props.class}` : ""}`}
    >
      {props.children}
    </Pressable>
  );
}
