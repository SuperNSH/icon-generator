import { Scroll, Text, View, computed, mount, signal, windowSize } from "nsh";
import { applyIgnore } from "./src/core";
import { ProblemRow, SceneCard } from "./src/scenes";
import { filter, metrics, problems, resolved, scenes, type Section } from "./src/state";
import { Tweaker } from "./src/tweaker";
import { Segmented } from "./src/ui/segmented";
import { Toaster } from "./src/ui/toast";

const PANEL = 340;
const wide = computed(() => windowSize().width >= 1000);
const view = signal<"preview" | "tweak">("preview");
const shown = computed(() => applyIgnore(problems(), resolved().ignore).shown);
const visible = computed(() => scenes().filter((s) => filter() === "all" || s.section === filter()));
// Card content width: the window less the panel, the stage padding and the card's own.
const room = computed(() => windowSize().width - (wide() ? PANEL : 0) - 56);

const SECTIONS: { id: Section; label: string }[] = [
  { id: "all", label: "All" },
  { id: "android", label: "Android" },
  { id: "apple", label: "Apple" },
  { id: "windows", label: "Windows" },
  { id: "linux", label: "Linux" },
  { id: "web", label: "Web" },
  { id: "notifications", label: "Notifications" },
];

function Problems() {
  return (
    <View testID="problems" class="gap-2 rounded-xl border border-border bg-card p-3">
      <Text class="text-sm font-semibold text-foreground">{`Problems (${shown().length})`}</Text>
      <If when={!metrics()}>
        <Text class="text-xs leading-5 text-muted-foreground">
          This mark is not measured: the rules assume it reaches the corners of its box (reach 1.414).
        </Text>
      </If>
      <Each of={shown()} key={(p) => `${p.id}:${p.platform ?? ""}`}>
        {(p) => <ProblemRow problem={p()} />}
      </Each>
    </View>
  );
}

function Stage() {
  return (
    <View class="min-h-0 min-w-0 flex-1 flex-col">
      <View class="p-3 pb-0">
        <Segmented label="Show" testID="filter" value={filter()} onChange={(id) => filter.set(id)} options={SECTIONS} />
      </View>
      <Scroll class="min-h-0 flex-1" contentClass="gap-3 p-3 pb-[calc(env(safe-area-inset-bottom)+12px)]">
        <Problems />
        <View class="flex-row flex-wrap items-start gap-3">
          <Each of={visible()} key={(s) => s.id}>
            {(s) => (
              <SceneCard scene={s()} room={room()} problems={shown().filter((p) => p.platform === s().platform)} />
            )}
          </Each>
        </View>
      </Scroll>
    </View>
  );
}

function Panel() {
  return (
    <Scroll testID="tweaker" class="min-h-0 flex-1">
      <Tweaker />
    </Scroll>
  );
}

function App() {
  return (
    <View class="flex-1 bg-background pt-[env(safe-area-inset-top)] text-foreground">
      <If
        when={wide()}
        else={
          <View class="flex-1 flex-col">
            <View class="p-3 pb-0">
              <Segmented
                label="View"
                testID="view"
                value={view()}
                onChange={(id) => view.set(id)}
                options={[
                  { id: "preview", label: "Preview" },
                  { id: "tweak", label: "Tweak" },
                ]}
              />
            </View>
            <If when={view() === "preview"} else={<Panel />}>
              <Stage />
            </If>
          </View>
        }
      >
        <View class="flex-1 flex-row">
          <View class="shrink-0 flex-col border-e border-border bg-sidebar" style={{ width: PANEL }}>
            <Panel />
          </View>
          <Stage />
        </View>
      </If>
      <Toaster />
    </View>
  );
}

mount(App);
