import { Clipboard, Text, View, effect, platform, signal, untracked, type JSX } from "nsh";
import { ColorSwatch, Input, Switch } from "nsh/base";
import {
  MarkError,
  PLATFORMS,
  formatConfig,
  parseHex,
  parseMark,
  relativeLuminance,
  toHex,
  type Background,
  type MarkColor,
  type Platform,
  type Shape,
  type Stop,
} from "./core";
import { openProject, saveProject } from "./project";
import {
  accent,
  command,
  config,
  dirty,
  entryOf,
  platformTab,
  preset,
  problems,
  project,
  reset,
  resolved,
  setManaged,
  setOverride,
  update,
  updateEntry,
  usePasted,
  usePreset,
  wallpaper,
  type Entry,
} from "./state";
import { Button, control } from "./ui/button";
import { ColorStop, swatch } from "./ui/color";
import { Segmented } from "./ui/segmented";
import { SliderField } from "./ui/slider";
import { toast } from "./ui/toast";

// Phones and the web have no project files to open (Q12).
const FILES = platform.desktop && platform.os !== "web";
const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const input = "rounded-md border border-input bg-background px-2 py-1.5 font-mono text-xs text-foreground";

const round = (v: number, step: number) => Math.round(v / step) * step;
const fixed = (v: number) => String(Math.round(v * 10000) / 10000);

function mix(a: string, b: string, t: number): string {
  const x = parseHex(a);
  const y = parseHex(b);
  const m = (u: number, v: number) => Math.round(u + (v - u) * t);
  return toHex({ r: m(x.r, y.r), g: m(x.g, y.g), b: m(x.b, y.b) });
}

function stopColor(s: Stop): string {
  return typeof s === "string" ? s : s.color;
}

function firstColor(bg: Background): string {
  return typeof bg === "string" ? bg : stopColor(bg.stops[0] ?? "#000000");
}

// A tinted colour that stands out on the background, offered next to white and black.
function contrastOf(bg: Background): string {
  const c = firstColor(bg);
  return relativeLuminance(parseHex(c)) > 0.4 ? mix(c, "#000000", 0.7) : mix(c, "#ffffff", 0.8);
}

function Section(props: { title: string; children: JSX.Element }) {
  return (
    <View class="gap-3 border-b border-border pb-4">
      <Text role="header" class="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {props.title}
      </Text>
      {props.children}
    </View>
  );
}

function Toggle(props: { testID: string; label: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <Switch
      testID={props.testID}
      checked={props.checked}
      onChange={(event) => props.onChange(event.checked)}
      class="flex-row items-center gap-2"
      trackClass="h-5 w-9 justify-center rounded-full bg-muted px-0.5 checked:bg-primary"
      thumbClass="size-4 rounded-full bg-background shadow-sm checked:translate-x-4"
    >
      <Text class="text-xs text-foreground">{props.label}</Text>
    </Switch>
  );
}

// What an input shows while the user types: follows the value unless the text already means it.
function draft(value: () => string, means: (text: string, value: string) => boolean) {
  const text = signal(value());
  effect(() => {
    const v = value();
    if (!untracked(() => means(text(), v))) text.set(v);
  });
  return text;
}

// Takes any value in range, for values a slider step cannot hit.
function NumberField(props: {
  testID: string;
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
}) {
  const text = draft(
    () => fixed(props.value),
    (t, v) => Number(t) === Number(v),
  );
  return (
    <Input
      testID={props.testID}
      value={text()}
      keyboardType="numbers-and-punctuation"
      accessibilityLabel={props.label}
      onChange={(event) => {
        text.set(event.value);
        const n = Number(event.value);
        if (event.value.trim() !== "" && Number.isFinite(n) && n >= props.min && n <= props.max) props.onChange(n);
      }}
      class={`w-20 ${input}`}
    />
  );
}

function SizeControl(props: { testID: string; label: string; value: number; onChange: (v: number) => void }) {
  return (
    <View class="flex-row items-end gap-2">
      <View class="flex-1">
        <SliderField
          label={props.label}
          display={`size ${props.value.toFixed(2)} · padding ${Math.round(((1 - props.value) / 2) * 100)}%`}
          value={props.value}
          min={0.2}
          max={1}
          step={0.01}
          onChange={(v) => props.onChange(round(v, 0.01))}
        />
      </View>
      <NumberField
        testID={props.testID}
        label={props.label}
        value={props.value}
        min={0.2}
        max={1}
        onChange={props.onChange}
      />
    </View>
  );
}

