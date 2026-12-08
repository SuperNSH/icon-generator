// name: the character for printable keys (text holds it too), "enter", "tab", "backspace", "delete", "escape",
// "up", "down", "left", "right", "home", "end", "pageup", "pagedown", "paste" (text: the pasted text).
export interface Key {
  name: string;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  text?: string;
}

export class KeyParser {
  feed(_chunk: string): Key[] {
    throw new Error("not built");
  }
  flush(): Key[] {
    throw new Error("not built");
  }
}
