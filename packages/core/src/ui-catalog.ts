import {
  defineCatalog,
  defineSchema,
  formatSpecIssues,
  validateSpec,
  type Spec,
} from "@json-render/core";
import { z } from "zod";

export const RENDER_UI_TOOL_NAME = "render_ui";

const renderUiPlacementSchema = z.enum(["inline", "panel"]);
export type RenderUiPlacement = z.infer<typeof renderUiPlacementSchema>;

const tableCellValueSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const chartSeriesSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  color: z.string().optional(),
});
const chartDatumValueSchema = z.union([z.string(), z.number()]);

const tetherboxUiSchema = defineSchema((s) => ({
  spec: s.object({
    root: s.string(),
    elements: s.record(
      s.object({
        type: s.ref("catalog.components"),
        props: s.propsOf("catalog.components"),
        children: s.array(s.string()),
        slots: { ...s.record(s.array(s.string())), ...s.optional() },
        visible: { ...s.any(), ...s.optional() },
        repeat: { ...s.any(), ...s.optional() },
      }),
    ),
    state: { ...s.record(s.any()), ...s.optional() },
  }),
  catalog: s.object({
    components: s.map({
      props: s.zod(),
      slots: s.array(s.string()),
      description: s.string(),
      example: s.any(),
    }),
    actions: s.map({
      params: s.zod(),
      description: s.string(),
    }),
  }),
}));

const uiComponents = {
  Stack: {
    props: z.object({
      direction: z.enum(["vertical", "horizontal"]).optional(),
      gap: z.enum(["sm", "md", "lg"]).optional(),
      align: z.enum(["start", "center", "end", "stretch"]).optional(),
      wrap: z.boolean().optional(),
    }),
    slots: ["default"],
    description: "Flex layout container for vertical or horizontal stacking.",
  },
  Grid: {
    props: z.object({
      columns: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).optional(),
      gap: z.enum(["sm", "md", "lg"]).optional(),
    }),
    slots: ["default"],
    description: "Responsive grid layout with 1 to 4 columns.",
  },
  Heading: {
    props: z.object({
      text: z.string().min(1),
      level: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).optional(),
    }),
    slots: [],
    description: "Section heading text.",
  },
  Text: {
    props: z.object({
      text: z.string(),
      tone: z.enum(["default", "muted", "destructive"]).optional(),
      size: z.enum(["xs", "sm", "base"]).optional(),
    }),
    slots: [],
    description: "Body or caption text paragraph.",
  },
  Separator: {
    props: z.object({
      orientation: z.enum(["horizontal", "vertical"]).optional(),
    }),
    slots: [],
    description: "Visual divider between sections.",
  },
  Metric: {
    props: z.object({
      label: z.string().min(1),
      value: z.string().min(1),
      description: z.string().optional(),
      trend: z.enum(["up", "down", "neutral"]).optional(),
    }),
    slots: [],
    description: "Compact KPI metric card showing a label, primary value, and optional trend.",
  },
  Card: {
    props: z.object({
      title: z.string().optional(),
      description: z.string().optional(),
      size: z.enum(["default", "sm"]).optional(),
    }),
    slots: ["default"],
    description: "Surface card with optional title, description, and child content.",
  },
  Table: {
    props: z.object({
      caption: z.string().optional(),
      columns: z
        .array(
          z.object({
            key: z.string().min(1),
            label: z.string().min(1),
            align: z.enum(["left", "center", "right"]).optional(),
          }),
        )
        .min(1),
      rows: z.array(z.record(z.string(), tableCellValueSchema)),
    }),
    slots: [],
    description: "Structured data table with typed columns and row records.",
  },
  Chart: {
    props: z.object({
      kind: z.enum(["bar", "line", "area", "pie"]),
      title: z.string().optional(),
      description: z.string().optional(),
      xKey: z.string().min(1),
      series: z.tuple([chartSeriesSchema], chartSeriesSchema),
      data: z.array(z.record(z.string(), chartDatumValueSchema)).min(1),
      height: z.number().int().min(140).max(600).optional(),
      showLegend: z.boolean().optional(),
    }),
    slots: [],
    description: "Data visualization (bar, line, area, or pie) using Tetherbox chart theme tokens.",
  },
  Tabs: {
    props: z.object({
      defaultValue: z.string().optional(),
      variant: z.enum(["default", "line"]).optional(),
      items: z
        .array(
          z.object({
            value: z.string().min(1),
            label: z.string().min(1),
          }),
        )
        .min(1),
    }),
    slots: ["default"],
    description: "Tabbed container. Place TabPanel elements with matching value as children.",
  },
  TabPanel: {
    props: z.object({
      value: z.string().min(1),
    }),
    slots: ["default"],
    description: "Content pane for a single tab inside Tabs.",
  },
  Badge: {
    props: z.object({
      label: z.string().min(1),
      variant: z.enum(["default", "secondary", "success", "destructive", "outline"]).optional(),
    }),
    slots: [],
    description: "Compact status or category pill.",
  },
  Alert: {
    props: z.object({
      title: z.string().min(1),
      description: z.string().optional(),
      variant: z.enum(["default", "destructive"]).optional(),
    }),
    slots: ["default"],
    description: "Callout banner for notices, warnings, or errors.",
  },
  Accordion: {
    props: z.object({
      multiple: z.boolean().optional(),
      items: z
        .array(
          z.object({
            value: z.string().min(1),
            title: z.string().min(1),
            content: z.string().min(1),
          }),
        )
        .min(1),
    }),
    slots: [],
    description: "Expandable list of titled sections.",
  },
  Progress: {
    props: z.object({
      label: z.string().optional(),
      value: z.number().min(0),
      max: z.number().positive().optional(),
      showValue: z.boolean().optional(),
    }),
    slots: [],
    description: "Progress bar with optional label and percentage readout.",
  },
};

