import { Image, Text, View } from "nsh";
import { RULES, type Problem, type Scene } from "./core";

const SEVERITY = { error: "bg-destructive", warn: "bg-warning" } as const;

export function ProblemRow(props: { problem: Problem }) {
  return (
    <View class="flex-row gap-2">
      <View class={`mt-1.5 size-2 shrink-0 rounded-full ${SEVERITY[props.problem.severity]}`} />
      <View class="min-w-0 flex-1 gap-0.5">
        <Text class="font-mono text-xs font-medium text-foreground">{props.problem.id}</Text>
        <Text class="text-xs leading-5 text-foreground">{props.problem.message}</Text>
        <Text class="text-xs leading-5 text-muted-foreground">{`fix: ${props.problem.fix}`}</Text>
      </View>
    </View>
  );
}

function GapBadge(props: { id: string }) {
  const summary = RULES.find((r) => r.id === props.id)?.summary ?? "";
  return (
    <View class="flex-row flex-wrap items-center gap-1.5 self-start rounded-md bg-warning/15 px-2 py-1">
      <Text class="font-mono text-xs font-medium text-warning">{props.id}</Text>
      <Text class="text-xs text-warning">{summary}</Text>
    </View>
  );
}

// One scene: the SVG drawn by NSH's Image, at its natural size or scaled down to fit.
export function SceneCard(props: { scene: Scene; problems: Problem[]; room: number }) {
  const scale = () => Math.min(1, props.room / props.scene.width);
  return (
    <View testID={`scene-${props.scene.id}`} class="min-w-0 gap-2 rounded-xl border border-border bg-card p-3">
      <Text class="text-sm font-semibold text-foreground">{props.scene.title}</Text>
      <If when={props.scene.gap}>{(gap) => <GapBadge id={gap()} />}</If>
      <Image
        src={`data:image/svg+xml,${encodeURIComponent(props.scene.svg)}`}
        style={{ width: props.scene.width * scale(), height: props.scene.height * scale() }}
        accessibilityLabel={props.scene.title}
      />
      <Text class="max-w-xl text-xs leading-5 text-muted-foreground">{props.scene.note}</Text>
      <Each of={props.problems} key={(p) => p.id}>
        {(p) => <ProblemRow problem={p()} />}
      </Each>
    </View>
  );
}