function OffsetControl(props: { id: string; value: [number, number]; onChange: (v: [number, number]) => void }) {
  const axis = (i: 0 | 1, name: string) => (
    <SliderField
      testID={`offset-${name}-${props.id}`}
      label={`Offset ${name}`}
      display={props.value[i].toFixed(3)}
      value={props.value[i]}
      min={-0.25}
      max={0.25}
      step={0.005}
      onChange={(v) => {
        const next: [number, number] = [props.value[0], props.value[1]];
        next[i] = round(v, 0.005);
        props.onChange(next);
      }}
    />
  );
  return (
    <View class="gap-3">
      {axis(0, "x")}
      {axis(1, "y")}
    </View>
  );
}

function HexField(props: { testID: string; label: string; value: string; onChange: (hex: string) => void }) {
  const text = draft(
    () => props.value,
    (t, v) => t.trim().toLowerCase() === v,
  );
  return (
    <View class="flex-row items-center gap-2">
      <ColorStop testID={`${props.testID}-pick`} label={props.label} color={props.value} onPick={props.onChange} />
      <Input
        testID={props.testID}
        value={text()}
        accessibilityLabel={props.label}
        autoCapitalize="none"
        autoCorrect={false}
        onChange={(event) => {
          text.set(event.value);
          if (HEX.test(event.value.trim())) props.onChange(event.value.trim().toLowerCase());
        }}
        class={`w-24 ${input}`}
      />
    </View>
  );
}

function ColorEditor(props: {
  id: string;
  value: MarkColor;
  background: Background;
  onChange: (c: MarkColor) => void;
}) {
  const original = () => props.value === "original";
  const hex = () => (original() ? "#ffffff" : props.value);
  return (
    <View class="gap-2">
      <Toggle
        testID={`color-original-${props.id}`}
        label="Original colours"
        checked={original()}
        onChange={(on) => props.onChange(on ? "original" : "#ffffff")}
      />
      <If when={!original()}>
        <View class="flex-row flex-wrap items-center gap-2">
          <Each of={["#ffffff", "#000000", contrastOf(props.background)]}>
            {(c) => (
              <ColorSwatch
                color={c()}
                onPress={() => props.onChange(c())}
                accessibilityLabel={`Mark ${c()}`}
                class={swatch}
              />
            )}
          </Each>
          <HexField testID={`color-${props.id}`} label="Mark colour" value={hex()} onChange={props.onChange} />
        </View>
      </If>
    </View>
  );
}

type Kind = "solid" | "linear" | "radial";

function BackgroundEditor(props: { id: string; value: Background; onChange: (b: Background) => void }) {
  const kind = (): Kind => (typeof props.value === "string" ? "solid" : props.value.type);
  const stops = (): Stop[] => (typeof props.value === "string" ? [props.value] : props.value.stops);
  const switchTo = (k: Kind) => {
    const c = firstColor(props.value);
    const two: Stop[] = stops().length > 1 ? stops() : [c, mix(c, "#ffffff", 0.35)];
    if (k === "solid") props.onChange(c);
    else if (k === "linear") props.onChange({ type: "linear", angle: 135, stops: two });
    else props.onChange({ type: "radial", stops: two });
  };
  const setStop = (i: number, hex: string) => {
    const v = props.value;
    if (typeof v === "string") return props.onChange(hex);
    const next = v.stops.map((s, j) => {
      if (j !== i) return s;
      return typeof s === "string" ? hex : { ...s, color: hex };
    });
    props.onChange({ ...v, stops: next });
  };
  const linear = () => (typeof props.value === "object" && props.value.type === "linear" ? props.value : null);
  const radial = () => (typeof props.value === "object" && props.value.type === "radial" ? props.value : null);
  return (
    <View class="gap-3">
      <Segmented
        label="Background"
        testID={`bg-${props.id}`}
        value={kind()}
        onChange={switchTo}
        options={[
          { id: "solid", label: "Solid" },
          { id: "linear", label: "Linear" },
          { id: "radial", label: "Radial" },
        ]}
      />
      <Each of={stops()}>
        {(s, i) => (
          <HexField
            testID={`bg-${props.id}-stop-${i()}`}
            label={`Background colour ${i() + 1}`}
            value={stopColor(s())}
            onChange={(hex) => setStop(i(), hex)}
          />
        )}
      </Each>
      <If when={linear()}>
        {(g) => (
          <SliderField
            testID={`bg-${props.id}-angle`}
            label="Angle"
            display={`${g().angle ?? 180}°`}
            value={g().angle ?? 180}
            min={0}
            max={359}
            step={1}
            onChange={(v) => props.onChange({ ...g(), angle: Math.round(v) })}
          />
        )}
      </If>
      <If when={radial()}>
        {(g) => (
          <View class="gap-3">
            <SliderField
              testID={`bg-${props.id}-radius`}
              label="Radius"
              display={(g().radius ?? 0.75).toFixed(2)}
              value={g().radius ?? 0.75}
              min={0.3}
              max={1.5}
              step={0.01}
              onChange={(v) => props.onChange({ ...g(), radius: round(v, 0.01) })}
            />
            <SliderField
              label="Centre x"
              display={(g().center?.[0] ?? 0.5).toFixed(2)}
              value={g().center?.[0] ?? 0.5}
              min={0}
              max={1}
              step={0.01}
              onChange={(v) => props.onChange({ ...g(), center: [round(v, 0.01), g().center?.[1] ?? 0.5] })}
            />
            <SliderField
              label="Centre y"
              display={(g().center?.[1] ?? 0.5).toFixed(2)}
              value={g().center?.[1] ?? 0.5}
              min={0}
              max={1}
              step={0.01}
              onChange={(v) => props.onChange({ ...g(), center: [g().center?.[0] ?? 0.5, round(v, 0.01)] })}
            />
          </View>
        )}
      </If>
    </View>
  );
}