export type UiComponentProps<Name extends keyof typeof uiComponents> = z.infer<
  (typeof uiComponents)[Name]["props"]
>;

export const tetherboxUiCatalog = defineCatalog(tetherboxUiSchema, {
  components: uiComponents,
  actions: {},
});

const componentPropsSchemas = new Map(
  Object.entries(uiComponents).map(([name, component]) => [name, component.props]),
);

type UiSpecResult = { ok: true; spec: Spec } | { ok: false; error: string };

function findCycle(spec: Spec): string | undefined {
  const done = new Set<string>();
  const visiting = new Set<string>();

  const visit = (key: string): string | undefined => {
    if (visiting.has(key)) {
      return key;
    }

    const element = spec.elements[key];

    if (done.has(key) || element === undefined) {
      return undefined;
    }

    visiting.add(key);

    const childKeys = [...(element.children ?? []), ...Object.values(element.slots ?? {}).flat()];

    for (const child of childKeys) {
      const cycle = visit(child);

      if (cycle !== undefined) {
        return cycle;
      }
    }

    visiting.delete(key);
    done.add(key);

    return undefined;
  };

  return visit(spec.root);
}

function validateUiSpec(input: unknown): UiSpecResult {
  const catalogResult = tetherboxUiCatalog.validate(input);

  if (!catalogResult.success || catalogResult.data === undefined) {
    return {
      ok: false,
      error: catalogResult.error ? z.prettifyError(catalogResult.error) : "Invalid UI spec.",
    };
  }

  const spec: Spec = catalogResult.data;
  const structural = validateSpec(spec);

  if (!structural.valid) {
    return { ok: false, error: formatSpecIssues(structural.issues) };
  }

  const propIssues = Object.entries(catalogResult.data.elements).flatMap(([key, element]) => {
    const propsSchema = componentPropsSchemas.get(element.type);

    if (propsSchema === undefined) {
      return [`elements.${key}: unknown component type "${element.type}"`];
    }

    const parsed = propsSchema.safeParse(element.props);

    return parsed.success
      ? []
      : [`elements.${key} (${element.type}): ${z.prettifyError(parsed.error)}`];
  });

  if (propIssues.length > 0) {
    return { ok: false, error: propIssues.join("\n") };
  }

  const cycle = findCycle(spec);

  if (cycle !== undefined) {
    return {
      ok: false,
      error: `elements.${cycle} is its own ancestor; the UI tree must not contain cycles.`,
    };
  }

  return { ok: true, spec };
}

const renderUiEnvelopeSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  placement: renderUiPlacementSchema.default("inline"),
  spec: z.unknown(),
});

type RenderUiArgs = Omit<z.infer<typeof renderUiEnvelopeSchema>, "spec"> & { spec: Spec };

export function parseRenderUiArgs(
  input: unknown,
): { ok: true; data: RenderUiArgs } | { ok: false; error: string } {
  const envelope = renderUiEnvelopeSchema.safeParse(input);

  if (!envelope.success) {
    return { ok: false, error: z.prettifyError(envelope.error) };
  }

  const validated = validateUiSpec(envelope.data.spec);

  return validated.ok ? { ok: true, data: { ...envelope.data, spec: validated.spec } } : validated;
}

export const TETHERBOX_UI_COMPONENT_NAMES = tetherboxUiCatalog.componentNames;
