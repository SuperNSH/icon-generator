import { platform } from "nsh";

export const TOUCH = !platform.desktop;

export const popup = "rounded-(--radius) border border-border bg-popover text-popover-foreground shadow-lg";