type Choice = "demo" | "wide" | "square" | "pasted";
// Selects no option: a project's mark is none of the presets.
const NO_CHOICE = "" as Choice;

function MarkSection() {
  const choice = signal<Choice>("demo");
  const pasted = signal("");
  const pasteError = signal("");
  const dir = signal("");
  const openErrors = signal<string[]>([]);
  const apply = () => {
    try {
      parseMark(pasted(), "pasted.svg");
    } catch (e) {
      pasteError.set(e instanceof MarkError ? e.message : String(e));
      return;
    }
    pasteError.set("");
    usePasted(pasted());
  };
  const open = () => {
    void openProject(dir()).then((errors) => {
      openErrors.set(errors);
      if (errors.length === 0) toast(`Opened ${dir().trim()}`);
    });
  };
  return (
    <Section title="Mark">
      <Segmented
        label="Mark"
        testID="mark"
        value={preset() === "project" ? NO_CHOICE : choice()}
        onChange={(id) => {
          choice.set(id);
          if (id !== "pasted") usePreset(id);
        }}
        options={[
          { id: "demo", label: "Demo" },
          { id: "wide", label: "Wide" },
          { id: "square", label: "Square" },
          { id: "pasted", label: "Pasted" },
        ]}
      />
      <If when={choice() === "pasted" && preset() !== "project"}>
        <View class="gap-2">
          <Input
            testID="paste"
            multiline
            value={pasted()}
            placeholder="<svg viewBox=…>…</svg>"
            accessibilityLabel="Paste SVG"
            onChange={(event) => pasted.set(event.value)}
            class={`min-h-24 ${input}`}
          />
          <Button testID="paste-apply" size={control} onPress={apply}>
            <Text>Apply</Text>
          </Button>
          <If when={pasteError()}>
            <Text class="text-xs text-destructive">{pasteError()}</Text>
          </If>
        </View>
      </If>
      <If when={FILES}>
        <View class="gap-2">
          <Text class="text-xs font-medium text-muted-foreground">Open project (the app's directory)</Text>
          <View class="flex-row gap-2">
            <Input
              testID="project-dir"
              value={dir()}
              placeholder="/Users/me/my-app"
              accessibilityLabel="The app's directory"
              autoCapitalize="none"
              autoCorrect={false}
              onChange={(event) => dir.set(event.value)}
              onSubmit={open}
              class={`min-w-0 flex-1 ${input}`}
            />
            <Button testID="project-open" size={control} onPress={open}>
              <Text>Open</Text>
            </Button>
          </View>
          <If when={project()}>{(p) => <Text class="font-mono text-xs text-muted-foreground">{p().dir}</Text>}</If>
          <Each of={openErrors()}>{(e) => <Text class="text-xs text-destructive">{e()}</Text>}</Each>
        </View>
      </If>
    </Section>
  );
}

function AllPlatforms() {
  const size = () => config().mark?.size;
  return (
    <Section title="All platforms">
      <ColorEditor
        id="all"
        value={config().mark?.color ?? "#ffffff"}
        background={config().background}
        onChange={(color) => update((c) => void (c.mark = { ...c.mark, color }))}
      />
      <SizeControl
        testID="size-all"
        label={size() === undefined ? "Size (each platform's default)" : "Size"}
        value={size() ?? 0.62}
        onChange={(v) => update((c) => void (c.mark = { ...c.mark, size: v }))}
      />
      <If when={size() !== undefined}>
        <Button
          testID="size-all-default"
          size="sm"
          variant="ghost"
          onPress={() => update((c) => void delete c.mark?.size)}
        >
          <Text>Use each platform's default size</Text>
        </Button>
      </If>
      <OffsetControl
        id="all"
        value={config().mark?.offset ?? [0, 0]}
        onChange={(offset) => update((c) => void (c.mark = { ...c.mark, offset }))}
      />
      <Text class="text-xs font-medium text-muted-foreground">Background</Text>
      <BackgroundEditor id="all" value={config().background} onChange={(b) => update((c) => void (c.background = b))} />
    </Section>
  );
}

const SHAPED: Platform[] = ["windows", "linux"];

function PlatformPanel(props: { p: Platform }) {
  const p = props.p;
  const raw = () => entryOf(config(), p);
  const entry = (): Entry | null => {
    const e = raw();
    return e ? e : null;
  };
  const r = () => resolved().platforms[p];
  const edit = (fn: (e: Entry) => void) => updateEntry(p, fn);
  return (
    <View class="gap-3">
      <Toggle
        testID={`managed-${p}`}
        label="Managed by icon-generator"
        checked={raw() !== false}
        onChange={(on) => setManaged(p, on)}
      />
      <If when={raw() !== false}>
        <Toggle
          testID={`override-${p}`}
          label="Override"
          checked={entry() !== null}
          onChange={(on) => setOverride(p, on)}
        />
      </If>
      <If when={entry() && r()}>
        <View class="gap-3">
          <SizeControl
            testID={`size-${p}`}
            label={`Size, ${p}`}
            value={r()?.size ?? 0.62}
            onChange={(v) => edit((e) => (e.size = v))}
          />
          <OffsetControl id={p} value={r()?.offset ?? [0, 0]} onChange={(v) => edit((e) => (e.offset = v))} />
          <Toggle
            testID={`bg-override-${p}`}
            label="Own background"
            checked={entry()?.background !== undefined}
            onChange={(on) => edit((e) => (on ? (e.background = config().background) : delete e.background))}
          />
          <If when={entry()?.background}>
            {(bg) => <BackgroundEditor id={p} value={bg()} onChange={(b) => edit((e) => (e.background = b))} />}
          </If>
          <Toggle
            testID={`color-override-${p}`}
            label="Own mark colour"
            checked={entry()?.color !== undefined}
            onChange={(on) => edit((e) => (on ? (e.color = config().mark?.color ?? "#ffffff") : delete e.color))}
          />
          <If when={entry()?.color}>
            {(color) => (
              <ColorEditor
                id={p}
                value={color()}
                background={entry()?.background ?? config().background}
                onChange={(c) => edit((e) => (e.color = c))}
              />
            )}
          </If>
          <If when={SHAPED.includes(p)}>
            <View class="gap-3">
              <Segmented
                label="Shape"
                testID={`shape-${p}`}
                value={(r()?.shape ?? "squircle") as Shape}
                onChange={(shape: Shape) => edit((e) => (e.shape = shape))}
                options={[
                  { id: "squircle", label: "Squircle" },
                  { id: "rounded", label: "Rounded" },
                  { id: "circle", label: "Circle" },
                  { id: "square", label: "Square" },
                  { id: "none", label: "None" },
                ]}
              />
              <SliderField
                testID={`inset-${p}`}
                label="Inset"
                display={(r()?.inset ?? 0).toFixed(3)}
                value={r()?.inset ?? 0}
                min={0}
                max={0.2}
                step={0.005}
                onChange={(v) => edit((e) => (e.inset = round(v, 0.005)))}
              />
              <If when={r()?.shape === "rounded"}>
                <SliderField
                  testID={`radius-${p}`}
                  label="Corner radius"
                  display={(r()?.radius ?? 0).toFixed(2)}
                  value={r()?.radius ?? 0}
                  min={0}
                  max={0.5}
                  step={0.01}
                  onChange={(v) => edit((e) => (e.radius = round(v, 0.01)))}
                />
              </If>
            </View>
          </If>
        </View>
      </If>
    </View>
  );
}

function PerPlatform() {
  return (
    <Section title="Per platform">
      <Segmented
        label="Platform"
        testID="platform"
        value={platformTab()}
        onChange={(p: Platform) => platformTab.set(p)}
        options={PLATFORMS.map((p) => ({ id: p, label: p }))}
      />
      <Each of={[platformTab()]}>{(p) => <PlatformPanel p={p()} />}</Each>
    </Section>
  );
}

function PathField(props: { testID: string; label: string; value: string; onChange: (v: string) => void }) {
  const text = draft(
    () => props.value,
    (t, v) => t.trim() === v,
  );
  return (
    <View class="gap-1">
      <Text class="text-xs font-medium text-muted-foreground">{props.label}</Text>
      <Input
        testID={props.testID}
        value={text()}
        accessibilityLabel={props.label}
        autoCapitalize="none"
        autoCorrect={false}
        onChange={(event) => {
          text.set(event.value);
          props.onChange(event.value.trim());
        }}
        class={input}
      />
    </View>
  );
}

// Warnings shown now, and those already ignored, can be ignored by id.
function ignorable(): string[] {
  const ids = new Set(config().ignore ?? []);
  for (const p of problems()) if (p.severity === "warn") ids.add(p.id);
  return [...ids].sort();
}

function Files() {
  const viewBox = () => config().viewBox?.join(" ") ?? "";
  return (
    <Section title="Files">
      {/* Read-only: the preview draws the mark opened with the project, so a new path here would not show. */}
      <View class="gap-1">
        <Text class="text-xs font-medium text-muted-foreground">
          Source (edit it in icon-generator.json, then open the project again)
        </Text>
        <Text testID="source" class="font-mono text-xs text-foreground">
          {config().source}
        </Text>
      </View>
      <PathField
        testID="viewbox"
        label="Crop of the source: x y width height (empty: the whole source)"
        value={viewBox()}
        onChange={(v) => {
          if (v === "") return update((c) => void delete c.viewBox);
          const n = v.split(/[\s,]+/).map(Number);
          if (n.length === 4 && n.every(Number.isFinite) && n[2]! > 0 && n[3]! > 0)
            update((c) => (c.viewBox = n as [number, number, number, number]));
        }}
      />
      <PathField
        testID="out"
        label="Output directory"
        value={config().out ?? "assets/icons"}
        onChange={(v) => v !== "" && update((c) => (c.out = v))}
      />
      <PathField
        testID="nsh-json"
        label="nsh.json"
        value={config().nshJson ?? "nsh.json"}
        onChange={(v) => v !== "" && update((c) => (c.nshJson = v))}
      />
      <Text class="text-xs font-medium text-muted-foreground">Ignored warnings</Text>
      <Each of={ignorable()} key={(id) => id}>
        {(id) => (
          <Toggle
            testID={`ignore-${id()}`}
            label={id()}
            checked={(config().ignore ?? []).includes(id())}
            onChange={(on) =>
              update((c) => {
                const rest = (c.ignore ?? []).filter((x) => x !== id());
                c.ignore = on ? [...rest, id()].sort() : rest;
              })
            }
          />
        )}
      </Each>
    </Section>
  );
}

function Preview() {
  return (
    <Section title="Preview">
      <Segmented
        label="Wallpaper"
        testID="wallpaper"
        value={wallpaper()}
        onChange={(t) => wallpaper.set(t)}
        options={[
          { id: "light", label: "Light" },
          { id: "dark", label: "Dark" },
        ]}
      />
      <Text class="text-xs font-medium text-muted-foreground">Accent (themed icons, Windows plate)</Text>
      <HexField testID="accent" label="Accent colour" value={accent()} onChange={(hex) => accent.set(hex)} />
    </Section>
  );
}

function copyText(text: string, done: string) {
  Clipboard.writeText(text).then(
    () => toast(done),
    () => toast("Couldn't copy: the clipboard is unavailable."),
  );
}

function Actions() {
  return (
    <View class="gap-2">
      <View class="flex-row flex-wrap gap-2">
        <Button
          testID="copy-config"
          size={control}
          variant="primary"
          onPress={() => copyText(formatConfig(config()), "Copied icon-generator.json")}
        >
          <Text>Copy config</Text>
        </Button>
        <Button testID="copy-command" size={control} onPress={() => copyText(command(), "Copied the command")}>
          <Text>Copy command</Text>
        </Button>
        <If when={FILES && project()}>
          <Button testID="save" size={control} onPress={() => void saveProject()} disabled={!dirty()}>
            <Text>Save</Text>
          </Button>
        </If>
        <Button testID="reset" size={control} variant="ghost" onPress={reset}>
          <Text>Reset</Text>
        </Button>
      </View>
      <If when={project() && dirty()}>
        <Text class="text-xs text-warning">Unsaved changes</Text>
      </If>
    </View>
  );
}

export function Tweaker() {
  return (
    <View class="gap-4 p-4">
      <Actions />
      <MarkSection />
      <AllPlatforms />
      <PerPlatform />
      <Preview />
      <Files />
    </View>
  );
}
